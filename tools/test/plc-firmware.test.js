'use strict';
// Kiểm thử chương trình máy rửa sẽ nạp vào bộ điều khiển (firmware/may-rua/MayRua/wash_core.c).
// Biên dịch bản chạy trên máy tính (firmware/may-rua/host), rồi nói Modbus TCP với nó bằng đúng client kiosk dùng.
// Thời gian là thời gian giả: test gõ "t <ms>" để cho chương trình chạy, nên kịch bản 2 phút chỉ mất vài mili giây.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { ModbusTcpClient } = require('../lib/modbus-tcp');
const { CMD, HR, IR, MACHINE_STATE: S, POSITION } = require('../lib/constants');

const HOST_DIR = path.join(__dirname, '../../firmware/may-rua/host');
let built = null;
function build() {
  if (built === null) {
    try { execFileSync('make', ['-s', '-C', HOST_DIR], { stdio: 'pipe' }); built = true; }
    catch (e) { built = String(e.stderr || e.message); }
  }
  return built;
}

async function rig(t) {
  const ok = build();
  if (ok !== true) { t.skip(`không biên dịch được (cần gcc/make): ${ok}`); return null; }
  const proc = spawn(path.join(HOST_DIR, 'may_rua_host'), ['0'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = [];
  const waiters = [];
  let buf = '';
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (waiters.length) waiters.shift()(line); else lines.push(line);
    }
  });
  const nextLine = () => new Promise((resolve) => (lines.length ? resolve(lines.shift()) : waiters.push(resolve)));
  const port = Number((await nextLine()).split(' ')[1]);
  const send = async (cmd) => {
    proc.stdin.write(cmd + '\n');
    const r = await nextLine();
    assert.notEqual(r, 'err', `lệnh "${cmd}" sai`);
    return r;
  };
  const client = new ModbusTcpClient({ host: '127.0.0.1', port, timeoutMs: 1000 });
  await client.connect();
  t.after(() => { client.close(); proc.stdin.end(); proc.kill(); });

  let seq = 0;
  const r = {
    client,
    send,
    advance: (ms) => send(`t ${ms}`),
    car: (where) => send(`car ${where}`),
    set: (name, v) => send(`set ${name} ${v ? 1 : 0}`),
    out: async () => JSON.parse(await send('out')),
    ir: () => client.readInputRegisters(0, 13),
    // Gửi lệnh như kiosk (RegisterDriver): ghi 40001..40004 một lần, đọc 30006, rồi ghi 40001 = 0.
    command: async (cmd, a1 = 0, a2 = 0) => {
      seq += 1;
      await client.writeRegisters(HR.CMD, [cmd, a1, a2, seq]);
      const ack = (await client.readInputRegisters(IR.ACK_SEQ, 1))[0];
      await client.writeRegister(HR.CMD, CMD.NONE);
      return ack === seq;
    },
    plan: (stages) => client.writeRegisters(HR.PLAN_COUNT, [stages.length, ...stages.flat()]),
    // Cho thời gian trôi từng bước, kiểm tra khóa liên động ở mỗi bước
    run: async (ms, step = 250) => {
      for (let t0 = 0; t0 < ms; t0 += step) {
        await r.advance(Math.min(step, ms - t0));
        const o = await r.out();
        assert.ok(!(o.gantry_fwd && o.gantry_rev), 'không bao giờ chạy tới và lùi cùng lúc');
      }
    },
  };
  return r;
}

const ALL_MOTORS = ['gantry_fwd', 'gantry_rev', 'brushes', 'pump', 'foam', 'wax', 'underbody', 'dryer'];
const assertAllOff = (o) => ALL_MOTORS.forEach((k) => assert.equal(o[k], 0, `${k} phải tắt`));

