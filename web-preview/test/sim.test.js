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
  /** Chọn một gói bất kỳ rồi chờ tới màn hình trả tiền. */
  const choose = (packageId, method) => {
    assert.equal(sim.bridge.select(packageId, '[]', method || 'vietqr', '', ''), '');
    const s = wait(1000);
    assert.equal(s.session.state, 'AWAITING_PAYMENT');
    return s;
  };
  /** Tự rửa: trả tiền xong, chờ tới màn hình "BẮT ĐẦU RỬA". */
  const toSelfReady = (packageId) => {
    choose(packageId || 'SELF_BASIC');
    assert.equal(sim.test.pay(), '');
    const s = wait(1500);
    assert.equal(s.session.state, 'SELF_READY');
    return s;
  };
  /** Tự rửa: khách đã bấm Bắt đầu, công đoạn 1 đang chạy. */
  const toSelfWashing = (packageId) => {
    toSelfReady(packageId);
    sim.bridge.selfStart();
    const s = snap();
    assert.equal(s.session.state, 'WASHING');
    assert.equal(s.session.stage.seq, 1);
    return s;
  };
  const stage = () => snap().session.stage;
  return { sim, clock, snap, wait, toPayment, toWashing, choose, toSelfReady, toSelfWashing, stage };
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
  assert.equal(w.stepName, 'Xịt nước');
  assert.ok(w.remainingS > 150, 'gói Tiêu chuẩn + rửa gầm dài hơn 150 giây máy');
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
  r.sim.test.setOwnerInfo('optional'); // chỉ kiểm nguồn biển số; thông tin chủ xe kiểm ở WEB-06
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

test('WEB-06: camera đọc biển số trong bản thử: khách quen, xe chưa đăng ký, đọc chưa chắc chắn', () => {
  const r = rig();
  assert.equal(r.snap().ownerInfo, 'required', 'như máy chủ thật: mặc định bắt buộc');
  r.sim.test.detectKnown();
  let d = r.snap().detected;
  assert.ok(d.id);
  assert.equal(d.registered, true);
  assert.equal(d.customerName, 'NGUYEN V. A.');
  r.sim.test.detectNew();
  const d2 = r.snap().detected;
  assert.notEqual(d2.id, d.id, 'mỗi lần đọc một mã riêng');
  assert.equal(d2.registered, false);
  assert.equal(d2.customerName, null);
  assert.equal(d2.displayPlate, '30A-999.99');
  r.sim.test.detectUnsure();
  d = r.snap().detected;
  assert.equal(d.needsConfirmation, true);
  assert.equal(d.plateNumber, '51K12845');
});

test('WEB-06: kiểm tra thông tin chủ xe giống Agent', () => {
  const r = rig();
  r.sim.test.setOwnerInfo('optional');
  r.sim.test.detectNew();
  const sel = (phone, name) => r.sim.bridge.select('BASIC', '[]', 'vietqr', '30A99999', phone, name);
  assert.equal(sel('0912345678', 'B'), 'Họ tên chủ xe cần từ 2 đến 60 chữ cái');
  assert.equal(sel('12345', 'TRAN BINH'), 'Số điện thoại cần đủ 10 số, bắt đầu bằng số 0');
  assert.equal(r.snap().session, undefined, 'chưa tạo lượt');
  r.sim.test.setOwnerInfo('required');
  assert.equal(sel('', ''), 'Cần họ tên và số điện thoại chủ xe');
  assert.equal(sel('0912 345 678', 'Trần Thị  Bình'), '');
  assert.equal(r.sim.test.info().owner, 'TRAN THI BINH');
  r.wait(1000);
  assert.equal(r.sim.test.ownerOf('30A99999'), 'TRAN THI BINH');
  r.sim.bridge.cancel(); r.sim.bridge.dismiss();
  // Bắt buộc mà biển nhập tay chưa đăng ký: máy chủ trả OWNER_REQUIRED, chưa có mã thanh toán.
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '60A55555', '', ''), '');
  const s = r.wait(1000).session;
  assert.equal(s.state, 'ERROR');
  assert.equal(s.failReason, 'OWNER_REQUIRED');
  assert.equal(s.payment, undefined);
  r.sim.bridge.dismiss();
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '', '', ''), '', 'lượt không có biển số thì không bị hỏi');
  assert.equal(r.wait(1000).session.state, 'AWAITING_PAYMENT');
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

// ===================== WEB-05: hai hình thức rửa và tiền mặt =====================

