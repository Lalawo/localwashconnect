'use strict';
// Kiểm thử bộ giả lập của bản thử trên web. Mã yêu cầu (WEB-xx) lấy từ specs/02-yeu-cau.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSim, DEMO_QR_PREFIX, STAFF_PIN } = require('../sim.js');

function rig() {
  const clock = { t: Date.UTC(2026, 0, 1) };
  const sim = createSim({ now: () => clock.t });
  const snap = () => JSON.parse(sim.bridge.snapshot());
  const wait = (ms) => { clock.t += ms; return snap(); };
  /** Chọn gói rồi chờ tới màn hình trả tiền. */
  const toPayment = (plate) => {
    assert.equal(sim.bridge.select('STANDARD', '["UNDERBODY"]', 'vietqr', plate || '', ''), '');
    assert.equal(snap().session.state, 'CREATING');
    return wait(1000);
  };
  /** Trả tiền rồi chờ tới lúc máy bắt đầu rửa. */
  const toWashing = () => {
    toPayment();
    assert.equal(sim.test.pay(), '');
    assert.equal(wait(1500).session.state, 'POSITIONING');
    assert.equal(snap().session.position, 1);
    assert.equal(wait(5500).session.position, 2);
    const s = wait(3000);
    assert.equal(s.session.state, 'WASHING');
    return s;
  };
  return { sim, clock, snap, wait, toPayment, toWashing };
}

test('WEB-02: trạng thái ghi rõ là bản thử, mã QR không phải mã chuyển khoản thật', () => {
  const r = rig();
  const idle = r.snap();
  assert.equal(idle.webPreview, true);
  assert.equal(idle.demo, true);
  assert.equal(idle.simulator, true);
  assert.equal(idle.salesOpen, true);
  const s = r.toPayment();
  assert.equal(s.session.state, 'AWAITING_PAYMENT');
  assert.equal(s.session.amount, 90000);
  for (const method of ['vietqr', 'momo', 'zalopay', 'vnpay']) {
    r.sim.bridge.changeMethod(method);
    const qr = r.snap().session.payment.qrString;
    assert.ok(qr.startsWith(DEMO_QR_PREFIX), qr);
    assert.ok(!qr.startsWith('000201'), 'không được là mã VietQR thật');
    assert.ok(!/^https?:/i.test(qr), 'không được là đường link thanh toán');
  }
});

test('WEB-03: không tự coi là đã trả tiền; trả tiền rồi rửa xong, đánh giá sao', () => {
  const r = rig();
  r.toPayment();
  assert.equal(r.wait(60000).session.state, 'AWAITING_PAYMENT', 'chưa có tiền về thì vẫn phải chờ');
  assert.equal(r.sim.test.pay(), '');
  assert.equal(r.wait(1500).session.state, 'POSITIONING');
  assert.equal(r.wait(8500).session.state, 'WASHING');
  const w = r.snap().session;
  assert.equal(w.stepName, 'Xịt nước áp lực');
  assert.ok(w.remainingS > 200, 'gói Tiêu chuẩn + rửa gầm dài hơn 200 giây máy');
  assert.equal(r.sim.test.skipWash(), '');
  const done = r.wait(2000);
  assert.equal(done.session.state, 'COMPLETED');
  r.sim.bridge.rate(5);
  assert.equal(r.snap().session.stars, 5);
  const after = r.wait(26000);
  assert.equal(after.session, undefined);
  assert.equal(after.salesOpen, true);
  const info = JSON.parse(r.sim.bridge.staffInfo(STAFF_PIN));
  assert.equal(info.sessions[0].state, 'COMPLETED');
  assert.equal(info.sessions[0].paidMethod, 'vietqr');
});

test('WEB-03: mã QR hết hạn và khách hủy đều không tính tiền', () => {
  const r = rig();
  r.toPayment();
  assert.equal(r.wait(301000).session.state, 'EXPIRED');
  assert.equal(r.sim.test.pay(), 'Chưa có mã QR nào đang chờ trả tiền. Hãy chọn gói và bấm Thanh toán trước.');
  assert.equal(r.wait(11000).session, undefined);
  r.toPayment();
  r.sim.bridge.cancel();
  assert.equal(r.snap().session.state, 'CANCELLED');
  r.sim.bridge.dismiss();
  assert.equal(r.snap().session, undefined);
});

