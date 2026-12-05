'use strict';
// Mô hình PLC giả lập theo bảng thanh ghi chuẩn Washconnect.
// Dùng chung cho: driver "simulator" (chạy trong kiosk) và tools/plc-simulator.js (máy chủ Modbus TCP giả).
const { CMD, MACHINE_STATE: S, POSITION, HR, IR, IR_COUNT } = require('./constants');

// Chương trình rửa giả lập: danh sách [mã bước, số giây]
const PROGRAMS = {
  1: [[1, 40], [3, 60], [4, 30], [6, 40]],
  2: [[1, 40], [2, 30], [3, 70], [4, 30], [6, 50]],
  3: [[1, 40], [2, 30], [3, 80], [4, 30], [5, 30], [6, 60]],
  4: [[1, 50], [2, 40], [3, 90], [4, 40], [5, 40], [6, 70]],
};

class PlcSimulator {
  constructor({ speed = 1 } = {}) {
    this.speed = speed; // 6 = nhanh gấp 6 lần (chạy thử)
    this.hr = new Array(8).fill(0);
    this.ir = new Array(IR_COUNT).fill(0);
    this.ir[IR.STATE] = S.READY;
    this.lastSeq = 0;
    this.carBehavior = 'normal'; // normal | never (không bao giờ vào vị trí)
    this.phaseT = 0;
    this.plan = [];
    this.hbT = 0;
    this.lastKioskHb = 0;
    this.kioskHbAge = 0;
    this.estop = false;
    this.counters = { washes: 0, waterL: 0, chemMl: 0, runS: 0 };
  }

  // ===== Giao diện Modbus =====
  readInput(start, count) { return this.ir.slice(start, start + count); }
  readHolding(start, count) { return this.hr.slice(start, start + count); }
  writeHolding(start, values) {
    values.forEach((v, i) => { this.hr[start + i] = v & 0xffff; });
    this._processCommand();
  }

  // ===== Điều khiển thử nghiệm =====
  injectFault(code = 101) { this._setState(S.FAULT); this.ir[IR.ERROR_CODE] = code; }
  setEstop(on) {
    this.estop = !!on;
    if (on) { this._setState(S.ESTOP); this.ir[IR.ERROR_CODE] = 900; }
  }
  setMaintenance(on) { this._setState(on ? S.MAINTENANCE : S.READY); }

  _setState(s) { this.ir[IR.STATE] = s; this.phaseT = 0; }

  _processCommand() {
    const cmd = this.hr[HR.CMD];
    const seq = this.hr[HR.SESSION_SEQ];
    if (cmd === CMD.NONE || seq === this.lastSeq) return;
    const state = this.ir[IR.STATE];
    if (cmd === CMD.START) {
      if (state !== S.READY || this.estop) return; // từ chối: không ACK
      const prog = PROGRAMS[this.hr[HR.PROGRAM_ID]] || PROGRAMS[1];
      this.plan = prog.slice();
      if (this.hr[HR.OPTIONS] & 1) this.plan.splice(1, 0, [7, 40]); // rửa gầm
      if (this.hr[HR.OPTIONS] & 2) this.plan.push([6, 40]); // sấy kỹ
      this.ir[IR.ERROR_CODE] = 0;
      this.ir[IR.POSITION] = POSITION.NONE;
      this._setState(S.WAITING_POSITION);
    } else if (cmd === CMD.SOFT_STOP) {
      if (state === S.WASHING) this._finishWash();
      else if (state === S.WAITING_POSITION) { this.ir[IR.POSITION] = POSITION.NONE; this._setState(S.READY); }
    } else if (cmd === CMD.RESET_FAULT) {
      if ((state === S.FAULT) || (state === S.ESTOP && !this.estop)) {
        this.ir[IR.ERROR_CODE] = 0; this.ir[IR.POSITION] = POSITION.NONE; this._setState(S.READY);
      }
    }
    this.lastSeq = seq;
    this.ir[IR.ACK_SEQ] = seq;
  }

  _finishWash() {
    this.counters.washes += 1;
    this.ir[IR.STEP] = 0;
    this.ir[IR.REMAINING_S] = 0;
    this._setState(S.DONE);
  }

  // dtMs: thời gian thật đã trôi
  tick(dtMs) {
    const dt = (dtMs / 1000) * this.speed;
    this.hbT += dtMs / 1000;
    if (this.hbT >= 1) { this.hbT = 0; this.ir[IR.HEARTBEAT_PLC] = (this.ir[IR.HEARTBEAT_PLC] + 1) & 0xffff; }
    if (this.hr[HR.HEARTBEAT_KIOSK] !== this.lastKioskHb) { this.lastKioskHb = this.hr[HR.HEARTBEAT_KIOSK]; this.kioskHbAge = 0; }
    else this.kioskHbAge += dtMs / 1000;

    this.phaseT += dt;
    const st = this.ir[IR.STATE];
    if (st === S.WAITING_POSITION) {
      if (this.carBehavior === 'never') return;
      if (this.phaseT > 3) this.ir[IR.POSITION] = POSITION.FORWARD;
      if (this.phaseT > 7) this.ir[IR.POSITION] = POSITION.STOP_OK;
      if (this.phaseT > 9) { this._setState(S.WASHING); }
    } else if (st === S.WASHING) {
      this.counters.runS += dt;
      this.counters.waterL += dt * 0.5;
      this.counters.chemMl += dt * 3;
      let t = this.phaseT;
      let total = 0; for (const [, d] of this.plan) total += d;
      let step = 0;
      for (const [code, d] of this.plan) { if (t < d) { step = code; break; } t -= d; }
      if (this.phaseT >= total) return this._finishWash();
      this.ir[IR.STEP] = step;
      this.ir[IR.REMAINING_S] = Math.ceil(total - this.phaseT);
    } else if (st === S.DONE) {
      if (this.phaseT > 8) { this.ir[IR.POSITION] = POSITION.NONE; this._setState(S.READY); }
    }
    const c = this.counters;
    this.ir[IR.COUNTERS] = c.washes & 0xffff;
    this.ir[IR.COUNTERS + 1] = Math.floor(c.waterL) & 0xffff;
    this.ir[IR.COUNTERS + 2] = Math.floor(c.chemMl / 10) & 0xffff;
    this.ir[IR.COUNTERS + 3] = Math.floor(c.runS / 3600) & 0xffff;
  }
}

module.exports = { PlcSimulator, PROGRAMS };