test('WEB-05: có đủ hai hình thức rửa; mỗi gói mang hình thức, quy trình và số giây từng công đoạn', () => {
  const r = rig();
  const idle = r.snap();
  assert.deepEqual(idle.models, ['SELF_WASH', 'AUTOMATIC_WASH']);
  assert.ok(idle.methods.includes('cash'));
  assert.deepEqual(idle.cash, { staff: true, acceptor: true });
  const self = idle.packages.find((p) => p.id === 'SELF_BASIC');
  assert.equal(self.washModel, 'SELF_WASH');
  assert.equal(self.workflowCode, 'WF-SELF-001');
  assert.deepEqual(self.stages.map((x) => x.name), ['Xịt nước', 'Xịt xà phòng', 'Tự lấy cọ chà rửa', 'Xịt nước lần cuối', 'Xác nhận hoàn thành']);
  assert.deepEqual(self.stages.map((x) => x.seconds), [30, 20, 60, 30, 10]);
  assert.equal(self.totalSeconds, 150);
  const auto = idle.packages.find((p) => p.id === 'BASIC');
  assert.equal(auto.washModel, 'AUTOMATIC_WASH');
  // Hai công đoạn "của máy" ở hai đầu (đưa xe vào, máy báo xong) không tính là công đoạn rửa.
  assert.deepEqual(auto.stages.map((x) => x.name), ['Xịt nước', 'Xịt xà phòng', 'Chổi quay', 'Xịt nước lần cuối']);

  // Trạm chỉ bán một hình thức thì chỉ còn gói của hình thức đó.
  assert.equal(r.sim.test.setModels('self'), '');
  const onlySelf = r.snap();
  assert.deepEqual(onlySelf.models, ['SELF_WASH']);
  assert.ok(onlySelf.packages.length > 0 && onlySelf.packages.every((p) => p.washModel === 'SELF_WASH'));
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '', ''), 'Gói không tồn tại');
  assert.equal(r.sim.test.setModels('auto'), '');
  assert.ok(r.snap().packages.every((p) => p.washModel === 'AUTOMATIC_WASH'));
  assert.equal(r.sim.bridge.select('SELF_BASIC', '[]', 'vietqr', '', ''), 'Gói không tồn tại');
  assert.equal(r.sim.test.setModels('both'), '');
  r.choose('SELF_BASIC');
  assert.notEqual(r.sim.test.setModels('auto'), '', 'đang có lượt thì không đổi hình thức bán');
  assert.equal(r.snap().session.washModel, 'SELF_WASH');
});

test('WEB-05: tự rửa chạy từng công đoạn có đếm ngược, bật tắt đúng thiết bị, khách xác nhận xong', () => {
  const r = rig();
  const ready = r.toSelfReady();
  assert.equal(ready.session.amount, 30000);
  assert.equal(ready.session.selfStartLeftS, 300);
  assert.equal(ready.machine.function, null, 'chưa bấm Bắt đầu thì chưa bật thiết bị nào');
  const waiting = r.wait(60000).session;
  assert.equal(waiting.state, 'SELF_READY', 'chưa bấm Bắt đầu thì đồng hồ chưa chạy');
  assert.equal(waiting.selfStartLeftS, 240);
  assert.equal(waiting.stage, undefined);

  r.sim.bridge.selfStart();
  let st = r.stage();
  assert.deepEqual([st.seq, st.name, st.function, st.remainingS, st.phase], [1, 'Xịt nước', 'WATER', 30, 'running']);
  assert.equal(r.snap().machine.function, 'WATER');
  assert.equal(r.wait(10000).session.stage.remainingS, 20);
  st = r.wait(16000).session.stage;
  assert.deepEqual([st.remainingS, st.phase], [4, 'warning'], 'còn 5 giây cuối thì báo sắp hết giờ');

  // Hết giờ công đoạn 1: tự sang công đoạn 2, tắt nước rồi bật xà phòng.
  st = r.wait(4000).session.stage;
  assert.deepEqual([st.seq, st.name, st.function, st.remainingS], [2, 'Xịt xà phòng', 'FOAM', 20]);
  let marks = r.snap().session.stages.map((x) => x.mark);
  assert.deepEqual(marks, ['done', 'current', 'pending', 'pending', 'pending']);

  // Công đoạn 3 là việc của khách (tự chà): không bật thiết bị nào, chờ khách bấm xong.
  st = r.wait(20000).session.stage;
  assert.deepEqual([st.seq, st.name, st.controlType, st.function, st.canComplete], [3, 'Tự lấy cọ chà rửa', 'MANUAL', null, true]);
  assert.equal(r.snap().machine.function, null);
  st = r.wait(70000).session.stage;
  assert.deepEqual([st.seq, st.phase, st.overtimeS, st.autoInS], [3, 'overtime', 10, 290], 'quá giờ thì đếm thời gian quá và báo còn bao lâu sẽ tự chuyển');
  assert.equal(r.sim.bridge.stageDone(), '');

  st = r.stage();
  assert.deepEqual([st.seq, st.name, st.function, st.remainingS], [4, 'Xịt nước lần cuối', 'WATER', 30]);
  st = r.wait(30000).session.stage;
  assert.deepEqual([st.seq, st.name, st.function], [5, 'Xác nhận hoàn thành', null]);
  assert.equal(r.sim.bridge.stageDone(), '');

  const done = r.snap();
  assert.equal(done.session.state, 'COMPLETED');
  assert.ok(done.session.stages.every((x) => x.mark === 'done'));
  assert.deepEqual(r.sim.test.info().functionLog, ['WATER', 'OFF', 'FOAM', 'OFF', 'WATER', 'OFF']);
  assert.equal(r.sim.bridge.stageDone(), 'STEP_NOT_RUNNING', 'lượt đã xong thì không còn công đoạn nào để bấm');
  const after = r.wait(26000);
  assert.equal(after.session, undefined);
  assert.equal(after.salesOpen, true);
  const last = JSON.parse(r.sim.bridge.staffInfo(STAFF_PIN)).sessions[0];
  assert.deepEqual([last.state, last.washModel, last.paidMethod], ['COMPLETED', 'SELF_WASH', 'vietqr']);
});

