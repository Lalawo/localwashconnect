'use strict';
// Mô hình PLC giả lập theo bảng thanh ghi chuẩn Washconnect. Cùng hành vi với core/PlcSimulator.java của ứng dụng:
//  - máy rửa tự động chạy theo kế hoạch công đoạn kiosk gửi (40011..), hoặc chương trình có sẵn khi không có kế hoạch;
//  - khoang tự rửa: bật đúng một chức năng (nước, xà phòng...), tự tắt khi hết số giây tối đa hoặc kiosk im lặng quá 10 giây;
//  - máy nhận tiền giấy: chỉ nhận khi kiosk mở khe (40006 = 1), mỗi tờ cộng xung vào 30011.
// Dùng cho tools/plc-simulator.js (máy rửa giả nói Modbus TCP để thử kiosk Android qua mạng LAN).
const { CMD, MACHINE_STATE: S, POSITION, HR, HR_COUNT, PLAN_MAX, IR, IR_COUNT, FUNCTIONS } = require('./constants');

// Chương trình có sẵn của máy, chỉ dùng khi kiosk không gửi kế hoạch (máy chủ đời cũ): số giây từng bước.
const PROGRAMS = {
  1: [40, 60, 30, 40],
  2: [40, 30, 70, 30, 50],
  3: [40, 30, 80, 30, 30, 60],
  4: [50, 40, 90, 40, 40, 70],
};
const PULSE_VND = 10000;          // mỗi xung của máy nhận tiền giả ứng với 10.000 đ
const KIOSK_SILENT_OFF_S = 10;    // kiosk im lặng quá ngần này giây thì tắt chức năng tự rửa (an toàn)

class PlcSimulator {
  constructor({ speed = 1, positioningSpeed } = {}) {
    this.speed = speed; // 6 = nhanh gấp 6 lần (chạy thử)
    this.positioningSpeed = positioningSpeed || speed;
    this.hr = new Array(HR_COUNT).fill(0);
    this.ir = new Array(IR_COUNT).fill(0);
    this.ir[IR.STATE] = S.READY;
    this.lastSeq = 0;
    this.carBehavior = 'normal'; // normal | never (không bao giờ vào vị trí)
    this.phaseT = 0;
    this.plan = PROGRAMS[1].slice();
    this.receivedPlan = [];
    this.hbT = 0;
    this.lastKioskHb = 0;
    this.kioskHbAge = 0;
    this.estop = false;
    this.washes = 0;
    this.activeFn = 0;
    this.fnLeftS = 0;
    this.functionLog = [];
    this.cashPulses = 0;
  }

  // ===== Giao diện Modbus =====
  readInput(start, count) { this._check(start, count, IR_COUNT); return this.ir.slice(start, start + count); }
  readHolding(start, count) { this._check(start, count, HR_COUNT); return this.hr.slice(start, start + count); }
  writeHolding(start, values) {
    this._check(start, values.length, HR_COUNT);
    values.forEach((v, i) => { this.hr[start + i] = v & 0xffff; });
    this._processCommand();
  }
  _check(start, count, size) { if (start < 0 || count < 1 || start + count > size) throw new Error('Địa chỉ ngoài bảng thanh ghi'); }

  // ===== Điều khiển thử nghiệm =====
  injectFault(code = 101) { this._setState(S.FAULT); this.ir[IR.ERROR_CODE] = code; this._functionOff(); }
  setEstop(on) {
    this.estop = !!on;
    if (on) { this._setState(S.ESTOP); this.ir[IR.ERROR_CODE] = 900; this._functionOff(); }
  }
  setMaintenance(on) { this._setState(on ? S.MAINTENANCE : S.READY); }
  /** Khách đút một tờ tiền. Trả false nếu khe đang khóa (máy trả lại tờ tiền). */
  insertNote(amountVnd) {
    if (this.hr[HR.CASH_ENABLE] !== 1) return false;
    this.forcePulses(Math.floor(amountVnd / PULSE_VND));
    return true;
  }
  /** Xung đến dù khe đang khóa (đấu sai hoặc máy nhận tiền không có chân khóa). */
  forcePulses(n) { this.cashPulses = (this.cashPulses + n) & 0xffff; this.ir[IR.CASH_PULSES] = this.cashPulses; }
  cashEnabled() { return this.hr[HR.CASH_ENABLE] === 1; }
  activeFunction() { return FUNCTIONS[this.activeFn] || null; }

  _setState(s) { this.ir[IR.STATE] = s; this.phaseT = 0; }

  _functionOff() {
    if (this.activeFn !== 0) this.functionLog.push('OFF');
    this.activeFn = 0; this.fnLeftS = 0;
    this.ir[IR.ACTIVE_FUNCTION] = 0; this.ir[IR.FUNCTION_LEFT_S] = 0;
  }

