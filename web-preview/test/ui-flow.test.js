'use strict';
// Chạy đúng file giao diện của ứng dụng (app.js) trên bộ giả lập, với một DOM giả tối giản, rồi bấm như khách.
// Kiểm cách các màn hình nối với nhau khi camera đọc biển số. Mã yêu cầu lấy từ specs/02-yeu-cau.md:
// WEB-06, ANPR-06, ANPR-07, ANPR-08, ANPR-09, ANPR-10, OWNER-01, OWNER-02, OWNER-05, VEH-01, VEH-02, WEB-08.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSim } = require('../sim.js');

const ART_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'ui', 'art.js'), 'utf8');
const ADMIN_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'ui', 'admin.js'), 'utf8');
const APP_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'ui', 'app.js'), 'utf8');

function fakeEl() {
  const set = new Set();
  return {
    innerHTML: '', textContent: '', onclick: null, listeners: {},
    style: { setProperty() {} },
    classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) },
    addEventListener(ev, fn) { this.listeners[ev] = fn; }
  };
}

function uiRig(options) {
  const clock = { t: Date.UTC(2026, 0, 1, 1) };
  const sim = createSim({ now: () => clock.t });
  if (options && options.ownerInfo) sim.test.setOwnerInfo(options.ownerInfo);
  if (options && options.vehicleTypes) sim.test.setVehicleTypes(options.vehicleTypes);
  // Ghi lại mỗi lần giao diện gọi select: cầu nối Android chọn hàm theo số tham số, giao diện luôn gửi đủ 7.
  const calls = [];
  const realSelect = sim.bridge.select;
  sim.bridge.select = function () { calls.push(Array.prototype.slice.call(arguments)); return realSelect.apply(this, arguments); };
  const els = {};
  const document = {
    getElementById: (id) => els[id] || (els[id] = fakeEl()),
    documentElement: fakeEl(),
    addEventListener() {}
  };
  const ctx = { document, console, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1280, innerHeight: 800, Kiosk: sim.bridge };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  vm.runInNewContext(ART_JS + '\n' + ADMIN_JS + '\n' + APP_JS, ctx);
  const main = document.getElementById('main');

  const refresh = () => ctx.KioskUI.refresh();
  const html = () => main.innerHTML;
  const text = () => html().replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  /** Các phần tử bấm được đang hiện: [{act, id, disabled}] */
  const buttons = () => {
    const out = [];
    const re = /<(\w+)([^>]*\sdata-act="([^"]+)"[^>]*)>/g;
    let m;
    while ((m = re.exec(html()))) {
      const id = /\sdata-id="([^"]*)"/.exec(m[2]);
      out.push({ act: m[3], id: id ? id[1] : null, disabled: /\sdisabled(\s|$|=)/.test(m[2]) });
    }
    return out;
  };
  const has = (act, id) => buttons().some((b) => b.act === act && (id === undefined || b.id === id));
  const enabled = (act) => buttons().some((b) => b.act === act && !b.disabled);
  const click = (act, id) => {
    const b = buttons().find((x) => x.act === act && (id === undefined || x.id === id));
    assert.ok(b, 'không thấy nút ' + act + (id !== undefined ? ' ' + id : '') + ' trên màn hình: ' + text().slice(0, 200));
    assert.ok(!b.disabled, 'nút ' + act + ' đang khóa');
    main.listeners.click({ target: { closest: () => ({ getAttribute: (n) => (n === 'data-act' ? act : n === 'data-id' ? b.id : null) }) } });
  };
  const type = (act, s) => { for (const c of s) click(act, c === ' ' ? 'SP' : c); };
  const wait = (ms) => { clock.t += ms; refresh(); };
  const toast = () => document.getElementById('toast').textContent;
  /** Camera vừa đọc biển, khách bấm Xác nhận (FLOW-02). */
  const confirm = () => { refresh(); assert.ok(has('plateYes'), 'hỏi xác nhận biển số: ' + text().slice(0, 200)); click('plateYes'); };
  return { confirm, sim, clock, refresh, html, text, buttons, has, enabled, click, type, wait, toast, calls };
}

