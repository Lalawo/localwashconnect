#!/usr/bin/env node
'use strict';
// Spec-driven: mọi yêu cầu đánh dấu "tự động" trong specs/02-yeu-cau.md phải được ít nhất một kiểm thử nhắc tới.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const spec = fs.readFileSync(path.join(root, 'specs/02-yeu-cau.md'), 'utf8');
// Kiểm thử phần Android (Java), bản thử trên web và máy rửa giả chạy trên máy tính (Node).
const testDirs = ['android/app/src/test/java/vn/localwashconnect/kiosk/core', 'web-preview/test', 'tools/test'].map((d) => path.join(root, d));
const tests = testDirs.map((dir) => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')).join('\n');
let missing = 0, auto = 0, manual = 0;
for (const line of spec.split('\n')) {
  const m = line.match(/^\| ([A-Z]+-\d+) \|.*\| (tự động|tay) \|\s*$/);
  if (!m) continue;
  if (m[2] === 'tay') { manual++; continue; }
  auto++;
  if (!new RegExp(`\\b${m[1]}\\b`).test(tests)) { console.error(`THIẾU kiểm thử cho ${m[1]}`); missing++; }
}
console.log(`Yêu cầu: ${auto} tự động, ${manual} kiểm tay, thiếu ${missing}`);
process.exit(missing ? 1 : 0);