test('PLC-05: chu trình đầy đủ theo kế hoạch: chờ xe, rửa từng công đoạn, cổng về gốc, giữ HOÀN TẤT tới khi xe ra', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.plan([[1, 20], [2, 10], [3, 30]]); // nước 20 giây, xà phòng 10, chổi 30
  assert.equal(await r.command(CMD.START, 0, 0), true, 'PLC-01: máy chép lại số thứ tự lệnh');
  let ir = await r.ir();
  assert.equal(ir[IR.STATE], S.WAITING_POSITION);
  assert.equal(ir[IR.REMAINING_S], 60);

  await r.car('forward');
  await r.advance(500);
  ir = await r.ir();
  assert.equal(ir[IR.POSITION], POSITION.FORWARD);
  assert.equal((await r.out()).lamp_green, 1, 'đèn xanh: mời tiến');
  await r.car('far');
  await r.advance(500);
  assert.equal((await r.ir())[IR.POSITION], POSITION.BACK);
  assert.equal((await r.out()).lamp_yellow, 1, 'đèn vàng: lùi lại');

  await r.car('stop');
  await r.advance(1000);
  assert.equal((await r.ir())[IR.STATE], S.WAITING_POSITION, 'xe phải đứng yên 2 giây mới rửa');
  await r.advance(1100);
  ir = await r.ir();
  assert.equal(ir[IR.STATE], S.WASHING);
  assert.equal(ir[IR.STEP], 1);
  let o = await r.out();
  assert.equal(o.pump, 1);
  assert.equal(o.foam, 0);
  assert.equal(o.lamp_red, 1, 'đèn đỏ: đứng yên');

  // Cổng chạy hết ray (6 giây) rồi đảo chiều
  await r.run(5000);
  assert.equal((await r.out()).gantry_fwd, 1);
  await r.run(2000);
  o = await r.out();
  assert.equal(o.gantry_fwd, 0);

  await r.run(14000); // tới giây 21: công đoạn 2
  ir = await r.ir();
  assert.equal(ir[IR.STEP], 2);
  assert.equal(ir[IR.REMAINING_S], 39);
  o = await r.out();
  assert.equal(o.foam, 1);
  assert.equal(o.pump, 1);

  await r.run(10000); // công đoạn 3: chổi
  assert.equal((await r.ir())[IR.STEP], 3);
  assert.equal((await r.out()).brushes, 1);

  await r.run(30000); // hết kế hoạch: tắt chức năng, cổng về gốc
  ir = await r.ir();
  o = await r.out();
  if (ir[IR.STATE] === S.WASHING) {
    assert.equal(o.pump + o.brushes + o.gantry_fwd, 0, 'đang về gốc: tắt hết chức năng, chỉ chạy lùi');
    await r.run(8000);
    ir = await r.ir();
  }
  assert.equal(ir[IR.STATE], S.DONE);
  assert.equal(ir[IR.WASH_COUNTER], 1);
  assert.equal((await r.out()).lamp_green, 1, 'đèn xanh: mời ra');

  await r.advance(30000);
  assert.equal((await r.ir())[IR.STATE], S.DONE, 'xe chưa ra thì không về SẴN SÀNG');
  await r.car('none');
  await r.advance(1000);
  assert.equal((await r.ir())[IR.STATE], S.DONE);
  await r.advance(1100);
  assert.equal((await r.ir())[IR.STATE], S.READY, 'xe ra liền 2 giây thì về SẴN SÀNG');
});

test('PLC-05: chương trình có sẵn và tùy chọn rửa gầm khi kiosk không gửi kế hoạch', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.client.writeRegister(HR.PLAN_COUNT, 0);
  assert.equal(await r.command(CMD.START, 1, 1), true);
  assert.equal((await r.ir())[IR.REMAINING_S], 40 + 40 + 30 + 60 + 40, 'chương trình 1 cộng 40 giây rửa gầm');
  await r.car('stop');
  await r.advance(2100);
  const o = await r.out();
  assert.equal(o.underbody, 1);
  assert.equal(o.pump, 1);
  assert.equal(await r.command(CMD.START, 1, 0), false, 'đang rửa thì từ chối lệnh bắt đầu');
});