/** Từ màn hình chọn hình thức (hoặc chọn gói) bấm tới lúc tạo lượt. */
function choosePackageAndPay(r, model, pkgId) {
  if (r.has('model')) r.click('model', model || 'AUTOMATIC_WASH');
  r.click('pkg', pkgId || 'BASIC');
  r.click('toContact');
}

test('WEB-06, ANPR-06, ANPR-09: khách quen, camera đọc biển số thì chào "Xin kính chào quý khách" rồi mời chọn dịch vụ', () => {
  const r = uiRig();
  assert.ok(r.has('start'), 'đang ở màn hình chờ');
  assert.equal(r.sim.test.detectKnown(), '');
  r.confirm();
  assert.ok(!r.has('start'), 'đã rời màn hình chờ mà khách không phải chạm');
  assert.ok(r.has('model'), 'sang chọn tự rửa hay rửa tự động');
  assert.match(r.text(), /51K-123\.45/);
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  assert.ok(r.text().indexOf('Xin kính chào quý khách') < r.text().indexOf('Mời quý khách chọn dịch vụ'), 'chào trước, rồi mới mời chọn dịch vụ');
  assert.match(r.text(), /Nhận diện xe.*Xác nhận.*3 Chọn dịch vụ.*4 Thanh toán.*5 Rửa xe.*6 Xong, xe ra/);
  assert.ok(!/NGUYEN VAN AN/.test(r.html()), 'không hiện họ tên đầy đủ');
  choosePackageAndPay(r);
  assert.ok(!r.has('field'), 'không có bước nhập biển số');
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().plateSource, 'anpr');
  assert.equal(r.sim.test.info().plateNumber, '51K12345');
  assert.equal(r.sim.test.info().owner, null, 'khách quen không gửi thông tin chủ xe');
  assert.deepEqual(r.calls.map((c) => c.length), [7]);
  r.wait(1000);
  assert.ok(r.has('cancel'), 'tới màn hình trả tiền');
});

test('WEB-06, OWNER-01, ANPR-09: xe chưa đăng ký, khách đăng ký rồi được chào bằng tên, chọn gói, trả tiền', () => {
  const r = uiRig();
  r.sim.test.detectNew();
  r.confirm();
  assert.ok(r.has('ownerOk'), 'màn hình thông tin chủ xe');
  assert.match(r.text(), /Xe 30A-999\.99 chưa đăng ký với trạm/);
  assert.match(r.text(), /Mời quý khách đăng ký/);
  assert.match(r.text(), /Đăng ký và tiếp tục/);
  assert.match(r.text(), /2 Xác nhận/, 'ở bước 2');
  assert.match(r.text(), /đồng ý để trạm lưu họ tên, số điện thoại và biển số xe/);
  assert.ok(!r.has('ownerSkip'), 'mặc định bắt buộc nên không có nút Bỏ qua');
  assert.ok(!r.enabled('ownerOk'), 'chưa điền thì chưa bấm được');
  r.type('okey', 'TRAN  THI BINH');
  assert.match(r.text(), /TRAN THI BINH/, 'không có hai dấu cách liền nhau');
  r.click('ofield', 'phone');
  r.type('okey', '091234567');
  assert.ok(!r.enabled('ownerOk'), 'số điện thoại chưa đủ 10 số');
  r.type('okey', '8');
  r.click('ownerOk');
  assert.ok(r.has('model'), 'sang chọn tự rửa hay rửa tự động');
  assert.match(r.text(), /30A-999\.99/);
  assert.match(r.text(), /Xin kính chào quý khách TRAN T\. B\./, 'ANPR-09: chào bằng tên vừa đăng ký, đã che');
  assert.doesNotMatch(r.text(), /TRAN THI BINH/, 'không hiện lại họ tên đầy đủ');
  choosePackageAndPay(r, 'SELF_WASH', 'SELF_BASIC');
  const info = r.sim.test.info();
  assert.equal(info.session, 'CREATING');
  assert.equal(info.plateSource, 'anpr');
  assert.equal(info.owner, 'TRAN THI BINH');
  assert.deepEqual(r.calls[0].slice(3), ['30A99999', '0912345678', 'TRAN THI BINH', 'car']);
  r.wait(1000);
  assert.equal(r.sim.test.ownerOf('30A99999'), 'TRAN THI BINH', 'máy chủ đã đăng ký xe');
});

