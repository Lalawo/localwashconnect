/* Chạy bộ đọc biển số ở luồng riêng để màn hình không bị đứng. */
'use strict';
importScripts('ort.wasm.min.js', 'ocr.js');
var reader = null;

/** Tải một file và báo số byte đã nhận. */
async function load(url, onBytes) {
  var res = await fetch(url);
  if (!res.ok) throw new Error('Không tải được ' + url + ' (' + res.status + ')');
  var rd = res.body.getReader(), parts = [], size = 0;
  for (;;) {
    var r = await rd.read();
    if (r.done) break;
    parts.push(r.value); size += r.value.length; onBytes(r.value.length);
  }
  var out = new Uint8Array(size), at = 0;
  parts.forEach(function (p) { out.set(p, at); at += p.length; });
  return out;
}

/** Hai mạng được gói thành chữ base64 vì nơi đăng trang coi file .onnx là file tải về, trang không đọc được. */
function unbase64(bytes) {
  var s = atob(new TextDecoder().decode(bytes)), out = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function start() {
  var got = 0, onBytes = function (n) { got += n; postMessage({ type: 'progress', bytes: got }); };
  var f = await Promise.all(['ort-wasm.wasm', 'det.onnx.txt', 'rec.onnx.txt', 'keys.txt'].map(function (u) { return load(u, onBytes); }));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = f[0].buffer;
  ort.env.wasm.wasmPaths = { mjs: new URL('ort-wasm.mjs', self.location.href).href };
  var opt = { executionProviders: ['wasm'] };
  var det = await ort.InferenceSession.create(unbase64(f[1]), opt), rec = await ort.InferenceSession.create(unbase64(f[2]), opt);
  reader = PlateOcr.create(ort, det, rec, new TextDecoder().decode(f[3]));
  postMessage({ type: 'ready' });
}

onmessage = async function (e) {
  var m = e.data, t = Date.now();
  try {
    var r = await reader.scan({ data: m.data, width: m.width, height: m.height }, m.far);
    postMessage({ type: 'result', id: m.id, plates: r.plates, ms: Date.now() - t });
  } catch (err) { postMessage({ type: 'result', id: m.id, plates: [], error: String(err && err.message || err) }); }
};
start().catch(function (err) { postMessage({ type: 'failed', error: String(err && err.message || err) }); });