test('PLC-05: từ chối lệnh máy không làm được, không chép số thứ tự lệnh', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.plan([[1, 20], [5, 30]]); // có sấy mà máy chưa có quạt sấy
  assert.equal(await r.command(CMD.START), false);
  assert.equal((await r.ir())[IR.STATE], S.READY);
  await r.client.writeRegister(HR.PLAN_COUNT, 0);
  assert.equal(await r.command(CMD.START, 99), false, 'chương trình không có');
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 30), false, 'chưa cho phép khoang tự rửa');
  assert.equal(await r.command(CMD.SET_FUNCTION, 0, 0), true, 'lệnh tắt hết luôn nhận');
  // Chờ xe quá lâu thì về sẵn sàng; dừng mềm lúc chờ xe cũng vậy
  await r.plan([[1, 20]]);
  assert.equal(await r.command(CMD.START), true);
  await r.advance(121000);
  assert.equal((await r.ir())[IR.STATE], S.READY);
  assert.equal(await r.command(CMD.START), true);
  assert.equal(await r.command(CMD.SOFT_STOP), true);
  assert.equal((await r.ir())[IR.STATE], S.READY);
});

test('PLC-05: xe rời vị trí khi đang rửa: lỗi 104, tắt hết, từ chối lệnh (PLC-02), reset thì về gốc và chờ xe ra', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.plan([[3, 60]]);
  assert.equal(await r.command(CMD.START), true);
  await r.car('stop');
  await r.run(5000);
  assert.equal((await r.ir())[IR.STATE], S.WASHING);
  await r.car('forward');
  await r.advance(1000);
  assert.equal((await r.ir())[IR.STATE], S.WASHING, 'chập chờn dưới 1,5 giây thì bỏ qua');
  await r.advance(700);
  let ir = await r.ir();
  assert.equal(ir[IR.STATE], S.FAULT);
  assert.equal(ir[IR.ERROR_CODE], 104);
  assertAllOff(await r.out());
  assert.equal(await r.command(CMD.START), false, 'PLC-02: máy lỗi thì từ chối');

  assert.equal(await r.command(CMD.RESET_FAULT), true);
  ir = await r.ir();
  assert.equal(ir[IR.STATE], S.MAINTENANCE, 'đang về gốc: báo bảo trì, kiosk không bán');
  assert.equal(ir[IR.ERROR_CODE], 0);
  await r.run(8000);
  assert.equal((await r.out()).gantry_pos_ms, 0, 'cổng đã về gốc');
  assert.equal((await r.ir())[IR.STATE], S.MAINTENANCE, 'còn xe thì chưa bán');
  await r.car('none');
  await r.advance(2100);
  assert.equal((await r.ir())[IR.STATE], S.READY);
});

test('PLC-05: dừng khẩn: trạng thái 6, mã 900, tắt hết; còn giữ nút thì không reset được', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.plan([[1, 60]]);
  assert.equal(await r.command(CMD.START), true);
  await r.car('stop');
  await r.run(4000);
  await r.set('estop_ok', 0);
  await r.advance(10);
  const ir = await r.ir();
  assert.equal(ir[IR.STATE], S.ESTOP);
  assert.equal(ir[IR.ERROR_CODE], 900);
  assertAllOff(await r.out());
  assert.equal(await r.command(CMD.RESET_FAULT), false, 'còn giữ nút dừng khẩn');
  await r.set('estop_ok', 1);
  await r.advance(100);
  assert.equal((await r.ir())[IR.STATE], S.ESTOP, 'nhả nút chưa đủ, phải reset');
  await r.set('reset_btn', 1); // nút reset ở tủ
  await r.advance(100);
  await r.set('reset_btn', 0);
  assert.equal((await r.ir())[IR.STATE], S.MAINTENANCE);
});