test('RET-03, OWNER-02: khách chưa có app xác nhận biển số rồi chọn gói ngay, không bị bắt điền họ tên', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectNew();
  r.refresh();
  assert.match(r.text(), /Xe chưa có trong app/);
  assert.ok(!r.has('plateRepeat'), 'chưa có lần trước');
  r.confirm();
  assert.ok(!r.has('ownerOk'), 'không hiện màn hình họ tên, số điện thoại');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().plateSource, 'anpr');
  assert.equal(r.sim.test.info().owner, null);
  assert.equal(r.calls[0][5], '');
  r.wait(1000);
  assert.equal(r.sim.snapshot().session.registered, false);
});

test('OWNER-01, OWNER-02: khách tự bấm Lưu xe vào app thì mới điền; quay lại hay bỏ qua đều rửa được', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectNew();
  r.refresh();
  r.click('saveCar');
  assert.ok(r.has('ownerOk'));
  r.click('ownerBack');
  assert.ok(r.has('plateYes'), 'quay lại màn hình xác nhận biển số');
  r.click('saveCar');
  r.type('okey', 'TRAN BINH');
  r.click('ofield', 'phone');
  r.type('okey', '0912345678');
  r.click('ownerOk');
  choosePackageAndPay(r);
  r.wait(1000);
  assert.equal(r.sim.test.ownerOf('30A99999'), 'TRAN BINH');
  assert.equal(r.sim.snapshot().session.registered, true);
  const k = uiRig({ ownerInfo: 'optional' });
  k.sim.test.detectNew();
  k.refresh();
  k.click('saveCar');
  k.click('ownerSkip');
  choosePackageAndPay(k);
  assert.equal(k.sim.test.info().owner, null);
});

test('RET-01: khách có app bấm một nút là rửa như lần trước, sang thẳng trả tiền; gói không còn bán thì không mời', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.setLast('51K12345', 'STANDARD');
  r.sim.test.detectKnown();
  r.refresh();
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  assert.match(r.text(), /rửa như lần trước Tiêu chuẩn, 70\.000 đ/);
  assert.ok(r.has('plateYes'), 'vẫn chọn gói khác được');
  r.click('plateRepeat');
  assert.deepEqual(r.calls[0].slice(0, 4), ['STANDARD', '[]', 'vietqr', '51K12345']);
  r.wait(1000);
  assert.ok(r.has('cancel'), 'tới màn hình trả tiền');
  assert.equal(r.sim.snapshot().session.registered, true);
  const k = uiRig({ ownerInfo: 'optional' });
  k.sim.test.setLast('51K12345', 'KHONG_CON_BAN');
  k.sim.test.detectKnown();
  k.refresh();
  assert.ok(!k.has('plateRepeat') && k.has('plateYes'));
});

test('RET-01, RET-02: rửa xong thì nhớ gói cho lần sau và báo lượt đã có trong app', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectKnown();
  r.confirm();
  choosePackageAndPay(r, 'AUTOMATIC_WASH', 'PREMIUM');
  r.wait(1000);
  r.sim.test.pay();
  for (let i = 0; i < 400 && !(r.sim.snapshot().session && r.sim.snapshot().session.state === 'COMPLETED'); i++) r.wait(1000);
  assert.match(r.text(), /Lượt rửa này đã có trong app của quý khách/);
  r.wait(120000);
  r.sim.test.detectKnown();
  r.refresh();
  assert.match(r.text(), /rửa như lần trước Cao cấp/);
});