test('WEB-03: máy lỗi giữa lúc rửa thì báo lỗi, ngừng bán tới khi nhân viên xóa lỗi', () => {
  const r = rig();
  r.toWashing();
  assert.equal(r.sim.test.fault(), '');
  const f = r.snap();
  assert.equal(f.session.state, 'FAULTED');
  assert.equal(f.session.failReason, 'machine_error');
  r.sim.bridge.dismiss();
  assert.equal(r.snap().blockReason, 'machine_fault');
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '', ''), 'machine_fault');
  assert.equal(r.sim.bridge.staff(STAFF_PIN, 'reset', ''), '');
  assert.equal(r.snap().salesOpen, true);
});

test('WEB-03: dừng khẩn chặn bán cho tới khi nhả nút và xóa lỗi', () => {
  const r = rig();
  r.toWashing();
  r.sim.test.estop(true);
  assert.equal(r.snap().session.failReason, 'estop');
  r.sim.bridge.dismiss();
  assert.equal(r.snap().blockReason, 'estop');
  assert.notEqual(r.sim.test.reset(), '', 'chưa nhả nút thì không xóa lỗi được');
  r.sim.test.estop(false);
  assert.equal(r.snap().blockReason, 'estop', 'nhả nút rồi vẫn phải xóa lỗi');
  assert.equal(r.sim.test.reset(), '');
  assert.equal(r.snap().blockReason, null);
});

test('WEB-03: xe không vào vị trí thì lượt bị bỏ, máy sẵn sàng lại', () => {
  const r = rig();
  r.sim.test.noCar(true);
  r.toPayment();
  r.sim.test.pay();
  assert.equal(r.wait(1500).session.state, 'POSITIONING');
  assert.equal(r.wait(10000).session.position, 1);
  const a = r.wait(11000);
  assert.equal(a.session.state, 'ABANDONED');
  assert.equal(a.machine.state, 'ready');
});

test('WEB-03: camera đọc biển số, điền sẵn và chỉ dùng cho một lượt', () => {
  const r = rig();
  assert.equal(r.sim.test.detectPlate(), '');
  const d = r.snap().detected;
  assert.equal(d.plateNumber, '51K12345');
  assert.equal(d.displayPlate, '51K-123.45');
  r.toPayment('51K12345');
  assert.equal(r.sim.test.info().plateSource, 'anpr');
  r.sim.bridge.cancel(); r.sim.bridge.dismiss();
  assert.equal(r.snap().detected, undefined, 'biển số đã dùng không hiện lại cho xe sau');
  r.sim.test.detectPlate();
  r.toPayment('51K99999');
  assert.equal(r.sim.test.info().plateSource, 'anpr_corrected');
  r.sim.bridge.cancel(); r.sim.bridge.dismiss();
  r.toPayment('30A12345');
  assert.equal(r.sim.test.info().plateSource, 'manual');
});

test('WEB-03: tạm ngưng bán và khóa PIN sau 5 lần sai', () => {
  const r = rig();
  assert.equal(r.sim.bridge.staff('0000', 'pause', ''), 'Sai mã PIN');
  assert.equal(r.sim.bridge.staff(STAFF_PIN, 'pause', ''), '');
  assert.equal(r.snap().blockReason, 'paused');
  assert.equal(r.sim.bridge.staff(STAFF_PIN, 'resume', ''), '');
  assert.equal(r.snap().salesOpen, true);
  for (let i = 0; i < 5; i++) assert.equal(r.sim.bridge.checkPin('9999'), false);
  assert.equal(r.sim.bridge.checkPin(STAFF_PIN), false, 'đang bị khóa 1 phút');
  r.wait(61000);
  assert.equal(r.sim.bridge.checkPin(STAFF_PIN), true);
});
