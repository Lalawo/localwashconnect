'use strict';
// Kiểm thử máy chủ web của bản thử. Mã yêu cầu (WEB-xx) lấy từ specs/02-yeu-cau.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { start, buildIndex, exportStatic } = require('../server.js');

const UI_DIR = path.join(__dirname, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'ui');

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    // Dùng http.request với path thô để thử cả những đường dẫn cố tình leo ra ngoài thư mục.
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('WEB-01: trang thử dùng đúng file giao diện của ứng dụng, chỉ chèn thêm bộ giả lập trước app.js', async () => {
  const html = buildIndex();
  const sim = html.indexOf('<script src="sim.js"></script>');
  const app = html.indexOf('<script src="app.js"></script>');
  assert.ok(sim > 0 && app > sim, 'sim.js phải được nạp trước app.js');
  const apk = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
  assert.ok(!apk.includes('sim.js'), 'ứng dụng Android không được nạp bộ giả lập');
  assert.ok(!fs.existsSync(path.join(UI_DIR, 'sim.js')), 'bộ giả lập không nằm trong APK');

  const server = await start(0, '127.0.0.1');
  try {
    const port = server.address().port;
    const page = await get(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.equal(page.body.toString('utf8'), html);
    for (const name of ['style.css', 'app.js', 'station.js', 'art.js', 'admin.js', 'qrcode.js']) {
      const r = await get(port, '/' + name);
      assert.equal(r.status, 200, name);
      assert.ok(r.body.equals(fs.readFileSync(path.join(UI_DIR, name))), name + ' phải giống hệt file trong APK');
    }
    assert.equal((await get(port, '/sim.js')).status, 200);
  } finally { server.close(); }
});

test('WEB-04: có /healthz, không phục vụ file ngoài danh sách', async () => {
  const server = await start(0, '127.0.0.1');
  try {
    const port = server.address().port;
    const h = await get(port, '/healthz');
    assert.equal(h.status, 200);
    assert.equal(h.body.toString(), 'ok');
    for (const p of ['/package.json', '/server.js', '/../package.json', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/README.md',
      '/android/app/build.gradle', '/style.css/../../../../../../README.md', '/khong-co']) {
      const r = await get(port, p);
      assert.equal(r.status, 404, p);
    }
    const page = await get(port, '/');
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow');
  } finally { server.close(); }
});

test('WEB-04: package.json có lệnh start cho máy chủ lưu trữ, cổng lấy từ PORT', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.start, 'node web-preview/server.js');
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0, 'bản thử không cần cài thêm gói nào');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /process\.env\.PORT/);
  assert.match(src, /\|\| 3000/);
});

test('WEB-01: xuất được bản file tĩnh đầy đủ', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lwc-web-'));
  try {
    const files = exportStatic(dir);
    assert.deepEqual(files.filter((f) => !f.endsWith('.woff2')).sort(), ['admin.js', 'app.js', 'art.js', 'index.html', 'qrcode.js', 'sim.js', 'station.js', 'style.css']);
    for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size > 0, f);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
