'use strict';
// MÔ HÌNH 2: một màn hình dùng chung cho nhiều khoang. Chạy đúng station.js và app.js của ứng dụng trên trạm giả lập nhiều khoang.
// Mã yêu cầu lấy từ specs/02-yeu-cau.md: STA-01 đến STA-09, BTN-02, WEB-09, ADM-01 đến ADM-05.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createStation, createSim } = require('../sim.js');

const UI = path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'ui');
const Station = require(path.join(UI, 'station.js'));
const SRC = ['station.js', 'art.js', 'admin.js', 'app.js'].map((f) => fs.readFileSync(path.join(UI, f), 'utf8'));

function fakeEl() {
  const set = new Set(['hidden']);
  return {
    innerHTML: '', textContent: '', onclick: null, listeners: {}, style: { setProperty() {} },
    classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) },
    addEventListener(ev, fn) { this.listeners[ev] = fn; }
  };
}

/** Trạm giả lập và giao diện thật, cùng một đồng hồ giả. */
function rig(opts) {
  const clock = { t: Date.UTC(2026, 0, 1, 1) };
  const now = () => clock.t;
  const st = opts && opts.single ? null : createStation(Object.assign({ now, count: 4 }, opts));
  const one = st ? null : createSim({ now, singleNo: opts.single });
  const els = {};
  const document = { getElementById: (id) => els[id] || (els[id] = fakeEl()), documentElement: fakeEl(), addEventListener() {} };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const ctx = { document, console, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1280, innerHeight: 800, Kiosk: (st || one).bridge, Date: FakeDate };
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  SRC.forEach((s) => vm.runInContext(s, ctx));
  const main = document.getElementById('main'), tag = document.getElementById('bay'), ov = document.getElementById('overlay');
  const strip = (h) => h.replace(/<br>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const find = (el, act, id) => {
    const re = /<\w+([^>]*\sdata-act="([^"]+)"[^>]*)>/g; let m;
    while ((m = re.exec(el.innerHTML))) {
      const d = /\sdata-id="([^"]*)"/.exec(m[1]);
      if (m[2] === act && (id === undefined || (d && d[1] === String(id)))) return { id: d ? d[1] : null, disabled: /\sdisabled/.test(m[1]) };
    }
    return null;
  };
  const r = {
    st, one, clock, text: () => strip(main.innerHTML), tag: () => strip(tag.innerHTML), overlay: () => strip(ov.innerHTML),
    toast: () => document.getElementById('toast').textContent,
    has: (a, id) => !!find(main, a, id) || !!find(tag, a, id),
    click(a, id) {
      const el = find(main, a, id) ? main : tag, b = find(el, a, id);
      assert.ok(b, 'không thấy nút ' + a + ' ' + (id || '') + ' trên màn hình: ' + r.text().slice(0, 300));
      assert.ok(!b.disabled, 'nút ' + a + ' đang khóa');
      el.listeners.click({ target: { closest: () => ({ getAttribute: (n) => (n === 'data-act' ? a : n === 'data-id' ? b.id : null) }) } });
    },
    ov(attrs) { ov.onclick({ target: { getAttribute: (n) => (attrs[n] === undefined ? null : attrs[n]) } }); },
    keys(s) { for (const k of s) r.ov({ 'data-k': k }); },
    wait(ms) { for (let left = ms; left > 0; left -= 500) { clock.t += Math.min(500, left); ctx.KioskUI.refresh(); } },
    menu: () => ctx.KioskUI.openStaff(),
    state: (no) => st.bays[no - 1].test.info().session,
    /** Khách quen từ lúc camera đọc biển tới lúc trả tiền ở khoang được gợi ý (hoặc khoang tự chọn). */
    buy(model, pkg, bay, plate) {
      // Xe vào làn của khoang nào thì mua ở khoang đó, không phải chọn khoang và không phải chọn hình thức rửa.
      const no = bay || (model === 'AUTOMATIC_WASH' ? st.count : 1);
      st.bays[no - 1].test.detectPlate(plate || 'known'); r.wait(500); r.click('plateYes');
      r.click('pkg', pkg); r.click('toContact'); r.wait(1000);
    }
  };
  ctx.KioskUI.refresh();
  return r;
}

test('STA-01, WEB-09: màn hình chờ hiện sơ đồ mọi khoang và mời khách bắt đầu', () => {
  const r = rig();
  assert.match(r.text(), /Mời quý khách rửa xe/);
  assert.match(r.text(), /4 khoang đang trống/);
  assert.equal((r.text().match(/Trống/g) || []).length, 4);
  assert.equal(r.tag(), '', 'chưa phục vụ khoang nào thì không hiện số khoang');
});

