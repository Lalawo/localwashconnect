'use strict';
/*
 * MÔ HÌNH 2: một màn hình dùng chung cho nhiều khoang (specs/02-yeu-cau.md, nhóm STA).
 *
 * Mỗi khoang có một Agent riêng, tự giữ lượt rửa, tiền và máy của khoang mình. File này KHÔNG quyết định gì về tiền hay máy:
 * chỉ gộp trạng thái của các khoang thành một "sảnh" để app.js dùng lại đúng các màn hình đã có (nhận diện xe, chọn gói, trả tiền).
 * Toàn hàm thuần, không đụng DOM, để kiểm thử được bằng Node.
 */
(function (root) {
  // Khoang không bán được vì hỏng hoặc bị ngưng, khác với đang bận phục vụ khách.
  var BUSY = { session_active: 1, machine_busy: 1, exit_pending: 1 };
  var OWNER_RANK = { off: 0, optional: 1, required: 2 };

  function pkgKey(p) { return p.id + '|' + (p.vehicleType || ''); }
  function time(t) { return Date.parse(t) || 0; }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }

  /** Khoang đang ở tình trạng nào, gọn cho sơ đồ trạm. */
  function status(b) {
    var s = b.session;
    if (b.startError || !b.machine) return 'down';
    if (s) {
      switch (s.state) {
        case 'CREATING': case 'AWAITING_PAYMENT': return 'paying';
        case 'PAID': case 'SELF_READY': case 'POSITIONING': return 'calling';
        case 'WASHING': return s.stage && s.stage.paused ? 'pausedWash' : 'washing';
        case 'COMPLETED': return 'leaving';
        case 'RECOVERING': return 'busy';
        case 'FAULTED': return 'fault';
        default: return 'closing';   // hủy, hết hạn, lỗi tạo lượt: sắp trống lại
      }
    }
    if (b.salesOpen) return 'free';
    if (b.blockReason === 'exit_pending') return 'leaving';
    if (b.blockReason === 'machine_busy') return 'busy';
    if (b.blockReason === 'machine_fault' || b.blockReason === 'estop') return 'fault';
    if (b.blockReason === 'paused' || b.blockReason === 'sale_disabled') return 'off';
    return 'down';
  }

  /** Ước tính số giây nữa khoang trống. null nếu không đoán được (khách chưa bắt đầu, khoang hỏng). */
  function freeInS(b) {
    var s = b.session, m = b.machine || {};
    if (s && s.state === 'WASHING') return s.remainingS > 0 ? s.remainingS : null;
    if (!s && b.blockReason === 'machine_busy' && m.remainingS > 0) return m.remainingS;
    return null;
  }

  function summary(b) {
    var s = b.session;
    return {
      no: b.no, name: b.name || ('Khoang ' + b.no), status: status(b), reason: s ? null : (b.blockReason || null), models: b.models || [],
      remainingS: freeInS(b), plate: s && s.plateNumber || null,
      waitPlate: !s && b.salesOpen && b.detected && !b.detected.entrance ? b.detected.plateNumber : null, visitCode: s && s.visitCode || null, state: s ? s.state : null,
      washModel: s ? s.washModel : null, stageName: s && s.stage ? s.stage.name : (s && s.stepName) || null, hasSession: !!s
    };
  }

  /** Hai khoang bán cùng một gói chỉ khi cùng giá và cùng tùy chọn. Khác giá thì không gộp, để khách không bị đổi giá sau khi chọn khoang. */
  function samePkg(a, b) { return a.price === b.price && JSON.stringify(a.options || []) === JSON.stringify(b.options || []); }

  function union(bays, field) {
    var out = [];
    bays.forEach(function (b) { (b[field] || []).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); }); });
    return out;
  }

  /** Khoang đang trống hoặc đang bận phục vụ, tức là còn bán được trong ngày. Khoang hỏng, ngưng bán, mất kết nối thì không. */
  function inService(b) { return !b.startError && (b.salesOpen || !!b.session || !!BUSY[b.blockReason]); }

  /** Trạng thái "sảnh": chưa khách nào chọn khoang. Cùng dạng với trạng thái một kiosk để app.js dùng lại màn hình cũ. */
  function lobby(raw) {
    var all = raw.bays || [], live = all.filter(inService), src = live.length ? live : all.filter(function (b) { return !b.startError; });
    var first = src[0] || {}, seen = {}, packages = [], owner = 'off', det = null;
    src.forEach(function (b) {
      (b.packages || []).forEach(function (p) {
        var k = pkgKey(p), have = seen[k];
        if (have) { if (samePkg(have, p)) have.bays.push(b.no); return; }
        var c = {}, f; for (f in p) c[f] = p[f];
        c.bays = [b.no]; seen[k] = c; packages.push(c);
      });
      if ((OWNER_RANK[b.ownerInfo] || 0) > OWNER_RANK[owner]) owner = b.ownerInfo;
    });
    // Các xe đã vào làn và đang chờ, xe tới trước đứng trước (ANPR-13). bay là khoang giữ lần đọc này, để mua ở khoang khác thì chuyển sang (ANPR-12).
    var waiting = [];
    all.forEach(function (b) {
      // Khoang hỏng hoặc tạm ngưng: vẫn chào xe, nhưng mời sang khoang khác (laneOpen = false). Khoang đang bận thì chờ khoang trống.
      if (!b.detected || b.session || (!b.salesOpen && BUSY[b.blockReason])) return;
      var c = {}; for (var f in b.detected) c[f] = b.detected[f]; c.bay = b.no; c.laneOpen = !!b.salesOpen; waiting.push(c);
    });
    waiting.sort(function (a, b) { return time(a.capturedAt) - time(b.capturedAt) || a.bay - b.bay; });
    det = waiting[0];
    var anyFree = all.some(function (b) { return !!b.salesOpen; });
    var out = {
      shared: true, bayNo: 0, bays: all.map(summary), bayButtons: !!raw.bayButtons, version: raw.version, deviceOwner: raw.deviceOwner,
      now: first.now, demo: all.some(function (b) { return b.demo; }), simulator: all.some(function (b) { return b.simulator; }), webPreview: first.webPreview,
      stationName: first.stationName, hotline: first.hotline, bayName: '', packages: packages, models: union(src, 'models'),
      vehicleTypes: ['motorcycle', 'car', 'commercial'].filter(function (v) { return union(src, 'vehicleTypes').indexOf(v) >= 0; }),
      methods: first.methods || [], ownerInfo: owner, anpr: src.some(function (b) { return b.anpr !== false; }),
      backendOnline: src.some(function (b) { return b.backendOnline; }), salesOpen: anyFree, allBusy: !anyFree && live.length > 0,
      blockReason: live.length ? null : ((all.filter(function (b) { return b.blockReason; })[0] || {}).blockReason || 'no_config')
    };
    out.waiting = waiting;
    if (det) out.detected = det;
    return out;
  }

  /** Trạng thái cho màn hình. bayNo = 0: sảnh; khác 0: đang phục vụ khách của khoang đó. */
  function view(raw, bayNo) {
    var b = bayNo ? find(raw, bayNo) : null;
    if (!b) return lobby(raw);
    var out = {}, k; for (k in b) out[k] = b[k];
    delete out.detected;          // biển số camera đọc lúc này là của xe sau, không phải của khách đang trả tiền
    out.shared = true; out.bayNo = b.no; out.bayLabel = b.name || ('Khoang ' + b.no); out.bays = (raw.bays || []).map(summary);
    out.bayButtons = !!raw.bayButtons; out.deviceOwner = raw.deviceOwner;
    if (b.startError) delete out.startError;
    return out;
  }
  function find(raw, no) { return (raw.bays || []).filter(function (b) { return b.no === no; })[0] || null; }

  /** Các khoang cho gói này: khoang nào trống, nên mời khoang nào, không trống thì khoảng bao lâu nữa có chỗ. */
  function choices(snap, pkg, preferred) {
    var sells = (pkg && pkg.bays) || [];
    var list = (snap.bays || []).map(function (b) { return { bay: b, sells: sells.indexOf(b.no) >= 0, ok: sells.indexOf(b.no) >= 0 && b.status === 'free' }; });
    var free = list.filter(function (x) { return x.ok; }).map(function (x) { return x.bay.no; });
    var next = null;
    list.forEach(function (x) { if (x.sells && !x.ok && x.bay.remainingS != null && (!next || x.bay.remainingS < next.remainingS)) next = x.bay; });
    // Camera của khoang nào vừa thấy xe thì ưu tiên khoang đó, nếu không thì số nhỏ nhất đang trống.
    return { list: list, suggested: free.indexOf(preferred) >= 0 ? preferred : (free[0] || 0), next: free.length ? null : next };
  }

  /** Khoang rảnh sớm nhất trong cả trạm, để báo khi mọi khoang đang bận. */
  function soonest(snap) {
    return (snap.bays || []).reduce(function (a, b) { return b.remainingS != null && (!a || b.remainingS < a.remainingS) ? b : a; }, null);
  }

  /** Mở lại lượt của một khoang từ sơ đồ: 3 số cuối biển số, hoặc 3 số cuối mã lượt. Để người đứng sau không bấm nhầm lượt của khách khác. */
  function codeOk(bay, code) {
    var c = digits(code), p = digits(bay && bay.plate), v = digits(bay && bay.visitCode);
    return c.length === 3 && ((p.length >= 3 && p.slice(-3) === c) || (v.length >= 3 && v.slice(-3) === c));
  }

  var api = { view: view, find: find, choices: choices, soonest: soonest, codeOk: codeOk, status: status, summary: summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Station = api;
})(typeof window !== 'undefined' ? window : null);
