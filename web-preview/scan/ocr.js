/*
 * Đọc biển số Việt Nam từ một khung hình, chạy ngay trong trình duyệt (SCAN-01..03).
 *
 * Hai mạng PaddleOCR PP-OCRv4 (gói npm @gutenye/ocr-models): mạng thứ nhất tìm các dòng chữ trong hình, mạng thứ hai đọc từng dòng.
 * Phần còn lại là luật của biển số Việt Nam: ghép hai dòng của biển xe máy, chỉ nhận chữ đúng kiểu biển số.
 * File này không đụng tới trang web nên chạy được cả trong Web Worker lẫn trong Node khi kiểm thử.
 *
 * CHỈ dùng cho trang quét thử. Ứng dụng Android nhận biển số từ camera ANPR, không dùng file này.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PlateOcr = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Dưới mức này thì kiosk hỏi khách xác nhận lại biển số (ANPR-07), như mức mặc định của máy chủ. */
  var SURE = 90;
  /** Chữ được sửa theo vị trí (O thành 0...) hoặc bỏ bớt ký tự thừa thì luôn phải hỏi lại khách. */
  var FIXED_MAX = 70;
  var DET_SIDE = 960, DET_SIDE_FAR = 1600, REC_H = 48, REC_W = 320, REC_W_MAX = 640, MAX_LINES = 14;

  // Cùng luật với core/PlateText.java.
  var CIVIL = /^(\d{2}[A-Z]{1,2}\d{4,5}|\d{2}[A-Z]\d{6})$/;
  var SPECIAL = /^([A-Z]{2}\d{4,5}|\d{5}(NG|NN|QT|CV)\d{2,3})$/;
  var TOP = /^\d{2}[A-Z]([A-Z]|\d)?$/, BOTTOM = /^\d{4,5}$/;
  var TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', A: '4', S: '5', G: '6', T: '7', B: '8' };
  var TO_LETTER = { 0: 'D', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };

  function key(s) { return String(s || '').toUpperCase().replace(/Đ/g, 'D').replace(/[^A-Z0-9]/g, ''); }

  /** Ép chữ về mẫu: 9 là số, A là chữ cái, * là cả hai. Trả null nếu không ép được. */
  function fit(text, mask) {
    if (text.length !== mask.length) return null;
    var out = '', fixed = 0;
    for (var i = 0; i < mask.length; i++) {
      var c = text.charAt(i), digit = c >= '0' && c <= '9';
      if (mask.charAt(i) === '9' && !digit) { c = TO_DIGIT[c]; fixed++; }
      if (mask.charAt(i) === 'A' && digit) { c = TO_LETTER[c]; fixed++; }
      if (!c) return null;
      out += c;
    }
    return { text: out, fixed: fixed };
  }
  function bestFit(text, masks) {
    var best = null;
    masks.forEach(function (m) { var f = fit(text, m); if (f && f.fixed <= 1 && (!best || f.fixed < best.fixed)) best = f; });
    return best;
  }

  /** Sau dấu chấm luôn là đúng hai số (123.45). Khác thế là đọc sót hoặc thừa số, nên phải hỏi lại khách. */
  function dotOk(text) { var m = /\.([^.]*)$/.exec(text); return !m || key(m[1]).length === 2; }

  /** Một dòng chữ có phải là cả biển số không. Trả {plate, sure} hoặc null; sure = false nếu phải sửa hay bỏ bớt chữ. */
  function wholePlate(text) {
    var k = key(text);
    if (CIVIL.test(k)) return { plate: k, sure: dotOk(text) };
    if (SPECIAL.test(k)) return { plate: k, sure: true };
    var cut = [k.slice(1), k.slice(0, -1)];
    for (var i = 0; i < 2; i++) if (k.length >= 9 && CIVIL.test(cut[i])) return { plate: cut[i], sure: false };
    var f = bestFit(k, ['99A99999', '99A9999', '99AA99999', '99A999999']);
    return f && { plate: f.text, sure: false };
  }

  /** Hai dòng của biển xe máy hoặc biển vuông: 59-X1 ở trên, 123.45 ở dưới. */
  function twoLinePlate(top, bottom) {
    var t = key(top), b = key(bottom);
    if (TOP.test(t) && BOTTOM.test(b) && CIVIL.test(t + b)) return { plate: t + b, sure: dotOk(bottom) };
    var ft = bestFit(t, ['99A', '99A9', '99AA']), fb = bestFit(b, ['99999', '9999']);
    return ft && fb && CIVIL.test(ft.text + fb.text) ? { plate: ft.text + fb.text, sure: false } : null;
  }

  function score(conf, sure) { var c = Math.round(conf * 100); return sure ? c : Math.min(c, FIXED_MAX); }

  /** lines: [{text, conf, cx, cy, w, h}] theo điểm ảnh. Trả các biển số tìm thấy, chắc chắn nhất và to nhất đứng trước. */
  function findPlates(lines) {
    var out = [];
    function add(p, conf, a, b) {
      var x0 = Math.min(a.cx - a.w / 2, b.cx - b.w / 2), x1 = Math.max(a.cx + a.w / 2, b.cx + b.w / 2);
      var y0 = Math.min(a.cy - a.h / 2, b.cy - b.h / 2), y1 = Math.max(a.cy + a.h / 2, b.cy + b.h / 2);
      var c = score(conf, p.sure), old = out.filter(function (o) { return o.plate === p.plate; })[0];
      if (old) { if (c > old.confidence) old.confidence = c; return; }
      out.push({ plate: p.plate, confidence: c, sure: p.sure, box: [x0, y0, x1 - x0, y1 - y0], size: (x1 - x0) * (y1 - y0) });
    }
    lines.forEach(function (l) { var p = wholePlate(l.text); if (p) add(p, l.conf, l, l); });
    lines.forEach(function (t) {
      lines.forEach(function (b) {
        var dy = b.cy - t.cy, hh = (t.h + b.h) / 2;
        if (t === b || dy < hh * 0.5 || dy > hh * 2 || Math.abs(t.cx - b.cx) > Math.max(t.w, b.w) * 0.5) return;
        if (t.h > b.h * 2 || b.h > t.h * 2) return;
        var p = twoLinePlate(t.text, b.text);
        if (p) add(p, Math.min(t.conf, b.conf), t, b);
      });
    });
    // Nhiều xe trong hình: xe trong làn là xe gần camera nhất, tức biển to nhất. Biển phải đoán thì xếp sau.
    return out.sort(function (a, b) { return (b.sure - a.sure) || b.size - a.size; });
  }

  // ---------- Hình ảnh: img = {data: RGBA, width, height} ----------
  /** Lấy một hình chữ nhật nghiêng (tâm cx, cy; rộng w, cao h; góc a) thành ma trận 3 x oh x ow, thứ tự B G R như PaddleOCR. */
  function sample(img, cx, cy, w, h, a, ow, oh, tw, mean, std) {
    var out = new Float32Array(3 * oh * tw), d = img.data, W = img.width, H = img.height, cos = Math.cos(a), sin = Math.sin(a);
    // Thu nhỏ nhiều thì lấy trung bình vài điểm để chữ không bị răng cưa.
    var n = Math.max(1, Math.min(4, Math.round(Math.max(w / ow, h / oh)))), nn = n * n, plane = oh * tw;
    for (var y = 0; y < oh; y++) for (var x = 0; x < ow; x++) {
      var r = 0, g = 0, b = 0;
      for (var s = 0; s < nn; s++) {
        var u = ((x + (s % n + 0.5) / n) / ow - 0.5) * w, v = ((y + ((s / n | 0) + 0.5) / n) / oh - 0.5) * h;
        var px = cx + u * cos - v * sin - 0.5, py = cy + u * sin + v * cos - 0.5;
        px = px < 0 ? 0 : px > W - 1 ? W - 1 : px; py = py < 0 ? 0 : py > H - 1 ? H - 1 : py;
        var x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
        var i = (y0 * W + x0) * 4, j = x0 < W - 1 ? 4 : 0, k = y0 < H - 1 ? W * 4 : 0;
        var p = (1 - fx) * (1 - fy), q = fx * (1 - fy), t = (1 - fx) * fy, z = fx * fy;
        r += d[i] * p + d[i + j] * q + d[i + k] * t + d[i + j + k] * z;
        g += d[i + 1] * p + d[i + j + 1] * q + d[i + k + 1] * t + d[i + j + k + 1] * z;
        b += d[i + 2] * p + d[i + j + 2] * q + d[i + k + 2] * t + d[i + j + k + 2] * z;
      }
      var at = y * tw + x;
      out[at] = (b / nn / 255 - mean[0]) / std[0];
      out[at + plane] = (g / nn / 255 - mean[1]) / std[1];
      out[at + 2 * plane] = (r / nn / 255 - mean[2]) / std[2];
    }
    return out;
  }

  /** Từ bản đồ xác suất của mạng tìm chữ ra các khung chữ (đã nới rộng), theo tọa độ của bản đồ. */
  function boxesOf(map, W, H) {
    var seen = new Uint8Array(W * H), stack = [], boxes = [];
    for (var s = 0; s < W * H; s++) {
      if (seen[s] || map[s] < 0.3) continue;
      var pts = [], sum = 0, sx = 0, sy = 0;
      seen[s] = 1; stack.push(s);
      while (stack.length) {
        var c = stack.pop(), x = c % W, y = (c - x) / W;
        pts.push(x, y); sum += map[c]; sx += x; sy += y;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var nx = x + dx, ny = y + dy, n = ny * W + nx;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[n] && map[n] >= 0.3) { seen[n] = 1; stack.push(n); }
        }
      }
      var count = pts.length / 2;
      if (count < 12 || sum / count < 0.5) continue;
      sx /= count; sy /= count;
      var xx = 0, yy = 0, xy = 0, i;
      for (i = 0; i < pts.length; i += 2) { var ax = pts[i] - sx, ay = pts[i + 1] - sy; xx += ax * ax; yy += ay * ay; xy += ax * ay; }
      var a = 0.5 * Math.atan2(2 * xy, xx - yy);
      if (Math.abs(a) > 0.6) a = 0; // khối gần vuông thì hướng không đáng tin, coi như nằm ngang
      var cos = Math.cos(a), sin = Math.sin(a), u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (i = 0; i < pts.length; i += 2) {
        var u = (pts[i] - sx) * cos + (pts[i + 1] - sy) * sin, v = -(pts[i] - sx) * sin + (pts[i + 1] - sy) * cos;
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      var w = u1 - u0 + 1, h = v1 - v0 + 1, grow = 1.6 * w * h / (2 * (w + h)), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
      boxes.push({ cx: sx + mu * cos - mv * sin + 0.5, cy: sy + mu * sin + mv * cos + 0.5, w: w + 2.6 * grow, h: h + 2 * grow, a: a });
    }
    return boxes;
  }

  /** ort: thư viện onnxruntime-web; det, rec: hai mạng đã nạp; dict: nội dung file ppocr_keys_v1.txt. */
  function create(ort, det, rec, dict) {
    var chars = [''].concat(dict.replace(/\r/g, '').replace(/\n$/, '').split('\n'));
    // Chỉ cho mạng chọn trong các ký tự có thể nằm trên biển số.
    var allowed = [0];
    chars.forEach(function (c, i) { if (i && /^[0-9A-Z.\-]$/.test(c)) allowed.push(i); });

    async function detect(img, side) {
      var k = Math.min(1, side / Math.max(img.width, img.height));
      var w = Math.max(32, Math.round(img.width * k / 32) * 32), h = Math.max(32, Math.round(img.height * k / 32) * 32);
      var t = sample(img, img.width / 2, img.height / 2, img.width, img.height, 0, w, h, w, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
      var feed = {}; feed[det.inputNames[0]] = new ort.Tensor('float32', t, [1, 3, h, w]);
      var map = (await det.run(feed))[det.outputNames[0]].data, kx = img.width / w, ky = img.height / h;
      return boxesOf(map, w, h).map(function (b) { return { cx: b.cx * kx, cy: b.cy * ky, w: b.w * kx, h: b.h * ky, a: b.a }; });
    }

    async function read(img, b) {
      var w = Math.max(16, Math.min(REC_W_MAX, Math.round(REC_H * b.w / b.h))), tw = Math.max(REC_W, w);
      var t = sample(img, b.cx, b.cy, b.w, b.h, b.a, w, REC_H, tw, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
      var feed = {}; feed[rec.inputNames[0]] = new ort.Tensor('float32', t, [1, 3, REC_H, tw]);
      var o = (await rec.run(feed))[rec.outputNames[0]], T = o.dims[1], C = o.dims[2], p = o.data, text = '', probs = [], last = 0;
      for (var i = 0; i < T; i++) {
        var best = 0, bp = -1;
        for (var j = 0; j < allowed.length; j++) { var q = p[i * C + allowed[j]]; if (q > bp) { bp = q; best = allowed[j]; } }
        if (best && best !== last) { text += chars[best]; probs.push(bp); }
        else if (best) probs[probs.length - 1] = Math.max(probs[probs.length - 1], bp);
        last = best;
      }
      // Độ chắc chắn của cả dòng là của chữ yếu nhất: sai một chữ là sai cả biển. Dấu chấm và gạch không tính.
      var worst = 1;
      probs.forEach(function (q, n) { if (/[0-9A-Z]/.test(text.charAt(n)) && q < worst) worst = q; });
      return { text: text, conf: text ? worst : 0, cx: b.cx, cy: b.cy, w: b.w, h: b.h };
    }

    async function pass(img, side) {
      var boxes = (await detect(img, side)).filter(function (b) { return b.w / b.h > 0.9 && b.w / b.h < 9 && b.h >= 8; });
      boxes.sort(function (a, b) { return b.w * b.h - a.w * a.h; });
      var lines = [];
      boxes = boxes.slice(0, MAX_LINES);
      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i], l = await read(img, b);
        lines.push(l);
        // Hai dòng của biển vuông đôi khi bị gộp làm một khung: cắt đôi rồi đọc lại.
        if (b.w / b.h < 2.2 && !wholePlate(l.text) && !TOP.test(key(l.text)) && !BOTTOM.test(key(l.text))) {
          for (var s = -1; s <= 1; s += 2) {
            lines.push(await read(img, { cx: b.cx - s * Math.sin(b.a) * b.h / 4, cy: b.cy + s * Math.cos(b.a) * b.h / 4, w: b.w, h: b.h / 2, a: b.a }));
          }
        }
      }
      return { plates: findPlates(lines), lines: lines };
    }

    return {
      /** far = true: không thấy biển thì tìm thêm một lượt ở cỡ hình lớn hơn (xe ở xa). */
      scan: async function (img, far) {
        var r = await pass(img, DET_SIDE);
        if (!r.plates.length && far && Math.max(img.width, img.height) > DET_SIDE * 1.2) r = await pass(img, DET_SIDE_FAR);
        return r;
      }
    };
  }

  /**
   * Camera trực tiếp: quyết định khi nào một biển đọc được là "xe vừa vào làn" (SCAN-05).
   * see(plate hoặc null, now) trả true đúng một lần cho mỗi lần xe vào.
   */
  function createGate(goneMs) {
    var last = null, inLane = null, seenAt = 0;
    goneMs = goneMs || 5000;
    return {
      see: function (plate, now) {
        if (inLane && now - seenAt >= goneMs) inLane = last = null;
        // Đọc lệch một chữ so với xe đang đứng trong làn thì vẫn là xe đó, không phải xe mới.
        if (plate && inLane && near(plate, inLane)) { seenAt = now; last = plate; return false; }
        if (!plate || plate !== last) { last = plate; return false; }
        inLane = plate; seenAt = now;
        return true;
      },
      reset: function () { last = inLane = null; }
    };
  }
  function near(a, b) {
    if (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0) return true;
    var d = a.length === b.length ? 0 : 9;
    for (var i = 0; i < a.length && d < 2; i++) if (a.charAt(i) !== b.charAt(i)) d++;
    return d < 2;
  }

  return { create: create, createGate: createGate, findPlates: findPlates, wholePlate: wholePlate, twoLinePlate: twoLinePlate, key: key, SURE: SURE };
});