test('WEB-06, ANPR-07: camera đọc chưa chắc chắn thì nhắc khách so lại biển số trước khi xác nhận', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectUnsure();
  r.refresh();
  assert.ok(r.has('plateYes') && r.has('plateNo'), 'hỏi xác nhận biển số');
  assert.match(r.text(), /51K-128\.45/);
  assert.match(r.text(), /Camera đọc chưa rõ/);
  r.click('plateYes');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().plateSource, 'anpr');
});

test('WEB-06, ANPR-07: camera đọc sai, khách sửa biển số', () => {
  const r = uiRig({ ownerInfo: 'required' });
  r.sim.test.detectUnsure();
  r.refresh();
  r.click('plateNo');
  assert.match(r.text(), /Sửa biển số xe/);
  r.click('key', 'DEL');
  r.click('key', '6');
  r.click('plateFixDone');
  assert.ok(r.has('ownerOk'), 'biển đã sửa: chưa biết đăng ký chưa nên mời điền');
  assert.match(r.text(), /Thông tin chủ xe 51K-128\.46/);
  r.type('okey', 'TRAN BINH');
  r.click('ofield', 'phone');
  r.type('okey', '0912345678');
  r.click('ownerOk');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().plateSource, 'anpr_corrected');
  assert.equal(r.sim.test.info().plateNumber, '51K12846');
});

test('ANPR-08: bước đầu là nhận diện xe: chạm khi camera chưa đọc thì chờ camera, đọc được thì tự đi tiếp', () => {
  const r = uiRig();
  assert.match(r.text(), /Mời quý khách chạy xe vào/);
  assert.match(r.text(), /Camera sẽ tự nhận diện biển số xe/);
  r.click('start');
  assert.ok(!r.has('model') && !r.has('pkg'), 'chưa vào chọn dịch vụ khi chưa có biển số');
  assert.match(r.text(), /Đang nhận diện biển số xe/);
  assert.match(r.text(), /1 Nhận diện xe/);
  assert.ok(r.has('plateManual'), 'có nút gõ biển số khi camera không đọc được');
  assert.ok(!r.has('plateSkip'), 'mặc định bắt buộc thông tin chủ xe nên không bỏ qua biển số được');
  r.wait(1000);
  assert.match(r.text(), /Đang nhận diện biển số xe/, 'vẫn chờ camera');
  r.sim.test.detectKnown();
  r.confirm();
  assert.ok(r.has('model'), 'camera đọc được thì tự sang chọn dịch vụ');
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().plateSource, 'anpr');
});

test('ANPR-10: chế độ thử giả định camera đọc được: chạm bắt đầu thì sau 2 giây chào khách quen, lần sau là xe chưa đăng ký', () => {
  const r = uiRig();
  r.click('start');
  assert.match(r.text(), /Đang nhận diện biển số xe/);
  assert.match(r.text(), /CHẾ ĐỘ THỬ/, 'ghi rõ là giả lập');
  assert.ok(r.has('demoDetect', 'known') && r.has('demoDetect', 'new'), 'có nút THỬ để chọn ngay');
  r.wait(1500);
  assert.match(r.text(), /Đang nhận diện biển số xe/, 'chưa tới 2 giây thì vẫn chờ');
  r.wait(600);
  r.confirm();
  assert.ok(r.has('model'), 'camera giả lập đọc được biển khách quen, sang chọn dịch vụ');
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  r.click('home');
  r.wait(181000); // xe trước đã đi, lần đọc cũ hết hiệu lực (ANPR-04)
  r.click('start');
  r.wait(2100);
  r.confirm();
  assert.ok(r.has('ownerOk'), 'lần sau camera giả lập đọc xe chưa đăng ký: mời đăng ký');
  assert.match(r.text(), /Xe 30A-999\.99 chưa đăng ký với trạm/);
});