test('WEB-05: tự rửa: chưa đủ thời gian tối thiểu thì chưa bấm xong được; tạm dừng thì đồng hồ và thiết bị cùng dừng', () => {
  const r = rig();
  r.toSelfWashing();
  r.wait(3000);
  assert.equal(r.sim.bridge.stageDone(), 'MIN_DURATION_NOT_REACHED');
  let st = r.stage();
  assert.deepEqual([st.seq, st.canComplete, st.completeInS, st.canPause], [1, false, 7, true]);

  assert.equal(r.sim.bridge.stagePause(), '');
  st = r.stage();
  assert.deepEqual([st.paused, st.canPause, st.remainingS], [true, false, 27]);
  assert.equal(r.snap().machine.function, null, 'tạm dừng thì tắt nước');
  assert.equal(r.wait(20000).session.stage.remainingS, 27, 'đang tạm dừng thì đồng hồ đứng yên');
  assert.equal(r.sim.bridge.stageResume(), '');
  st = r.stage();
  assert.deepEqual([st.paused, st.remainingS], [false, 27]);
  assert.equal(r.snap().machine.function, 'WATER');

  r.wait(8000);
  assert.equal(r.sim.bridge.stageDone(), '', 'đủ 10 giây tối thiểu thì khách được bấm xong sớm');
  assert.equal(r.stage().seq, 2);

  // Công đoạn tự chà không cho tạm dừng (không có thiết bị nào đang chạy để dừng).
  assert.equal(r.wait(20000).session.stage.seq, 3);
  assert.equal(r.sim.bridge.stagePause(), 'PAUSE_NOT_ALLOWED');
  assert.equal(r.sim.bridge.stageDone(), '');

  // Tạm dừng quá 2 phút thì tự chạy tiếp, để khu rửa không bị giữ mãi.
  assert.equal(r.stage().seq, 4);
  assert.equal(r.sim.bridge.stagePause(), '');
  st = r.wait(121000).session.stage;
  assert.deepEqual([st.seq, st.paused, st.remainingS], [4, false, 29]);
  assert.equal(r.snap().machine.function, 'WATER');
});

test('WEB-05: tự rửa: không bấm Bắt đầu thì lượt bị bỏ; khách bỏ đi giữa chừng thì lượt tự kết thúc', () => {
  const r = rig();
  r.toSelfReady();
  assert.equal(r.sim.test.expireStart(), '');
  const a = r.snap();
  assert.deepEqual([a.session.state, a.session.failReason], ['ABANDONED', 'start_timeout']);
  assert.deepEqual(r.sim.test.info().functionLog, [], 'chưa bấm Bắt đầu thì thiết bị chưa hề bật');
  r.sim.bridge.dismiss();

  // Khách bấm Bắt đầu rồi bỏ đi: công đoạn chờ khách sẽ tự chuyển sau thời gian chờ thêm đã cấu hình.
  r.toSelfWashing();
  assert.equal(r.wait(30000).session.stage.seq, 2);
  assert.equal(r.wait(20000).session.stage.seq, 3);
  let st = r.wait(359000).session.stage;
  assert.deepEqual([st.seq, st.phase, st.autoInS], [3, 'overtime', 1], 'chờ đủ 60 giây + 300 giây chờ thêm');
  st = r.wait(1000).session.stage;
  assert.deepEqual([st.seq, st.remainingS], [4, 30]);
  assert.equal(r.wait(30000).session.stage.seq, 5);
  assert.equal(r.wait(129000).session.state, 'WASHING');
  const done = r.wait(1000);
  assert.equal(done.session.state, 'COMPLETED', 'không ai xác nhận thì hết thời gian chờ lượt cũng đóng lại');
  assert.equal(done.machine.function, null);
});

