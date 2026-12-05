'use strict';
// Kiểm thử máy rửa giả chạy trên máy tính (tools/plc-simulator.js) qua Modbus TCP thật:
// đúng bảng thanh ghi mà ứng dụng Android dùng (PLC-01, PLC-02, PLC-04 trong specs/02-yeu-cau.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createModbusServer, ModbusTcpClient } = require('../lib/modbus-tcp');
const { PlcSimulator, PULSE_VND } = require('../lib/sim-core');
const { CMD, HR, IR, MACHINE_STATE: S } = require('../lib/constants');

async function rig() {
  const sim = new PlcSimulator({ speed: 1 });
  const server = createModbusServer({
    readHolding: (a, n) => sim.readHolding(a, n),
    readInput: (a, n) => sim.readInput(a, n),
    writeHolding: (a, v) => sim.writeHolding(a, v),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const client = new ModbusTcpClient({ host: '127.0.0.1', port: server.address().port, timeoutMs: 1000 });
  await client.connect();
  let seq = 0;
  /** Gửi lệnh như RegisterDriver: ghi 40001..40004 một lần, trả về số thứ tự lệnh máy đã chép lại ở 30006. */
  const command = async (cmd, a1 = 0, a2 = 0) => {
    seq += 1;
    await client.writeRegisters(HR.CMD, [cmd, a1, a2, seq]);
    const ack = (await client.readInputRegisters(IR.ACK_SEQ, 1))[0];
    await client.writeRegister(HR.CMD, CMD.NONE);
    return ack === seq;
  };
  const read = () => client.readInputRegisters(0, 13);
  const close = () => { client.close && client.close(); server.close(); };
  return { sim, client, command, read, close };
}

test('PLC-04: ghi kế hoạch công đoạn rồi lệnh chạy: máy giả chạy đúng kế hoạch và báo thứ tự công đoạn', async (t) => {
  const r = await rig();
  t.after(r.close);
  // Kế hoạch: xịt nước 20 giây, xà phòng 25, chổi 70, xịt nước 30; bật tùy chọn rửa gầm (bit 0).
  await r.client.writeRegisters(HR.PLAN_COUNT, [4, 1, 20, 2, 25, 3, 70, 1, 30]);
  assert.equal(await r.command(CMD.START, 2, 1), true, 'PLC-01: máy chép lại số thứ tự lệnh');
  assert.deepEqual(r.sim.receivedPlan, [[1, 20], [2, 25], [3, 70], [1, 30]]);
  let ir = await r.read();
  assert.equal(ir[IR.STATE], S.WAITING_POSITION);
  r.sim.tick(9500); // xe vào vị trí
  r.sim.tick(1000);
  ir = await r.read();
  assert.equal(ir[IR.STATE], S.WASHING);
  assert.equal(ir[IR.STEP], 1);
  assert.equal(ir[IR.REMAINING_S], 60 + 25 + 70 + 30 - 1, 'rửa gầm làm thêm 40 giây ở công đoạn đầu');
  r.sim.tick(60000);
  assert.equal((await r.read())[IR.STEP], 2);
  r.sim.tick(25000 + 70000);
  assert.equal((await r.read())[IR.STEP], 4);
  r.sim.tick(30000);
  ir = await r.read();
  assert.equal(ir[IR.STATE], S.DONE);
  assert.equal(ir[IR.WASH_COUNTER], 1);
  // Không có kế hoạch thì máy chạy chương trình có sẵn.
  r.sim.tick(9000);
  await r.client.writeRegisters(HR.PLAN_COUNT, [0]);
  assert.equal(await r.command(CMD.START, 1, 0), true);
  assert.deepEqual(r.sim.receivedPlan, []);
  assert.deepEqual(r.sim.plan, [40, 60, 30, 40]);
});

test('PLC-04: lệnh bật chức năng tự rửa kèm số giây tối đa; máy tự tắt khi hết giờ hoặc kiosk im lặng', async (t) => {
  const r = await rig();
  t.after(r.close);
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 35), true);
  let ir = await r.read();
  assert.deepEqual([ir[IR.ACTIVE_FUNCTION], ir[IR.FUNCTION_LEFT_S]], [1, 35]);
  // Đổi sang xà phòng: tắt nước rồi bật xà phòng.
  assert.equal(await r.command(CMD.SET_FUNCTION, 2, 3), true);
  assert.deepEqual(r.sim.functionLog, ['WATER', 'OFF', 'FOAM']);
  r.sim.tick(3100);
  ir = await r.read();
  assert.equal(ir[IR.ACTIVE_FUNCTION], 0, 'hết số giây tối đa thì máy tự tắt, dù kiosk không gửi lệnh tắt');
  // Kiosk im lặng (không tăng 40005) quá 10 giây thì tắt.
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 60), true);
  for (let i = 0; i < 11; i++) r.sim.tick(1000);
  assert.equal((await r.read())[IR.ACTIVE_FUNCTION], 0);
  // Kiosk vẫn sống thì chức năng chạy đủ thời gian.
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 60), true);
  for (let hb = 1; hb <= 20; hb++) { await r.client.writeRegister(HR.HEARTBEAT_KIOSK, hb); r.sim.tick(1000); }
  assert.equal((await r.read())[IR.ACTIVE_FUNCTION], 1);
  assert.equal(await r.command(CMD.SET_FUNCTION, 0, 0), true);
  assert.equal((await r.read())[IR.ACTIVE_FUNCTION], 0);
  // PLC-02: đang lỗi thì từ chối bật, không chép số thứ tự lệnh.
  r.sim.injectFault(12);
  assert.equal(await r.command(CMD.SET_FUNCTION, 1, 30), false);
  assert.equal(await r.command(CMD.SET_FUNCTION, 99, 30), false, 'mã chức năng lạ cũng bị từ chối');
});

test('PLC-04: máy nhận tiền giấy chỉ nhận khi kiosk mở khe, mỗi tờ cộng xung ở 30011', async (t) => {
  const r = await rig();
  t.after(r.close);
  assert.equal(r.sim.insertNote(20000), false, 'khe đang khóa: máy trả lại tờ tiền');
  await r.client.writeRegister(HR.CASH_ENABLE, 1);
  assert.equal(r.sim.insertNote(20000), true);
  assert.equal(r.sim.insertNote(50000), true);
  assert.equal((await r.read())[IR.CASH_PULSES], 70000 / PULSE_VND);
  await r.client.writeRegister(HR.CASH_ENABLE, 0);
  assert.equal(r.sim.insertNote(10000), false);
  // Bộ đếm đếm vòng 0..65535: kiosk lấy hiệu số theo modulo 65536.
  r.sim.forcePulses(65535);
  assert.equal((await r.read())[IR.CASH_PULSES], 6);
});
