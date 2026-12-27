'use strict';
// Bản web của hai mô hình: giao diện của APK gắn thêm camera đọc biển số. Mã yêu cầu: WEB-01 đến WEB-04, WEB-10.
const test = require('node:test');
const assert = require('node:assert/strict');
const Web = require('../web/anpr.js');
const { page } = require('../web/build.js');
const { buildIndex } = require('../server.js');
const { createStation, createSim } = require('../sim.js');
const S = require('../../android/app/src/main/assets/ui/station.js');
const NOW = Date.UTC(2026, 0, 1, 1);

test('WEB-01 mỗi mô hình một trang riêng, đủ mọi file giao diện của APK, không có nút sang mô hình kia', () => {
  const scripts = (h) => [...h.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  for (const model of [1, 2]) {
    const html = page(model);
    assert.deepEqual(scripts(html), [...scripts(buildIndex()), 'ocr.js', 'anpr.js', 'app-khach.js']);
    assert.equal(/mohinh=2/.test(html), model === 2);
    assert.match(html, /\[data-t=model1\],\[data-t=model2\]\{display:none\}/);
  }
});

test('WEB-02 ô hình: lúc chờ xe là hình trực tiếp, lúc xác nhận là ảnh vừa chụp, các bước sau không đụng tới', () => {
  assert.equal(Web.mode(0, true, false), 'live');
  assert.equal(Web.mode(1, true, true), 'live');
  assert.equal(Web.mode(2, true, true), 'photo');
  assert.equal(Web.mode(2, true, false), '');
  assert.equal(Web.mode(0, false, false), '');
  for (const step of [3, 4, 5, 6]) assert.equal(Web.mode(step, true, true), '');
  // Phần cắt luôn nằm trong hình, đúng tỉ lệ ô, và chứa trọn biển số kể cả khi biển sát mép.
  for (const box of [[600, 500, 200, 50], [0, 0, 150, 40], [1130, 750, 150, 50], [200, 100, 900, 220]]) for (const aspect of [0.7, 1.3, 2.4]) {
    const [x, y, w, h] = Web.crop(1280, 800, box, aspect);
    assert.ok(Math.abs(w / h - aspect) < 1e-6);
    assert.ok(x >= 0 && y >= 0 && x + w <= 1280.001 && y + h <= 800.001);
    assert.ok(y <= box[1] && y + h >= box[1] + box[3]);
    if (w >= box[2]) assert.ok(x <= box[0] + 0.001 && x + w >= box[0] + box[2] - 0.001, [box, aspect, x, w].join());
  }
});

test('WEB-03 Mô hình 1: chọn được màn hình đặt ở khoang nào', () => {
  const sim = createSim({ now: () => NOW, singleNo: '3' });
  assert.equal(sim.snapshot().bayNo, '3');
  sim.setNo(5);
  assert.equal(sim.snapshot().bayNo, '5');
});

test('WEB-04 Mô hình 2: camera ở lối vào chung chỉ báo có xe, khách chọn khoang sau; xe đang rửa không bị mời lại', () => {
  const st = createStation({ now: () => NOW });
  const lobby = () => S.view(JSON.parse(st.bridge.snapshot()), 0);
  assert.equal(st.scan(0, '30A61235', 97), '');
  assert.equal(st.scan(0, '59X112345', 97), '');
  assert.deepEqual(lobby().waiting.map((d) => [d.plateNumber, d.entrance]), [['30A61235', true], ['59X112345', true]]);
  assert.ok(lobby().bays.every((b) => !b.waitPlate), 'chưa khoang nào được coi là có xe đứng chờ');
  st.bridge.useBay(4);
  st.bridge.linkDetection(JSON.stringify(lobby().waiting[0]));
  assert.equal(st.bridge.select('STANDARD', '[]', 'vietqr', '30A61235', '0912345678', 'TRAN VAN BINH', 'car'), '');
  assert.notEqual(st.scan(0, '30A61235', 97), '');
});

test('WEB-10 khung App của khách: xe có trong app thì theo từng bước, xe chưa có thì không báo ai', () => {
  const { track } = require('../web/app-khach.js');
  let t = NOW;
  const sim = createSim({ now: () => t });
  sim.test.setOwnerInfo('optional');
  let v = [];
  const look = () => (v = track(v, [{ bay: 3, snap: sim.snapshot() }], t));
  sim.test.detectNew();
  assert.deepEqual(look(), []);
  sim.test.detectKnown();
  look(); look();
  assert.equal(v.length, 1);
  assert.deepEqual([v[0].shown, v[0].bay, v[0].step], ['51K-123.45', 3, 0]);
  sim.bridge.select('BASIC', '[]', 'vietqr', '51K12345', '', '', 'car');
  t += 1000; look();
  assert.deepEqual([v.length, v[0].step, v[0].amount], [1, 1, 50000]);
  sim.test.pay();
  for (let i = 0; i < 300 && !v[0].closed; i++) { t += 1000; look(); }
  assert.deepEqual([v.length, v[0].step, v[0].times.length], [1, 4, 5]);
  look();
  assert.equal(v.length, 1, 'màn hình rửa xong còn hiện thì không thành lượt mới');
});
