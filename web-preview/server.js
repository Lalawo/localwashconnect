#!/usr/bin/env node
'use strict';
/*
 * Máy chủ web nhỏ cho BẢN THỬ TRÊN WEB của kiosk localwashconnect.
 *
 * - Không cần cài thêm gói nào (chỉ dùng thư viện có sẵn của Node).
 * - Phục vụ đúng các file giao diện nằm trong ứng dụng Android (android/app/src/main/assets/ui)
 *   và chèn thêm bộ giả lập web-preview/sim.js làm "cầu nối" thay cho phần Java.
 * - Nghe ở cổng lấy từ biến môi trường PORT, mặc định 3000 (Vibe Hosting, Railway, Render... đều dùng cách này).
 *
 * Chạy:            npm start            rồi mở http://localhost:3000
 * Xuất file tĩnh:  node web-preview/server.js --export <thư mục>
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const UI_DIR = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'ui');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', woff2: 'font/woff2' };
// Danh sách cứng: ngoài các file này máy chủ không trả bất cứ thứ gì trong repo.
const FILES = {
  'style.css': path.join(UI_DIR, 'style.css'),
  'app.js': path.join(UI_DIR, 'app.js'),
  'station.js': path.join(UI_DIR, 'station.js'),
  'art.js': path.join(UI_DIR, 'art.js'),
  'admin.js': path.join(UI_DIR, 'admin.js'),
  'qrcode.js': path.join(UI_DIR, 'qrcode.js'),
  ...Object.fromEntries(fs.readdirSync(UI_DIR).filter((f) => f.endsWith('.woff2')).map((f) => [f, path.join(UI_DIR, f)])),
  'sim.js': path.join(__dirname, 'sim.js'),
};
const APP_TAG = '<script src="app.js"></script>';

/** Trang chính = index.html của ứng dụng, thêm bộ giả lập ngay trước app.js. */
function buildIndex() {
  const html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
  if (!html.includes(APP_TAG)) throw new Error('index.html của ứng dụng không còn thẻ ' + APP_TAG);
  return html
    .replace('<title>LocalWashConnect</title>', '<title>LocalWashConnect · bản thử trên web</title>\n<meta name="robots" content="noindex, nofollow">')
    .replace(APP_TAG, '<script src="sim.js"></script>\n' + APP_TAG);
}

function exportStatic(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), buildIndex());
  for (const [name, file] of Object.entries(FILES)) fs.copyFileSync(file, path.join(outDir, name));
  return ['index.html', ...Object.keys(FILES)];
}

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  // Trang chỉ nạp file của chính nó, không gọi ra ngoài. "unsafe-inline" cho style vì thanh tiến độ đặt độ rộng trực tiếp.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'",
  'Cache-Control': 'no-cache',
};

function send(res, status, type, body, head) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(status, Object.assign({ 'Content-Type': type, 'Content-Length': buf.length }, HEADERS));
  res.end(head ? undefined : buf);
}

function handler(req, res) {
  const head = req.method === 'HEAD';
  if (req.method !== 'GET' && !head) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
  let pathname = '/';
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { return send(res, 400, 'text/plain; charset=utf-8', 'Bad Request'); }
  if (pathname === '/healthz' || pathname === '/api/healthz') return send(res, 200, 'text/plain; charset=utf-8', 'ok', head);
  try {
    if (pathname === '/' || pathname === '/index.html') return send(res, 200, TYPES.html, buildIndex(), head);
    const name = pathname.slice(1);
    if (Object.prototype.hasOwnProperty.call(FILES, name)) return send(res, 200, TYPES[name.split('.').pop()], fs.readFileSync(FILES[name]), head);
  } catch (e) {
    console.error('Lỗi đọc file:', e.message);
    return send(res, 500, 'text/plain; charset=utf-8', 'Lỗi máy chủ');
  }
  if (pathname === '/favicon.ico') { res.writeHead(204, HEADERS); return res.end(); }
  return send(res, 404, 'text/plain; charset=utf-8', 'Không tìm thấy');
}

function start(port, host) {
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

module.exports = { start, buildIndex, exportStatic, FILES };

if (require.main === module) {
  const i = process.argv.indexOf('--export');
  if (i > 0) {
    const out = path.resolve(process.argv[i + 1] || 'web-preview/dist');
    console.log('Đã xuất ' + exportStatic(out).join(', ') + ' vào ' + out);
  } else {
    const port = parseInt(process.env.PORT, 10) || 3000;
    start(port, '0.0.0.0').then(() => {
      console.log('Bản thử kiosk localwashconnect đang chạy ở cổng ' + port + ' (máy chủ và máy rửa đều giả lập).');
    }).catch((e) => { console.error('Không mở được cổng ' + port + ': ' + e.message); process.exit(1); });
    const stop = () => process.exit(0);
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  }
}