test('ANPR-10: chế độ thử: ở màn hình chờ có nút THỬ giả lập xe chạy vào, kiosk tự chuyển bước như khi camera đọc', () => {
  const r = uiRig();
  assert.ok(r.has('demoDetect', 'known') && r.has('demoDetect', 'new'));
  r.click('demoDetect', 'known');
  r.confirm();
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  r.click('home');
  assert.ok(r.has('demoDetect', 'new'), 'quay lại màn hình chờ vẫn giả lập được xe khác');
  r.click('demoDetect', 'new');
  r.confirm();
  assert.ok(r.has('ownerOk'), 'xe chưa đăng ký: mời đăng ký');
});

test('ANPR-10: chế độ thử: bấm nút THỬ thì camera giả lập đọc ngay biển đã chọn', () => {
  const r = uiRig();
  r.click('start');
  r.click('demoDetect', 'new');
  r.confirm();
  assert.ok(r.has('ownerOk'), 'xe chưa đăng ký: mời đăng ký ngay, không chờ 2 giây');
  assert.match(r.text(), /30A-999\.99/);
});

test('ANPR-10: không phải chế độ thử thì không có camera giả lập, kiosk chờ camera thật', () => {
  const r = uiRig();
  const realSnapshot = r.sim.bridge.snapshot;
  r.sim.bridge.snapshot = function () { const o = JSON.parse(realSnapshot.apply(this, arguments)); o.demo = false; return JSON.stringify(o); };
  r.click('start');
  assert.doesNotMatch(r.text(), /CHẾ ĐỘ THỬ/);
  assert.ok(!r.has('demoDetect'));
  r.wait(5000);
  r.refresh();
  assert.match(r.text(), /Đang nhận diện biển số xe/, 'vẫn chờ camera thật');
});

test('ANPR-08: camera không đọc được thì khách gõ biển số ngay ở bước nhận diện, không hỏi lại lúc thanh toán', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.click('start');
  r.click('plateManual');
  assert.match(r.text(), /Nhập biển số xe/);
  assert.match(r.text(), /1 Nhận diện xe/);
  assert.ok(!r.enabled('plateFixDone'), 'chưa gõ thì chưa xong');
  r.click('plateFixBack');
  assert.match(r.text(), /Đang nhận diện biển số xe/, 'Quay lại về màn hình chờ camera');
  r.click('plateManual');
  r.type('key', '30A12345');
  r.click('plateFixDone');
  assert.ok(r.has('model'), 'sang chọn dịch vụ');
  assert.match(r.text(), /Xin kính chào quý khách/);
  assert.match(r.text(), /30A-123\.45/);
  choosePackageAndPay(r);
  assert.ok(!r.has('field'), 'không hỏi biển số, số điện thoại lần nữa');
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().plateSource, 'manual');
  assert.equal(r.sim.test.info().plateNumber, '30A12345');
});

test('ANPR-08: máy chủ chưa có camera thì chạm bắt đầu là mời gõ biển số luôn, không chờ camera', () => {
  const r = uiRig();
  r.sim.test.setAnpr(false);
  r.refresh();
  assert.doesNotMatch(r.text(), /Camera sẽ tự nhận diện/);
  r.click('start');
  assert.match(r.text(), /Nhập biển số xe/);
  assert.doesNotMatch(r.text(), /Đang nhận diện/);
  r.click('plateFixBack');
  assert.ok(r.has('start'), 'Quay lại về màn hình chờ');
});

test('ANPR-08: trạm không bắt buộc thông tin chủ xe thì được bỏ qua biển số, rồi nhập hoặc bỏ qua lúc thanh toán như trước', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.click('start');
  r.click('plateSkip');
  choosePackageAndPay(r);
  assert.ok(r.has('field', 'plate'), 'có bước nhập biển số và số điện thoại');
  r.type('key', '30A12345');
  r.click('pay');
  assert.equal(r.sim.test.info().plateSource, 'manual');
  assert.equal(r.sim.test.info().plateNumber, '30A12345');
});

