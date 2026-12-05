'use strict';
// Chạy đúng file giao diện của ứng dụng (app.js) trên bộ giả lập, với một DOM giả tối giản, rồi bấm như khách.
// Kiểm cách các màn hình nối với nhau khi camera đọc biển số. Mã yêu cầu lấy từ specs/02-yeu-cau.md:
// WEB-06, ANPR-06, ANPR-07, OWNER-01, OWNER-02, OWNER-05, VEH-01, VEH-02, WEB-08.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSim } = require('../sim.js');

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
  vm.runInNewContext(APP_JS, ctx);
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
  return { sim, clock, refresh, html, text, buttons, has, enabled, click, type, wait, toast, calls };
}

/** Từ màn hình chọn hình thức (hoặc chọn gói) bấm tới lúc tạo lượt. */
function choosePackageAndPay(r, model, pkgId) {
  if (r.has('model')) r.click('model', model || 'AUTOMATIC_WASH');
  r.click('pkg', pkgId || 'BASIC');
  r.click('toContact');
}

test('WEB-06, ANPR-06: khách quen, camera đọc biển số thì tự chuyển bước, không hỏi nhập biển số', () => {
  const r = uiRig();
  assert.ok(r.has('start'), 'đang ở màn hình chờ');
  assert.equal(r.sim.test.detectKnown(), '');
  r.refresh();
  assert.ok(!r.has('start'), 'đã rời màn hình chờ mà khách không phải chạm');
  assert.ok(r.has('model'), 'sang chọn hình thức rửa');
  assert.match(r.text(), /51K-123\.45/);
  assert.match(r.text(), /Xin chào NGUYEN V\. A\./);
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

test('WEB-06, OWNER-01: xe chưa đăng ký, khách điền thông tin chủ xe rồi chọn gói, trả tiền', () => {
  const r = uiRig();
  r.sim.test.detectNew();
  r.refresh();
  assert.ok(r.has('ownerOk'), 'màn hình thông tin chủ xe');
  assert.match(r.text(), /Xe 30A-999\.99 chưa đăng ký với trạm/);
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
  assert.ok(r.has('model'), 'sang chọn hình thức rửa');
  assert.match(r.text(), /30A-999\.99/);
  choosePackageAndPay(r, 'SELF_WASH', 'SELF_BASIC');
  const info = r.sim.test.info();
  assert.equal(info.session, 'CREATING');
  assert.equal(info.plateSource, 'anpr');
  assert.equal(info.owner, 'TRAN THI BINH');
  assert.deepEqual(r.calls[0].slice(3), ['30A99999', '0912345678', 'TRAN THI BINH', 'car']);
  r.wait(1000);
  assert.equal(r.sim.test.ownerOf('30A99999'), 'TRAN THI BINH', 'máy chủ đã đăng ký xe');
});

test('WEB-06, OWNER-01: trạm cho bỏ qua thì khách bấm Bỏ qua vẫn mua được, không gửi thông tin chủ xe', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectNew();
  r.refresh();
  r.click('ownerSkip');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().owner, null);
  assert.equal(r.calls[0][5], '');
});

test('WEB-06, ANPR-07: camera đọc chưa chắc chắn, khách xác nhận bằng một chạm', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectUnsure();
  r.refresh();
  assert.ok(r.has('plateYes') && r.has('plateNo'), 'hỏi xác nhận biển số');
  assert.match(r.text(), /51K-128\.45/);
  r.click('plateYes');
  assert.ok(r.has('ownerOk'), 'biển chưa đăng ký nên hỏi thông tin chủ xe');
  r.click('ownerSkip');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().plateSource, 'anpr');
});

test('WEB-06, ANPR-07: camera đọc sai, khách sửa biển số', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.sim.test.detectUnsure();
  r.refresh();
  r.click('plateNo');
  assert.match(r.text(), /Sửa biển số xe/);
  r.click('key', 'DEL');
  r.click('key', '6');
  r.click('plateFixDone');
  assert.ok(r.has('ownerOk'), 'biển đã sửa: chưa biết đăng ký chưa nên mời điền');
  assert.match(r.text(), /Thông tin chủ xe 51K-128\.46/);
  r.click('ownerSkip');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().plateSource, 'anpr_corrected');
  assert.equal(r.sim.test.info().plateNumber, '51K12846');
});

