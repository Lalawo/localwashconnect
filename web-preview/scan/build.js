#!/usr/bin/env node
'use strict';
/*
 * Gom trang quét biển số thành một thư mục tĩnh:
 *   node web-preview/scan/build.js <thư mục ra>
 * Hai mạng đọc chữ và thư viện chạy mạng khá nặng (khoảng 36 MB) nên không để trong repo, mà lấy từ npm đúng phiên bản dưới đây.
 * Xem thử: mở thư mục ra bằng một máy chủ web bất kỳ. Camera chỉ chạy trên https hoặc localhost.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const preview = require('../server.js');

const PACKAGES = {
  'onnxruntime-web@1.31.1': { 'dist/ort.wasm.min.js': 'ort.wasm.min.js', 'dist/ort-wasm-simd-threaded.mjs': 'ort-wasm.mjs', 'dist/ort-wasm-simd-threaded.wasm': 'ort-wasm.wasm' },
  '@gutenye/ocr-models@1.4.2': { 'assets/ch_PP-OCRv4_det_infer.onnx': 'det.onnx.txt', 'assets/ch_PP-OCRv4_rec_infer.onnx': 'rec.onnx.txt', 'assets/ppocr_keys_v1.txt': 'keys.txt' },
};

/** Tải hai mạng đọc chữ và thư viện chạy mạng vào thư mục out. Dùng chung với web/build.js. */
function fetchModels(out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lwc-scan-'));
  try {
    for (const [pkg, files] of Object.entries(PACKAGES)) {
      const tgz = execFileSync('npm', ['pack', pkg, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim().split('\n').pop();
      const dir = fs.mkdtempSync(path.join(tmp, 'x-'));
      execFileSync('tar', ['xzf', path.join(tmp, tgz), '-C', dir]);
      for (const [from, to] of Object.entries(files)) {
        const data = fs.readFileSync(path.join(dir, 'package', from));
        fs.writeFileSync(path.join(out, to), to.endsWith('.onnx.txt') ? data.toString('base64') : data); // xem worker.js
      }
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { fetchModels };

function main(out) {
  if (!out) { console.error('Cách dùng: node web-preview/scan/build.js <thư mục ra>'); process.exit(2); }
  preview.exportStatic(out);
  const kiosk = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  for (const [name, query] of [['mo-hinh-1', '?khoang=3&xe=mc'], ['mo-hinh-2', '?mohinh=2&xe=mc']]) {
    fs.writeFileSync(path.join(out, name + '.html'), kiosk.replace('<script src="sim.js"></script>', `<script>window.LWC_QUERY = ${JSON.stringify(query)}</script>\n<script src="sim.js"></script>`)
      .replace('</body>', '<script src="auto.js"></script>\n</body>'));
  }
  for (const f of fs.readdirSync(__dirname)) if (f !== 'build.js') fs.copyFileSync(path.join(__dirname, f), path.join(out, f));
  fetchModels(out);
  console.log('Đã gom trang quét biển số vào ' + out);
}
if (require.main === module) main(process.argv[2]);