test('WEB-06: khách đã bỏ qua biển số, camera đọc được khi đang chọn gói thì gắn vào, bỏ bước nhập biển số', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.click('start');
  r.click('plateSkip');
  r.click('model', 'AUTOMATIC_WASH');
  r.sim.test.detectKnown();
  r.refresh();
  assert.ok(r.has('pkg'), 'vẫn ở màn hình chọn gói, không bị nhảy màn hình');
  assert.match(r.text(), /Xin kính chào quý khách NGUYEN V\. A\./);
  r.click('pkg', 'BASIC');
  r.click('toContact');
  assert.equal(r.sim.test.info().session, null, 'chưa xác nhận biển số thì chưa tạo lượt');
  r.confirm();
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().plateSource, 'anpr');
});

test('WEB-06: khách quay lại màn hình chờ thì không tự chuyển bước lại với cùng lần đọc', () => {
  const r = uiRig();
  r.sim.test.detectNew();
  r.confirm();
  r.click('ownerBack');
  r.refresh();
  assert.ok(r.has('start'), 'ở lại màn hình chờ');
  assert.match(r.text(), /30A-999\.99/, 'màn hình chờ vẫn chào kèm biển số');
  r.click('start');
  r.click('plateYes');
  assert.ok(r.has('ownerOk'), 'chạm để bắt đầu thì dùng lại biển số camera đã đọc');
});

test('WEB-06, OWNER-02: bắt buộc thì không có nút Bỏ qua, chưa điền thì không đi tiếp được', () => {
  const r = uiRig({ ownerInfo: 'required' });
  r.sim.test.detectNew();
  r.confirm();
  assert.ok(r.has('ownerOk'));
  assert.ok(!r.has('ownerSkip'));
  assert.ok(!r.enabled('ownerOk'));
  r.click('ownerBack');
  assert.ok(r.has('start'), 'chỉ quay lại được màn hình chờ');
});

test('WEB-06, OWNER-02: tắt thì không hỏi thông tin chủ xe', () => {
  const r = uiRig({ ownerInfo: 'off' });
  r.sim.test.detectNew();
  r.confirm();
  assert.ok(r.has('model'), 'sang thẳng chọn hình thức rửa');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().owner, null);
});

test('WEB-06, OWNER-05: bắt buộc, khách nhập tay biển số chưa đăng ký thì sang thẳng màn hình điền rồi tạo lại lượt', () => {
  const r = uiRig();
  r.click('start');
  r.click('plateManual');
  r.type('key', '60A55555');
  r.click('plateFixDone');
  choosePackageAndPay(r, 'AUTOMATIC_WASH', 'STANDARD');
  r.wait(1000);
  assert.ok(!r.has('cancel'), 'chưa có mã thanh toán');
  r.refresh();
  assert.ok(r.has('ownerOk'), 'tự sang màn hình thông tin chủ xe, khách không phải bấm gì');
  assert.match(r.text(), /Xe 60A-555\.55 chưa đăng ký với trạm/);
  assert.ok(!r.has('ownerSkip'), 'máy chủ bắt buộc nên không bỏ qua được');
  r.type('okey', 'VO THI HOA');
  r.click('ofield', 'phone');
  r.type('okey', '0933333333');
  r.click('ownerOk');
  assert.equal(r.sim.test.info().session, 'CREATING', 'tạo lại lượt ngay, không phải chọn lại gói');
  r.wait(1000);
  assert.equal(r.sim.test.info().session, 'AWAITING_PAYMENT');
  assert.equal(JSON.parse(r.sim.bridge.snapshot()).session.packageName, 'Tiêu chuẩn', 'giữ nguyên gói đã chọn');
  assert.equal(r.sim.test.ownerOf('60A55555'), 'VO THI HOA');
  assert.ok(r.calls.every((c) => c.length === 7), 'mọi lần gọi select đều đủ 7 tham số');
});

