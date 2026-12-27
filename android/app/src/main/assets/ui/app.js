'use strict';
/* Giao diện kiosk. Chỉ hiển thị và gửi "ý định" của khách; mọi quyết định (tiền, máy) nằm ở Agent (Java). */
(function () {
  var K = window.Kiosk;
  var $ = function (id) { return document.getElementById(id); };
  var main = $('main');
  var snap = {};
  // cam: lần đọc biển số camera đang dùng; camSeen: mã lần đọc đã xử lý (không tự chuyển bước lại); last: lựa chọn lúc bấm trả tiền,
  // để khi máy chủ đòi thông tin chủ xe (OWNER_REQUIRED) thì khách điền rồi tạo lại lượt mà không phải chọn lại gói.
  var ui = { screen: 'attract', model: null, pkgId: null, opts: {}, plate: '', phone: '', field: 'plate', lastTouch: Date.now(), pin: '', staffPin: null,
    cam: null, camSeen: null, plateOk: false, ownerName: '', ownerDone: false, ownerForced: false, ofield: 'name', wantPay: false, last: null, retry: false,
    vtype: null, vtypeFromCam: false, vtypeAsked: false };
  var lastHtml = '';
  var IDLE_BACK_S = 60;
  // Mô hình 2 (một màn hình, nhiều khoang): raw là trạng thái mọi khoang, focus là khoang của khách đang đứng ở màn hình (0 = sơ đồ trạm).
  var S = window.Station, A = window.Art, raw = {}, focus = 0, focusAt = 0, focusSeen = false, focusState = '', focusStateAt = 0;
  var FOCUS_BACK_S = 20, codeFails = 0, codeLockedUntil = 0;
  var DEMO_CAMERA_S = 2;

  // ---------- Cỡ chữ và bố cục theo màn hình ----------
  // Một "đơn vị" (--u) được tính sao cho màn hình ngang luôn có ít nhất 150 x 100 đơn vị, màn hình dọc 77 x 146.
  // Nhờ vậy cùng một giao diện vừa với màn hình kiosk, máy tính bảng lẫn điện thoại, ngang hay dọc.
  function fit() {
    var w = window.innerWidth, h = window.innerHeight, f = document.activeElement;
    if (!w || !h || (f && f.tagName === 'INPUT' && w === fit.w)) return;   // bàn phím vừa mở: giữ cỡ chữ và bố cục
    fit.w = w;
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
  var SVG_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M6.5 10.2h11v3.6h-11z" fill="#101418"/></svg>';

  var METHOD_NAMES = { vietqr: 'Ngân hàng (VietQR)', momo: 'MoMo', zalopay: 'ZaloPay', vnpay: 'VNPay', cash: 'Tiền mặt' };
  var METHOD_TABS = { vietqr: 'Ngân hàng<span class="wideonly"> (VietQR)</span>' };
  // Hai hình thức rửa. Tên gói, tên công đoạn và số giây đều do WashConnect gửi về; ở đây chỉ có lời giới thiệu chung.
  var MODELS = {
    SELF_WASH: { name: 'Tự rửa', icon: 'spray', desc: 'Quý khách tự xịt nước, xà phòng và chà rửa' },
    AUTOMATIC_WASH: { name: 'Rửa tự động', icon: 'tunnel', desc: 'Ngồi trong xe, máy rửa từ đầu đến cuối' }
  };
  // Loại xe (cùng mã với WashConnect). Trạm bán cho nhiều loại xe thì mỗi loại có bảng giá riêng.
  var VTYPES = {
    motorcycle: { name: 'Xe máy', icon: 'bike' },
    car: { name: 'Ô tô', icon: 'car' },
    commercial: { name: 'Xe tải, xe khách', icon: 'truck' }
  };
  // Lời nhắc theo thiết bị đang bật ở một công đoạn tự rửa (mã chức năng do WashConnect cấu hình).
  var FN_TEXT = { WATER: 'Vòi nước đang mở', FOAM: 'Vòi xà phòng đang mở', BRUSH: 'Chổi đang quay', WAX: 'Đang phun dung dịch phủ bóng',
    DRY: 'Quạt sấy đang chạy', UNDERBODY: 'Đang rửa gầm', VACUUM: 'Máy hút bụi đang chạy', AIR: 'Vòi khí đang mở' };
  var STAGE_ERR = {
    MIN_DURATION_NOT_REACHED: 'Bước này cần chạy thêm ít giây nữa mới chuyển được',
    SOURCE_NOT_ALLOWED: 'Bước này do máy hoặc nhân viên xác nhận',
    PAUSE_NOT_ALLOWED: 'Bước này không tạm dừng được',
    STEP_NOT_RUNNING: 'Bước này đã kết thúc'
  };
  var BLOCK = {
    wrong_machine: ['Tạm ngưng phục vụ', 'Khoang đang nối nhầm bộ điều khiển, nhân viên đang kiểm tra'],
    no_config: ['Đang kết nối máy chủ', 'Vui lòng chờ trong giây lát'],
    paused: ['Tạm ngưng phục vụ', 'Xin lỗi quý khách vì sự bất tiện'],
    sale_disabled: ['Tạm ngưng phục vụ', 'Trạm đang tạm ngưng bán'],
    plc_offline: ['Tạm ngưng phục vụ', 'Mất kết nối với máy rửa'],
    machine_fault: ['Máy đang gặp sự cố', 'Nhân viên đang xử lý'],
    estop: ['Máy đang dừng khẩn cấp', 'Vui lòng liên hệ nhân viên'],
    maintenance: ['Máy đang bảo trì', 'Vui lòng quay lại sau'],
    machine_busy: ['Máy đang rửa', 'Vui lòng chờ xe phía trước rửa xong'],
    exit_pending: ['Xe phía trước đang ra khỏi khu rửa', 'Vui lòng chờ trong giây lát rồi chạy xe vào'],
    backend_offline: ['Tạm ngưng nhận thanh toán', 'Mất kết nối mạng, không xác nhận được tiền'],
    no_packages: ['Tạm ngưng phục vụ', 'Trạm chưa có gói rửa nào dùng được với thiết bị này'],
    no_payment_method: ['Tạm ngưng phục vụ', 'Trạm chưa cấu hình cách nhận tiền']
  };
  var FAIL = {
    backend_offline: 'Mất kết nối mạng. Quý khách chưa bị trừ tiền.',
    BAY_BUSY: 'Máy đang có lượt rửa khác. Vui lòng thử lại sau.',
    SALES_DISABLED: 'Trạm đang tạm ngưng bán.',
    PRICE_MISMATCH: 'Giá vừa được cập nhật. Vui lòng chọn lại gói.',
    PACKAGE_UNAVAILABLE: 'Gói này vừa ngừng bán cho loại xe đã chọn. Vui lòng chọn lại gói.',
    WORKFLOW_UNAVAILABLE: 'Gói này vừa được cập nhật. Vui lòng chọn lại gói.',
    OWNER_INVALID: 'Thông tin chủ xe chưa đúng. Vui lòng thử lại.'
  };
  // Bàn phím gõ họ tên: chữ in hoa không dấu, như tên trên thẻ ngân hàng.
  var NAME_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  var PLATE_ROWS = ['1234567890', 'ABCDEFGHKL', 'MNPRSTUVXY'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function vnd(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' đ'; }
  function mmss(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  /** Số giây viết cho dễ đọc: "30 giây", "1 phút", "1 phút 30 giây". */
  function dur(s) {
    s = Math.max(0, Math.round(s || 0));
    var m = Math.floor(s / 60), r = s % 60;
    return m === 0 ? r + ' giây' : r === 0 ? m + ' phút' : m + ' phút ' + r + ' giây';
  }
  /** Loại xe có gói bán (VEH-01). Trạm chỉ bán một loại thì không hỏi. */
  /**
   * Mô hình 2, xe đã đứng trong làn của một khoang (ANPR-13): chỉ bán gói và giá của khoang đó, không hỏi chọn khoang nữa.
   * Trả null khi chưa biết xe ở khoang nào (camera lối vào chung, khách tự gõ biển số).
   */
  function lane() { return snap.shared && ui.lane ? S.find(raw, ui.lane) : null; }
  function packages() { var b = lane(); return (b ? b.packages : snap.packages) || []; }
  function vtypes() { var b = lane(); return (b ? b.vehicleTypes : snap.vehicleTypes) || []; }
  function multiType() { return vtypes().length > 1; }
  function needVtype() { return multiType() && !ui.vtype; }
  /** Gói của loại xe đang chọn. Cùng mã gói lặp lại cho mỗi loại xe với giá khác nhau. */
  function forType(p) { return !multiType() || !ui.vtype || p.vehicleType === ui.vtype; }
  function modelOf(p) { return p.washModel || 'AUTOMATIC_WASH'; }
  /** Hình thức rửa còn gói cho loại xe đang chọn, ví dụ xe máy thường chỉ có tự rửa. */
  function models() {
    var b = lane();
    return ((b ? b.models : snap.models) || []).filter(function (m) { return !ui.vtype || packages().some(function (p) { return forType(p) && modelOf(p) === m; }); });
  }
  function pkgsOf(model) {
    return packages().filter(function (p) { return forType(p) && (!model || modelOf(p) === model); })
      .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0) || a.price - b.price; });
  }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.add('hidden'); }, 4000); }
  function pkg() { return packages().filter(function (p) { return forType(p) && String(p.id) === String(ui.pkgId); })[0]; }
  function total() {
    var p = pkg(); if (!p) return 0;
    return p.price + (p.options || []).reduce(function (a, o) { return a + (ui.opts[o.code] ? o.price : 0); }, 0);
  }
  function resetLocal() {
    ui.screen = 'attract'; ui.model = null; ui.pkgId = null; ui.opts = {}; ui.plate = ''; ui.phone = ''; ui.field = 'plate'; ui.plateTouched = false; ui.plateFromCamera = false;
    ui.cam = null; ui.plateOk = false; ui.ownerName = ''; ui.ownerDone = false; ui.ownerForced = false; ui.ownerAsk = false; ui.ofield = 'name'; ui.wantPay = false;
    ui.vtype = null; ui.vtypeFromCam = false; ui.vtypeAsked = false; ui.plateSkipped = false; ui.bayPick = 0; ui.camBay = 0; ui.lane = 0;
  }

  // ---------- Biển số camera đọc và thông tin chủ xe ----------
  /** Biển số viết như trên xe: 51K12345 thành 51K-123.45. */
  function fmtPlate(k) {
    if (ui.cam && k === ui.cam.plateNumber && ui.cam.displayPlate) return ui.cam.displayPlate;
    var m = /^(\d{2}[A-Z]{1,2})(\d{4,5})$/.exec(k || '') || /^(\d{2}[A-Z]\d)(\d{5})$/.exec(k || '');   // vế sau là xe máy: 59X1-123.45
    return m ? m[1] + '-' + (m[2].length === 5 ? m[2].slice(0, 3) + '.' + m[2].slice(3) : m[2]) : (k || '');
  }
  function ownerMode() { return snap.ownerInfo === 'optional' || snap.ownerInfo === 'required' ? snap.ownerInfo : 'off'; }
  /** Khách giữ nguyên biển camera đọc (không sửa). */
  function camPlate() { return !!ui.cam && ui.plate === ui.cam.plateNumber; }
  /** Camera đọc được biển số thì khách luôn bấm Xác nhận (FLOW-02), kể cả khi camera đọc chắc chắn. */
  function needPlateCheck() { return !!ui.cam && !ui.plateOk; }
  /** Bước 1 (nhận diện xe) chưa xong: camera chưa đọc, khách chưa gõ biển số, cũng chưa bỏ qua (ANPR-08). */
  function needPlate() { return !ui.cam && !ui.plateOk && !ui.plateSkipped; }
  /** Máy chủ có trả biển số camera đọc. Máy chủ báo chưa có thì mời gõ biển số luôn, không chờ camera. */
  function hasCamera() { return snap.anpr !== false; }
  /** Giờ của Agent (số mili giây hoặc chuỗi ISO), để kiểm thử chạy được với đồng hồ giả. */
  function snapNow() { var n = snap.now; return typeof n === 'number' ? n : (Date.parse(n) || Date.now()); }
  /**
   * CHẾ ĐỘ THỬ (ANPR-10): không có camera thật nên giả định camera đọc được biển số. Ở màn hình "Đang nhận diện", sau
   * DEMO_CAMERA_S giây camera giả lập đọc một biển, lần lượt khách quen rồi xe chưa đăng ký. Máy chủ thật không nhận lệnh này.
   */
  function demoCamera() {
    if (focus || ui.screen !== 'scan' || !snap.demo || !hasCamera() || snap.session || !K || !K.demoDetect) { ui.scanSince = 0; ui.demoFired = false; return; }
    var t = snapNow();
    if (!ui.scanSince) { ui.scanSince = t; return; }
    if (ui.demoFired || t - ui.scanSince < DEMO_CAMERA_S * 1000) return;
    ui.demoFired = true;
    var kind = ui.demoNext || 'known';
    ui.demoNext = kind === 'known' ? 'new' : 'known';
    demoRead(kind);
    try { raw = JSON.parse(K.snapshot()) || raw; snap = raw.mode === 'shared' ? S.view(raw, focus) : raw; } catch (e) { }
  }
  /** Mô hình 2: khách quen vào làn trống đầu tiên, xe chưa đăng ký vào làn trống cuối cùng, để thử được cả hai loại khoang. */
  function demoLane(kind) {
    var free = (snap.bays || []).filter(function (b) { return b.status === 'free'; }), empty = free.filter(function (b) { return !b.waitPlate; });
    if (empty.length) free = empty;
    return free.length ? free[kind === 'known' ? 0 : free.length - 1].no : 0;
  }
  function demoRead(kind) {
    if (!snap.shared) return K.demoDetect(kind);
    var no = demoLane(kind);
    return !!no && withBay(no, function () { return K.demoDetect(kind); });
  }
  /** Che họ tên như máy chủ che tên khách quen: TRAN THI BINH thành TRAN T. B. (OWNER-04). */
  function maskName(n) { var w = String(n || '').replace(/^ +| +$/g, '').split(/ +/); return w[0] + w.slice(1).map(function (x) { return ' ' + x.charAt(0) + '.'; }).join(''); }
  /**
   * Hỏi thông tin chủ xe. Trạm để "optional" thì không chặn khách vãng lai: chỉ hỏi khi khách tự bấm Lưu xe vào app.
   * Trạm để "required" thì hỏi khi biển chưa đăng ký hoặc khách đã sửa biển (máy chủ không cho tạo lượt nếu thiếu).
   */
  function needOwner() {
    if (ui.ownerDone || ownerMode() === 'off') return false;
    if (ui.ownerForced || ui.ownerAsk) return true;
    if (ownerMode() === 'optional') return false;
    if (!ui.cam || !ui.plate) return false;
    return !camPlate() || !ui.cam.registered;
  }
  function nameOk(n) { n = String(n || '').replace(/\s+/g, ' ').replace(/^ | $/g, ''); return n.replace(/ /g, '').length >= 2 && n.length <= 60; }
  function phoneOk(p) { return /^0\d{9}$/.test(p || ''); }
  // Các lần đọc đã được mời rồi. Khách bỏ đi thì không tự mời lại mãi, để tới lượt xe đang chờ ở làn khác.
  var seenIds = [];
  function wasSeen(id) { return seenIds.indexOf(id) >= 0; }
  function markSeen(id) { if (!wasSeen(id)) { seenIds.push(id); if (seenIds.length > 50) seenIds.shift(); } }
  /** Khách tự chạm bắt đầu: xe chưa được mời trước, nếu không thì xe vừa tới sau cùng. */
  function nextCarOf(cars) { return cars.filter(function (d) { return !wasSeen(d.id); })[0] || cars[cars.length - 1] || null; }
  /** Xe tới lượt được mời: xe tới trước mà chưa được mời. */
  function nextCar() {
    var l = snap.shared ? snap.waiting || [] : snap.detected ? [snap.detected] : [];
    return l.filter(function (d) { return d.id && !wasSeen(d.id); })[0] || null;
  }
  /** Gói lần trước của xe này nếu trạm (và khoang xe đang đứng) còn bán (RET-01), không thì null. */
  function lastPkg() {
    var c = ui.cam;
    if (!c || !c.lastPackageId || !camPlate() || ui.wantPay) return null;
    return packages().filter(function (p) { return forType(p) && !needVtype() && String(p.id) === String(c.lastPackageId); })[0] || null;
  }
  function useCam(d) {
    markSeen(d.id); ui.cam = d; ui.lane = d.entrance || d.laneOpen === false ? 0 : d.bay || 0;
    if (d.laneOpen === false && !d.entrance) toast('Khoang ' + d.bay + ' đang tạm ngưng. Mời quý khách chọn khoang khác.');
    ui.camBay = d.entrance ? 0 : d.bay || 0;   // camera lối vào chung thấy xe thì chưa biết xe ở khoang nào
    ui.plate = d.plateNumber || ''; ui.plateFromCamera = true; ui.plateOk = false;
    // Xe đã đăng ký: máy chủ biết loại xe, không hỏi lại (VEH-02).
    if (!ui.vtype && d.vehicleType && vtypes().indexOf(d.vehicleType) >= 0) { ui.vtype = d.vehicleType; ui.vtypeFromCam = true; }
  }
  /** Bước tiếp theo: nhận diện xe (biển số), xác nhận biển số, đăng ký chủ xe, rồi chọn dịch vụ và gói; đã chọn gói thì sang trả tiền. */
  function proceed() {
    if (needPlate()) { ui.screen = hasCamera() ? 'scan' : 'plateFix'; ui.field = 'plate'; return; }
    if (needPlateCheck()) { ui.screen = 'plateCheck'; return; }
    if (needOwner()) { ui.screen = 'owner'; ui.ofield = nameOk(ui.ownerName) && !phoneOk(ui.phone) ? 'phone' : 'name'; return; }
    if (ui.wantPay && pkg()) { doPay(); return; }
    ui.wantPay = false;
    if (needVtype()) { ui.screen = 'vtype'; ui.vtypeAsked = true; return; }
    var ms = models();
    if (ms.indexOf(ui.model) < 0) ui.model = ms[0] || null;   // bảng dịch vụ mở sẵn hình thức đầu tiên, khách chạm thẻ để đổi
    ui.screen = 'packages';
  }
  /** Camera vừa đọc được biển số mới: đang ở màn hình chờ thì tự chuyển bước (ANPR-06); đang chọn gói thì gắn biển số vào. */
  function watchCam() {
    var d = nextCar();
    if (focus || snap.allBusy) return;   // mọi khoang đang bận: chưa mời xe sau chọn gói
    if (!d || snap.session || snap.blockReason || snap.setup || snap.startError) return;
    if (ui.screen === 'attract' || ui.screen === 'scan') { resetLocal(); useCam(d); ui.lastTouch = Date.now(); proceed(); }
    else if (!snap.shared && !ui.cam && !ui.plateTouched && (ui.screen === 'vtype' || ui.screen === 'packages')) {
      useCam(d);
      if (ui.screen === 'vtype' && ui.vtype) proceed();   // xe đã đăng ký: biết loại xe rồi, không cần khách chọn
    }
  }
  /**
   * Máy chủ đòi thông tin chủ xe (OWNER_REQUIRED) hoặc không nhận thông tin đã điền (OWNER_INVALID): lượt chưa có mã
   * thanh toán nên đóng lượt, mở lại màn hình điền với gói, biển số đã chọn rồi tạo lại lượt (OWNER-05).
   */
  function ownerRetryNeeded(s) {
    return !!s && s.state === 'ERROR' && (s.failReason === 'OWNER_REQUIRED' || s.failReason === 'OWNER_INVALID') && !!ui.last;
  }
  function applyRetry() {
    var l = ui.last, why = ui.retry; ui.retry = false;
    if (!l) return;
    resetLocal();
    ui.model = l.model; ui.pkgId = l.pkgId; ui.opts = l.opts; ui.plate = l.plate; ui.phone = l.phone; ui.cam = l.cam;
    ui.plateTouched = l.plateTouched; ui.plateFromCamera = l.plateFromCamera; ui.plateOk = true;
    ui.vtype = l.vtype || null; ui.vtypeAsked = !!l.vtypeAsked; ui.bayPick = l.bay || 0; ui.lane = l.lane || 0;
    if (why === 'OWNER_INVALID') { ui.ownerName = l.ownerName || ''; toast('Thông tin chủ xe chưa đúng. Vui lòng kiểm tra lại họ tên và số điện thoại.'); }
    ui.ownerForced = true; ui.wantPay = true; ui.lastTouch = Date.now();
    proceed();
  }
  function doPay() {
    if (snap.shared && !ui.bayPick && ui.lane) {   // xe đang đứng ở khoang này rồi (ANPR-13)
      if ((lane() || {}).salesOpen) ui.bayPick = ui.lane;
      else { toast('Khoang ' + ui.lane + ' vừa ngưng phục vụ, vui lòng chọn khoang khác'); ui.lane = 0; if (!pkg()) { ui.wantPay = false; ui.model = null; proceed(); return; } }
    }
    if (snap.shared && !ui.bayPick) { ui.screen = 'bay'; return; }   // STA-03: chọn khoang trước khi tạo lượt
    var codes = Object.keys(ui.opts).filter(function (k) { return ui.opts[k]; });
    var first = (snap.methods || ['vietqr'])[0];
    var owner = ownerMode() !== 'off' && ui.ownerDone && ui.ownerName ? ui.ownerName.replace(/^ +| +$/g, '') : '';
    var opts = {}; codes.forEach(function (k) { opts[k] = true; });
    var p = pkg(), vtype = (p && p.vehicleType) || ui.vtype || '';
    ui.last = { model: ui.model, pkgId: ui.pkgId, opts: opts, plate: ui.plate, phone: ui.phone, cam: ui.cam, plateTouched: ui.plateTouched, plateFromCamera: ui.plateFromCamera, ownerName: owner,
      vtype: ui.vtype, vtypeAsked: ui.vtypeAsked, bay: ui.bayPick, lane: ui.lane };
    var bay = ui.bayPick, camId = ui.cam && ui.cam.id;
    if (snap.shared && !K.useBay(bay)) { toast('Khoang này không dùng được, vui lòng chọn khoang khác'); ui.bayPick = 0; ui.screen = 'bay'; return; }
    // Nói rõ khách đang dùng lần đọc nào: lúc này camera có thể đã đọc sang xe đứng sau (ANPR-12).
    if (K.linkDetection) K.linkDetection(ui.cam ? JSON.stringify(ui.cam) : '');
    // Luôn gửi đủ 7 tham số: cầu nối Android chọn hàm theo số tham số.
    var err = K.select(String(ui.pkgId), JSON.stringify(codes), (snap.methods || []).indexOf('vietqr') >= 0 ? 'vietqr' : first, ui.plate, ui.phone, owner, vtype);
    if (snap.shared) {
      if (!err) { if (camId) K.releaseDetection(camId); setFocus(bay); return; }
      K.useBay(0); ui.bayPick = 0; ui.lane = 0;
      // Khoang vừa có người khác vào hoặc vừa gặp sự cố: giữ gói đã chọn, mời chọn khoang khác.
      if (BLOCK[err] || err === 'session_active') { toast('Khoang ' + bay + ' vừa bận, vui lòng chọn khoang khác'); ui.screen = 'bay'; return; }
    }
    if (!err) return;
    if (/chủ xe|Số điện thoại/.test(err) && ownerMode() !== 'off') { toast(err); ui.ownerDone = false; ui.ownerForced = true; ui.wantPay = true; ui.screen = 'owner'; return; }
    toast(BLOCK[err] ? BLOCK[err][0] : err); resetLocal();
  }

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
  /** Thanh 6 bước (FLOW-01), n là bước đang làm: 0 nhận diện xe, 1 xác nhận, 2 chọn dịch vụ, 3 thanh toán, 4 rửa xe, 5 xong. -1: chưa bắt đầu. */
  var STEPS = ['Nhận diện xe', 'Xác nhận', 'Chọn dịch vụ', 'Thanh toán', 'Rửa xe', 'Xong, xe ra'];
  function stepBar(n) {
    return '<div class="stepbar">' + STEPS.map(function (t, i) {
      return '<div class="' + (i === n ? 'on' : i < n ? 'done' : '') + '"><b>' + (i < n ? A.icon('check') : i + 1) + '</b> <span>' + t + '</span></div>';
    }).join('') + '</div>';
  }

  // ---------- Mô hình 2: một màn hình dùng chung cho nhiều khoang ----------
  function setFocus(no) {
    focus = no || 0; focusAt = Date.now(); focusSeen = false; focusState = ''; focusStateAt = Date.now();
    if (K && K.useBay) K.useBay(focus);
    if (!focus) resetLocal();
  }
  /** Gọi cầu nối cho một khoang khác khoang khách đang đứng (việc của nhân viên), xong thì trả lại như cũ. */
  function withBay(no, fn) {
    if (!snap.shared) return fn();
    K.useBay(no);
    try { return fn(); } finally { K.useBay(focus); }
  }
  /** Tới lúc rời khoang về sơ đồ: lượt đã đóng, hoặc khách đã vào khoang rửa và không chạm màn hình nữa. */
  function watchFocus() {
    if (!focus) return;
    var s = snap.session, t = Date.now();
    if (!s) { if (focusSeen || t - focusAt > 3000) { setFocus(0); snap = S.view(raw, 0); } return; }
    focusSeen = true;
    if (s.state !== focusState) { focusState = s.state; focusStateAt = t; }
    var hold = s.state === 'CREATING' || s.state === 'AWAITING_PAYMENT' || s.state === 'PAID' || s.state === 'ERROR';
    if (!hold && t - Math.max(ui.lastTouch, focusStateAt) > FOCUS_BACK_S * 1000) { setFocus(0); snap = S.view(raw, 0); }
  }

  var BAY_TEXT = { free: 'Trống', paying: 'Đang trả tiền', calling: 'Mời xe vào', washing: 'Đang rửa', pausedWash: 'Đang tạm dừng', leaving: 'Mời xe ra',
    busy: 'Đang bận', closing: 'Sắp trống', fault: 'Đang sự cố', off: 'Tạm ngưng', down: 'Chưa dùng được' };
  function modelText(ms) { return ms.length > 1 ? 'Tự rửa, tự động' : ms[0] === 'SELF_WASH' ? 'Tự rửa' : ms.length ? 'Rửa tự động' : ''; }
  /** Ô của một khoang. Tình trạng luôn viết bằng chữ, màu chỉ để nhìn nhanh từ xa. */
  function tile(b, act, cls, note) {
    var plate = b.plate || b.waitPlate;
    return '<div class="tile st-' + b.status + (cls ? ' ' + cls : '') + '"' + (act ? ' data-act="' + act + '" data-id="' + b.no + '"' : '') + '>' +
      '<div class="tn">' + b.no + '</div><div class="ti"><div class="ts">' + (note || (b.waitPlate ? 'Xe đang chờ' : BAY_TEXT[b.status])) + '</div>' +
      (b.remainingS != null ? '<div class="tl">' + mmss(b.remainingS) + '</div>' : '') +
      '<div class="tm' + (plate ? ' tp' : '') + '">' + (plate ? esc(fmtPlate(plate)) : modelText(b.models)) + '</div></div></div>';
  }
  function tilesCls(n) { return 'tiles' + (n > 4 ? ' many' : '') + (n < 3 ? ' few' : ''); }
  function map(cls, tiles) { return '<div class="' + cls + '">' + tiles.join('') + '</div>'; }

  /** Bố cục chính: hình xe trong khoang rửa ở một bên, nội dung ở bên kia (màn hình dọc thì hình nằm trên). */
  function split(mode, plate, vtype, body, cls) {
    return '<div class="split' + (cls ? ' ' + cls : '') + '"><div class="pic">' + A.scene(mode, plate ? fmtPlate(plate) : '', A.kindOf(plate, vtype)) + '</div><div class="side">' + body + '</div></div>';
  }
  /** Màn hình một thông báo: biểu tượng tròn, một câu lớn, một câu giải thích. */
  function notice(kind, ic, title, body) {
    return '<div class="center"><div class="badge ' + kind + '">' + A.icon(ic) + '</div><h1>' + title + '</h1>' + body + '</div>';
  }

  /** Màn hình chờ của trạm nhiều khoang (STA-01): mời khách bắt đầu, gọi xe vào khoang, và sơ đồ các khoang. */
  function vStation() {
    var bays = snap.bays, calls = bays.filter(function (b) { return b.status === 'calling'; });
    var call = calls.length ? '<div class="calls">' + calls.map(function (b) {
      return '<div class="call">Mời xe ' + (b.plate ? '<b>' + esc(fmtPlate(b.plate)) + '</b>' : 'mã lượt <b>' + esc(b.visitCode || '') + '</b>') + ' vào <b>KHOANG ' + b.no + '</b></div>';
    }).join('') + '</div>' : '';
    var tiles = map(tilesCls(bays.length), bays.map(function (b) { return tile(b, b.hasSession ? 'tile' : b.status === 'free' ? 'start' : ''); }));
    var d = snap.detected, head;
    if (snap.blockReason) {
      var br = BLOCK[snap.blockReason] || ['Tạm ngưng phục vụ', ''];
      head = '<h1>' + br[0] + '</h1><p class="sub">' + br[1] + '</p>';
    } else if (snap.allBusy) {
      var n = S.soonest(snap);
      head = '<h1>Các khoang đang có xe</h1><p class="sub">' + (n ? 'Khoang ' + n.no + ' trống sau khoảng ' + Math.max(1, Math.ceil(n.remainingS / 60)) + ' phút.' : 'Vui lòng chờ trong giây lát.') + ' Quý khách chưa cần trả tiền.</p>';
    } else {
      var free = bays.filter(function (b) { return b.status === 'free'; }).length;
      head = (d ? '<p class="sub">Xin kính chào quý khách' + (d.customerName ? ' <b>' + esc(d.customerName) + '</b>' : '') + '</p><div class="plate sm">' + esc(d.displayPlate || d.plateNumber) + '</div>' : '') +
        '<h1>Mời quý khách rửa xe</h1><p class="sub"><b class="free">' + free + ' khoang đang trống.</b> ' + (hasCamera() ? 'Chạy xe vào làn, camera tự nhận diện biển số.' : 'Chọn gói, trả tiền tại đây rồi chạy xe vào khoang.') + '</p>' +
        '<button class="big" data-act="start">Chạm để bắt đầu</button>' + demoArrive();
    }
    return stepBar(-1) + call + split(snap.blockReason ? 'stop' : snap.allBusy ? 'full' : 'arrive', d && d.plateNumber, d && d.vehicleType, head, 'lobby') + tiles +
      (bays.some(function (b) { return b.hasSession; }) ? '<p class="small foot">Quý khách đang rửa: chạm vào số khoang của mình để mở lại lượt.</p>' : '');
  }

  /** Chọn khoang (STA-03): khoang trống được gợi ý sẵn. Không còn khoang trống thì không cho trả tiền. */
  function vBay() {
    var p = pkg(), c = S.choices(snap, p, ui.camBay), pick = ui.bayTap && c.list.some(function (x) { return x.ok && x.bay.no === ui.bayTap; }) ? ui.bayTap : c.suggested;
    ui.bayShown = pick;
    var head = pick ? greet('Mời quý khách vào khoang ' + pick, 'Muốn khoang khác, chạm vào một khoang đang trống.')
      : greet('Các khoang cho gói này đang có xe', (c.next ? 'Khoang ' + c.next.no + ' trống sau khoảng ' + Math.max(1, Math.ceil(c.next.remainingS / 60)) + ' phút. ' : '') + 'Quý khách chưa bị trừ tiền. Có khoang trống thì màn hình tự cập nhật.');
    return stepBar(2) + head + map(tilesCls(c.list.length) + ' tall', c.list.map(function (x) {
      return tile(x.bay, x.ok ? 'bay' : '', x.bay.no === pick ? 'sel' : x.ok ? '' : 'dim', x.sells ? '' : 'Không có gói này');
    })) + footer('<button class="ghost" data-act="toPackages">Quay lại</button>', p,
      '<button class="ok" data-act="bayOk"' + (pick ? '' : ' disabled') + '>' + (pick ? 'Vào khoang ' + pick + ', thanh toán' : 'Chưa có khoang trống') + '</button>');
  }

  /** Thanh dưới cùng: quay lại, tổng tiền, và một nút đi tiếp. */
  function footer(back, p, next) {
    return '<div class="row end">' + back + '<div class="total">' + (p ? '<small>' + esc(p.name) + '</small> <b>Tổng: ' + vnd(total()) + '</b>' : '') + '</div>' + next + '</div>';
  }

  /** Nhãn số khoang ở đầu màn hình: Mô hình 1 luôn hiện, Mô hình 2 hiện khi đang phục vụ khách của một khoang. */
  function bayTag() {
    if (!snap.bayNo) return '';
    var s = snap.session, paying = s && (s.state === 'CREATING' || s.state === 'AWAITING_PAYMENT');
    return '<b>KHOANG ' + esc(snap.bayNo) + '</b>' + (focus ? '<button data-act="minimize">' + (paying ? 'Nhường màn hình cho người sau' : 'Về sơ đồ trạm') + '</button>' : '');
  }

  function vAttract() {
    if (snap.shared) return vStation();
    if (snap.blockReason) {
      var b = BLOCK[snap.blockReason] || ['Tạm ngưng phục vụ', ''];
      var left = snap.blockReason === 'machine_busy' && snap.machine && snap.machine.remainingS > 0 ? '<p class="sub">Còn khoảng ' + Math.ceil(snap.machine.remainingS / 60) + ' phút</p>' : '';
      var busy = snap.blockReason === 'machine_busy' || snap.blockReason === 'exit_pending' || snap.blockReason === 'no_config';
      return notice(busy ? 'info' : 'warn', busy ? 'clock' : 'warn', b[0], '<p class="sub">' + b[1] + '</p>' + left);
    }
    // Bước 1 là nhận diện xe (ANPR-08): mời chạy xe vào, camera tự đọc biển số. Khách đã quay lại sau khi camera đọc thì chào kèm biển số.
    var d = snap.detected, cam = hasCamera();
    var top = d ? '<p class="sub">Xin kính chào quý khách' + (d.customerName ? ' <b>' + esc(d.customerName) + '</b>' : '') + '</p><div class="plate">' + esc(d.displayPlate || d.plateNumber) + '</div>' : '';
    var title = d ? 'Mời quý khách rửa xe' : cam ? 'Mời quý khách chạy xe vào làn' : 'Xin kính chào quý khách';
    var sub = d ? '' : cam ? 'Camera sẽ tự nhận diện biển số xe' : 'Chạm để bắt đầu, nhập biển số xe rồi chọn dịch vụ';
    var cash = (snap.methods || []).indexOf('cash') >= 0;
    var facts = models().map(function (m) { return MODELS[m] ? '<span>' + MODELS[m].name + '</span>' : ''; }).join('') +
      '<span>Trả bằng mã QR' + (cash ? ', tiền mặt' : '') + '</span>';
    return stepBar(-1) + split(d ? 'found' : 'arrive', d && d.plateNumber, d && d.vehicleType, top + '<h1>' + title + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') +
      '<div class="facts">' + facts + '</div><button class="big" data-act="start">Chạm để bắt đầu</button>' + demoArrive(), 'home');
  }

  // Chọn loại xe (VEH-01). Chỉ hiện khi trạm bán cho nhiều loại xe và chưa biết loại xe (xe chưa đăng ký hoặc không có camera).
  function vVtype() {
    var cards = vtypes().map(function (t) {
      var info = VTYPES[t] || { name: t, icon: 'car' };
      var ps = packages().filter(function (p) { return p.vehicleType === t; });
      var from = ps.reduce(function (a, p) { return a == null || p.price < a ? p.price : a; }, null);
      return '<div class="model' + (ui.vtype === t ? ' sel' : '') + '" data-act="vtype" data-id="' + esc(t) + '"><div class="mi">' + A.icon(info.icon) + '</div>' +
        '<div class="name">' + info.name + '</div><div class="from">' + (from != null ? 'Từ ' + vnd(from) : '') + '</div></div>';
    }).join('');
    return stepBar(2) + greet('Xe của quý khách là loại nào?') + '<div class="models">' + cards + '</div>' +
      footer('<button class="ghost" data-act="home">Về đầu</button>', null, '');
  }

  /**
   * Bảng dịch vụ (FLOW-03): hình thức rửa là hai thẻ ở trên, các gói của hình thức đang chọn nằm ngay bên dưới, giá và tổng tiền ở cùng một màn hình.
   * Mỗi gói một dòng như bảng giá treo ở trạm: tên, việc máy làm, số phút, giá.
   * Công đoạn và số giây lấy từ quy trình của gói (WashConnect cấu hình). Máy chủ đời cũ chỉ có danh sách tên bước.
   */
  function vPackages() {
    var ms = models(), ps = pkgsOf(ms.length > 1 ? ui.model : null), p = pkg(), last = lastPkg();
    var tabs = ms.length > 1 ? '<div class="tabs">' + ms.map(function (m) {
      var info = MODELS[m] || { name: m, icon: 'drop', desc: '' };
      return '<div class="tab' + (m === ui.model ? ' sel' : '') + '" data-act="model" data-id="' + esc(m) + '">' + A.icon(info.icon) + '<div><b>' + info.name + '</b> <span>' + info.desc + '</span></div></div>';
    }).join('') + '</div>' : '';
    var cards = ps.map(function (x) {
      var list = x.stages && x.stages.length ? x.stages.filter(function (s) { return s.seconds > 10; }).map(function (s) { return s.name; }) : x.steps || [];
      var secs = x.totalSeconds || x.durationSeconds;
      return '<div class="pkg' + (String(x.id) === String(ui.pkgId) ? ' sel' : '') + '" data-act="pkg" data-id="' + esc(x.id) + '"><i class="dot">' + A.icon('check') + '</i>' +
        '<div class="pn"><div class="name">' + esc(x.name) + (last && last.id === x.id ? ' <em>Lần trước quý khách chọn gói này</em>' : '') + '</div>' +
        '<p>' + esc(list.length ? list.map(function (n, i) { return i ? n.charAt(0).toLowerCase() + n.slice(1) : n; }).join(', ') : x.description || '') + '</p></div>' +
        '<div class="dur">' + (secs ? '<b>' + Math.ceil(secs / 60) + '</b> phút' : '') + '</div><div class="price">' + vnd(x.price) + '</div></div>';
    }).join('');
    var opts = p && (p.options || []).length ? '<div class="opts"><span class="ol">Thêm:</span>' + p.options.map(function (o) {
      return '<div class="opt' + (ui.opts[o.code] ? ' sel' : '') + '" data-act="opt" data-id="' + esc(o.code) + '"><i class="dot">' + A.icon('check') + '</i>' + esc(o.name) + ' <b>' + vnd(o.price) + '</b></div>';
    }).join('') + '</div>' : '';
    var direct = ui.plateOk && !needOwner() && (!snap.shared || ui.lane);
    return stepBar(2) + greet('Mời quý khách chọn dịch vụ') + tabs + '<div class="pkgs n' + ps.length + '">' + cards + '</div>' + opts +
      footer(ui.vtypeAsked ? '<button class="ghost" data-act="toVtype">Quay lại</button>' : '<button class="ghost" data-act="home">Về đầu</button>', p,
        '<button class="ok" data-act="toContact"' + (p ? '' : ' disabled') + '>' + (!p ? 'Chọn một gói' : direct ? 'Thanh toán' : 'Tiếp tục') + '</button>');
  }

  /**
   * Đầu các màn hình chọn dịch vụ (ANPR-09): "Xin kính chào quý khách" kèm tên và biển số. Khách quen: tên máy chủ đã che.
   * Khách vừa đăng ký: tên vừa điền, che cùng cách. Biển khách tự gõ: chưa biết là ai nên chỉ kèm biển số.
   */
  function greet(title, note) {
    var t = multiType() && ui.vtype && VTYPES[ui.vtype], vt = t ? '<span class="vt">' + A.icon(t.icon) + t.name + '</span>' : '';
    var name = !ui.plate ? '' : camPlate() && ui.cam.registered && ui.cam.customerName ? ui.cam.customerName
      : ownerMode() !== 'off' && ui.ownerDone && nameOk(ui.ownerName) ? maskName(ui.ownerName) : '';
    return '<div class="greet"><div class="hi">' + (ui.plate ? '<p>Xin kính chào quý khách' + (name ? ' <b>' + esc(name) + '</b>' : '') + '</p>' : '') + '<h2>' + title + '</h2>' + (note ? '<p>' + note + '</p>' : '') + '</div>' +
      '<div class="tags">' + (ui.plate ? '<span class="pl">' + esc(fmtPlate(ui.plate)) + '</span>' : '') + vt +
      (lane() ? '<span class="vt">Khoang ' + ui.lane + '</span><button class="ghost lanebtn" data-act="changeBay">Đổi khoang</button>' : '') + '</div></div>';
  }

  /** Chế độ thử: nút đỏ THỬ giả lập xe chạy vào và camera đọc biển khách quen hay xe chưa đăng ký (ANPR-10). */
  function demoButtons(note) {
    if (!snap.demo || !hasCamera() || !K || !K.demoDetect) return '';
    function at(kind) { var n = snap.shared ? demoLane(kind) : 0; return n ? ' vào làn ' + n : ''; }
    return '<div class="demoscan"><p>' + note + '</p>' +
      '<div class="row"><button class="try" data-act="demoDetect" data-id="known">THỬ: khách quen' + at('known') + '</button>' +
      '<button class="try" data-act="demoDetect" data-id="new">THỬ: xe chưa đăng ký' + at('new') + '</button></div></div>';
  }
  function demoScan() { return demoButtons('CHẾ ĐỘ THỬ: không có camera thật, camera giả lập tự đọc biển số sau ' + DEMO_CAMERA_S + ' giây.'); }
  function demoArrive() { return demoButtons('CHẾ ĐỘ THỬ: bấm để giả lập xe chạy vào và camera đọc biển số.'); }

  // Bước 1 khi khách chạm màn hình mà camera chưa đọc được biển số (ANPR-08). Camera đọc được thì tự đi tiếp.
  function vScan() {
    return stepBar(0) + split('scan', '', ui.vtype, '<h1>Đang nhận diện biển số xe…</h1>' +
      '<p class="sub">Vui lòng dừng xe trước camera. Đọc được biển số, màn hình tự chuyển bước.</p>' +
      '<div class="acts"><button class="ok" data-act="plateManual">Nhập biển số</button>' +
      (ownerMode() !== 'required' ? '<button class="ghost" data-act="plateSkip">Bỏ qua</button>' : '') + '<button class="ghost" data-act="home">Quay lại</button></div>' + demoScan());
  }

  /** Các xe khác camera cũng vừa thấy, để khách không phải xe này thì chạm vào đúng biển của mình. */
  function otherCars() {
    var l = snap.shared ? snap.waiting || [] : snap.detected ? [snap.detected] : [];
    return l.filter(function (d) { return d.id && ui.cam && d.id !== ui.cam.id && d.plateNumber !== ui.cam.plateNumber; });
  }

  // Bước 2 (FLOW-02): camera đọc được biển số thì khách luôn bấm Xác nhận rồi mới chọn dịch vụ. Sai thì sửa (ANPR-07).
  // Khách có app: chào bằng tên đã che, một nút là rửa như lần trước (RET-01). Khách chưa có app: xác nhận rồi rửa bình thường (RET-03).
  function vPlateCheck() {
    var c = ui.cam, known = camPlate() && c.registered, t = VTYPES[ui.vtype], others = otherCars(), last = lastPkg();
    var facts = [lane() ? 'Khoang ' + ui.lane : '', t ? t.name : '', known ? 'Xe đã có trong app' : 'Xe chưa có trong app'].filter(function (x) { return x; });
    return stepBar(1) + split('found', ui.plate, ui.vtype,
      '<p class="sub">' + (known ? 'Xin kính chào quý khách' + (c.customerName ? ' <b>' + esc(c.customerName) + '</b>' : '') : 'Camera vừa đọc được biển số') + '</p>' +
      '<h1 class="ask">Mời quý khách xác nhận biển số xe</h1><div class="plate">' + esc(fmtPlate(ui.plate)) + '</div>' +
      '<div class="facts">' + facts.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
      (c.needsConfirmation ? '<p class="warnline">Camera đọc chưa rõ. Vui lòng so lại với biển số trên xe.</p>' : '') +
      (last ? '<button class="big rep" data-act="plateRepeat">Xác nhận, rửa như lần trước <small>' + esc(last.name) + ', ' + vnd(last.price) + '</small></button>' +
        '<button class="ok wide1" data-act="plateYes">Xác nhận, chọn gói khác</button>' : '<button class="big" data-act="plateYes">Xác nhận</button>') +
      '<div class="acts"><button class="ghost" data-act="plateNo">Sửa biển số</button><button class="ghost" data-act="' + (ui.wantPay ? 'toPackages' : 'home') + '">Quay lại</button>' +
      (!known && ownerMode() === 'optional' ? '<button class="text" data-act="saveCar">Lưu xe vào app (không bắt buộc)</button>' : '') + '</div>' +
      (others.length && !ui.wantPay ? '<div class="others"><span>Xe khác đang chờ:</span>' + others.slice(0, 3).map(function (d) {
        return '<button class="pl" data-act="start" data-id="' + (d.bay || 0) + '">' + esc(d.displayPlate || d.plateNumber) + '</button>';
      }).join('') + '</div>' : ''));
  }

  function keyRows(rows) {
    return '<div class="keys">' + rows.map(function (r) { return r.split('').map(function (c) { return '<button data-act="key" data-id="' + c + '">' + c + '</button>'; }).join(''); }).join('') +
      '<button class="wide" data-act="key" data-id="DEL">Xóa</button></div>';
  }
  function field(act, id, label, value, sample, sel, cls) {
    return '<div class="fcol"><div class="label">' + label + '</div><div class="field' + (cls || '') + (sel ? ' sel' : '') + '"' + (act ? ' data-act="' + act + '" data-id="' + id + '"' : '') + '>' + (esc(value) || '<em>Ví dụ ' + sample + '</em>') + '</div></div>';
  }

  function vPlateFix() {
    var head = ui.cam
      ? '<h2>Sửa biển số xe</h2><p class="small">Camera đọc là ' + esc(ui.cam.displayPlate || ui.cam.plateNumber) + '. Chạm các phím để sửa cho đúng biển số trên xe.</p>'
      : '<h2>Nhập biển số xe</h2><p class="small">' + (hasCamera() ? 'Camera chưa đọc được biển số.' : 'Trạm chưa có camera đọc biển số.') + ' Chạm các phím để nhập biển số trên xe.</p>';
    return stepBar(ui.cam ? 1 : 0) + head + '<div class="row fields">' + field('', '', 'Biển số xe', ui.plate, '51A12345', true, ' pf') + '</div>' + keyRows(PLATE_ROWS) + '<div class="grow"></div>' +
      '<div class="row end"><button class="ghost" data-act="plateFixBack">Quay lại</button>' +
      '<button class="ok" data-act="plateFixDone"' + (ui.plate.length >= 5 ? '' : ' disabled') + '>Xác nhận</button></div>';
  }

  // Xe chưa đăng ký: khách điền họ tên chủ xe và số điện thoại (OWNER-01..04).
  function vOwner() {
    var canSkip = ownerMode() === 'optional' && !ui.ownerForced;
    var key = function (c) { return '<button data-act="okey" data-id="' + c + '">' + c + '</button>'; };
    var keys = ui.ofield === 'name'
      ? '<div class="qwerty">' + NAME_ROWS.map(function (r) { return '<div class="krow">' + r.split('').map(key).join('') + '</div>'; }).join('') +
        '<div class="krow"><button class="space" data-act="okey" data-id="SP">Dấu cách</button><button class="del" data-act="okey" data-id="DEL">Xóa</button>' +
        '<button class="next" data-act="ofield" data-id="phone">Nhập số điện thoại</button></div></div>'
      : '<div class="keys">' + '1234567890'.split('').map(key).join('') + '<button class="wide" data-act="okey" data-id="DEL">Xóa</button></div>';
    var ready = nameOk(ui.ownerName) && phoneOk(ui.phone);
    var plate = ui.plate ? '<span class="pl">' + esc(fmtPlate(ui.plate)) + '</span> ' : '';
    var len = ui.ownerName.length, nameCls = len > 26 ? ' long2' : len > 17 ? ' long' : '';
    // Biển camera đọc mà máy chủ báo chưa đăng ký, hoặc máy chủ đòi: chắc chắn chưa đăng ký. Khách đã sửa biển số: chưa biết.
    var known = ui.ownerForced || (camPlate() && !ui.cam.registered);
    return stepBar(1) + (known ? '<h2 class="owner">Xe ' + plate + 'chưa đăng ký với trạm</h2><p class="small">Mời quý khách đăng ký họ tên và số điện thoại chủ xe. Lần sau camera nhận ra xe, trạm chào quý khách ngay.</p>'
      : '<h2 class="owner">Thông tin chủ xe ' + plate + '</h2><p class="small">Xe đã đăng ký với trạm thì thông tin cũ được giữ nguyên.</p>') +
      '<div class="row fields">' + field('ofield', 'name', 'Họ và tên chủ xe (gõ không dấu)', ui.ownerName, 'NGUYEN VAN AN', ui.ofield === 'name', nameCls) +
      field('ofield', 'phone', 'Số điện thoại', ui.phone, '0901234567', ui.ofield === 'phone') + '</div>' + keys +
      '<p class="consent">Bấm <b>Đăng ký và tiếp tục</b> là quý khách đồng ý để trạm lưu họ tên, số điện thoại và biển số xe để hỗ trợ, hoàn tiền khi cần và nhận ra xe ở lần sau.</p><div class="grow"></div>' +
      '<div class="row end ownerbtns"><button class="ghost" data-act="ownerBack">Quay lại</button>' + (canSkip ? '<button class="ghost" data-act="ownerSkip">Bỏ qua</button>' : '') +
      '<button class="ok" data-act="ownerOk"' + (ready ? '' : ' disabled') + '>Đăng ký và tiếp tục</button></div>';
  }

  function vContact() {
    var d = snap.detected;
    var note = d && ui.plateFromCamera && ui.plate === d.plateNumber
      ? 'Camera đã đọc biển số xe của quý khách. Nếu sai, chạm vào ô biển số để sửa.' : 'Để trạm gửi lại tiền hoặc lượt rửa cho đúng quý khách nếu máy gặp sự cố.';
    return stepBar(2) + '<h2>Biển số xe và số điện thoại <span class="small">(không bắt buộc)</span></h2><p class="small">' + note + '</p>' +
      '<div class="row fields">' + field('field', 'plate', 'Biển số xe', ui.plate, '51A12345', ui.field === 'plate') + field('field', 'phone', 'Số điện thoại', ui.phone, '0901234567', ui.field === 'phone') + '</div>' +
      keyRows(ui.field === 'plate' ? PLATE_ROWS : ['1234567890']) + '<div class="grow"></div>' +
      footer('<button class="ghost" data-act="toPackages">Quay lại</button>', pkg(), '<button class="ok" data-act="pay">' + (ui.plate || ui.phone ? 'Thanh toán' : 'Bỏ qua, thanh toán') + '</button>');
  }

  function vPay(s) {
    var p = s.payment || {};
    var method = p.method || s.method || 'vietqr';
    var cashIn = s.cash && s.cash.inserted > 0;
    var ms = snap.methods || [];
    // Đã có tiền giấy trong máy thì không đổi cách trả được nữa: các ô khác mờ đi.
    var tabs = ms.length > 1 ? '<div class="methods">' + ms.map(function (m) {
      return '<button class="method' + (m === method ? ' sel' : '') + '" data-act="method" data-id="' + esc(m) + '"' + (cashIn && m !== method ? ' disabled' : '') + '>' + (METHOD_TABS[m] || esc(METHOD_NAMES[m] || m)) + '</button>';
    }).join('') + '</div>' : '';
    if (method === 'cash') return vPayCash(s, tabs);
    var how = method === 'vietqr'
      ? 'Mở app ngân hàng bất kỳ, quét mã. Số tiền và nội dung đã điền sẵn, xin đừng sửa.'
      : method === 'vnpay' ? 'Mở camera điện thoại hoặc app ngân hàng có VNPAY-QR, quét mã để thanh toán.'
      : 'Mở app ' + (METHOD_NAMES[method] || method) + ' và quét mã để thanh toán.';
    var kv = method === 'vietqr' && p.accountNumber ? '<div class="kv"><span>Ngân hàng</span><b>' + esc(p.bankName || '') + '</b><span>Số tài khoản</span><b>' + esc(p.accountNumber) + '</b>' +
      '<span>Chủ tài khoản</span><b>' + esc(p.accountName || '') + '</b><span>Nội dung</span><b>' + esc(p.transferContent || '') + '</b></div>' : '';
    return payFrame(s, tabs, '<div class="qr">' + qrSvg(p.qrString) + '</div>' + (snap.demo ? '<p class="qrnote">Mã QR mẫu của chế độ thử, không dùng để trả tiền</p>' : '<p class="qrnote">Quét mã để thanh toán</p>'),
      '<p>' + how + '</p>' + kv + '<p class="small">Màn hình tự chuyển khi tiền về, thường mất vài giây.</p>', 'Mã hết hạn sau',
      snap.demo ? '<button class="try" data-act="demoPay">THỬ: giả lập tiền về</button>' : '');
  }
  function payFrame(s, tabs, box, info, until, extra) {
    return stepBar(3) + '<div class="pay"><div class="qrbox">' + box + '</div><div class="info"><div class="bill"><div><small>Gói ' + esc(s.packageName) + (s.plateNumber ? ' · ' + esc(fmtPlate(s.plateNumber)) : '') + '</small><div class="amount">' + vnd(s.amount) + '</div></div>' +
      '<div class="count">' + until + ' <b>' + mmss(s.expiresInS) + '</b></div></div>' + tabs + info +
      '<div class="row paybtns"><button class="ghost" data-act="cancel">Hủy</button>' + extra + '</div></div></div>';
  }

  // Trả tiền mặt: đút vào máy nhận tiền giấy, hoặc trả cho nhân viên. Cả hai đều chờ máy chủ xác nhận.
  function vPayCash(s, tabs) {
    var c = s.cash || {}, got = c.inserted || 0, need = Math.max(0, s.amount - got), over = Math.max(0, got - s.amount);
    var code = esc(s.visitCode || '');
    var box, how, note = '';
    if (c.acceptor) {
      box = '<div class="cashlabel">Máy đã nhận</div><div class="cashgot">' + vnd(got) + '</div>' +
        '<div class="cashneed ' + (need > 0 ? '' : 'full') + '">' + (need > 0 ? 'Còn thiếu ' + vnd(need) : 'Đã đủ tiền. Đang chờ xác nhận…') + '</div>';
      how = 'Đút từng tờ tiền giấy vào máy nhận tiền cạnh màn hình.' + (c.staff ? ' Hoặc trả cho nhân viên trạm và đọc mã lượt <b>' + code + '</b>.' : '');
      note = '<p class="warnline">Máy không thối tiền. ' + (over > 0 ? 'Tiền thừa ' + vnd(over) + ' được ghi có cho quý khách.' : 'Tiền thừa được ghi có cho quý khách để dùng lần sau.') + '</p>' +
        (c.open || need <= 0 ? '' : '<p class="small">Đang mở khe nhận tiền…</p>');
    } else {
      box = '<div class="cashlabel">Mã lượt</div><div class="cashgot">' + code + '</div><div class="cashneed">Đọc mã này cho nhân viên</div>';
      how = 'Trả ' + vnd(s.amount) + ' cho nhân viên trạm và đọc mã lượt <b>' + code + '</b>.';
    }
    var demo = '';
    if (snap.demo && c.acceptor && snap.simulator) demo = '<div class="demobtns"><p>CHẾ ĐỘ THỬ: bấm để giả lập đút một tờ tiền</p><div class="demorow">' +
      [10000, 20000, 50000, 100000].map(function (v) { return '<button class="try" data-act="demoCash" data-id="' + v + '">' + vnd(v).replace(' đ', '') + '</button>'; }).join('') + '</div></div>';
    return payFrame(s, tabs, '<div class="cashbox">' + A.icon('cash') + box + '</div>',
      '<p>' + how + '</p>' + note + '<p class="small">Màn hình tự chuyển khi ' + (c.acceptor ? 'đủ tiền' : 'nhân viên xác nhận đã thu') + '.</p>' + demo, 'Hết hạn sau',
      snap.demo && c.staff ? '<button class="try" data-act="demoPay">THỬ: nhân viên bấm Đã thu</button>' : '');
  }

  function paid(s) { return '<p class="paid">' + A.icon('check') + 'Đã nhận thanh toán ' + vnd(s.amount) + '</p>'; }

  function vPositioning(s) {
    var pos = s.position;
    var msg = pos === 2 ? [SVG_STOP, 'DỪNG LẠI', 'stop', 'Giữ nguyên vị trí, máy sắp rửa'] : pos === 3 ? [SVG_DOWN, 'LÙI LẠI', 'back', 'Lùi xe chậm lại một chút'] : [SVG_UP, 'TIẾN LÊN', '', 'Lái xe chậm vào khoang rửa'];
    return stepBar(4) + '<div class="guide ' + msg[2] + '"><div class="sign"><div class="arrow">' + msg[0] + '</div><div class="posmsg">' + msg[1] + '</div><p>' + msg[3] + '</p></div>' +
      '<div class="side">' + paid(s) + (snap.shared ? '<h2>Mời lái xe vào khoang ' + snap.bayNo + '</h2>' : '<h2>Chuẩn bị trước khi rửa</h2>') +
      '<ul class="tips"><li>' + ['Gập gương', 'Đóng kín cửa kính', 'Hạ ăng-ten', 'Về số N, nhả phanh tay theo hướng dẫn tại trạm'].join('</li><li>') + '</li></ul>' +
      '<p class="small">Còn ' + mmss(s.positioningLeftS) + ' để vào vị trí</p></div></div>';
  }

  /** Danh sách công đoạn của lượt: đã xong, đang chạy, sắp tới. */
  function stageChips(list) {
    if (!list || !list.length) return '';
    return '<div class="stagelist">' + list.map(function (x, i) {
      return '<div class="chip ' + esc(x.mark || 'pending') + '"><b>' + (x.mark === 'done' ? A.icon('check') : (i + 1)) + '</b><span class="cn">' + esc(x.name) + '</span><span class="cs">' + dur(x.seconds) + '</span></div>';
    }).join('') + '</div>';
  }

  // Tự rửa, đã trả tiền: chờ khách bấm rồi mới chạy đồng hồ.
  function vSelfReady(s) {
    var over = s.cash && s.cash.inserted > s.amount ? '<p class="small">Tiền thừa ' + vnd(s.cash.inserted - s.amount) + ' đã được ghi có cho quý khách.</p>' : '';
    return stepBar(4) + split('arrive', s.plateNumber, s.vehicleType, paid(s) + over +
      '<h1>' + (snap.shared ? 'Mời xe vào khoang ' + snap.bayNo : 'Sẵn sàng tự rửa') + '</h1><p class="sub">Đưa xe vào khoang, cầm vòi xịt rồi bấm ' + (snap.bayButtons ? 'nút <b>BẮT ĐẦU</b> tại khoang' : 'nút bên dưới') + '. Đồng hồ chỉ chạy khi quý khách bấm.</p>' +
      stageChips(s.stages) + (snap.bayButtons ? '' : '<button class="big" data-act="selfStart">BẮT ĐẦU RỬA</button>') +
      '<p class="small">Còn ' + mmss(s.selfStartLeftS) + ' để bắt đầu. Quá thời gian này, số tiền được giữ lại cho quý khách.</p>', 'nocam');
  }

  /** Đồng hồ như trên tủ rửa xe: số điện tử lớn, thanh chạy bên dưới. */
  function timer(pct, time, note) {
    return '<div class="timer"><small>' + note + '</small><div class="clock">' + time + '</div><div class="tb1"><i style="width:' + pct.toFixed(1) + '%"></i></div></div>';
  }

  // Tự rửa, đang chạy: mỗi công đoạn một đồng hồ đếm ngược.
  function vSelfWash(s) {
    var st = s.stage, list = s.stages || [];
    if (!st) return vWait('Đang chuyển bước…', 4);
    var idx = 0, i;
    for (i = 0; i < list.length; i++) if (list[i].seq === st.seq) idx = i + 1;
    var last = idx === list.length;
    var manual = st.controlType === 'MANUAL';
    var cls = st.paused ? 'paused' : (st.phase || 'running');
    var clock = !st.paused && st.phase === 'overtime' ? '+' + mmss(st.overtimeS) : mmss(st.remainingS);
    var hint;
    if (st.paused) hint = 'ĐANG TẠM DỪNG. Thiết bị đã tắt, đồng hồ đang đứng.';
    else if (manual) hint = st.phase === 'overtime'
      ? 'Đã quá thời gian gợi ý.' + (st.autoInS != null ? ' Tự chuyển bước sau ' + mmss(st.autoInS) + '.' : ' Xong thì bấm nút bên dưới.')
      : 'Quý khách tự làm bước này. Xong thì bấm nút bên dưới.';
    else hint = (FN_TEXT[st.function] || 'Đang chạy') + '. Hết giờ máy tự chuyển bước.';
    var pct = st.targetS > 0 ? Math.min(100, Math.max(0, 100 - (st.remainingS / st.targetS) * 100)) : 100;
    var btns = '';
    if (st.paused) btns = '<button class="big" data-act="stageResume">Tiếp tục</button>';
    else {
      if (st.customerCanFinish) {
        var label = manual ? (last ? 'Đã rửa xong' : 'Xong bước này') : (last ? 'Kết thúc sớm' : 'Sang bước tiếp');
        btns += '<button class="' + (manual ? 'big' : 'ghost') + '" data-act="stageDone"' + (st.canComplete ? '' : ' disabled') + '>' + label +
          (st.completeInS > 0 ? ' (' + st.completeInS + ')' : '') + '</button>';
      }
      if (st.canPause) btns += '<button class="ghost" data-act="stagePause">Tạm dừng</button>';
    }
    return stepBar(4) + '<div class="washing ' + cls + '">' + timer(pct, clock, 'Bước ' + idx + '/' + list.length) +
      '<div class="side"><p class="sub">' + esc(s.packageName) + '</p><h1>' + esc(st.name) + '</h1><p class="sub hint">' + hint + '</p>' +
      '<div class="acts">' + btns + '</div>' + stageChips(list) +
      '<p class="small">Cả lượt còn khoảng ' + mmss(s.remainingS) + '. Khẩn cấp: bấm nút đỏ DỪNG KHẨN CẤP tại khoang.</p></div></div>';
  }

  var washTotal = 0;
  function vWashing(s) {
    if (s.remainingS > washTotal) washTotal = s.remainingS;
    var pct = washTotal > 0 ? Math.min(100, Math.max(2, 100 - (s.remainingS / washTotal) * 100)) : 5;
    return stepBar(4) + split('wash', s.plateNumber, s.vehicleType, '<div class="now">' + timer(pct, s.remainingS > 0 ? mmss(s.remainingS) : '…', 'còn lại') +
      '<div><p class="sub">Đang rửa xe · ' + esc(s.packageName) + '</p><h1>' + (s.stepEstimated && s.stepName ? 'Khoảng bước: ' : '') + esc(s.stepName || 'Máy đang chạy') + '</h1></div></div>' +
      stageChips(s.stages) + (s.stepEstimated ? '<p class="small">Máy không báo từng công đoạn nên bước đang chạy chỉ là ước tính theo thời gian.</p>' : '') +
      '<p class="warnline">Vui lòng ngồi trong xe, không mở cửa. Khẩn cấp: bấm nút đỏ DỪNG KHẨN CẤP tại trạm hoặc bấm còi.</p>' +
      '<div class="acts"><button class="ghost" data-act="softStop">Yêu cầu dừng</button></div>', 'nocam');
  }

  // Bước 6: rửa xong, mời xe ra. Rửa tự động: máy giữ trạng thái xong tới khi xe rời khoang (EXIT-01).
  function vDone(s) {
    var stars = [1, 2, 3, 4, 5].map(function (n) { return '<button class="' + (s.stars >= n ? 'on' : '') + '" data-act="rate" data-id="' + n + '" aria-label="' + n + ' sao">' + A.icon('star') + '</button>'; }).join('');
    var self = s.washModel === 'SELF_WASH';
    var title = self ? 'Đã rửa xong, mời lái xe ra' : s.exited ? 'Cảm ơn quý khách' : 'Rửa xong, mời lái xe ra';
    var sub = s.endedBy === 'staff' ? 'Nhân viên đã kết thúc lượt rửa. Cảm ơn quý khách!'
      : self ? 'Mời quý khách treo vòi xịt lại chỗ cũ và lái xe ra. Hẹn gặp lại!'
      : s.exited ? 'Xe đã ra khỏi khu rửa. Hẹn gặp lại!'
      : s.exitPending ? 'Mời quý khách lái xe ra khỏi khu rửa để xe sau vào. Cảm ơn quý khách!' : 'Cảm ơn quý khách. Hẹn gặp lại!';
    return stepBar(s.exited ? 6 : 5) + split('out', s.plateNumber, s.vehicleType, '<h1>' + title + '</h1><p class="sub">' + sub + '</p>' +
      '<div class="rate"><p>' + (s.stars ? 'Cảm ơn quý khách đã đánh giá.' : 'Quý khách hài lòng chứ?') + '</p><div class="stars">' + stars + '</div></div>' +
      (s.plateNumber && s.registered ? '<p class="inapp">Lượt rửa này đã có trong app của quý khách.</p>'
        : s.plateNumber && hasCamera() ? '<p class="small">Thêm biển số ' + esc(fmtPlate(s.plateNumber)) + ' vào app của trạm, lần sau camera nhận ra xe ngay.</p>' : '') +
      '<p class="small">Chưa hài lòng? Gọi ' + esc(snap.hotline || 'nhân viên trạm') + '</p>', 'nocam');
  }

  function vResult(s) {
    var st = s.state, t, d, kind = 'warn', icon = 'warn';
    var self = s.washModel === 'SELF_WASH';
    var contact = s.hasContact ? 'Trạm sẽ liên hệ quý khách qua thông tin đã nhập.' : 'Vui lòng gọi hotline và đọc mã lượt để được hỗ trợ.';
    var code = s.visitCode ? '<p class="sub">Mã lượt: <b>' + esc(s.visitCode) + '</b></p>' : '';
    var cashIn = s.cash && s.cash.inserted > 0 ? s.cash.inserted : 0;
    // Tiền giấy đã vào máy mà lượt không thành: nói rõ số tiền và mã lượt để khách được ghi có.
    var cashKept = 'Máy đã nhận ' + vnd(cashIn) + ' tiền giấy. Số tiền này được ghi có cho quý khách để dùng lần sau. ' + contact;
    if (st === 'FAULTED') { t = self ? 'Xin lỗi, thiết bị gặp sự cố' : 'Xin lỗi, máy gặp sự cố'; d = 'Số tiền ' + vnd(s.amount) + ' của quý khách đã được ghi nhận để hoàn lại hoặc rửa lại. ' + contact; }
    else if (st === 'ABANDONED') {
      t = 'Lượt rửa chưa thực hiện';
      d = (s.failReason === 'staff_ended' ? 'Nhân viên đã kết thúc lượt này. ' : self ? 'Quý khách chưa bấm bắt đầu. ' : 'Xe chưa vào vị trí. ') + 'Số tiền ' + vnd(s.amount) + ' được giữ lại cho quý khách. ' + contact;
    }
    else if (st === 'EXPIRED') {
      kind = 'info'; icon = 'clock';
      if (cashIn) { t = 'Hết thời gian trả tiền'; d = cashKept; }
      else if (s.method === 'cash') { t = 'Hết thời gian trả tiền'; d = 'Quý khách chưa bị thu tiền. Nếu đã đưa tiền cho nhân viên, vui lòng báo nhân viên và đọc mã lượt.'; }
      else { t = 'Mã thanh toán đã hết hạn'; d = 'Nếu quý khách đã chuyển tiền, trạm sẽ ghi nhận và hoàn lại. Vui lòng gọi hotline.'; }
    }
    else if (st === 'CANCELLED') {
      t = 'Đã hủy'; kind = 'info'; icon = 'undo';
      if (cashIn) d = cashKept; else { d = 'Quý khách chưa bị trừ tiền.'; code = ''; }
    }
    else if (s.failReason === 'OWNER_REQUIRED') {
      // Thường giao diện tự đưa khách sang màn hình điền (ownerRetryNeeded). Màn hình này chỉ hiện khi không còn gói đã chọn,
      // ví dụ ứng dụng vừa khởi động lại.
      return notice('info', 'form', 'Cần thông tin chủ xe', '<p class="sub">Biển số ' + esc(fmtPlate(s.plateNumber)) +
        ' chưa đăng ký với trạm. Mời quý khách chọn lại gói và điền họ tên, số điện thoại chủ xe.<br>Quý khách chưa bị trừ tiền.</p>' +
        '<button class="big" data-act="dismiss">Chọn lại gói (' + (s.resultLeftS || 0) + ')</button>');
    }
    else { t = 'Chưa tạo được lượt rửa'; d = FAIL[s.failReason] || s.failMessage || 'Vui lòng thử lại.'; code = ''; }
    return notice(kind, icon, t, '<p class="sub">' + esc(d) + '</p>' + code +
      '<p class="sub">Hotline: <b>' + esc(snap.hotline || '') + '</b></p><button class="ghost" data-act="dismiss">Về màn hình chính (' + (s.resultLeftS || 0) + ')</button>');
  }

  function vWait(text, step) { return (step ? stepBar(step) : '') + '<div class="center"><div class="badge info spin">' + A.icon('drop') + '</div><h2>' + text + '</h2></div>'; }

  function view() {
    if (snap.setup) return notice('info', 'form', 'Chào mừng', '<p class="sub">Thiết bị chưa được cài đặt.</p><button class="big" data-act="setup">Cài đặt kiosk</button><p class="small">Phiên bản ' + esc(snap.version) + '</p>');
    if (snap.startError) return notice('warn', 'warn', 'Không khởi động được', '<p class="sub">' + esc(snap.startError) + '</p><p class="small">Giữ góc trên bên trái 3 giây để mở cài đặt.</p>');
    var s = snap.session;
    if (s) {
      if (ui.screen !== 'attract') resetLocal();
      if (ui.retry && s.state === 'ERROR') return vWait('Vui lòng chờ…');
      switch (s.state) {
        case 'CREATING': return vWait('Đang tạo mã thanh toán…', 3);
        case 'RECOVERING': return vWait('Đang kiểm tra lại máy rửa…');
        case 'AWAITING_PAYMENT': return vPay(s);
        case 'PAID': return vWait(s.washModel === 'SELF_WASH' ? 'Đã nhận thanh toán. Đang chuẩn bị khoang rửa…' : 'Đã nhận thanh toán. Đang khởi động máy…', 3);
        case 'SELF_READY': return vSelfReady(s);
        case 'POSITIONING': return vPositioning(s);
        case 'WASHING': return s.washModel === 'SELF_WASH' ? vSelfWash(s) : vWashing(s);
        case 'COMPLETED': return vDone(s);
        default: return vResult(s);
      }
    }
    washTotal = 0;
    if (focus) return vWait('Đang tạo mã thanh toán…', 3);
    if (ui.screen === 'bay' && snap.shared && !snap.blockReason && pkg()) return vBay();
    if (snap.blockReason && ui.screen !== 'attract') resetLocal();
    if (ui.screen === 'vtype' && multiType()) return vVtype();
    if (ui.screen === 'packages' || ui.screen === 'vtype') return vPackages();
    if (ui.screen === 'contact') return vContact();
    if (ui.screen === 'plateCheck') return vPlateCheck();
    if (ui.screen === 'plateFix') return vPlateFix();
    if (ui.screen === 'scan') return vScan();
    if (ui.screen === 'owner') return vOwner();
    return vAttract();
  }

  /**
   * Chỉ sửa đúng phần thay đổi trên màn hình (FLOW-04). Đồng hồ nhảy mỗi giây mà vẽ lại cả trang thì hình động bị giật và
   * cú chạm đúng lúc vẽ lại bị mất. Hai màn hình khác nhau (data-k khác nhau) thì thay hẳn.
   */
  function patch(a, b) {
    var i, n, x, y, xn, yn;
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    for (i = a.attributes.length - 1; i >= 0; i--) { n = a.attributes[i].name; if (!b.hasAttribute(n)) a.removeAttribute(n); }
    for (i = 0; i < b.attributes.length; i++) { n = b.attributes[i].name; if (a.getAttribute(n) !== b.attributes[i].value) a.setAttribute(n, b.attributes[i].value); }
    for (x = a.firstChild, y = b.firstChild; y; x = xn, y = yn) {
      yn = y.nextSibling; xn = x ? x.nextSibling : null;
      if (!x) a.appendChild(y);
      else if (x.nodeName !== y.nodeName || (x.nodeType === 1 && x.getAttribute('data-k') !== y.getAttribute('data-k'))) a.replaceChild(y, x);
      else patch(x, y);
    }
    while (x) { xn = x.nextSibling; a.removeChild(x); x = xn; }
  }
  function show(html) {
    if (!document.createElement || !main.firstChild) { main.innerHTML = html; return; }
    var box = document.createElement('main');
    box.innerHTML = html;
    var changed = !main.firstChild.getAttribute || main.firstChild.getAttribute('data-k') !== box.firstChild.getAttribute('data-k');
    if (changed) { main.innerHTML = html; main.scrollTop = 0; }
    else patch(main.firstChild, box.firstChild);
  }

  function render() {
    var body = view(), s = snap.session;
    var html = '<section class="scr" data-k="' + (s ? s.state : focus ? 'wait' : ui.screen) + '">' + body + '</section>';
    if (html !== lastHtml) { show(html); lastHtml = html; }
    var tag = bayTag(), bt0 = $('bay');
    if (tag !== render.tag) { bt0.innerHTML = tag; render.tag = tag; if (tag) bt0.classList.remove('hidden'); else bt0.classList.add('hidden'); }
    $('station').textContent = snap.stationName || 'Washconnect';
    $('hotline').textContent = snap.hotline || '—';
    var d = new Date(Date.now()); $('clock').textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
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
    else { try { raw = JSON.parse(K.snapshot()) || {}; snap = raw.mode === 'shared' ? S.view(raw, focus) : raw; } catch (e) { snap = { startError: 'Lỗi đọc trạng thái' }; } }
    watchFocus();
    if (ownerRetryNeeded(snap.session) && !ui.retry) { ui.retry = snap.session.failReason; K.dismiss(); }
    if (!snap.session && !focus && ui.retry) applyRetry();
    if (!snap.session && !focus && ui.screen !== 'attract' && Date.now() - ui.lastTouch > IDLE_BACK_S * 1000) resetLocal();
    demoCamera();
    watchCam();
    render();
  }

  // ---------- Thao tác ----------
  function act(a, id) {
    ui.lastTouch = Date.now();
    switch (a) {
      case 'start':
        if (snap.blockReason || snap.allBusy) break;
        // Có biển số camera đọc thì dùng luôn. Trạm bán cả hai hình thức thì hỏi khách trước; chỉ một hình thức thì vào thẳng danh sách gói.
        resetLocal();
        if (snap.shared) {
          // Chạm vào ô một khoang: chỉ lấy biển số của xe đứng ở khoang đó (hoặc ở lối vào chung), không lấy xe của làn khác.
          var no = parseInt(id, 10) || 0, cars = (snap.waiting || []).filter(function (d) { return !no || d.entrance || d.bay === no; });
          var own = cars.filter(function (d) { return no && !d.entrance; })[0] || nextCarOf(cars);
          if (own) useCam(own); else ui.camBay = no;
        } else if (snap.detected && snap.detected.id) useCam(snap.detected);
        proceed();
        break;
      case 'home': resetLocal(); break;
      case 'changeBay': ui.lane = 0; ui.model = null; ui.pkgId = null; ui.opts = {}; ui.wantPay = false; proceed(); break;
      case 'bay': ui.bayTap = parseInt(id, 10); break;
      case 'bayOk': if (!ui.bayShown) break; ui.bayPick = ui.bayShown; ui.bayTap = 0; doPay(); break;
      case 'minimize': if (focus) { setFocus(0); toast('Đã giữ lượt ở khoang này. Chạm số khoang để mở lại.'); } break;
      case 'tile': askCode(parseInt(id, 10)); break;
      case 'vtype': ui.vtype = id; ui.vtypeFromCam = false; ui.model = null; ui.pkgId = null; ui.opts = {}; proceed(); break;
      case 'toVtype': ui.screen = 'vtype'; ui.model = null; ui.pkgId = null; ui.opts = {}; break;
      case 'model': ui.model = id; ui.pkgId = null; ui.opts = {}; ui.screen = 'packages'; break;
      case 'pkg': ui.pkgId = id; ui.opts = {}; break;
      case 'opt': ui.opts[id] = !ui.opts[id]; break;
      case 'toContact':
        if (!pkg()) break;
        // Đã có biển số ở bước 1 (camera đọc hoặc khách gõ) thì không hỏi lại, sang thẳng trả tiền (qua xác nhận, thông tin chủ xe nếu cần).
        if (ui.cam || ui.plateOk) { ui.wantPay = true; proceed(); break; }
        ui.screen = 'contact';
        break;
      case 'toPackages': ui.screen = 'packages'; ui.wantPay = false; break;
      case 'plateYes': ui.plateOk = true; proceed(); break;
      case 'plateRepeat':
        var lp = lastPkg();
        if (!lp) break;
        ui.plateOk = true; ui.model = modelOf(lp); ui.pkgId = lp.id; ui.opts = {}; ui.wantPay = true; proceed();
        break;
      case 'saveCar': if (ownerMode() !== 'optional') break; ui.plateOk = true; ui.ownerAsk = true; proceed(); break;
      case 'plateNo': ui.screen = 'plateFix'; ui.field = 'plate'; break;
      case 'plateFixBack':
        if (ui.cam) { ui.plate = ui.cam.plateNumber; ui.screen = 'plateCheck'; }
        else if (hasCamera()) { ui.plate = ''; ui.screen = 'scan'; }
        else resetLocal();
        break;
      case 'plateManual': ui.plate = ''; ui.field = 'plate'; ui.screen = 'plateFix'; break;
      case 'demoDetect':
        if (!snap.demo || !K.demoDetect || !demoRead(id)) { toast('Không giả lập được'); break; }
        ui.demoFired = true; ui.demoNext = id === 'known' ? 'new' : 'known';
        break;
      case 'plateSkip':
        if (ownerMode() === 'required') break;
        ui.plateSkipped = true; proceed();
        break;
      case 'plateFixDone':
        if (ui.plate.length < 5) break;
        ui.plateOk = true; ui.plateTouched = true; ui.ownerDone = false;
        if (ui.vtypeFromCam && ui.plate !== ui.cam.plateNumber) { ui.vtype = null; ui.vtypeFromCam = false; }
        proceed();
        break;
      case 'ofield': ui.ofield = id; break;
      case 'okey':
        if (ui.ofield === 'phone') { if (id === 'DEL') ui.phone = ui.phone.slice(0, -1); else if (/^\d$/.test(id) && ui.phone.length < 10) ui.phone += id; if (phoneOk(ui.phone) && !nameOk(ui.ownerName)) ui.ofield = 'name'; break; }
        if (id === 'DEL') ui.ownerName = ui.ownerName.slice(0, -1);
        else if (id === 'SP') { if (ui.ownerName && ui.ownerName.slice(-1) !== ' ' && ui.ownerName.length < 59) ui.ownerName += ' '; }
        else if (/^[A-Z]$/.test(id) && ui.ownerName.length < 60) ui.ownerName += id;
        break;
      case 'ownerOk':
        if (!nameOk(ui.ownerName)) { toast('Họ tên chủ xe cần từ 2 đến 60 chữ cái'); ui.ofield = 'name'; break; }
        if (!phoneOk(ui.phone)) { toast('Số điện thoại cần đủ 10 số, bắt đầu bằng số 0'); ui.ofield = 'phone'; break; }
        ui.ownerName = ui.ownerName.replace(/^ +| +$/g, ''); ui.ownerDone = true; ui.ownerForced = false; ui.ownerAsk = false; proceed();
        break;
      case 'ownerSkip':
        if (ownerMode() !== 'optional' || ui.ownerForced) break;
        ui.ownerDone = true; ui.ownerAsk = false; ui.ownerName = ''; proceed();
        break;
      case 'ownerBack':
        if (ui.wantPay) { ui.wantPay = false; ui.ownerForced = false; ui.screen = 'packages'; }
        else if (ui.ownerAsk) { ui.ownerAsk = false; ui.plateOk = false; ui.screen = 'plateCheck'; }
        else resetLocal();
        break;
      case 'field': ui.field = id; break;
      case 'key':
        var f = ui.field, max = f === 'plate' ? 10 : 10;
        if (f === 'plate') ui.plateTouched = true;
        if (id === 'DEL') ui[f] = ui[f].slice(0, -1); else if (ui[f].length < max) ui[f] += id;
        break;
      case 'pay': doPay(); break;
      case 'method': K.changeMethod(id); break;
      case 'cancel':
        var cs = snap.session && snap.session.cash;
        if (cs && cs.inserted > 0) {
          confirmBox('Hủy lượt này?', 'Máy đã nhận ' + vnd(cs.inserted) + ' tiền giấy. Nếu hủy, số tiền này được ghi có cho quý khách (mã lượt ' + (snap.session.visitCode || '') + ') để dùng lần sau. Máy không trả lại tiền giấy.',
            'Hủy lượt', 'Tiếp tục trả tiền', function () { K.cancel(); poll(); });
        } else K.cancel();
        break;
      case 'selfStart': K.selfStart(); break;
      case 'stageDone': stageCall(K.stageDone()); break;
      case 'stagePause': stageCall(K.stagePause()); break;
      case 'stageResume': stageCall(K.stageResume()); break;
      case 'demoCash': if (!K.demoCash(parseInt(id, 10))) toast('Khe nhận tiền đang khóa'); break;
      case 'softStop': K.softStop(); toast('Đã gửi yêu cầu dừng tới máy'); break;
      case 'rate': K.rate(parseInt(id, 10)); break;
      case 'dismiss': K.dismiss(); break;
      case 'demoPay':
        if (snap.simulator) K.demoPay(''); else admin.askPin(function (pin) { if (!K.demoPay(pin)) toast('Không giả lập được'); });
        break;
      case 'setup': admin.setup(); break;
    }
    poll();
  }

  function stageCall(err) { if (err) toast(STAGE_ERR[err] || err); }

  function onAct(e) {
    var el = e.target.closest('[data-act]');
    if (el) act(el.getAttribute('data-act'), el.getAttribute('data-id'));
  }
  main.addEventListener('click', onAct);
  $('bay').addEventListener('click', onAct);
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- Nhân viên: giữ góc trên trái 3 giây ----------
  var holdT = null;
  function holdStart() { holdT = setTimeout(function () { openMenu(); }, 3000); }
  function holdEnd() { clearTimeout(holdT); }
  ['touchstart', 'mousedown'].forEach(function (ev) { $('hold').addEventListener(ev, holdStart); });
  ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach(function (ev) { $('hold').addEventListener(ev, holdEnd); });

  var ov = $('overlay');
  function closeOv() { ov.classList.add('hidden'); ov.innerHTML = ''; ov.onclick = null; }

  /** Hỏi lại trước một việc không quay lại được. */
  function confirmBox(title, text, yes, no, cb) {
    ov.innerHTML = '<div class="sheet narrow confirm"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
      '<div class="grid"><button class="ok" data-k="no">' + esc(no) + '</button><button class="quiet" data-k="yes">' + esc(yes) + '</button></div></div>';
    ov.classList.remove('hidden');
    ov.onclick = function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (!k) return;
      closeOv();
      if (k === 'yes') cb();
    };
  }

  /** Khách mở lại lượt của mình từ sơ đồ trạm (STA-05). */
  function askCode(no) {
    var code = '';
    function draw(msg) {
      ov.innerHTML = '<div class="sheet narrow"><h2>Mở lượt ở khoang ' + no + '</h2><p>Nhập 3 số cuối của biển số xe,<br>hoặc 3 số cuối của mã lượt.</p>' +
        '<div class="dots">' + code + '</div><div class="err">' + (msg || '') + '</div><div class="pinpad">' +
        '123456789'.split('').map(function (d) { return '<button data-k="' + d + '">' + d + '</button>'; }).join('') +
        '<button data-k="X">Đóng</button><button data-k="0">0</button><button data-k="DEL">⌫</button></div></div>';
    }
    ov.classList.remove('hidden'); draw();
    ov.onclick = function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (!k) return;
      if (k === 'X') return closeOv();
      if (k === 'DEL') { code = code.slice(0, -1); return draw(); }
      if (code.length < 3) code += k;
      if (code.length < 3) return draw();
      if (Date.now() < codeLockedUntil) { code = ''; return draw('Nhập sai nhiều lần. Vui lòng chờ 1 phút hoặc gọi nhân viên'); }
      var b = (snap.bays || []).filter(function (x) { return x.no === no; })[0];
      if (!b || !b.hasSession) { closeOv(); toast('Lượt ở khoang ' + no + ' đã kết thúc'); return; }
      if (S.codeOk(b, code)) { codeFails = 0; closeOv(); ui.lastTouch = Date.now(); setFocus(no); poll(); return; }
      code = '';
      if (++codeFails >= 5) { codeFails = 0; codeLockedUntil = Date.now() + 60000; }
      draw('Chưa đúng, vui lòng nhập lại');
    };
  }

  // Mã PIN, bảng quản trị và cài đặt nằm trong admin.js.
  var admin = window.Admin({ K: K, S: S, A: A, ov: ov, $: $, esc: esc, vnd: vnd, mmss: mmss, fmtPlate: fmtPlate, withBay: withBay, poll: function () { poll(); }, toast: toast, patch: patch,
    closeOv: closeOv, BAY_TEXT: BAY_TEXT, BLOCK: BLOCK, snap: function () { return snap; }, raw: function () { return raw; } });
  function openMenu() { if (snap.setup) admin.setup(); else admin.open(); }
  $('staffBtn').addEventListener('click', openMenu);
  ['touchstart', 'mousedown', 'input'].forEach(function (ev) { ov.addEventListener(ev, admin.touch); });

  // Cho bản thử trên web mở menu nhân viên bằng nút bấm (vẫn hỏi PIN như trên thiết bị).
  window.KioskUI = { openStaff: openMenu, refresh: function () { poll(); admin.tick(); } };

  // Cập nhật 2 lần mỗi giây; lúc khách đang tự rửa thì 4 lần mỗi giây để đồng hồ đếm ngược chạy đều.
  (function loop() {
    poll();
    admin.tick();
    var s = snap.session;
    setTimeout(loop, s && s.state === 'WASHING' && s.washModel === 'SELF_WASH' ? 250 : 500);
  })();
})();
