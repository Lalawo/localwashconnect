'use strict';
/*
 * Chạy trong màn hình kiosk của trang quét biển số (không nằm trong APK). Làm hai việc:
 *  - báo cho trang ngoài biết mỗi xe đang ở bước nào (SCAN-06),
 *  - khi bật "Tự bấm thay khách": bấm đúng các nút khách sẽ bấm, rồi tua nhanh phần rửa (SCAN-07).
 * Chỉ bấm nút có sẵn trên màn hình, không đi tắt qua bước nào.
 */
(function (root) {
  var NAME = 'TRAN VAN BINH', PHONE = '0912345678';

  /** Bước của một lượt, cùng số với thanh 6 bước trên màn hình; -1 là lượt không thành. */
  function stepOf(state) {
    if (state === 'CREATING' || state === 'AWAITING_PAYMENT' || state === 'PAID') return 3;
    if (state === 'SELF_READY' || state === 'POSITIONING' || state === 'WASHING' || state === 'RECOVERING') return 4;
    return state === 'COMPLETED' ? 5 : -1;
  }

  /**
   * Nút khách sẽ bấm tiếp theo, hoặc null nếu không có gì để bấm.
   * has(chọn) cho biết nút có trên màn hình và bấm được không. c nhớ việc đã làm cho khách hiện tại.
   */
  function nextTap(has, c) {
    function b(act, id) { return '#main [data-act="' + act + '"]' + (id ? '[data-id="' + id + '"]' : ''); }
    if (c.carWaiting && !has(b('demoPay')) && has('[data-act="minimize"]')) return '[data-act="minimize"]';
    if (has(b('plateYes'))) { c.typed = 0; c.model = c.pkg = false; return b('plateYes'); }
    if (has(b('okey')) || has(b('ownerOk'))) {
      var n = c.typed || 0;
      if (n > NAME.length + PHONE.length) return b('ownerOk');
      c.typed = n + 1;
      if (n < NAME.length) return b('okey', NAME[n] === ' ' ? 'SP' : NAME[n]);
      return n === NAME.length ? b('ofield', 'phone') : b('okey', PHONE[n - NAME.length - 1]);
    }
    if (has(b('vtype'))) return has(b('vtype', c.motorcycle ? 'motorcycle' : 'car')) ? b('vtype', c.motorcycle ? 'motorcycle' : 'car') : b('vtype');
    if (!c.model && has(b('model', 'AUTOMATIC_WASH'))) { c.model = true; return b('model', 'AUTOMATIC_WASH'); }
    if (!c.pkg && has(b('pkg'))) { c.pkg = true; return has(b('pkg', 'STANDARD')) ? b('pkg', 'STANDARD') : b('pkg'); }
    var rest = [b('toContact'), b('bayOk'), b('demoPay'), b('selfStart'), b('stageDone') + '.big', b('rate', '5') + ':not(.on)'];
    for (var i = 0; i < rest.length; i++) if (has(rest[i])) return rest[i];
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { nextTap: nextTap, stepOf: stepOf, NAME: NAME, PHONE: PHONE }; return; }
  if (!root.LWC_SIM || root.parent === root) return;

  var doc = root.document, sims = root.LWC_SIM.bays || [root.LWC_SIM], on = false, front = '', customer = {}, sent = {}, stages = {}, nextAt = 0, dot = doc.createElement('div');
  dot.setAttribute('style', 'position:fixed;z-index:99;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,210,63,.55);border:4px solid #ffd23f;pointer-events:none;display:none');
  doc.body.appendChild(dot);
  function find(sel) { var l = doc.querySelectorAll(sel); for (var i = 0; i < l.length; i++) if (!l[i].disabled) return l[i]; return null; }
  function tell(m) {
    var key = m.plate, val = JSON.stringify(m);
    if (!key || sent[key] === val) return;
    sent[key] = val; m.type = 'lwc-step'; root.parent.postMessage(m, '*');
  }

  function report(bays) {
    bays.forEach(function (b, i) {
      var s = b.session;
      if (s && s.plateNumber) tell({ plate: s.plateNumber, bay: b.no || b.bayNo || i + 1, step: stepOf(s.state), note: s.state === 'WASHING' ? (s.stage && s.stage.name) || s.stepName || '' : '' });
    });
    var step = doc.querySelector('#main .stepbar .on b'), n = step ? parseInt(step.textContent, 10) - 1 : -1, p = doc.querySelector('#main .plate');
    if (n === 1 && p) front = p.textContent.replace(/[^0-9A-Z]/g, '');
    if ((n === 1 || n === 2) && front && !bays.some(function (b) { return b.session && b.session.plateNumber === front; })) tell({ plate: front, step: n });
  }

  /** Mỗi công đoạn chạy thật vài giây cho khách xem, rồi tua tới gần cuối. */
  function hurry(bays, t) {
    bays.forEach(function (b, i) {
      var s = b.session, key = s && s.state === 'WASHING' ? s.visitCode + ':' + (s.stage ? s.stage.seq : 'may') : '';
      if (!stages[i] || stages[i].key !== key) stages[i] = { key: key, at: t };
      else if (key && !stages[i].done && t - stages[i].at > (s.stage ? 3000 : 9000)) { stages[i].done = true; if (s.stage) sims[i].test.skipStage(); else sims[i].test.skipWash(); }
      // Bước khách tự làm: khách ở khoang bấm nút tại khoang báo xong, như trạm có nút bấm riêng (BTN-01).
      else if (key && stages[i].done && s.stage && s.stage.controlType === 'MANUAL' && t - stages[i].at > 8000) { stages[i].at = t; sims[i].test.pressStart(); }
    });
  }

  root.setInterval(function () {
    var snap = JSON.parse(root.Kiosk.snapshot()), bays = snap.bays || [snap], t = Date.now();
    report(bays);
    if (!on) return;
    hurry(bays, t);
    if (t < nextAt) return;
    customer.carWaiting = bays.some(function (b) { return !b.session && b.detected; });
    customer.motorcycle = /^\d\d[A-Z]\d{6}$/.test(front);
    var sel = nextTap(function (q) { return !!find(q); }, customer), el = sel && find(sel);
    if (!el) return;
    var typing = sel.indexOf('okey') > 0, r = el.getBoundingClientRect();
    dot.style.left = r.left + r.width / 2 + 'px'; dot.style.top = r.top + r.height / 2 + 'px'; dot.style.display = 'block';
    nextAt = t + (typing ? 90 : 2600);
    root.setTimeout(function () { var e = on && find(sel); if (e) e.click(); if (!typing) dot.style.display = 'none'; }, typing ? 60 : 900);
  }, 100);

  root.addEventListener('message', function (e) {
    var m = e.data;
    if (e.source !== root.parent || !m) return;
    if (m.type === 'lwc-auto') { on = !!m.on; dot.style.display = 'none'; nextAt = Date.now() + 1200; }
    if (m.type === 'lwc-scan') { delete sent[m.plate]; nextAt = Date.now() + 1800; } // để người xem kịp thấy biển số
  });
  root.parent.postMessage({ type: 'lwc-ready' }, '*');
})(typeof window !== 'undefined' ? window : null);
