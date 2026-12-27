/*
 * BẢN WEB: khung "App của khách" cho thấy lượt rửa hiện trên app của chủ xe như thế nào (WEB-10). Không nằm trong APK.
 * Chỉ xem trước: app khách thật của WashConnect hiện có danh sách lượt rửa, chưa có báo "xe vừa vào trạm" theo thời gian thực.
 */
(function (root) {
  'use strict';
  var STEP = { CREATING: 1, AWAITING_PAYMENT: 1, PAID: 2, SELF_READY: 2, POSITIONING: 2, WASHING: 3, COMPLETED: 4 };
  var STOPPED = { CANCELLED: 'Đã hủy, chưa trừ tiền', EXPIRED: 'Hết giờ trả tiền', FAULTED: 'Máy gặp sự cố, trạm sẽ hoàn tiền', ABANDONED: 'Chưa rửa, tiền được giữ lại', ERROR: 'Chưa tạo được lượt' };
  /**
   * Theo dõi xe của khách có app. visits: các lượt đang có, mới nhất ở đầu. snaps: [{ bay, snap }] của từng khoang.
   * Xe chưa có trong app thì không tạo gì: trạm không biết báo cho ai.
   */
  function track(visits, snaps, now) {
    var out = visits.slice();
    function put(plate, bay, change) {
      var i = -1, k;
      for (k = 0; k < out.length; k++) if (out[k].plate === plate && !out[k].closed) { i = k; break; }
      if (i < 0) { if (!change) return; out.unshift({ plate: plate, bay: bay, at: now, step: 0, name: '', times: [now] }); i = 0; }
      var v = {}; for (k in out[i]) v[k] = out[i][k];
      v.times = v.times.slice(); change(v); out[i] = v;
    }
    snaps.forEach(function (x) {
      var d = x.snap.detected, s = x.snap.session;
      if (d && d.registered) put(d.plateNumber, d.entrance ? 0 : x.bay, function (v) { v.shown = d.displayPlate || v.shown; if (d.customerName) v.name = d.customerName; });
      if (!s || !s.registered || !s.plateNumber) return;
      if (out.some(function (v) { return v.id === s.id && v.closed; })) return;
      put(s.plateNumber, x.bay, function (v) {
        var n = STEP[s.state];
        v.id = s.id; v.bay = x.bay; v.pack = s.packageName; v.amount = s.amount; v.left = s.state === 'WASHING' ? s.remainingS : null;
        if (n === undefined) { if (STOPPED[s.state]) { v.stopped = STOPPED[s.state]; v.closed = true; } return; }
        for (var k = v.step + 1; k <= n; k++) v.times[k] = now;
        v.step = Math.max(v.step, n);
        if (n === 4) v.closed = true;
      });
    });
    return out.slice(0, 6);
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { track: track }; return; }

  var doc = root.document, SIM = root.LWC_SIM, visits = [], html = '', open = false, news = false;
  var box = doc.createElement('aside'), btn = doc.createElement('button');
  box.id = 'khach'; box.className = 'hidden'; btn.type = 'button'; btn.id = 'khachOpen'; btn.innerHTML = '<i></i>App của khách';
  doc.body.appendChild(box);
  doc.querySelector('footer').insertBefore(btn, doc.getElementById('camOpen'));
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function two(n) { return ('0' + n).slice(-2); }
  function clock(t) { var d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function vnd(n) { return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' đ'; }
  function plate(v) { var m = /^(\d{2}[A-Z]{1,2}|\d{2}[A-Z]\d)(\d{3})(\d{2})$/.exec(v.plate); return v.shown || (m ? m[1] + '-' + m[2] + '.' + m[3] : v.plate); }
  function row(v, k, text) { return '<li class="' + (v.step > k ? 'done' : v.step === k ? 'on' : '') + '"><b>' + (v.times[k] ? clock(v.times[k]) : '') + '</b><span>' + text + '</span></li>'; }
  function draw() {
    var v = visits[0], body;
    if (!v) body = '<p>Chưa có xe nào của khách có app vào trạm.</p><p>Bật camera rồi bấm ảnh mẫu <b>Ô tô khách quen</b> để xem app tự cập nhật.</p>';
    else body = '<div class="kp1">' + esc(plate(v)) + '</div><p>' + esc(v.name) + '</p><ul>' +
      row(v, 0, 'Xe vào trạm' + (v.bay ? ', khoang ' + v.bay : '')) +
      row(v, 1, v.pack ? esc(v.pack) + ', ' + vnd(v.amount) : 'Chọn dịch vụ') +
      row(v, 2, v.step >= 2 ? 'Đã thanh toán' : 'Thanh toán') +
      row(v, 3, 'Đang rửa' + (v.step === 3 && v.left > 0 ? ', còn ' + Math.floor(v.left / 60) + ':' + two(Math.round(v.left % 60)) : '')) +
      row(v, 4, 'Rửa xong, đã lưu vào lịch sử') + '</ul>' + (v.stopped ? '<p class="stopped">' + v.stopped + '</p>' : '');
    var next = '<header>App của khách <button type="button">Đóng</button></header><div class="kb">' + body + '</div><footer>Xem trước. App khách thật hiện chỉ có lịch sử lượt rửa.</footer>';
    if (next !== html) { html = next; box.innerHTML = next; box.querySelector('button').onclick = function () { show(false); }; }
    btn.className = news && !open ? 'news' : '';
  }
  function show(on) { open = on; news = false; if (on) box.classList.remove('hidden'); else box.classList.add('hidden'); draw(); }
  btn.onclick = function () { show(!open); };
  root.setInterval(function () {
    var before = visits.map(function (v) { return v.plate + v.step + (v.closed ? 'x' : ''); }).join();
    var snaps = SIM.bays ? SIM.bays.map(function (x, i) { return { bay: i + 1, snap: x.snapshot() }; }) : [{ bay: SIM.snapshot().bayNo, snap: SIM.snapshot() }];
    visits = track(visits, snaps, Date.now());
    if (visits.map(function (v) { return v.plate + v.step + (v.closed ? 'x' : ''); }).join() !== before) news = true;
    draw();
  }, 500);
  draw();
})(typeof window !== 'undefined' ? window : null);