  _processCommand() {
    const cmd = this.hr[HR.CMD];
    const seq = this.hr[HR.SESSION_SEQ];
    if (cmd === CMD.NONE || seq === this.lastSeq) return;
    const state = this.ir[IR.STATE];
    if (cmd === CMD.START) {
      if (state !== S.READY || this.estop || this.activeFn !== 0) return; // từ chối: không ACK
      const n = Math.min(this.hr[HR.PLAN_COUNT], PLAN_MAX);
      if (n > 0) {
        this.receivedPlan = [];
        for (let i = 0; i < n; i++) this.receivedPlan.push([this.hr[HR.PLAN + i * 2], this.hr[HR.PLAN + 1 + i * 2]]);
        this.plan = this.receivedPlan.map(([, sec]) => Math.max(1, sec));
      } else {
        this.receivedPlan = [];
        this.plan = (PROGRAMS[this.hr[HR.PROGRAM_ID]] || PROGRAMS[1]).slice();
      }
      // Tùy chọn của gói (bit ở 40003) do máy tự làm thêm trong công đoạn đầu và cuối.
      if (this.hr[HR.OPTIONS] & 1) this.plan[0] += 40;                     // rửa gầm
      if (this.hr[HR.OPTIONS] & 2) this.plan[this.plan.length - 1] += 30;  // sấy kỹ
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
    } else if (cmd === CMD.SET_FUNCTION) {
      const fn = this.hr[HR.PROGRAM_ID];
      if (fn === 0) this._functionOff();
      else {
        // Chỉ bật khi máy đứng yên, không lỗi, không dừng khẩn và biết mã chức năng; từ chối thì không ACK.
        if (state !== S.READY || this.estop || !FUNCTIONS[fn]) return;
        if (this.activeFn !== fn) { if (this.activeFn !== 0) this.functionLog.push('OFF'); this.functionLog.push(FUNCTIONS[fn]); }
        this.activeFn = fn;
        this.fnLeftS = Math.max(1, this.hr[HR.OPTIONS]);
        this.ir[IR.ACTIVE_FUNCTION] = fn;
        this.ir[IR.FUNCTION_LEFT_S] = Math.ceil(this.fnLeftS);
      }
    }
    this.lastSeq = seq;
    this.ir[IR.ACK_SEQ] = seq;
  }

  _finishWash() {
    this.washes += 1;
    this.ir[IR.STEP] = 0;
    this.ir[IR.REMAINING_S] = 0;
    this._setState(S.DONE);
  }

  // dtMs: thời gian thật đã trôi
  tick(dtMs) {
    const dt = dtMs / 1000;
    this.hbT += dt;
    if (this.hbT >= 1) { this.hbT = 0; this.ir[IR.HEARTBEAT_PLC] = (this.ir[IR.HEARTBEAT_PLC] + 1) & 0xffff; }
    if (this.hr[HR.HEARTBEAT_KIOSK] !== this.lastKioskHb) { this.lastKioskHb = this.hr[HR.HEARTBEAT_KIOSK]; this.kioskHbAge = 0; }
    else this.kioskHbAge += dt;

    // Khoang tự rửa: tự tắt khi hết số giây tối đa, hoặc khi kiosk im lặng quá lâu.
    if (this.activeFn !== 0) {
      this.fnLeftS -= dt;
      if (this.fnLeftS <= 0 || this.kioskHbAge > KIOSK_SILENT_OFF_S) this._functionOff();
      else this.ir[IR.FUNCTION_LEFT_S] = Math.ceil(this.fnLeftS);
    }

    const st = this.ir[IR.STATE];
    this.phaseT += dt * (st === S.WAITING_POSITION ? this.positioningSpeed : this.speed);
    if (st === S.WAITING_POSITION) {
      if (this.carBehavior !== 'never') {
        if (this.phaseT > 3) this.ir[IR.POSITION] = POSITION.FORWARD;
        if (this.phaseT > 7) this.ir[IR.POSITION] = POSITION.STOP_OK;
        if (this.phaseT > 9) this._setState(S.WASHING);
      }
    } else if (st === S.WASHING) {
      let t = this.phaseT, total = 0, index = this.plan.length;
      for (const d of this.plan) total += d;
      for (let i = 0; i < this.plan.length; i++) { if (t < this.plan[i]) { index = i + 1; break; } t -= this.plan[i]; }
      if (this.phaseT >= total) this._finishWash();
      else { this.ir[IR.STEP] = index; this.ir[IR.REMAINING_S] = Math.ceil(total - this.phaseT); }
    } else if (st === S.DONE && this.phaseT > 8) {
      this.ir[IR.POSITION] = POSITION.NONE; this._setState(S.READY);
    }
    this.ir[IR.WASH_COUNTER] = this.washes & 0xffff;
  }
}

module.exports = { PlcSimulator, PROGRAMS, PULSE_VND };