test('STA-02: gói của các khoang gộp lại, mỗi gói nhớ khoang nào làm được', () => {
  const r = rig();
  const v = Station.view(JSON.parse(r.st.bridge.snapshot()), 0);
  const bays = Object.fromEntries(v.packages.map((p) => [p.id, p.bays.join(',')]));
  assert.deepEqual(bays, { SELF_BASIC: '1,2,3', SELF_PLUS: '1,2,3', BASIC: '4', STANDARD: '4', PREMIUM: '4' });
  // Khoang 2 để giá khác thì không được mời vào với giá của khoang 1.
  const raw = JSON.parse(r.st.bridge.snapshot());
  raw.bays[1].packages[0].price += 5000;
  assert.deepEqual(Station.view(raw, 0).packages[0].bays, [1, 3]);
});

test('STA-03: gợi ý khoang trống, khách đổi được khoang, lượt tạo ở đúng khoang đã chọn', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  r.click('changeBay'); r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact');
  assert.match(r.text(), /Mời quý khách vào khoang 1/);
  assert.ok(!r.has('bay', 4), 'khoang rửa tự động không chọn được cho gói tự rửa');
  assert.equal(r.state(1), null, 'chưa chọn khoang thì chưa tạo lượt');
  r.click('bay', 3);
  assert.match(r.text(), /Mời quý khách vào khoang 3/);
  r.click('bayOk'); r.wait(1000);
  assert.equal(r.state(3), 'AWAITING_PAYMENT');
  assert.equal(r.state(1), null);
  assert.match(r.tag(), /KHOANG 3/);
});

test('STA-03: không còn khoang trống cho gói này thì không cho trả tiền, báo khoang nào trống sớm nhất', () => {
  const r = rig({ count: 2 });
  r.buy('AUTOMATIC_WASH', 'BASIC');
  r.click('demoPay'); r.wait(12000);
  assert.equal(r.state(2), 'WASHING');
  r.click('minimize');
  r.click('start');
  r.click('plateManual'); for (const c of '51A11111') r.click('key', c);
  r.click('plateFixDone');
  r.click('model', 'AUTOMATIC_WASH'); r.click('pkg', 'BASIC'); r.click('toContact');
  assert.match(r.text(), /Các khoang cho gói này đang có xe Khoang 2 trống sau khoảng \d+ phút/);
  assert.throws(() => r.click('bayOk'), /đang khóa/);
});

test('STA-03: khoang vừa có người khác vào thì giữ gói đã chọn và mời chọn khoang khác', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  r.click('changeBay'); r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact');
  r.st.bays[0].test.fault();              // khoang 1 hỏng ngay trước khi khách bấm, màn hình chưa kịp cập nhật
  r.click('bayOk');
  assert.match(r.toast(), /Khoang 1 vừa bận/);
  assert.match(r.text(), /Mời quý khách vào khoang 2/);
  r.click('bayOk'); r.wait(1000);
  assert.equal(r.state(2), 'AWAITING_PAYMENT');
});

test('STA-04: nhường màn hình lúc đang trả tiền: khách sau mua ở khoang khác, hai lượt không lẫn nhau', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 2);
  assert.match(r.tag(), /Nhường màn hình cho người sau/);
  r.click('minimize'); r.wait(1000);
  assert.match(r.text(), /Mời quý khách rửa xe/, 'không chào lại xe vừa mua');
  assert.doesNotMatch(r.text(), /Xin kính chào/);
  assert.equal(r.state(2), 'AWAITING_PAYMENT', 'lượt của khách trước vẫn còn');
  r.st.bays[1].test.pay(); r.wait(1500);  // tiền của khách trước về trong lúc màn hình đang ở sơ đồ
  assert.match(r.text(), /Mời xe 51K-123\.45 vào KHOANG 2/);
  r.buy('AUTOMATIC_WASH', 'BASIC');
  assert.equal(r.state(4), 'AWAITING_PAYMENT');
  assert.match(r.text(), /50\.000 đ/);
  r.click('demoPay'); r.wait(500);
  assert.equal(r.state(2), 'SELF_READY');
  const ids = r.st.bays.map((b) => JSON.parse(b.bridge.snapshot()).session).filter(Boolean).map((s) => s.visitCode);
  assert.equal(new Set(ids).size, 2, 'mỗi khách một mã lượt');
});