test('WEB-05: nhân viên gia hạn, xác nhận thay khách và kết thúc lượt tự rửa bị kẹt', () => {
  const r = rig();
  assert.equal(r.sim.bridge.staff(STAFF_PIN, 'end_session', ''), 'Không có lượt tự rửa nào đang chạy');
  r.toSelfWashing();
  assert.equal(r.sim.test.staffExtendStage(), '');
  let st = r.stage();
  assert.deepEqual([st.seq, st.targetS, st.remainingS], [1, 60, 60], 'gia hạn 30 giây thì đồng hồ dài thêm 30 giây');
  assert.equal(r.sim.test.staffCompleteStage(), '');
  assert.equal(r.stage().seq, 2);
  assert.equal(r.sim.bridge.staff('0000', 'end_session', ''), 'Sai mã PIN');
  assert.equal(r.sim.bridge.staff(STAFF_PIN, 'end_session', ''), '');
  const done = r.snap();
  assert.deepEqual([done.session.state, done.session.endedBy], ['COMPLETED', 'staff']);
  assert.equal(done.machine.function, null, 'kết thúc lượt thì tắt hết thiết bị');
});

test('WEB-05: rửa tự động hiện từng công đoạn theo quy trình; máy báo xong là lượt xong', () => {
  const r = rig();
  r.choose('BASIC');
  assert.equal(r.sim.test.pay(), '');
  assert.equal(r.wait(1500).session.state, 'POSITIONING');
  const w = r.wait(8500).session;
  assert.equal(w.state, 'WASHING');
  assert.equal(w.washModel, 'AUTOMATIC_WASH');
  assert.deepEqual(w.stages.map((x) => x.name), ['Xịt nước', 'Xịt xà phòng', 'Chổi quay', 'Xịt nước lần cuối']);
  assert.deepEqual(w.stages.map((x) => x.seconds), [20, 15, 40, 20]);
  assert.deepEqual(w.stages.map((x) => x.mark), ['current', 'pending', 'pending', 'pending']);
  const w2 = r.wait(4000).session;
  assert.equal(w2.stepName, 'Xịt xà phòng');
  assert.deepEqual(w2.stages.map((x) => x.mark), ['done', 'current', 'pending', 'pending']);
  assert.equal(r.sim.bridge.stageDone(), 'STEP_NOT_RUNNING', 'rửa tự động thì khách không bấm chuyển công đoạn');
  const done = r.wait(16000);
  assert.equal(done.session.state, 'COMPLETED', 'máy báo xong là xong, không cần ai xác nhận');
  assert.ok(done.session.stages.every((x) => x.mark === 'done'));
});

test('WEB-05: tiền mặt đưa nhân viên: nhân viên bấm Đã thu trên WashConnect thì mới coi là đã trả', () => {
  const r = rig();
  const s = r.choose('BASIC', 'cash').session;
  assert.equal(s.method, 'cash');
  assert.equal(s.payment.method, 'cash');
  assert.equal(s.payment.qrString, null, 'tiền mặt thì không có mã QR');
  assert.deepEqual(s.cash, { inserted: 0, received: 0, staff: true, acceptor: true, open: true });
  assert.equal(r.wait(60000).session.state, 'AWAITING_PAYMENT', 'chưa ai xác nhận đã thu thì vẫn phải chờ');
  assert.equal(r.sim.test.pay(), '');
  assert.equal(r.snap().session.state, 'PAID');
  assert.equal(r.wait(1500).session.state, 'POSITIONING');
  assert.equal(r.wait(8500).session.state, 'WASHING');
  r.sim.test.skipWash();
  assert.equal(r.wait(2000).session.state, 'COMPLETED');
  const last = JSON.parse(r.sim.bridge.staffInfo(STAFF_PIN)).sessions[0];
  assert.deepEqual([last.paidMethod, last.cashInserted], ['cash', 0]);
});

