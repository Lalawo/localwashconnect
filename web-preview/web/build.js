#!/usr/bin/env node
'use strict';
/*
 * Gom BẢN WEB của hai mô hình, mỗi mô hình một thư mục tĩnh như mỗi mô hình một file APK:
 *   node web-preview/web/build.js <thư mục ra>   ->  <thư mục ra>/mo-hinh-1 và <thư mục ra>/mo-hinh-2
 * Giao diện là đúng các file trong APK, thêm web/anpr.js (camera) và web/app-khach.js (khung App của khách). Camera chỉ chạy trên https hoặc localhost.
 */
const fs = require('node:fs');
const path = require('node:path');
const preview = require('../server.js');

const SCAN = path.join(__dirname, '..', 'scan');
const MODELS = {
  1: { query: '?khoang=3&xe=mc&gia=thucte', title: 'LocalWashConnect Mô hình 1 · bản web', about: 'Bản web Mô hình 1 của localwashconnect: mỗi khoang một màn hình. Camera đọc biển số xe, khách xác nhận, chọn dịch vụ, thanh toán, rửa xe, xe ra. Máy chủ, tiền và máy rửa là giả lập.' },
  2: { query: '?mohinh=2&xe=mc&gia=thucte', title: 'LocalWashConnect Mô hình 2 · bản web', about: 'Bản web Mô hình 2 của localwashconnect: một màn hình dùng chung cho 4 khoang. Camera đọc biển số xe, khách xác nhận, chọn dịch vụ, thanh toán, rửa xe, xe ra. Máy chủ, tiền và máy rửa là giả lập.' },
};

/** Trang của một mô hình, dựng từ index.html của ứng dụng. */
function page(model) {
  const m = MODELS[model];
  return preview.buildIndex()
    .replace(/<title>[^<]*<\/title>/, `<title>${m.title}</title>\n<meta name="claude:search" content="${m.about}">`)
    .replace('</head>', '<link rel="stylesheet" href="web.css">\n<style>[data-t=model1],[data-t=model2]{display:none}</style>\n</head>')
    .replace('<script src="sim.js"></script>', `<script>window.LWC_QUERY = ${JSON.stringify(m.query)}</script>\n<script src="sim.js"></script>`)
    .replace('</body>', '<script src="ocr.js"></script>\n<script src="anpr.js"></script>\n<script src="app-khach.js"></script>\n</body>');
}

function build(outDir, fetchModels) {
  for (const model of Object.keys(MODELS)) {
    const out = path.join(outDir, 'mo-hinh-' + model);
    preview.exportStatic(out);
    fs.writeFileSync(path.join(out, 'index.html'), page(model));
    for (const f of ['anpr.js', 'app-khach.js', 'web.css']) fs.copyFileSync(path.join(__dirname, f), path.join(out, f));
    for (const f of fs.readdirSync(SCAN)) if (/^(ocr|worker)\.js$|^mau-\d\.jpg$/.test(f)) fs.copyFileSync(path.join(SCAN, f), path.join(out, f));
    if (fetchModels) fetchModels(out);
  }
}
module.exports = { page, build };

if (require.main === module) {
  if (!process.argv[2]) { console.error('Cách dùng: node web-preview/web/build.js <thư mục ra>'); process.exit(2); }
  build(process.argv[2], require('../scan/build.js').fetchModels);
  console.log('Đã gom bản web của hai mô hình vào ' + process.argv[2]);
}
