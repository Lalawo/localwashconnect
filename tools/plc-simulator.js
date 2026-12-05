#!/usr/bin/env node
'use strict';
// Máy rửa GIẢ nói Modbus TCP theo bảng thanh ghi Washconnect, chạy trên máy tính để thử kiosk Android
// qua mạng LAN trước khi nối PLC thật.
//   node tools/plc-simulator.js [cổng=5020] [tốc độ=4]
// Trong kiosk: Cài đặt > Cách nối = "PLC qua Modbus TCP", IP = IP máy tính này, Cổng = 5020.
// Gõ rồi Enter: f = tạo lỗi, e = bấm dừng khẩn, r = nhả dừng khẩn, n = xe không vào, c = xe vào bình thường
const { createModbusServer } = require('./lib/modbus-tcp');
const { PlcSimulator } = require('./lib/sim-core');

const port = parseInt(process.argv[2] || '5020', 10);
const sim = new PlcSimulator({ speed: parseFloat(process.argv[3] || '4') });
let last = Date.now();
setInterval(() => { const n = Date.now(); sim.tick(n - last); last = n; }, 100);

const NAMES = ['SẴN SÀNG', 'CHỜ XE VÀO', 'ĐANG RỬA', 'XONG', 'LỖI', 'BẢO TRÌ', 'DỪNG KHẨN'];
let prev = '';
setInterval(() => {
  const line = `${NAMES[sim.ir[0]]} bước=${sim.ir[1]} còn=${sim.ir[2]}s vị trí=${sim.ir[3]} lỗi=${sim.ir[4]} ack=${sim.ir[5]}`;
  if (line !== prev) { console.log(new Date().toLocaleTimeString(), line); prev = line; }
}, 500);

createModbusServer({
  readHolding: (a, n) => sim.readHolding(a, n),
  readInput: (a, n) => sim.readInput(a, n),
  writeHolding: (a, v) => sim.writeHolding(a, v),
}).listen(port, '0.0.0.0', () => console.log(`Máy rửa giả đang nghe Modbus TCP ở cổng ${port}`));

process.stdin.on('data', (d) => {
  const c = String(d).trim();
  if (c === 'f') sim.injectFault(205);
  if (c === 'e') sim.setEstop(true);
  if (c === 'r') sim.setEstop(false);
  if (c === 'n') sim.carBehavior = 'never';
  if (c === 'c') sim.carBehavior = 'normal';
});