test('WEB-06, OWNER-05: máy chủ đòi thông tin chủ xe mà giao diện không còn gói đã chọn thì mời chọn lại', () => {
  const r = uiRig();
  // Lượt tạo thẳng qua cầu nối (như khi ứng dụng vừa khởi động lại): giao diện không biết khách đã chọn gì.
  assert.equal(r.sim.bridge.select('BASIC', '[]', 'vietqr', '60A55555', '', '', ''), '');
  r.wait(1000);
  assert.match(r.text(), /Cần thông tin chủ xe/);
  assert.match(r.text(), /chưa bị trừ tiền/);
  r.click('dismiss');
  r.refresh();
  assert.ok(r.has('start'), 'về màn hình chờ');
});

test('VEH-01, WEB-08: trạm rửa xe máy và ô tô, không có camera: hỏi loại xe, chỉ hiện gói và giá của loại xe đó', () => {
  const r = uiRig({ vehicleTypes: ['motorcycle', 'car'], ownerInfo: 'optional' });
  r.click('start');
  r.click('plateSkip');
  assert.match(r.text(), /Xe của quý khách là loại nào/);
  assert.ok(r.has('vtype', 'motorcycle') && r.has('vtype', 'car'));
  assert.match(r.text(), /Từ 15\.000 đ/, 'giá thấp nhất của xe máy');
  r.click('vtype', 'motorcycle');
  // Xe máy chỉ có tự rửa: không hỏi hình thức, vào thẳng gói tự rửa với giá xe máy.
  assert.ok(!r.has('model'));
  assert.ok(r.has('pkg', 'SELF_BASIC') && !r.has('pkg', 'STANDARD'));
  assert.match(r.text(), /15\.000 đ/);
  assert.doesNotMatch(r.text(), /30\.000 đ/, 'không hiện giá ô tô');
  r.click('toVtype');
  assert.match(r.text(), /Xe của quý khách là loại nào/, 'Quay lại về bước chọn loại xe');
  r.click('vtype', 'car');
  assert.ok(r.has('model'), 'ô tô có cả hai hình thức');
  r.click('model', 'AUTOMATIC_WASH');
  r.click('pkg', 'STANDARD');
  r.click('toContact');
  r.click('pay');
  const c = r.calls[r.calls.length - 1];
  assert.equal(c.length, 7);
  assert.equal(c[6], 'car');
  assert.equal(r.sim.test.info().vehicleType, 'car');
  assert.equal(JSON.parse(r.sim.bridge.snapshot()).session.amount, 70000);
});

test('VEH-02: camera đọc biển xe máy đã đăng ký thì không hỏi loại xe', () => {
  const r = uiRig({ vehicleTypes: ['motorcycle', 'car'] });
  r.sim.test.registerVehicle('59X212345', 'LE VAN CUONG', 'motorcycle');
  r.sim.test.detectPlate('59X212345');
  r.confirm();
  assert.doesNotMatch(r.text(), /loại nào/);
  assert.ok(r.has('pkg', 'SELF_BASIC') && !r.has('pkg', 'BASIC'), 'vào thẳng gói tự rửa của xe máy');
  assert.match(r.text(), /Xe máy/);
  r.click('pkg', 'SELF_BASIC');
  r.click('toContact');
  assert.equal(r.calls[0][6], 'motorcycle');
  assert.equal(JSON.parse(r.sim.bridge.snapshot()).session.amount, 15000);
});

test('VEH-01, OWNER-01: xe chưa đăng ký ở trạm nhiều loại xe: điền chủ xe, chọn loại xe, máy chủ ghi xe đúng loại', () => {
  const r = uiRig({ vehicleTypes: ['motorcycle', 'car'] });
  r.sim.test.detectNew();
  r.confirm();
  r.type('okey', 'TRAN THI BINH');
  r.click('ofield', 'phone');
  r.type('okey', '0912345678');
  r.click('ownerOk');
  assert.match(r.text(), /Xe của quý khách là loại nào/);
  r.click('vtype', 'motorcycle');
  r.click('pkg', 'SELF_PLUS');
  r.click('toContact');
  assert.equal(r.calls[0][6], 'motorcycle');
  r.wait(1000);
  assert.equal(r.sim.test.vehicleOf('30A99999'), 'motorcycle');
});

