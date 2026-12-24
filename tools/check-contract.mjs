// Kiểm các yêu cầu kiosk đã gửi (ghi bởi ContractTest) bằng chính bộ kiểm zod của máy chủ WashConnect.
//
//   1. Chạy ContractTest với -Dcontract.out=/tmp/kiosk-requests.jsonl
//   2. node --experimental-strip-types tools/check-contract.mjs <washconnect>/lib/api-zod/src/generated/api.ts /tmp/kiosk-requests.jsonl
//
// Thư mục washconnect phải đã cài thư viện (pnpm install) để tìm được gói zod.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [apiTs, jsonl] = process.argv.slice(2);
if (!apiTs || !jsonl) {
  console.error('Cách dùng: node --experimental-strip-types tools/check-contract.mjs <api-zod/src/generated/api.ts> <requests.jsonl>');
  process.exit(2);
}
const api = await import(pathToFileURL(resolve(apiTs)).href);
const SCHEMA = {
  heartbeat: 'DeviceHeartbeatBody',
  createVisit: 'DeviceCreateVisitBody',
  events: 'DevicePostEventsBody',
  cancelVisit: 'DeviceCancelVisitBody',
  paymentIntent: 'DeviceCreatePaymentIntentBody',
  ackCommand: 'DeviceAckCommandBody',
  anprLatest: 'DeviceAnprLatestQueryParams',
  anprEvent: 'DeviceAnprEventBody',
};
const lines = readFileSync(jsonl, 'utf8').split('\n').filter(Boolean);
const count = {};
let bad = 0;
for (const line of lines) {
  const { op, body } = JSON.parse(line);
  const name = SCHEMA[op];
  count[op] = (count[op] || 0) + 1;
  if (!name || !api[name]) { console.log(`?? ${op}: không có bộ kiểm ${name}`); bad++; continue; }
  const r = api[name].safeParse(body);
  if (!r.success) {
    bad++;
    console.log(`SAI ${op}: ${r.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; ')}`);
    console.log('    ' + JSON.stringify(body).slice(0, 400));
  }
}
console.log(`Đã kiểm ${lines.length} yêu cầu ${JSON.stringify(count)}: ${bad ? bad + ' yêu cầu sai' : 'tất cả hợp lệ'}`);
process.exit(bad ? 1 : 0);