test('STA-05: mở lại lượt từ sơ đồ phải nhập 3 số cuối biển số hoặc mã lượt', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 2);
  r.click('minimize'); r.wait(500);
  r.click('tile', 2);
  r.keys('999');
  assert.match(r.overlay(), /Chưa đúng/);
  assert.equal(r.tag(), '', 'chưa mở được lượt của khách khác');
  r.keys('345');                          // 51K-123.45
  assert.match(r.tag(), /KHOANG 2/);
  assert.ok(r.has('cancel'));
  const b = { plate: null, visitCode: 'WC1007' };
  assert.ok(Station.codeOk(b, '007'));
  assert.ok(!Station.codeOk(b, '07'));
  assert.ok(!Station.codeOk({ plate: null, visitCode: null }, '000'));
});

test('STA-05: nhập sai 5 lần thì khóa 1 phút, kể cả nhập đúng', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 2);
  r.click('minimize'); r.wait(500);
  r.click('tile', 2);
  for (let i = 0; i < 5; i++) r.keys('999');
  r.keys('345');
  assert.equal(r.tag(), '');
  assert.match(r.overlay(), /chờ 1 phút/);
  r.clock.t += 61000; r.keys('345');
  assert.match(r.tag(), /KHOANG 2/);
});

test('STA-06: khách đã vào khoang thì màn hình tự về sơ đồ cho người sau; đang trả tiền thì không tự bỏ đi', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 1);
  r.wait(60000);
  assert.ok(r.has('cancel'), 'vẫn ở màn hình trả tiền');
  r.click('demoPay'); r.wait(2000);
  r.click('selfStart'); r.wait(5000);
  assert.match(r.tag(), /KHOANG 1/);
  r.wait(20000);
  assert.equal(r.tag(), '', 'đã về sơ đồ');
  assert.equal(r.state(1), 'WASHING', 'lượt vẫn chạy');
  assert.match(r.text(), /1 Đang rửa \d+:\d\d/);
});

test('STA-01, STA-02: một khoang hỏng không làm trạm ngừng bán; gói chỉ khoang đó làm được thì ẩn đi', () => {
  const r = rig({ count: 2 });
  r.st.bays[0].test.fault(); r.wait(500);
  assert.match(r.text(), /1 Đang sự cố/);
  assert.ok(r.has('start'), 'khoang 2 vẫn bán');
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  assert.ok(r.has('pkg', 'BASIC'), 'chỉ còn rửa tự động nên vào thẳng danh sách gói');
  assert.ok(!r.has('pkg', 'SELF_BASIC'));
});

test('STA-01: mọi khoang đều đang có xe thì báo khi nào trống, xe sau không bị tự chuyển sang chọn gói', () => {
  const r = rig({ count: 2 });
  for (const [i, id] of [[0, 'SELF_BASIC'], [1, 'BASIC']]) {
    const b = r.st.bays[i];
    assert.equal(b.bridge.select(id, '[]', 'vietqr', '', '', '', ''), '');
    r.wait(1000); b.bridge.demoPay(''); r.wait(2000); b.bridge.selfStart();
  }
  r.wait(9000);
  assert.match(r.text(), /Các khoang đang có xe Khoang \d trống sau khoảng \d+ phút/);
  assert.ok(!r.has('start'));
});

test('STA-07: nhân viên nhập PIN thấy mọi khoang, tạm ngưng một khoang hoặc cả trạm', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 1);     // đang có khách trả tiền ở khoang 1
  r.menu(); r.keys(['0', '0', '0', '0', 'OK']);
  assert.match(r.overlay(), /Sai mã PIN/);
  r.keys(['1', '2', '3', '4', 'OK']);
  assert.match(r.overlay(), /Khoang 1 .*Đang trả tiền.*Khoang 4/);
  r.ov({ 'data-s': 'bay', 'data-a': '3' });
  assert.match(r.overlay(), /Mọi khoang Khoang 3/);
  r.ov({ 'data-s': 'pause' });
  assert.equal(r.st.current(), 1, 'việc của nhân viên ở khoang 3 không làm khách ở khoang 1 bị đổi khoang');
  assert.deepEqual(r.st.bays.map((b) => b.test.info().paused), [false, false, true, false]);
  r.ov({ 'data-s': 'back' }); r.ov({ 'data-s': 'pause_all' });
  assert.deepEqual(r.st.bays.map((b) => b.test.info().paused), [true, true, true, true]);
  assert.equal(r.state(1), 'AWAITING_PAYMENT', 'khách đang trả tiền vẫn được phục vụ xong');
});

