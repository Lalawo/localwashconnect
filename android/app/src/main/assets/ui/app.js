'use strict';
/* Giao diện kiosk. Chỉ hiển thị và gửi "ý định" của khách; mọi quyết định (tiền, máy) nằm ở Agent (Java). */
(function () {
  var K = window.Kiosk;
  var $ = function (id) { return document.getElementById(id); };
  var main = $('main');
  var snap = {};
  var ui = { screen: 'attract', pkgId: null, opts: {}, plate: '', phone: '', field: 'plate', lastTouch: Date.now(), pin: '', staffPin: null };
  var lastHtml = '';
  var IDLE_BACK_S = 60;

  // ---------- Cỡ chữ và bố cục theo màn hình ----------
  // Một "đơn vị" (--u) được tính sao cho màn hình ngang luôn có ít nhất 150 x 100 đơn vị, màn hình dọc 77 x 146.
  // Nhờ vậy cùng một giao diện vừa với màn hình kiosk, máy tính bảng lẫn điện thoại, ngang hay dọc.
  function fit() {
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return;
    var portrait = h > w * 1.05;
    var u = portrait ? Math.min(w / 77, h / 146) : Math.min(w / 150, h / 100);
    u = Math.max(u, Math.min(4.6, w / (portrait ? 77 : 150))); // màn hình quá thấp: giữ chữ đọc được, phần thừa thì cuộn
    var root = document.documentElement;
    root.style.setProperty('--u', u.toFixed(3) + 'px');
    if (portrait) root.classList.add('portrait'); else root.classList.remove('portrait');
  }
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', function () { setTimeout(fit, 250); });

  var SVG_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l9 10h-5.6V21H8.6v-8.5H3z"/></svg>';
  var SVG_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.5l9-10h-5.6V3H8.6v8.5H3z"/></svg>';
  var SVG_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M6.5 10.2h11v3.6h-11z" fill="#06224a"/></svg>';

  var METHOD_NAMES = { vietqr: 'Ngân hàng (VietQR)', momo: 'MoMo', zalopay: 'ZaloPay', vnpay: 'VNPay' };
  var METHOD_TABS = { vietqr: 'Ngân hàng<span class="wideonly"> (VietQR)</span>' };
  var BLOCK = {
    no_config: ['Đang kết nối máy chủ', 'Vui lòng chờ trong giây lát'],
    paused: ['Tạm ngưng phục vụ', 'Xin lỗi quý khách vì sự bất tiện'],
    sale_disabled: ['Tạm ngưng phục vụ', 'Trạm đang tạm ngưng bán'],
    plc_offline: ['Tạm ngưng phục vụ', 'Mất kết nối với máy rửa'],
    machine_fault: ['Máy đang gặp sự cố', 'Nhân viên đang xử lý'],
    estop: ['Máy đang dừng khẩn cấp', 'Vui lòng liên hệ nhân viên'],
    maintenance: ['Máy đang bảo trì', 'Vui lòng quay lại sau'],
    machine_busy: ['Máy đang rửa', 'Vui lòng chờ xe phía trước rửa xong'],
    backend_offline: ['Tạm ngưng nhận thanh toán', 'Mất kết nối mạng, không xác nhận được tiền'],
    no_payment_method: ['Tạm ngưng phục vụ', 'Trạm chưa cấu hình cách nhận tiền']
  };
  var FAIL = {
    backend_offline: 'Mất kết nối mạng. Quý khách chưa bị trừ tiền.',
    BAY_BUSY: 'Máy đang có lượt rửa khác. Vui lòng thử lại sau.',
    SALES_DISABLED: 'Trạm đang tạm ngưng bán.',
    PRICE_MISMATCH: 'Giá vừa được cập nhật. Vui lòng chọn lại gói.'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function vnd(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' đ'; }
  function mmss(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.add('hidden'); }, 4000); }
  function pkg() { return (snap.packages || []).filter(function (p) { return String(p.id) === String(ui.pkgId); })[0]; }
  function total() {
    var p = pkg(); if (!p) return 0;
    return p.price + (p.options || []).reduce(function (a, o) { return a + (ui.opts[o.code] ? o.price : 0); }, 0);
  }
  function resetLocal() { ui.screen = 'attract'; ui.pkgId = null; ui.opts = {}; ui.plate = ''; ui.phone = ''; ui.field = 'plate'; ui.plateTouched = false; ui.plateFromCamera = false; }

  // ---------- QR ----------
  var qrCache = { text: null, svg: '' };
  function qrSvg(text) {
    if (!text) return '';
    if (qrCache.text === text) return qrCache.svg;
    try {
      var q = qrcode(0, 'M'); q.addData(text); q.make();
      qrCache = { text: text, svg: q.createSvgTag({ scalable: true, margin: 2 }) };
    } catch (e) { qrCache = { text: text, svg: '<p>Không tạo được mã QR</p>' }; }
    return qrCache.svg;
  }

  // ---------- Màn hình ----------
  function steps3(n) {
    var names = ['1. Chọn gói', '2. Thanh toán', '3. Rửa xe'];
    return '<div class="steps3">' + names.map(function (t, i) { return '<div class="' + (i === n ? 'on' : '') + '">' + t + '</div>'; }).join('') + '</div>';
  }

  function vAttract() {
    if (snap.blockReason) {
      var b = BLOCK[snap.blockReason] || ['Tạm ngưng phục vụ', ''];
      var extra = snap.blockReason === 'machine_busy' && snap.machine && snap.machine.remainingS > 0 ? '<p class="sub">Còn khoảng ' + Math.ceil(snap.machine.remainingS / 60) + ' phút</p>' : '';
      return '<div class="center"><div class="icon">⏳</div><h1>' + b[0] + '</h1><p class="sub">' + b[1] + '</p>' + extra + '</div>';
    }
    var d = snap.detected;
    var hello = d ? '<p class="sub">Xin chào' + (d.customerName ? ' ' + esc(d.customerName) : '') + '</p><div class="plate">' + esc(d.displayPlate || d.plateNumber) + '</div>' : '';
    return '<div class="center" data-act="start">' + hello + '<h1>Rửa xe tự động</h1><p class="sub">Chọn gói · Quét mã trả tiền · Máy tự rửa</p>' +
      '<button class="big pulse mt4" data-act="start">Chạm để bắt đầu</button>' +
      '<p class="small mt4">' + esc(snap.bayName || '') + '</p></div>';
  }

  function vPackages() {
    var ps = (snap.packages || []).slice().sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0) || a.price - b.price; });
    var cards = ps.map(function (p) {
      var steps = (p.steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
      return '<div class="pkg ' + (String(p.id) === String(ui.pkgId) ? 'sel' : '') + '" data-act="pkg" data-id="' + esc(p.id) + '">' +
        '<div class="name">' + esc(p.name) + '</div><div class="price">' + vnd(p.price) + '</div>' +
        (p.durationSeconds ? '<div class="dur">Khoảng ' + Math.ceil(p.durationSeconds / 60) + ' phút</div>' : '') +
        (steps ? '<ul>' + steps + '</ul>' : (p.description ? '<p>' + esc(p.description) + '</p>' : '')) + '</div>';
    }).join('');
    var p = pkg();
    var opts = p && (p.options || []).length ? '<div class="opts">' + p.options.map(function (o) {
      return '<div class="opt ' + (ui.opts[o.code] ? 'sel' : '') + '" data-act="opt" data-id="' + esc(o.code) + '">' + (ui.opts[o.code] ? '✓ ' : '+ ') + esc(o.name) + ' · ' + vnd(o.price) + '</div>';
    }).join('') + '</div>' : '';
    return steps3(0) + '<h2>Chọn gói rửa</h2><div class="pkgs">' + cards + '</div>' + opts +
      '<div class="row end"><button class="ghost" data-act="home">Quay lại</button>' +
      '<div class="total">' + (p ? 'Tổng: ' + vnd(total()) : '') + '</div>' +
      '<button class="ok" data-act="toContact" ' + (p ? '' : 'disabled') + '>Tiếp tục</button></div>';
  }

  function vContact() {
    var rows = ui.field === 'plate' ? ['1234567890', 'ABCDEFGHKL', 'MNPRSTUVXY'] : ['1234567890'];
    var keys = rows.map(function (r) { return r.split('').map(function (c) { return '<button data-act="key" data-id="' + c + '">' + c + '</button>'; }).join(''); }).join('') +
      '<button class="wide" data-act="key" data-id="DEL">⌫ Xóa</button>';
    var d = snap.detected;
    var note = d && ui.plateFromCamera && ui.plate === d.plateNumber
      ? '<p class="small">📷 Camera đã đọc biển số xe của quý khách. Nếu sai, chạm vào ô biển số để sửa.</p>'
      : '<p class="small">Để trạm gửi lại tiền hoặc lượt rửa cho đúng quý khách nếu máy gặp sự cố.</p>';
    return steps3(0) + '<h2>Biển số xe và số điện thoại <span class="small">(không bắt buộc)</span></h2>' + note +
      '<div class="row fields"><div class="fcol"><div class="label">Biển số xe</div><div class="field ' + (ui.field === 'plate' ? 'sel' : '') + '" data-act="field" data-id="plate">' + (esc(ui.plate) || '<em>Ví dụ 51A12345</em>') + '</div></div>' +
      '<div class="fcol"><div class="label">Số điện thoại</div><div class="field ' + (ui.field === 'phone' ? 'sel' : '') + '" data-act="field" data-id="phone">' + (esc(ui.phone) || '<em>Ví dụ 0901234567</em>') + '</div></div></div>' +
      '<div class="keys">' + keys + '</div><div class="grow"></div>' +
      '<div class="row end"><button class="ghost" data-act="toPackages">Quay lại</button><div class="total">Tổng: ' + vnd(total()) + '</div>' +
      '<button class="ok" data-act="pay">' + (ui.plate || ui.phone ? 'Thanh toán' : 'Bỏ qua, thanh toán') + '</button></div>';
  }

  function vPay(s) {
    var p = s.payment || {};
    var method = p.method || s.method || 'vietqr';
    var tabs = (snap.methods || []).length > 1 ? '<div class="methods">' + snap.methods.map(function (m) {
      return '<button class="method ' + (m === method ? 'sel' : '') + '" data-act="method" data-id="' + esc(m) + '">' + (METHOD_TABS[m] || esc(METHOD_NAMES[m] || m)) + '</button>';
    }).join('') + '</div>' : '';
    var how = method === 'vietqr'
      ? 'Mở app ngân hàng bất kỳ, quét mã. Số tiền và nội dung đã điền sẵn, xin đừng sửa.'
      : method === 'vnpay' ? 'Mở camera điện thoại hoặc app ngân hàng có VNPAY-QR, quét mã để thanh toán.'
      : 'Mở app ' + (METHOD_NAMES[method] || method) + ' và quét mã để thanh toán.';
    var kv = method === 'vietqr' && p.accountNumber ? '<div class="kv"><span>Ngân hàng</span><b>' + esc(p.bankName || '') + '</b><span>Số tài khoản</span><b>' + esc(p.accountNumber) + '</b>' +
      '<span>Chủ tài khoản</span><b>' + esc(p.accountName || '') + '</b><span>Nội dung</span><b>' + esc(p.transferContent || '') + '</b></div>' : '';
    var demo = snap.demo ? '<button class="bad" data-act="demoPay">THỬ: giả lập tiền về</button>' : '';
    var qrNote = snap.demo ? '<p class="qrnote">Mã QR mẫu của chế độ thử, không dùng để trả tiền</p>' : '';
    return steps3(1) + '<div class="pay panel"><div class="qrbox"><div class="qr">' + qrSvg(p.qrString) + '</div>' + qrNote + '</div>' +
      '<div class="info">' + tabs + '<div>Gói ' + esc(s.packageName) + '</div><div class="amount">' + vnd(s.amount) + '</div>' +
      '<p>' + how + '</p>' + kv +
      '<p class="small">Màn hình tự chuyển khi tiền về, thường mất vài giây.</p>' +
      '<div class="count">Mã hết hạn sau <b>' + mmss(s.expiresInS) + '</b></div>' +
      '<div class="row paybtns"><button class="quiet" data-act="cancel">Hủy</button>' + demo + '</div></div></div>';
  }

  function vPositioning(s) {
    var pos = s.position;
    var msg = pos === 2 ? [SVG_STOP, 'DỪNG LẠI', 'stop', 'Giữ nguyên vị trí, máy sắp rửa'] : pos === 3 ? [SVG_DOWN, 'LÙI LẠI', '', 'Lùi xe chậm lại một chút'] : [SVG_UP, 'TIẾN LÊN', '', 'Lái xe chậm vào khoang rửa'];
    return '<div class="center"><p class="sub">✓ Đã nhận thanh toán ' + vnd(s.amount) + '</p><div class="arrow ' + msg[2] + '">' + msg[0] + '</div><div class="posmsg ' + msg[2] + '">' + msg[1] + '</div>' +
      '<p class="sub">' + msg[3] + '</p><div class="tips"><div>Gập gương</div><div>Đóng kín cửa kính</div><div>Hạ ăng-ten</div><div>Về số N, nhả phanh tay theo hướng dẫn tại trạm</div></div>' +
      '<p class="small mt3">Còn ' + mmss(s.positioningLeftS) + ' để vào vị trí</p></div>';
  }

  var washTotal = 0;
  function vWashing(s) {
    if (s.remainingS > washTotal) washTotal = s.remainingS;
    var pct = washTotal > 0 ? Math.min(100, Math.max(3, 100 - (s.remainingS / washTotal) * 100)) : 5;
    return '<div class="center"><h2>Đang rửa xe · ' + esc(s.packageName) + '</h2>' +
      '<div class="remain">' + (s.remainingS > 0 ? mmss(s.remainingS) : '…') + '</div>' +
      '<p class="sub">' + esc(s.stepName || 'Máy đang chạy') + '</p>' +
      '<div class="bar"><i style="width:' + pct.toFixed(0) + '%"></i></div>' +
      '<p class="sub">Vui lòng ngồi trong xe, không mở cửa.</p>' +
      '<p class="small">Khẩn cấp: bấm nút đỏ DỪNG KHẨN CẤP tại trạm hoặc bấm còi.</p>' +
      '<button class="ghost mt2" data-act="softStop">Yêu cầu dừng</button></div>';
  }

  function vDone(s) {
    var stars = [1, 2, 3, 4, 5].map(function (n) { return '<button class="' + (s.stars >= n ? 'on' : '') + '" data-act="rate" data-id="' + n + '">★</button>'; }).join('');
    return '<div class="center"><div class="icon">✅</div><h1>Rửa xong, mời lái xe ra</h1><p class="sub">Cảm ơn quý khách. Hẹn gặp lại!</p>' +
      '<p class="mt3">' + (s.stars ? 'Cảm ơn quý khách đã đánh giá.' : 'Quý khách hài lòng chứ?') + '</p><div class="stars">' + stars + '</div>' +
      '<p class="small">Chưa hài lòng? Gọi ' + esc(snap.hotline || 'nhân viên trạm') + '</p></div>';
  }

  function vResult(s) {
    var st = s.state, t, d, icon = '⚠️';
    var contact = s.hasContact ? 'Trạm sẽ liên hệ quý khách qua thông tin đã nhập.' : 'Vui lòng gọi hotline và đọc mã lượt để được hỗ trợ.';
    var code = s.visitCode ? '<p class="sub">Mã lượt: <b>' + esc(s.visitCode) + '</b></p>' : '';
    if (st === 'FAULTED') { t = 'Xin lỗi, máy gặp sự cố'; d = 'Số tiền ' + vnd(s.amount) + ' của quý khách đã được ghi nhận để hoàn lại hoặc rửa lại. ' + contact; }
    else if (st === 'ABANDONED') { t = 'Lượt rửa chưa thực hiện'; d = 'Xe chưa vào vị trí. Số tiền ' + vnd(s.amount) + ' được giữ lại cho quý khách. ' + contact; }
    else if (st === 'EXPIRED') { t = 'Mã thanh toán đã hết hạn'; d = 'Nếu quý khách đã chuyển tiền, trạm sẽ ghi nhận và hoàn lại. Vui lòng gọi hotline.'; icon = '⌛'; }
    else if (st === 'CANCELLED') { t = 'Đã hủy'; d = 'Quý khách chưa bị trừ tiền.'; icon = '↩️'; code = ''; }
    else { t = 'Chưa tạo được lượt rửa'; d = FAIL[s.failReason] || s.failMessage || 'Vui lòng thử lại.'; code = ''; }
    return '<div class="center"><div class="icon">' + icon + '</div><h1>' + t + '</h1><p class="sub">' + esc(d) + '</p>' + code +
      '<p class="sub">Hotline: <b>' + esc(snap.hotline || '') + '</b></p><button class="ghost mt3" data-act="dismiss">Về màn hình chính (' + (s.resultLeftS || 0) + ')</button></div>';
  }

  function vWait(text) { return '<div class="center"><div class="icon pulse">💧</div><h2>' + text + '</h2></div>'; }

  function view() {
    if (snap.setup) return '<div class="center"><h1>Chào mừng</h1><p class="sub">Thiết bị chưa được cài đặt.</p><button class="big" data-act="setup">Cài đặt kiosk</button><p class="small mt3">Phiên bản ' + esc(snap.version) + '</p></div>';
    if (snap.startError) return '<div class="center"><div class="icon">⚠️</div><h1>Không khởi động được</h1><p class="sub">' + esc(snap.startError) + '</p><p class="small">Giữ góc trên bên trái 3 giây để mở cài đặt.</p></div>';
    var s = snap.session;
    if (s) {
      if (ui.screen !== 'attract') resetLocal();
      switch (s.state) {
        case 'CREATING': return vWait('Đang tạo mã thanh toán…');
        case 'RECOVERING': return vWait('Đang kiểm tra lại máy rửa…');
        case 'AWAITING_PAYMENT': return vPay(s);
        case 'PAID': return vWait('Đã nhận thanh toán. Đang khởi động máy…');
        case 'POSITIONING': return vPositioning(s);
        case 'WASHING': return vWashing(s);
        case 'COMPLETED': return vDone(s);
        default: return vResult(s);
      }
    }
    washTotal = 0;
    if (snap.blockReason && ui.screen !== 'attract') resetLocal();
    if (ui.screen === 'packages') return vPackages();
    if (ui.screen === 'contact') return vContact();
    return vAttract();
  }

  function render() {
    var html = view();
    if (html !== lastHtml) { main.innerHTML = html; lastHtml = html; }
    $('station').textContent = snap.stationName || 'Washconnect';
    $('hotline').textContent = snap.hotline || '—';
    var b = $('banner'), bt = $('bannerText');
    if (snap.webPreview) { bt.textContent = 'BẢN THỬ TRÊN WEB · MÁY CHỦ VÀ MÁY RỬA ĐỀU GIẢ LẬP · KHÔNG THU TIỀN THẬT'; b.classList.remove('hidden'); }
    else if (snap.demo) { bt.textContent = 'CHẾ ĐỘ THỬ · KHÔNG THU TIỀN THẬT' + (snap.simulator ? ' · MÁY RỬA GIẢ LẬP' : ' · MÁY RỬA THẬT'); b.classList.remove('hidden'); }
    else if (snap.simulator) { bt.textContent = 'MÁY RỬA GIẢ LẬP · CHƯA NỐI MÁY THẬT'; b.classList.remove('hidden'); }
    else b.classList.add('hidden');
    if (snap.notice && snap.notice !== render.n) toast(snap.notice);
    render.n = snap.notice;
  }

  function poll() {
    if (!K) snap = { startError: 'Trang này là giao diện của ứng dụng kiosk, cần mở từ trong ứng dụng.' };
    else { try { snap = JSON.parse(K.snapshot()) || {}; } catch (e) { snap = { startError: 'Lỗi đọc trạng thái' }; } }
    if (!snap.session && ui.screen !== 'attract' && Date.now() - ui.lastTouch > IDLE_BACK_S * 1000) resetLocal();
    render();
  }

  // ---------- Thao tác ----------
  function act(a, id) {
    ui.lastTouch = Date.now();
    switch (a) {
      case 'start': if (!snap.blockReason) ui.screen = 'packages'; break;
      case 'home': resetLocal(); break;
      case 'pkg': ui.pkgId = id; ui.opts = {}; break;
      case 'opt': ui.opts[id] = !ui.opts[id]; break;
      case 'toContact':
        if (!pkg()) break;
        ui.screen = 'contact';
        if (!ui.plate && !ui.plateTouched && snap.detected && snap.detected.plateNumber) { ui.plate = snap.detected.plateNumber; ui.plateFromCamera = true; ui.field = 'phone'; }
        break;
      case 'toPackages': ui.screen = 'packages'; break;
      case 'field': ui.field = id; break;
      case 'key':
        var f = ui.field, max = f === 'plate' ? 10 : 10;
        if (f === 'plate') ui.plateTouched = true;
        if (id === 'DEL') ui[f] = ui[f].slice(0, -1); else if (ui[f].length < max) ui[f] += id;
        break;
      case 'pay':
        var codes = Object.keys(ui.opts).filter(function (k) { return ui.opts[k]; });
        var first = (snap.methods || ['vietqr'])[0];
        var err = K.select(String(ui.pkgId), JSON.stringify(codes), (snap.methods || []).indexOf('vietqr') >= 0 ? 'vietqr' : first, ui.plate, ui.phone);
        if (err) { toast(BLOCK[err] ? BLOCK[err][0] : err); resetLocal(); }
        break;
      case 'method': K.changeMethod(id); break;
      case 'cancel': K.cancel(); break;
      case 'softStop': K.softStop(); toast('Đã gửi yêu cầu dừng tới máy'); break;
      case 'rate': K.rate(parseInt(id, 10)); break;
      case 'dismiss': K.dismiss(); break;
      case 'demoPay':
        if (snap.simulator) K.demoPay(''); else askPin(function (pin) { if (!K.demoPay(pin)) toast('Không giả lập được'); });
        break;
      case 'setup': openSettings(''); break;
    }
    poll();
  }

  main.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (el) act(el.getAttribute('data-act'), el.getAttribute('data-id'));
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- Nhân viên: giữ góc trên trái 3 giây ----------
  var holdT = null;
  function holdStart() { holdT = setTimeout(function () { if (snap.setup) openSettings(''); else askPin(openStaff); }, 3000); }
  function holdEnd() { clearTimeout(holdT); }
  ['touchstart', 'mousedown'].forEach(function (ev) { $('hold').addEventListener(ev, holdStart); });
  ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach(function (ev) { $('hold').addEventListener(ev, holdEnd); });

  var ov = $('overlay');
  function closeOv() { ov.classList.add('hidden'); ov.innerHTML = ''; ov.onclick = null; }

  function askPin(cb) {
    var pin = '';
    function draw(msg) {
      ov.innerHTML = '<div class="sheet narrow"><h2>Mã PIN nhân viên</h2><div class="dots">' + '●'.repeat(pin.length) + '</div><div class="err">' + (msg || '') + '</div>' +
        '<div class="pinpad">' + '123456789'.split('').map(function (d) { return '<button data-k="' + d + '">' + d + '</button>'; }).join('') +
        '<button data-k="X">Đóng</button><button data-k="0">0</button><button class="ok" data-k="OK">OK</button></div></div>';
    }
    ov.classList.remove('hidden'); draw();
    ov.onclick = function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (!k) return;
      if (k === 'X') return closeOv();
      if (k === 'OK') { if (K.checkPin(pin)) { var p = pin; closeOv(); cb(p); } else { pin = ''; draw('Sai mã PIN (sai 5 lần sẽ khóa 1 phút)'); } return; }
      if (pin.length < 8) pin += k; draw();
    };
  }

  function openStaff(pin) {
    var info = {}; try { info = JSON.parse(K.staffInfo(pin) || '{}'); } catch (e) { }
    var m = snap.machine || {};
    var sess = (info.sessions || []).map(function (s) {
      var cls = s.state === 'COMPLETED' ? 'ok' : (s.state === 'FAULTED' || s.state === 'ABANDONED' ? 'bad' : '');
      return '<tr><td>' + esc((s.at || '').replace('T', ' ').slice(0, 16)) + '</td><td>' + esc(s.package) + '</td><td>' + vnd(s.amount) + '</td><td><span class="tag ' + cls + '">' + esc(s.state) + '</span></td><td>' + esc(s.visitId || '') + '</td><td>' + esc(s.failReason || s.paidMethod || '') + '</td></tr>';
    }).join('');
    var web = !!snap.webPreview;
    var sim = snap.simulator ? '<h2 class="mt2">Máy giả lập</h2><div class="grid">' + (snap.demo ? '<button data-s="sim_anpr">Camera đọc biển số 51K-123.45</button>' : '') + '<button class="bad" data-s="sim_fault">Tạo lỗi máy</button><button class="bad" data-s="sim_estop_on">Bấm dừng khẩn</button><button data-s="sim_estop_off">Nhả dừng khẩn</button><button data-s="sim_nocar_on">Xe không vào</button><button data-s="sim_nocar_off">Xe vào bình thường</button></div>' : '';
    ov.innerHTML = '<div class="sheet"><h2>Menu nhân viên <span class="tag">' + (web ? 'bản thử trên web' : 'v' + esc(snap.version)) + '</span></h2>' +
      '<p>Máy rửa: <span class="tag ' + (m.online ? 'ok' : 'bad') + '">' + esc(m.state) + '</span> lỗi ' + (m.errorCode || 0) + ' · Driver: ' + esc(info.driver) +
      ' · Máy chủ: <span class="tag ' + (snap.backendOnline ? 'ok' : 'bad') + '">' + (snap.backendOnline ? 'kết nối' : 'mất kết nối') + '</span> · Sự kiện chờ gửi: ' + (snap.outbox || 0) +
      ' · Bán hàng: <span class="tag ' + (snap.salesOpen ? 'ok' : 'bad') + '">' + (snap.salesOpen ? 'đang mở' : esc(snap.blockReason || 'đang có lượt')) + '</span></p>' +
      (m.offlineReason ? '<p class="err">' + esc(m.offlineReason) + '</p>' : '') +
      '<div class="err" id="serr"></div><div class="grid">' +
      (info.paused ? '<button class="ok" data-s="resume">Mở bán lại</button>' : '<button class="bad" data-s="pause">Tạm ngưng bán</button>') +
      '<button data-s="reset">Xóa lỗi máy (reset)</button><button data-s="reload">Tải lại giá/gói</button>' +
      [1, 2, 3, 4].map(function (n) { return '<button class="quiet" data-s="test" data-a="' + n + '">Chạy thử chương trình ' + n + '</button>'; }).join('') +
      (web ? '' : '<button data-s="settings">Cài đặt kết nối</button><button data-s="restart">Khởi động lại phần mềm</button>' +
        '<button class="quiet" data-s="exit">Thoát kiosk (vào Android)</button>') +
      (snap.deviceOwner ? '<button class="quiet" data-s="relock">Khóa lại kiosk</button>' : '') +
      '<button class="ok" data-s="close">Đóng</button></div>' + sim +
      (web ? '<p class="hint">Bản thử trên web không có phần cài đặt kết nối, khởi động lại và thoát kiosk. Các phần đó chỉ có trên thiết bị Android.</p>' : '') +
      '<h2 class="mt2">Lượt gần đây</h2><div class="scrollx"><table><tr><th>Lúc (UTC)</th><th>Gói</th><th>Tiền</th><th>Kết quả</th><th>Mã lượt</th><th>Ghi chú</th></tr>' + sess + '</table></div>' +
      '<h2 class="mt2">Nhật ký</h2><pre>' + esc((info.audit || []).join('\n')) + '</pre></div>';
    ov.classList.remove('hidden');
    ov.onclick = function (e) {
      var s = e.target.getAttribute && e.target.getAttribute('data-s'); if (!s) return;
      if (s === 'close') return closeOv();
      if (s === 'settings') return openSettings(pin);
      var r = K.staff(pin, s, e.target.getAttribute('data-a') || '');
      if (r) { $('serr').textContent = r; return; }
      if (s === 'exit') return closeOv();
      setTimeout(function () { poll(); openStaff(pin); }, 500);
    };
  }

  function openSettings(pin) {
    var s = {}; try { s = JSON.parse(K.getSettings(pin) || '{}'); } catch (e) { }
    function inp(k, label, ph) { return '<div><label>' + label + '</label><input id="f_' + k + '" value="' + esc(s[k] || '') + '" placeholder="' + (ph || '') + '" autocomplete="off" autocapitalize="off" spellcheck="false"></div>'; }
    ov.innerHTML = '<div class="sheet"><h2>Cài đặt kiosk</h2>' +
      '<h3>1. Máy chủ WashConnect</h3>' + inp('backendUrl', 'Địa chỉ máy chủ (gõ demo để chạy thử không cần máy chủ)', 'https://...') + inp('deviceToken', 'Khóa thiết bị (wcd_...)', 'wcd_...') +
      '<h3>2. Máy rửa</h3><label>Cách nối với máy rửa</label><select id="f_driver">' +
      [['simulator', 'Máy giả lập (chạy thử, chưa nối máy thật)'], ['modbus-tcp', 'PLC qua Modbus TCP (bảng thanh ghi Washconnect)'], ['modbus-io', 'Module relay/I-O Modbus TCP (máy chỉ có nút bấm)']].map(function (o) { return '<option value="' + o[0] + '"' + (s.driver === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<div class="two">' + inp('plcHost', 'Địa chỉ IP của PLC / module I-O', '192.168.1.10') + inp('plcPort', 'Cổng', '502') + '</div>' +
      '<div class="two">' + inp('plcUnitId', 'Unit ID', '1') + inp('ioProgramCoils', 'Module I-O: chương trình:relay', '1:0,2:1,3:2,4:3') + '</div>' +
      '<div class="two">' + inp('ioInRunning', 'Module I-O: ngõ vào "máy đang chạy"', '0') + inp('ioInFault', 'Ngõ vào "máy lỗi"', '1') + '</div>' +
      '<div class="two">' + inp('ioInPosition', 'Ngõ vào "xe đúng vị trí" (-1 = không có)', '-1') + inp('ioInEstop', 'Ngõ vào "dừng khẩn" (-1 = không có)', '-1') + '</div>' +
      '<div class="two">' + inp('ioStopCoil', 'Relay "dừng" (-1 = không có)', '-1') + inp('ioResetCoil', 'Relay "reset lỗi" (-1 = không có)', '-1') + '</div>' +
      '<h3>3. Mã PIN nhân viên</h3><label>' + (s.configured ? 'Mã PIN mới (để trống nếu không đổi)' : 'Đặt mã PIN (4–8 chữ số), dùng để mở menu nhân viên') + '</label><input id="f_pin" inputmode="numeric" type="password" autocomplete="off">' +
      '<div class="err" id="ferr"></div><div class="grid"><button class="ok" data-s="save">Lưu và khởi động</button><button class="quiet" data-s="close">Đóng</button></div></div>';
    ov.classList.remove('hidden');
    ov.onclick = function (e) {
      var a = e.target.getAttribute && e.target.getAttribute('data-s'); if (!a) return;
      if (a === 'close') return closeOv();
      var out = {};
      ['backendUrl', 'deviceToken', 'driver', 'plcHost', 'plcPort', 'plcUnitId', 'ioProgramCoils', 'ioInRunning', 'ioInFault', 'ioInPosition', 'ioInEstop', 'ioStopCoil', 'ioResetCoil'].forEach(function (k) { out[k] = $('f_' + k).value; });
      var r = K.saveSettings(pin, JSON.stringify(out), $('f_pin').value);
      if (r) { $('ferr').textContent = r; return; }
      closeOv(); toast('Đã lưu. Đang khởi động…'); setTimeout(poll, 800);
    };
  }

  // Cho bản thử trên web mở menu nhân viên bằng nút bấm (vẫn hỏi PIN như trên thiết bị).
  window.KioskUI = { openStaff: function () { askPin(openStaff); }, refresh: function () { poll(); } };

  poll();
  setInterval(poll, 500);
})();