test('WEB-05: máy nhận tiền giấy: cộng dồn từng tờ, đủ tiền mới rửa, khe chỉ mở khi đang chờ trả tiền mặt', () => {
  const r = rig();
  assert.notEqual(r.sim.test.insertNote(20000), '', 'không có lượt nào thì khe khóa');
  assert.equal(r.sim.test.info().strayCash, 20000, 'tiền lạc vẫn được ghi lại để đối soát');

  r.choose('SELF_BASIC', 'vietqr');
  assert.equal(r.sim.test.info().gateOpen, false);
  assert.notEqual(r.sim.test.insertNote(20000), '', 'đang chờ quét QR thì khe vẫn khóa');
  assert.equal(r.sim.test.info().cashInserted, 0);

  r.sim.bridge.changeMethod('cash');
  assert.equal(r.sim.test.info().gateOpen, true);
  assert.equal(r.sim.test.insertNote(20000), '');
  let s = r.wait(5000).session;
  assert.equal(s.state, 'AWAITING_PAYMENT', 'chưa đủ tiền thì chưa rửa');
  assert.deepEqual([s.cash.inserted, s.cash.open, s.payment.cashReceived], [20000, true, 20000]);

  r.sim.bridge.changeMethod('vietqr');
  const locked = r.snap();
  assert.equal(locked.session.method, 'cash', 'máy đã nhận tiền giấy thì không đổi cách trả');
  assert.ok(locked.notice);

  assert.equal(r.sim.test.insertNote(20000), '');
  s = r.snap().session;
  assert.equal(s.state, 'AWAITING_PAYMENT', 'kiosk không tự coi là đã trả: chờ máy chủ cộng đủ rồi báo về');
  assert.deepEqual([s.cash.inserted, s.cash.open], [40000, false], 'đủ tiền thì khóa khe ngay');
  assert.notEqual(r.sim.test.insertNote(10000), '');
  assert.equal(r.wait(1000).session.state, 'PAID');
  const ready = r.wait(1500).session;
  assert.equal(ready.state, 'SELF_READY');
  assert.equal(ready.cash.inserted, 40000, 'trả thừa 10.000 đ: màn hình biết để báo khách là tiền thừa được ghi có');
  assert.equal(r.sim.test.info().gateOpen, false);
});

test('WEB-05: hủy sau khi đã đút một phần tiền: lượt hủy, số tiền máy đã nhận được ghi lại', () => {
  const r = rig();
  r.choose('BASIC', 'cash');
  assert.equal(r.sim.test.insertNote(20000), '');
  r.sim.bridge.cancel();
  const c = r.snap();
  assert.equal(c.session.state, 'CANCELLED');
  assert.equal(r.sim.test.info().gateOpen, false);
  const info = JSON.parse(r.sim.bridge.staffInfo(STAFF_PIN));
  assert.deepEqual([info.sessions[0].state, info.sessions[0].cashInserted, info.sessions[0].paidMethod], ['CANCELLED', 20000, '']);
  assert.ok(info.audit.some((line) => line.includes('20000') && line.includes('ghi có')), 'nhật ký ghi số tiền phải trả lại hoặc ghi có cho khách');
});

test('WEB-07: rửa tự động xong mà xe chưa ra thì không bán lượt mới; xe ra thì ghi giờ xe ra', () => {
  const r = rig();
  assert.equal(r.sim.test.holdCar(true), '');
  r.toWashing();
  assert.equal(r.sim.test.skipWash(), '');
  const done = r.wait(2000).session;
  assert.equal(done.state, 'COMPLETED');
  assert.equal(done.exitPending, true, 'màn hình cảm ơn biết xe chưa ra');
  const idle = r.wait(26000);
  assert.equal(idle.session, undefined);
  assert.equal(idle.salesOpen, false);
  assert.equal(idle.blockReason, 'exit_pending');
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '', ''), 'exit_pending');
  assert.equal(r.sim.test.exits().length, 0);
  assert.equal(r.sim.test.carLeaves(), '');
  const open = r.snap();
  assert.equal(open.salesOpen, true);
  const ex = r.sim.test.exits();
  assert.equal(ex.length, 1);
  assert.ok(ex[0].waitedSeconds >= 26, 'đã chờ xe ra hơn 26 giây');
});

test('WEB-07: xe ra ngay lúc màn hình cảm ơn còn hiện thì màn hình báo xe đã ra', () => {
  const r = rig();
  r.toWashing();
  assert.equal(r.sim.test.skipWash(), '');
  assert.equal(r.wait(2000).session.state, 'COMPLETED');
  const s = r.wait(3000).session;
  assert.equal(s.exited, true);
  assert.equal(s.exitPending, undefined);
  assert.equal(r.sim.test.exits().length, 1);
});