test('STA-08: màn hình dùng chung không nhận tiền giấy bằng máy, vẫn trả được cho nhân viên', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 1);
  r.click('method', 'cash'); r.wait(500);
  assert.match(r.text(), /cho nhân viên trạm và đọc mã lượt/);
  assert.ok(!r.has('demoCash'));
});

test('STA-04, OWNER-05: máy chủ đòi thông tin chủ xe thì điền xong vẫn vào đúng khoang đã chọn', () => {
  const r = rig();
  r.click('start'); r.click('plateManual'); for (const c of '51A22222') r.click('key', c);
  r.click('plateFixDone'); r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact');
  r.click('bay', 3); r.click('bayOk'); r.wait(2000);
  assert.ok(r.has('ownerOk'), r.text().slice(0, 200));
  for (const c of 'LE AN') r.click('okey', c === ' ' ? 'SP' : c);
  r.click('ofield', 'phone'); for (const c of '0912345678') r.click('okey', c);
  r.click('ownerOk'); r.wait(1500);
  assert.equal(r.state(3), 'AWAITING_PAYMENT');
});

test('BTN-02: khoang có nút bấm riêng thì màn hình chỉ khách bấm nút tại khoang, nút chạy đúng luật của màn hình', () => {
  const r = rig({ bayButtons: true });
  r.buy('SELF_WASH', 'SELF_BASIC', 1);
  assert.notEqual(r.st.bays[0].test.pressStart(), '', 'chưa trả tiền thì nút không chạy');
  r.click('demoPay'); r.wait(2000);
  assert.match(r.text(), /bấm nút BẮT ĐẦU tại khoang/);
  assert.ok(!r.has('selfStart'));
  assert.equal(r.st.bays[0].test.pressStart(), '');
  assert.equal(r.state(1), 'WASHING');
  assert.notEqual(r.st.bays[0].test.pressStart(), '', 'chưa đủ thời gian tối thiểu thì chưa sang bước');
  assert.equal(r.st.bays[0].test.pressPause(), '');
  assert.equal(r.st.bays[0].test.info().function, null, 'tạm dừng thì tắt nước');
});

test('STA-09: Mô hình 1 ghi số khoang trên màn hình, không có sơ đồ và không có bước chọn khoang', () => {
  const r = rig({ single: '3' });
  assert.match(r.tag(), /KHOANG 3/);
  assert.ok(!r.has('minimize'));
  r.one.test.detectKnown(); r.wait(500); r.click('plateYes');
  r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact'); r.wait(1000);
  assert.equal(r.one.test.info().session, 'AWAITING_PAYMENT');
});

test('ANPR-12: camera khoang 1 đọc biển, khách mua khoang 3, xe sau đã vào: lượt vẫn mang lần đọc của khách trước', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  const id = JSON.parse(r.st.bays[0].bridge.snapshot()).detected.id;
  r.click('changeBay'); r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact');
  r.st.bays[2].test.detectNew(); r.wait(500);          // xe sau dừng trước camera khoang 3
  r.click('bay', 3); r.click('bayOk'); r.wait(1000);
  const i = r.st.bays[2].test.info();
  assert.equal(i.plateNumber, '51K12345');
  assert.equal(i.plateSource, 'anpr');
  assert.equal(i.camId, id);
});

test('ANPR-13: xe vào làn 2 thì màn hình tự chạy tới chọn gói của khoang 2, trả tiền không hỏi chọn khoang', () => {
  const r = rig();
  r.st.bays[1].test.detectKnown(); r.wait(500); r.click('plateYes');
  assert.match(r.text(), /Xin kính chào quý khách .*51K-123\.45 Khoang 2/);
  assert.ok(r.has('pkg', 'SELF_BASIC') && !r.has('pkg', 'BASIC'), 'chỉ có gói của khoang 2');
  r.click('pkg', 'SELF_BASIC'); r.click('toContact'); r.wait(1000);
  assert.equal(r.state(2), 'AWAITING_PAYMENT');
  assert.equal(r.st.bays[1].test.info().plateSource, 'anpr');
  r.click('demoPay'); r.wait(3000);
  assert.equal(r.state(2), 'SELF_READY');
});

test('ANPR-13: xe rửa tự động vào làn, trả tiền xong máy tự chạy', () => {
  const r = rig();
  r.st.bays[3].test.detectKnown(); r.wait(500); r.click('plateYes');
  r.click('pkg', 'BASIC'); r.click('toContact'); r.wait(1000);
  r.click('demoPay'); r.wait(12000);
  assert.equal(r.state(4), 'WASHING');
});

