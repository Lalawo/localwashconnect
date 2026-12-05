#!/usr/bin/env node
'use strict';
// Máy rửa GIẢ nói Modbus TCP theo bảng thanh ghi Washconnect, chạy trên máy tính để thử kiosk Android
// qua mạng LAN trước khi nối PLC thật. Giả lập cả máy rửa tự động, khoang tự rửa và máy nhận tiền giấy.
//   node tools/plc-simulator.js [cổng=5020] [tốc độ=4]
// Trong kiosk: Cài đặt > Cách nối = "PLC qua Modbus TCP", IP = IP máy tính này, Cổng = 5020.
// Muốn thử tiền giấy: Cài đặt > "Có máy nhận tiền giấy" = Có, "Giá trị mỗi xung" = 10000.
// Gõ rồi Enter: f = tạo lỗi, e = bấm dừng khẩn, r = nhả dừng khẩn, n = xe không vào, c = xe vào bình thường,
//               10 / 20 / 50 / 100 / 200 / 500 = khách đút tờ tiền bấy nhiêu nghìn đồng
const { createModbusServer } = require('./lib/modbus-tcp');
const { PlcSimulator, PULSE_VND } = require('./lib/sim-core');
const { FUNCTION_TEXT } = require('./lib/constants');

const port = parseInt(process.argv[2] || '5020', 10);
const speed = parseFloat(process.argv[3] || '4');
// Xe vào vị trí theo tốc độ thật để kịp xem hướng dẫn Tiến lên / Dừng lại trên kiosk.
const sim = new PlcSimulator({ speed, positioningSpeed: 1 });
let last = Date.now();
setInterval(() => { const n = Date.now(); sim.tick(n - last); last = n; }, 100);

const NAMES = ['SẴN SÀNG', 'CHỜ XE VÀO', 'ĐANG RỬA', 'XONG', 'LỖI', 'BẢO TRÌ', 'DỪNG KHẨN'];
let prev = '';
setInterval(() => {
  const ir = sim.ir;
  const fn = sim.activeFunction();
  const line = `${NAMES[ir[0]]} công đoạn=${ir[1]} còn=${ir[2]}s vị trí=${ir[3]} lỗi=${ir[4]} ack=${ir[5]}` +
    (fn ? ` · ĐANG BẬT ${FUNCTION_TEXT[fn] || fn} (tự tắt sau ${ir[8]}s)` : '') +
    ` · khe tiền ${sim.cashEnabled() ? 'MỞ' : 'khóa'} · xung tiền=${ir[10]}`;
  // Bỏ qua số giây đếm ngược khi so sánh để không in liên tục.
  const key = line.replace(/còn=\d+s|tự tắt sau \d+s/g, '');
  if (key !== prev) {
    console.log(new Date().toLocaleTimeString(), line);
    if (sim.receivedPlan.length && ir[0] === 1 && !prev.startsWith('CHỜ')) {
      console.log('   Kế hoạch kiosk gửi:', sim.receivedPlan.map(([f, s]) => `${f}:${s}s`).join(', '));
    }
    prev = key;
  }
}, 500);

createModbusServer({
  readHolding: (a, n) => sim.readHolding(a, n),
  readInput: (a, n) => sim.readInput(a, n),
  writeHolding: (a, v) => sim.writeHolding(a, v),
}).listen(port, '0.0.0.0', () => console.log(`Máy rửa giả đang nghe Modbus TCP ở cổng ${port} (mỗi xung tiền = ${PULSE_VND} đ)`));

process.stdin.on('data', (d) => {
  const c = String(d).trim();
  if (c === 'f') sim.injectFault(205);
  if (c === 'e') sim.setEstop(true);
  if (c === 'r') sim.setEstop(false);
  if (c === 'n') sim.carBehavior = 'never';
  if (c === 'c') sim.carBehavior = 'normal';
  if (/^\d+$/.test(c)) {
    const vnd = parseInt(c, 10) * 1000;
    console.log(sim.insertNote(vnd) ? `Khách đút tờ ${vnd} đ` : `Khe đang khóa: máy trả lại tờ ${vnd} đ`);
  }
});