test('WEB-06: không có camera thì khách chạm để bắt đầu và nhập biển số như trước', () => {
  const r = uiRig({ ownerInfo: 'optional' });
  r.click('start');
  choosePackageAndPay(r);
  assert.ok(r.has('field', 'plate'), 'có bước nhập biển số và số điện thoại');
  r.type('key', '30A12345');
  r.click('pay');
  assert.equal(r.sim.test.info().plateSource, 'manual');
  assert.equal(r.sim.test.info().plateNumber, '30A12345');
});

test('WEB-06: camera đọc được biển số khi khách đang chọn gói thì gắn vào, bỏ bước nhập biển số', () => {
  const r = uiRig();
  r.click('start');
  r.click('model', 'AUTOMATIC_WASH');
  r.sim.test.detectKnown();
  r.refresh();
  assert.ok(r.has('pkg'), 'vẫn ở màn hình chọn gói, không bị nhảy màn hình');
  assert.match(r.text(), /Xin chào NGUYEN V\. A\./);
  r.click('pkg', 'BASIC');
  r.click('toContact');
  assert.equal(r.sim.test.info().session, 'CREATING');
  assert.equal(r.sim.test.info().plateSource, 'anpr');
});

test('WEB-06: khách quay lại màn hình chờ thì không tự chuyển bước lại với cùng lần đọc', () => {
  const r = uiRig();
  r.sim.test.detectNew();
  r.refresh();
  r.click('ownerBack');
  r.refresh();
  assert.ok(r.has('start'), 'ở lại màn hình chờ');
  assert.match(r.text(), /30A-999\.99/, 'màn hình chờ vẫn chào kèm biển số');
  r.click('start');
  assert.ok(r.has('ownerOk'), 'chạm để bắt đầu thì dùng lại biển số camera đã đọc');
});

test('WEB-06, OWNER-02: bắt buộc thì không có nút Bỏ qua, chưa điền thì không đi tiếp được', () => {
  const r = uiRig({ ownerInfo: 'required' });
  r.sim.test.detectNew();
  r.refresh();
  assert.ok(r.has('ownerOk'));
  assert.ok(!r.has('ownerSkip'));
  assert.ok(!r.enabled('ownerOk'));
  r.click('ownerBack');
  assert.ok(r.has('start'), 'chỉ quay lại được màn hình chờ');
});

test('WEB-06, OWNER-02: tắt thì không hỏi thông tin chủ xe', () => {
  const r = uiRig({ ownerInfo: 'off' });
  r.sim.test.detectNew();
  r.refresh();
  assert.ok(r.has('model'), 'sang thẳng chọn hình thức rửa');
  choosePackageAndPay(r);
  assert.equal(r.sim.test.info().owner, null);
});

test('WEB-06, OWNER-05: bắt buộc, khách nhập tay biển số chưa đăng ký thì sang thẳng màn hình điền rồi tạo lại lượt', () => {
  const r = uiRig();
  r.click('start');
  choosePackageAndPay(r, 'AUTOMATIC_WASH', 'STANDARD');
  r.type('key', '60A55555');
  r.click('field', 'phone');
  r.type('key', '0933333333');
  r.click('pay');
  r.wait(1000);
  assert.ok(!r.has('cancel'), 'chưa có mã thanh toán');
  r.refresh();
  assert.ok(r.has('ownerOk'), 'tự sang màn hình thông tin chủ xe, khách không phải bấm gì');
  assert.match(r.text(), /Xe 60A-555\.55 chưa đăng ký với trạm/);
  assert.match(r.text(), /0933333333/, 'số điện thoại đã nhập được giữ lại');
  assert.ok(!r.has('ownerSkip'), 'máy chủ bắt buộc nên không bỏ qua được');
  r.type('okey', 'VO THI HOA');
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
  const r = uiRig({ vehicleTypes: ['motorcycle', 'car'] });
  r.click('start');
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
  r.refresh();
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
  r.refresh();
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
  assert.doesNotMatch(r.text(), /loại nào/);
  assert.ok(r.has('model'));
});