test('ANPR-13, ANPR-14: xe thứ hai vào làn khi màn hình đang bận: tự được mời khi tới lượt, kể cả sau 5 phút', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  r.st.bays[2].test.detectNew(); r.wait(1000);
  assert.match(r.text(), /51K-123\.45/, 'không chen ngang khách đang chọn gói');
  r.click('pkg', 'SELF_BASIC'); r.click('toContact'); r.wait(200000);
  assert.equal(r.state(1), 'AWAITING_PAYMENT');
  r.click('demoPay'); r.wait(30000);
  assert.ok(r.has('plateYes'), 'mời xác nhận biển số'); assert.match(r.text(), /30A-999\.99 .*Xe chưa có trong app/);
});

test('ANPR-13: khách trước bỏ đi thì tới lượt xe ở làn khác; chạm ô khoang nào lấy đúng xe của khoang đó', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.wait(500); r.click('plateYes');
  r.st.bays[2].test.detectNew();
  r.click('home'); r.wait(500);
  assert.match(r.text(), /30A-999\.99/);
  r.click('home'); r.wait(500);
  assert.match(r.text(), /Xe đang chờ/);
  r.click('start', 1);
  assert.match(r.text(), /51K-123\.45 Khoang 1/);
  r.click('home');
  r.click('start', 2);
  assert.match(r.text(), /Đang nhận diện biển số/, 'làn 2 không có xe thì không lấy biển số của làn khác');
});

test('ANPR-13: khoang có giá riêng thì xe ở làn đó thấy đúng giá của khoang mình', () => {
  const r = rig(), snapshot = r.st.bridge.snapshot;
  r.st.bridge.snapshot = () => { const x = JSON.parse(snapshot()); x.bays[1].packages[0].price = 77000; return JSON.stringify(x); };
  r.st.bays[1].test.detectKnown(); r.wait(500); r.click('plateYes');
  assert.match(r.text(), /77\.000 đ/);
});

test('ANPR-14: Mô hình 1, xe vào làn lúc khách trước đang rửa: khoang trống là tự mời, xe vừa rửa không bị mời lại', () => {
  const r = rig({ single: '3' });
  r.one.test.detectKnown(); r.wait(500); r.click('plateYes');
  r.click('model', 'SELF_WASH'); r.click('pkg', 'SELF_BASIC'); r.click('toContact'); r.wait(1000);
  r.click('demoPay'); r.wait(3000); r.click('selfStart'); r.wait(1000);
  assert.notEqual(r.one.test.detectKnown(), '');
  assert.equal(r.one.test.detectNew(), '');
  r.wait(240000);
  if (r.one.test.info().session === 'WASHING') r.one.test.staffEndSession();
  r.wait(60000);
  assert.ok(r.has('plateYes'), 'mời xác nhận biển số'); assert.match(r.text(), /30A-999\.99 .*Xe chưa có trong app/);
});

test('CAM-05: nhiều camera cùng thấy xe thì mời xe tới trước, đủ mọi xe đang chờ', () => {
  const r = rig();
  r.st.bays[0].test.detectKnown(); r.clock.t += 2000; r.st.bays[1].test.detectNew();
  const raw = JSON.parse(r.st.bridge.snapshot()), d = Station.view(raw, 0).detected;
  assert.equal(d.plateNumber, '51K12345'); assert.equal(d.bay, 1);
  assert.deepEqual(Station.view(raw, 0).waiting.map((x) => x.bay), [1, 2]);
});

test('LNK-02: menu nhân viên mở được bảng liên kết, chỗ sai hiện màu đỏ', () => {
  const r = rig();
  r.menu(); r.keys('1234'); r.ov({ 'data-k': 'OK' });
  r.ov({ 'data-s': 'links' });
  assert.match(r.overlay(), /Liên kết thiết bị theo khoang/);
  assert.match(r.overlay(), /Khoang 4 .*Máy chủ .*Tủ điều khiển .*Camera/);
  r.st.bridge.links = () => JSON.stringify({ problems: ['Trùng <b>'], bays: [{ no: 1, name: 'Khoang 1', ok: false, items: [{ part: 'Camera', level: 'bad', text: 'không liên lạc được' }] }] });
  r.ov({ 'data-s': 'again' });
  assert.match(r.overlay(), /✕ Trùng &lt;b&gt;/);
  assert.match(r.overlay(), /✕ Camera +không liên lạc được/);
  r.ov({ 'data-s': 'go', 'data-a': 'home' });
  assert.match(r.overlay(), /Thiết bị nối chưa đúng Trùng &lt;b&gt;/, 'chỗ nối sai cũng thành việc cần làm ở trang Tổng quan');
});