test('VEH-01: trạm chỉ rửa ô tô thì không hỏi loại xe', () => {
  const r = uiRig();
  r.click('start');
  r.click('plateManual');
  r.type('key', '30A12345');
  r.click('plateFixDone');
  assert.doesNotMatch(r.text(), /loại nào/);
  assert.ok(r.has('model'));
});

test('FLOW-01, FLOW-02: đủ 6 bước: nhận diện, xác nhận, chọn dịch vụ, thanh toán, rửa, xong; không bước nào tự nhảy qua bước xác nhận', () => {
  const r = uiRig();
  const step = () => { const m = /<div class="on"><b>(\d)<\/b> <span>([^<]+)/.exec(r.html()); return m ? m[1] + ' ' + m[2] : null; };
  assert.equal(step(), null, 'màn hình chờ: chưa bắt đầu bước nào');
  r.click('start'); assert.equal(step(), '1 Nhận diện xe');
  r.sim.test.detectKnown(); r.refresh();
  assert.equal(step(), '2 Xác nhận');
  assert.match(r.text(), /Mời quý khách xác nhận biển số xe/);
  assert.match(r.html(), /class="pt"[^>]*>51K-123\.45</, 'biển số hiện trên hình xe');
  r.wait(20000);
  assert.equal(step(), '2 Xác nhận', 'camera đọc chắc chắn vẫn chờ khách bấm');
  assert.ok(!r.has('pkg'));
  r.click('plateYes'); assert.equal(step(), '3 Chọn dịch vụ');
  choosePackageAndPay(r); r.wait(1000); assert.equal(step(), '4 Thanh toán');
  r.sim.test.pay(); r.wait(2000); assert.equal(step(), '5 Rửa xe');
  for (let i = 0; i < 900 && r.sim.test.info().session !== 'COMPLETED'; i++) r.wait(1000);
  assert.equal(step(), '6 Xong, xe ra');
  assert.match(r.text(), /Rửa xong, mời lái xe ra/);
});

test('FLOW-02: xác nhận nhầm xe thì chạm được biển số xe khác camera vừa đọc', () => {
  const r = uiRig();
  r.sim.test.detectKnown(); r.refresh();
  r.sim.test.detectNew(); r.refresh();
  assert.match(r.text(), /xác nhận biển số xe51K-123\.45/, 'không tự đổi biển số ngay lúc khách sắp bấm');
  assert.match(r.text(), /Xe khác đang chờ:30A-999\.99/);
  r.click('start');
  assert.match(r.text(), /xác nhận biển số xe30A-999\.99/);
});

test('FLOW-03: bảng dịch vụ: hai hình thức và các gói ở cùng một màn hình, chạm thẻ thì đổi gói', () => {
  const r = uiRig();
  r.sim.test.detectKnown(); r.confirm();
  assert.ok(r.has('model', 'SELF_WASH') && r.has('model', 'AUTOMATIC_WASH'));
  assert.ok(r.has('pkg', 'SELF_BASIC'), 'mở sẵn hình thức đầu tiên');
  assert.ok(!r.enabled('toContact'), 'chưa chọn gói thì chưa đi tiếp được');
  r.click('model', 'AUTOMATIC_WASH');
  assert.ok(r.has('pkg', 'BASIC') && !r.has('pkg', 'SELF_BASIC'));
  r.click('pkg', 'STANDARD');
  assert.match(r.text(), /Tổng: 70\.000 đ/);
  r.click('model', 'SELF_WASH');
  assert.ok(!r.enabled('toContact'), 'đổi hình thức thì gói cũ không còn được chọn');
});