test('PLC-05: cổng chạy quá lâu không tới công tắc hành trình: lỗi 102; rơ le nhiệt: lỗi 101; mất áp nước: lỗi 105', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.set('gantry_home', 1); // tắt mô hình cổng: công tắc cuối không bao giờ báo
  await r.plan([[1, 120]]);
  assert.equal(await r.command(CMD.START), true);
  await r.car('stop');
  await r.advance(2100);
  await r.set('gantry_home', 0);
  await r.advance(39000);
  assert.equal((await r.ir())[IR.STATE], S.WASHING);
  await r.advance(1500);
  assert.equal((await r.ir())[IR.ERROR_CODE], 102);

  await r.set('thermal_ok', 0);
  await r.advance(10);
  assert.equal(await r.command(CMD.RESET_FAULT), false, 'rơ le nhiệt còn tác động thì không reset được');
  await r.advance(10);
  await r.set('thermal_ok', 1);
  await r.set('gantry_home', 1);
  await r.advance(10);
  assert.equal(await r.command(CMD.RESET_FAULT), true);
  await r.car('none');
  await r.advance(2100);
  assert.equal((await r.ir())[IR.STATE], S.READY);

  await r.set('thermal_ok', 0);
  await r.advance(10);
  assert.equal((await r.ir())[IR.ERROR_CODE], 101, 'rơ le nhiệt tác động lúc đứng yên cũng báo lỗi');
  await r.set('thermal_ok', 1);
  await r.advance(10);
  assert.equal(await r.command(CMD.RESET_FAULT), true);
  await r.advance(2100);

  await r.set('water_ok', 0);
  assert.equal(await r.command(CMD.START), true);
  await r.car('stop');
  await r.advance(2100);
  await r.advance(3200);
  const ir = await r.ir();
  assert.equal(ir[IR.STATE], S.FAULT);
  assert.equal(ir[IR.ERROR_CODE], 105);
});

test('PLC-05: khoang tự rửa: một chức năng một lúc, tự tắt khi hết giờ hoặc kiosk im lặng 10 giây', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.send('cfg self 1');
  await r.client.writeRegister(HR.HEARTBEAT_KIOSK, 1);
  assert.equal(await r.command(CMD.SET_FUNCTION, 2, 5), true);
  let ir = await r.ir();
  assert.equal(ir[IR.ACTIVE_FUNCTION], 2);
  assert.equal(ir[IR.FUNCTION_LEFT_S], 5);
  let o = await r.out();
  assert.equal(o.foam + o.pump, 2);
  assert.equal(o.gantry_fwd + o.gantry_rev + o.brushes, 0, 'khoang tự rửa không chạy cổng, không chạy chổi');
  await r.plan([[1, 20]]);
  assert.equal(await r.command(CMD.START), false, 'đang bật chức năng tự rửa thì từ chối rửa tự động');
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 30), true, 'đổi chức năng');
  assert.equal((await r.out()).foam, 0, 'chỉ một chức năng một lúc');
  for (let i = 2; i < 6; i++) { await r.advance(1000); await r.client.writeRegister(HR.HEARTBEAT_KIOSK, i); }
  assert.equal((await r.ir())[IR.ACTIVE_FUNCTION], 1);
  await r.advance(10100);
  ir = await r.ir();
  assert.equal(ir[IR.ACTIVE_FUNCTION], 0, 'kiosk im lặng quá 10 giây thì tự tắt');
  o = await r.out();
  assert.equal(o.pump, 0);
  await r.client.writeRegister(HR.HEARTBEAT_KIOSK, 9);
  assert.equal(await r.command(CMD.SET_FUNCTION, 4, 3), true);
  await r.client.writeRegister(HR.HEARTBEAT_KIOSK, 10);
  await r.advance(3100);
  assert.equal((await r.ir())[IR.ACTIVE_FUNCTION], 0, 'hết số giây tối đa thì tự tắt');
});

test('PLC-05: máy nhận tiền giấy: chân cho phép theo 40006, đếm xung có lọc nhiễu', async (t) => {
  const r = await rig(t);
  if (!r) return;
  await r.client.writeRegister(HR.CASH_ENABLE, 1);
  await r.advance(10);
  assert.equal((await r.out()).cash_enable, 1);
  for (let i = 0; i < 3; i++) {
    await r.set('cash_pulse', 1); await r.advance(50);
    await r.set('cash_pulse', 0); await r.advance(50);
  }
  await r.set('cash_pulse', 1); await r.advance(10); // nhiễu 10 ms: không đếm
  await r.set('cash_pulse', 0); await r.advance(50);
  assert.equal((await r.ir())[IR.CASH_PULSES], 3);
  await r.client.writeRegister(HR.CASH_ENABLE, 0);
  await r.advance(10);
  assert.equal((await r.out()).cash_enable, 0);
});