test('ADM-01: bảng quản trị có đủ các trang, dùng được ở cả hai mô hình', () => {
  for (const opts of [undefined, { single: '3' }]) {
    const r = rig(opts);
    r.menu(); r.keys(['1', '2', '3', '4', 'OK']);
    assert.match(r.overlay(), opts ? /Mô hình 1/ : /Mô hình 2 Một màn hình, 4 khoang/);
    for (const [tab, seen] of [['home', /Khách đã trả hôm nay/], ['bays', opts ? /Khoang 3 .*Chạy thử máy/ : /Khoang 1 .*Khoang 4/], ['wash', /Lượt rửa/], ['links', /Địa chỉ điền vào camera/], ['log', /Nhật ký/]]) {
      r.ov({ 'data-s': 'go', 'data-a': tab }); assert.match(r.overlay(), seen);
    }
  }
});

test('ADM-02: Tổng quan nêu việc cần làm theo trạng thái thật, làm xong thì việc tự mất', () => {
  const r = rig();
  r.menu(); r.keys(['1', '2', '3', '4', 'OK']);
  assert.match(r.overlay(), /Trạm đang chạy tốt/);
  r.st.bays[1].test.fault(); r.st.bays[2].test.setPaused(true); r.wait(2500);
  assert.match(r.overlay(), /1 việc cần xử lý ngay .*Khoang 2 máy đang báo lỗi .*Khoang 3 đang tạm ngưng bán/);
  r.ov({ 'data-s': 'resume', 'data-b': '3' });
  assert.equal(r.st.bays[2].test.info().paused, false);
  assert.doesNotMatch(r.overlay(), /Khoang 3 đang tạm ngưng/);
  r.st.bays[1].test.reset(); r.wait(2500);
  assert.match(r.overlay(), /Trạm đang chạy tốt/);
});

test('ADM-02: khách đã trả mà máy dừng thì hiện ở Tổng quan và ở trang Lượt rửa, tiền tính đúng một lần', () => {
  const r = rig();
  r.buy('SELF_WASH', 'SELF_BASIC', 1); r.click('demoPay'); r.wait(3000);
  r.st.bays[0].test.fault(); r.wait(1000);
  r.menu(); r.keys(['1', '2', '3', '4', 'OK']);
  assert.match(r.overlay(), /Khách đã trả 30\.000 đ nhưng chưa rửa xong/);
  assert.match(r.overlay(), /Khách đã trả hôm nay 30\.000 đ 1 lượt/);
  r.ov({ 'data-s': 'go', 'data-a': 'wash:owed' });
  assert.match(r.overlay(), /1 lượt .*Máy dừng giữa chừng/);
});

test('ADM-04: chạy thử máy phải hỏi lại, bấm Không thì máy đứng yên', () => {
  const r = rig();
  r.menu(); r.keys(['1', '2', '3', '4', 'OK']);
  r.ov({ 'data-s': 'bay', 'data-a': '4' }); r.ov({ 'data-s': 'test', 'data-a': '1', 'data-b': '4' });
  assert.match(r.overlay(), /Máy sẽ chạy thật/);
  r.ov({ 'data-s': 'no' }); assert.equal(r.st.bays[3].test.info().machine, 'ready');
  r.ov({ 'data-s': 'test', 'data-a': '1', 'data-b': '4' }); r.ov({ 'data-s': 'yes' });
  assert.equal(r.st.bays[3].test.info().machine, 'washing');
  assert.equal(r.st.bays[0].test.info().machine, 'ready');
});

test('ADM-05: bỏ quên bảng quản trị 5 phút thì tự đóng, mở lại phải nhập PIN', () => {
  const r = rig();
  r.menu(); r.keys(['1', '2', '3', '4', 'OK']);
  r.wait(200000); assert.match(r.overlay(), /Quản trị trạm/);
  r.ov({ 'data-s': 'go', 'data-a': 'log' }); r.wait(200000); assert.match(r.overlay(), /Nhật ký/);
  r.wait(110000); assert.equal(r.overlay().trim(), '');
  r.menu(); assert.match(r.overlay(), /Nhập mã PIN/);
});
