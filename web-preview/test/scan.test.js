'use strict';
// Trang quét biển số: luật đọc biển Việt Nam và việc đưa xe vào đúng làn. Mã yêu cầu: SCAN-01 đến SCAN-07.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ocr = require('../scan/ocr.js');
const Auto = require('../scan/auto.js');
const { createStation, createSim } = require('../sim.js');

const line = (text, cx, cy, w, h, conf = 0.99) => ({ text, cx, cy, w, h, conf });

test('SCAN-01 biển một dòng, biển xe máy hai dòng, và bỏ qua chữ khác', () => {
  const car = Ocr.findPlates([line('30A-612.35', 500, 400, 200, 40), line('HONDA', 500, 250, 120, 30), line('0909123456', 300, 50, 200, 30)]);
  assert.deepEqual(car.map((p) => [p.plate, p.confidence]), [['30A61235', 99]]);
  const bike = Ocr.findPlates([line('59-X1', 500, 300, 110, 50), line('123.45', 500, 355, 140, 50, 0.95)]);
  assert.deepEqual(bike.map((p) => [p.plate, p.confidence]), [['59X112345', 95]]);
  assert.equal(Ocr.findPlates([line('59-X1', 100, 300, 110, 50), line('123.45', 600, 355, 140, 50)]).length, 0, 'hai dòng cách xa nhau không phải một biển');
  assert.equal(Ocr.findPlates([line('RUA XE 24H', 300, 50, 200, 30)]).length, 0);
});

test('SCAN-02 đọc chưa chắc thì không bao giờ được coi là chắc chắn', () => {
  for (const [text, plate] of [['3OA-612.35', '30A61235'], ['43LD-551.2', '43LD5512'], ['30A-612.35I', '30A61235']]) {
    const [p] = Ocr.findPlates([line(text, 500, 400, 200, 40)]);
    assert.equal(p.plate, plate);
    assert.ok(p.confidence <= 70 && p.confidence < Ocr.SURE, text);
  }
  assert.equal(Ocr.findPlates([line('30A-612.35', 500, 400, 200, 40, 0.61)])[0].confidence, 61);
});

test('SCAN-03 nhiều xe trong hình thì xe gần nhất đứng đầu', () => {
  const p = Ocr.findPlates([line('30V-449.80', 850, 200, 60, 14), line('30A-613.29', 420, 300, 180, 40)]);
  assert.deepEqual(p.map((x) => x.plate), ['30A61329', '30V44980']);
});

test('SCAN-04 biển quét được vào đúng làn của Mô hình 2, và vào khoang của Mô hình 1', () => {
  const st = createStation({ now: () => Date.UTC(2026, 0, 1, 1) });
  assert.equal(st.scan(2, '59X112345', 97), '');
  const bays = JSON.parse(st.bridge.snapshot()).bays;
  assert.equal(bays[1].detected.plateNumber, '59X112345');
  assert.equal(bays[1].detected.needsConfirmation, false);
  assert.deepEqual(bays.map((b) => !!b.detected), [false, true, false, false]);
  assert.notEqual(st.scan(9, '59X112345', 97), '');
  const one = createSim({ now: () => Date.UTC(2026, 0, 1, 1) });
  assert.equal(one.test.detectPlate('30A61235', 72), '');
  const d = one.snapshot().detected;
  assert.deepEqual([d.plateNumber, d.confidence, d.needsConfirmation], ['30A61235', 72, true]);
});

test('SCAN-05 camera trực tiếp chỉ báo một lần cho mỗi lần xe vào', () => {
  const g = Ocr.createGate(5000), A = '51K12345';
  const see = (list) => list.map(([p, t]) => g.see(p, t));
  assert.deepEqual(see([[A, 0], [A, 500], [A, 1000], ['51K12845', 1500], ['51K12845', 2000], [A, 2500]]), [false, true, false, false, false, false]);
  assert.deepEqual(see([[null, 3000], [A, 4000], [A, 4500]]), [false, false, false], 'mất biển dưới 5 giây vẫn là xe cũ');
  assert.deepEqual(see([[null, 6000], [null, 9600], [A, 10000], [A, 10500]]), [false, false, false, true]);
  assert.deepEqual(see([['30A99999', 11000], ['30A99999', 11500]]), [false, true], 'xe khác vào ngay thì nhận ngay');
});

test('SCAN-06 trạng thái lượt đổi đúng ra bước để báo cho trang quét biển số', () => {
  assert.deepEqual(['CREATING', 'AWAITING_PAYMENT', 'PAID', 'SELF_READY', 'POSITIONING', 'WASHING', 'COMPLETED'].map(Auto.stepOf), [3, 3, 3, 4, 4, 4, 5]);
  assert.deepEqual(['FAULTED', 'EXPIRED', 'CANCELLED', 'ABANDONED'].map(Auto.stepOf), [-1, -1, -1, -1]);
});

test('SCAN-07 tự bấm thay khách: xác nhận biển số trước, rồi dịch vụ, rồi tiền, không bấm nút hủy hay dừng', () => {
  // Mỗi màn hình là danh sách nút đang có; has() so chuỗi y như khi chạy thật.
  const c = {}, b = (a, id) => `#main [data-act="${a}"]` + (id ? `[data-id="${id}"]` : '');
  const tap = (...on) => Auto.nextTap((q) => on.includes(q), c);
  assert.equal(tap(b('plateYes'), b('plateNo'), b('home')), b('plateYes'));
  const services = [b('home'), b('model', 'AUTOMATIC_WASH'), b('pkg'), b('pkg', 'STANDARD')];
  assert.equal(tap(...services), b('model', 'AUTOMATIC_WASH'));
  assert.equal(tap(...services), b('pkg', 'STANDARD'));
  assert.equal(tap(...services, b('toContact')), b('toContact'));
  assert.equal(tap(b('bayOk'), b('toPackages')), b('bayOk'));
  assert.equal(tap(b('demoPay'), b('cancel'), b('method', 'cash')), b('demoPay'));
  assert.equal(tap(b('selfStart')), b('selfStart'));
  assert.equal(tap(b('softStop')), null);
  assert.equal(tap(b('stagePause'), b('stageDone')), null, 'công đoạn máy tự chạy thì không bấm bỏ qua');
  // Xe chưa đăng ký: gõ đủ họ tên và số điện thoại mẫu rồi mới đăng ký, dù nút đăng ký lúc đầu còn khóa.
  assert.equal(tap(b('plateYes')), b('plateYes'));
  let typed = '', t;
  for (let i = 0; i < 60; i++) {
    t = Auto.nextTap((q) => q === b('okey') || q === b('ownerOk') && i > 20, c);
    if (t === b('ownerOk')) break;
    const id = /okey"\]\[data-id="(\w+)/.exec(t);
    if (id) typed += id[1] === 'SP' ? ' ' : id[1];
  }
  assert.equal(typed, Auto.NAME + Auto.PHONE);
  assert.equal(t, b('ownerOk'));
  // Màn hình dùng chung: có xe chờ thì nhường màn hình, trừ lúc khách đang trả tiền.
  c.carWaiting = true;
  assert.equal(tap('[data-act="minimize"]'), '[data-act="minimize"]');
  assert.equal(tap('[data-act="minimize"]', b('demoPay')), b('demoPay'));
});
