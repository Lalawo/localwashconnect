'use strict';
/*
 * BẢN THỬ TRÊN WEB của kiosk localwashconnect.
 *
 * File này đóng vai "cầu nối" window.Kiosk mà trong ứng dụng Android do phần Java (Agent) cung cấp.
 * Ở đây KHÔNG có máy chủ WashConnect và KHÔNG có máy rửa: tất cả là giả lập chạy ngay trong trình duyệt,
 * để xem và bấm thử giao diện. Không có đồng tiền nào được thu, mã QR chỉ là chữ mẫu.
 *
 * File này không nằm trong APK. Trong ứng dụng thật, window.Kiosk đã có sẵn nên file này không làm gì.
 * Hành vi bám theo core/Agent.java và core/PlcSimulator.java; kiểm thử ở web-preview/test/.
 */
(function (root) {
  var DEMO_QR_PREFIX = 'CHE DO THU - KHONG PHAI MA THANH TOAN';
  var STAFF_PIN = '1234';

  function createSim(opts) {
    opts = opts || {};
    var now = opts.now || function () { return Date.now(); };

    // Thời gian của bản thử (mili giây thật). Rửa chạy nhanh gấp washSpeed lần để khỏi chờ lâu.
    var T = {
      creatingMs: 700, qrS: 300, paidMs: 1200, posForwardMs: 5000, posStopMs: 3000, washSpeed: 5,
      doneS: 25, failS: 60, expiredS: 10, cancelledS: 8, positioningTimeoutS: 300, noCarTimeoutS: 20,
      doneToReadyMs: 2000, paidMachineWaitS: 15, anprMaxAgeS: 180, noticeMs: 4000
    };
    var k;
    for (k in (opts.timings || {})) T[k] = opts.timings[k];

    var OPTIONS = [
      { code: 'UNDERBODY', name: 'Rửa gầm', price: 20000 },
      { code: 'EXTRA_DRY', name: 'Sấy kỹ', price: 15000 }
    ];
    function pkg(id, name, price, plan, order) {
      var d = 0, steps = [];
      plan.forEach(function (p) { d += p[1]; steps.push(p[0]); });
      return { id: id, name: name, price: price, durationSeconds: d, steps: steps, options: OPTIONS, sortOrder: order, plan: plan };
    }
    var PACKAGES = [
      pkg('BASIC', 'Cơ bản', 50000, [['Xịt nước áp lực', 30], ['Chà rửa', 60], ['Xả sạch', 40], ['Sấy khô', 40]], 1),
      pkg('STANDARD', 'Tiêu chuẩn', 70000, [['Xịt nước áp lực', 30], ['Phun bọt', 30], ['Chà rửa', 70], ['Xả sạch', 40], ['Sấy khô', 50]], 2),
      pkg('PREMIUM', 'Cao cấp', 90000, [['Xịt nước áp lực', 30], ['Phun bọt', 30], ['Chà rửa', 70], ['Xả sạch', 40], ['Phủ wax', 40], ['Sấy khô', 60]], 3),
      pkg('PREMIUM_WAX', 'Cao cấp + phủ wax', 120000, [['Xịt nước áp lực', 30], ['Phun bọt', 40], ['Chà rửa kỹ', 90], ['Xả sạch', 40], ['Phủ wax bóng', 60], ['Sấy khô', 70]], 4)
    ];
    var METHODS = ['vietqr', 'momo', 'zalopay', 'vnpay'];

    var m = { state: 'ready', errorCode: 0, estop: false, t0: now(), plan: null, noCar: false, test: false };
    var s = null;           // lượt đang diễn ra
    var paused = false;
    var detected = null;    // biển số camera vừa đọc
    var seq = 1000;
    var history = [];
    var audit = [];
    var notice = null, noticeAt = 0;
    var pinFails = 0, pinLockedUntil = 0;

    function log(text) {
      audit.unshift(new Date(now()).toISOString().replace('T', ' ').slice(0, 19) + '  ' + text);
      if (audit.length > 60) audit.pop();
    }
    function say(text) { notice = text; noticeAt = now(); }
    function findPkg(id) { for (var i = 0; i < PACKAGES.length; i++) if (PACKAGES[i].id === String(id)) return PACKAGES[i]; return null; }
    function normPlate(p) { p = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return p.length >= 5 && p.length <= 10 ? p : ''; }
    function normPhone(p) { p = String(p || '').replace(/\D/g, ''); return /^0\d{9}$/.test(p) ? p : ''; }

    function setSession(state) { s.state = state; s.t0 = now(); log('Lượt ' + (s.visitCode || 'mới') + ': ' + state); }
    function setMachine(state) { m.state = state; m.t0 = now(); }
    function intent(method) {
      var content = 'WC' + s.visitId;
      return {
        method: method, amount: s.amount, transferContent: content,
        // Chữ mẫu, không theo chuẩn VietQR hay ví nào: quét bằng app ngân hàng sẽ không ra lệnh trả tiền.
        qrString: DEMO_QR_PREFIX + ' | ' + method.toUpperCase() + ' | ' + content + ' | ' + s.amount + ' VND',
        bankName: 'Ngân hàng mẫu (bản thử)', accountNumber: '0000000000', accountName: 'TRAM THU WASHCONNECT'
      };
    }
    function closeSession(state, failReason, screenS) {
      s.failReason = failReason || null;
      setSession(state);
      s.resultUntil = now() + screenS * 1000;
      history.unshift({
        at: new Date(now()).toISOString(), 'package': s.packageName, amount: s.amount, state: state,
        visitId: s.visitId || '', failReason: failReason || '', paidMethod: s.paid ? s.method : ''
      });
      if (history.length > 20) history.pop();
    }
    function planFor(p, codes) {
      var plan = p.plan.map(function (x) { return [x[0], x[1]]; });
      if (codes.indexOf('UNDERBODY') >= 0) plan.splice(1, 0, ['Rửa gầm', 40]);
      if (codes.indexOf('EXTRA_DRY') >= 0) plan[plan.length - 1][1] += 30;
      return plan;
    }
    function planTotal(plan) { var t = 0; plan.forEach(function (x) { t += x[1]; }); return t; }
    function washPos() { // vị trí trong chu trình rửa, tính theo "giây của máy"
      var t = (now() - m.t0) / 1000 * T.washSpeed, total = planTotal(m.plan), acc = 0, name = m.plan[m.plan.length - 1][0], idx = m.plan.length;
      for (var i = 0; i < m.plan.length; i++) { if (t < acc + m.plan[i][1]) { name = m.plan[i][0]; idx = i + 1; break; } acc += m.plan[i][1]; }
      return { t: t, total: total, stepName: name, step: idx, remainingS: Math.max(0, Math.ceil(total - t)) };
    }
    function blockReason() {
      if (paused) return 'paused';
      if (m.estop || m.state === 'estop') return 'estop';
      if (m.state === 'fault') return 'machine_fault';
      if (m.state !== 'ready') return 'machine_busy';
      return null;
    }

    // Tiến trạng thái theo đồng hồ. Gọi trước mọi thao tác và mọi lần đọc trạng thái.
    function step() {
      var t = now(), guard = 0;
      if (notice && t - noticeAt > T.noticeMs) notice = null;
      if (detected && t - detected.at > T.anprMaxAgeS * 1000) detected = null;
      // Máy rửa
      if (m.state === 'washing' && washPos().t >= planTotal(m.plan)) { m.test = false; setMachine('done'); }
      if (m.state === 'done' && t - m.t0 >= T.doneToReadyMs && (!s || s.state !== 'WASHING')) setMachine('ready');
      // Lượt rửa
      while (s && guard++ < 10) {
        var st = s.state, age = t - s.t0;
        if (st === 'CREATING' && age >= T.creatingMs) {
          s.visitId = ++seq; s.visitCode = 'WC' + s.visitId;
          s.expiresAt = t + T.qrS * 1000;
          s.payment = intent(s.method);
          setSession('AWAITING_PAYMENT');
        } else if (st === 'AWAITING_PAYMENT' && s.paid) {
          setSession('PAID');
        } else if (st === 'AWAITING_PAYMENT' && t >= s.expiresAt) {
          closeSession('EXPIRED', 'payment_expired', T.expiredS);
        } else if (st === 'PAID' && age >= T.paidMs) {
          if (m.state === 'ready' && !m.estop) {
            m.plan = s.plan; m.test = false; setMachine('waiting_position'); setSession('POSITIONING');
          } else if (age >= T.paidMachineWaitS * 1000) {
            s.errorCode = m.errorCode; closeSession('FAULTED', 'machine_unavailable', T.failS);
          } else break;
        } else if (st === 'POSITIONING') {
          if (m.state === 'fault' || m.state === 'estop') { s.errorCode = m.errorCode; closeSession('FAULTED', m.state === 'estop' ? 'estop' : 'machine_error', T.failS); }
          else if (m.state === 'ready') closeSession('ABANDONED', s.softStop ? 'customer_stopped' : 'plc_returned_ready', T.failS);
          else if (m.state === 'waiting_position') {
            var el = t - m.t0;
            if (m.noCar) {
              if (el >= T.noCarTimeoutS * 1000) { setMachine('ready'); closeSession('ABANDONED', 'positioning_timeout', T.failS); }
              else break;
            } else if (el >= T.posForwardMs + T.posStopMs) { setMachine('washing'); setSession('WASHING'); }
            else if (el >= T.positioningTimeoutS * 1000) { setMachine('ready'); closeSession('ABANDONED', 'positioning_timeout', T.failS); }
            else break;
          } else break;
        } else if (st === 'WASHING') {
          if (m.state === 'fault' || m.state === 'estop') { s.errorCode = m.errorCode; closeSession('FAULTED', m.state === 'estop' ? 'estop' : 'machine_error', T.failS); }
          else if (m.state === 'done' || m.state === 'ready') closeSession('COMPLETED', null, T.doneS);
          else break;
        } else if (s.resultUntil && t >= s.resultUntil) {
          s = null;
        } else break;
      }
    }

    function sessionJson() {
      if (!s) return null;
      var t = now();
      var o = {
        id: s.id, state: s.state, packageName: s.packageName, amount: s.amount, method: s.method, visitCode: s.visitCode || null,
        steps: s.steps, failReason: s.failReason || null, failMessage: null, errorCode: s.errorCode || 0,
        stateAgeS: Math.floor((t - s.t0) / 1000), stars: s.stars || 0, plateNumber: s.plateNumber || null, hasContact: !!(s.plateNumber || s.phone)
      };
      if (s.state === 'AWAITING_PAYMENT') { o.payment = s.payment; o.expiresInS = Math.max(0, Math.ceil((s.expiresAt - t) / 1000)); }
      if (s.state === 'POSITIONING') {
        var el = t - m.t0, limit = m.noCar ? T.noCarTimeoutS : T.positioningTimeoutS;
        o.position = !m.noCar && el >= T.posForwardMs ? 2 : 1;
        o.positioningLeftS = Math.max(0, Math.ceil(limit - el / 1000));
      }
      if (s.state === 'WASHING' && m.state === 'washing') { var w = washPos(); o.step = w.step; o.stepName = w.stepName; o.remainingS = w.remainingS; }
      if (s.resultUntil) o.resultLeftS = Math.max(0, Math.ceil((s.resultUntil - t) / 1000));
      return o;
    }

    function snapshotObj() {
      step();
      var br = s ? null : blockReason();
      var mach = { online: true, state: m.state, errorCode: m.errorCode, step: 0, remainingS: 0, position: 0 };
      if (m.state === 'washing') { var w = washPos(); mach.step = w.step; mach.remainingS = w.remainingS; }
      var o = {
        now: new Date(now()).toISOString(), demo: true, simulator: true, webPreview: true, version: 'web-thu',
        salesOpen: !s && !br, blockReason: br, stationName: 'Trạm thử Washconnect', hotline: '1900 0000', bayName: 'Làn 1',
        packages: PACKAGES.map(function (p) {
          return { id: p.id, name: p.name, price: p.price, durationSeconds: p.durationSeconds, steps: p.steps, options: p.options, sortOrder: p.sortOrder };
        }),
        methods: METHODS, machine: mach, backendOnline: true, outbox: 0
      };
      if (notice) o.notice = notice;
      if (detected && !s) o.detected = { plateNumber: detected.plateNumber, displayPlate: detected.displayPlate, needsConfirmation: false, customerName: detected.customerName };
      var sj = sessionJson();
      if (sj) o.session = sj;
      return o;
    }

    function pinOk(pin) { return String(pin) === STAFF_PIN; }

    // ---------- Cầu nối: cùng tên hàm với KioskBridge.java ----------
    var bridge = {
      snapshot: function () { return JSON.stringify(snapshotObj()); },
      select: function (packageId, optionCodesJson, method, plate, phone) {
        step();
        if (s) return 'session_active';
        var br = blockReason(); if (br) return br;
        var p = findPkg(packageId); if (!p) return 'no_config';
        var codes = []; try { codes = JSON.parse(optionCodesJson || '[]') || []; } catch (e) { codes = []; }
        codes = codes.filter(function (c) { return OPTIONS.some(function (o) { return o.code === c; }); });
        var amount = p.price; OPTIONS.forEach(function (o) { if (codes.indexOf(o.code) >= 0) amount += o.price; });
        var pl = normPlate(plate), source = 'manual';
        if (detected) { source = pl && pl === detected.plateNumber ? 'anpr' : (pl ? 'anpr_corrected' : 'manual'); }
        s = {
          id: 'web-' + now(), state: 'CREATING', t0: now(), packageId: p.id, packageName: p.name, amount: amount,
          method: METHODS.indexOf(method) >= 0 ? method : 'vietqr', options: codes, plan: planFor(p, codes),
          plateNumber: pl, phone: normPhone(phone), plateSource: source, paid: false
        };
        s.steps = s.plan.map(function (x) { return x[0]; });
        detected = null; // một lần nhận diện chỉ dùng cho một lượt
        log('Khách chọn gói ' + p.name + ', ' + amount + ' đ, biển số ' + (pl || 'không nhập') + ' (' + source + ')');
        return '';
      },
      cancel: function () { step(); if (s && s.state === 'AWAITING_PAYMENT' && !s.paid) closeSession('CANCELLED', 'customer_cancelled', T.cancelledS); },
      changeMethod: function (method) {
        step();
        if (s && s.state === 'AWAITING_PAYMENT' && !s.paid && METHODS.indexOf(method) >= 0 && method !== s.method) { s.method = method; s.payment = intent(method); log('Đổi cách trả tiền: ' + method); }
      },
      softStop: function () {
        step();
        if (!s) return;
        if (s.state === 'WASHING' && m.state === 'washing') { s.softStop = true; setMachine('done'); log('Khách yêu cầu dừng, máy kết thúc sớm'); }
        else if (s.state === 'POSITIONING' && m.state === 'waiting_position') { s.softStop = true; setMachine('ready'); }
        step();
      },
      dismiss: function () { step(); if (s && s.resultUntil) s = null; },
      rate: function (n) { step(); n = parseInt(n, 10); if (s && s.state === 'COMPLETED' && n >= 1 && n <= 5) { s.stars = n; log('Khách đánh giá ' + n + ' sao'); } },
      demoPay: function () {
        step();
        if (!s || s.state !== 'AWAITING_PAYMENT') return false;
        s.paid = true; log('GIẢ LẬP: máy chủ báo tiền đã về cho ' + s.visitCode);
        step();
        return true;
      },
      checkPin: function (pin) {
        if (now() < pinLockedUntil) return false;
        if (pinOk(pin)) { pinFails = 0; return true; }
        if (++pinFails >= 5) { pinFails = 0; pinLockedUntil = now() + 60000; log('Nhập sai PIN 5 lần, khóa 1 phút'); }
        return false;
      },
      getSettings: function () { return '{}'; },
      saveSettings: function () { return 'Bản thử trên web không có phần cài đặt.'; },
      staffInfo: function (pin) {
        if (!pinOk(pin)) return '{}';
        return JSON.stringify({ driver: 'Máy giả lập trên web', paused: paused, sessions: history, audit: audit });
      },
      staff: function (pin, action, arg) {
        if (!pinOk(pin)) return 'Sai mã PIN';
        step();
        switch (action) {
          case 'pause': paused = true; log('Nhân viên tạm ngưng bán'); return '';
          case 'resume': paused = false; log('Nhân viên mở bán lại'); return '';
          case 'reload': say('Đã tải lại giá và gói'); return '';
          case 'reset': return test.reset() || '';
          case 'test':
            if (s || m.state !== 'ready' || m.estop) return 'Máy đang bận hoặc đang có lượt rửa';
            var p = PACKAGES[Math.max(1, Math.min(4, parseInt(arg, 10) || 1)) - 1];
            m.plan = planFor(p, []); m.test = true; setMachine('washing'); log('Chạy thử chương trình ' + arg); return '';
          case 'sim_anpr': test.detectPlate(); return '';
          case 'sim_fault': test.fault(); return '';
          case 'sim_estop_on': test.estop(true); return '';
          case 'sim_estop_off': test.estop(false); return '';
          case 'sim_nocar_on': test.noCar(true); return '';
          case 'sim_nocar_off': test.noCar(false); return '';
          default: return 'Chức năng này chỉ có trên thiết bị Android.';
        }
      }
    };

    // ---------- Tình huống thử (bảng "Tình huống thử" và kiểm thử dùng) ----------
    // Mỗi hàm trả về '' nếu làm được, hoặc một câu giải thích vì sao lúc này chưa làm được.
    var test = {
      detectPlate: function () {
        step();
        if (s) return 'Đang có lượt rửa. Camera chỉ chào khách khi màn hình đang chờ.';
        detected = { plateNumber: '51K12345', displayPlate: '51K-123.45', customerName: 'Anh N*** V** A', at: now() };
        log('GIẢ LẬP: camera đọc được biển số 51K-123.45');
        return '';
      },
      pay: function () { return bridge.demoPay('') ? '' : 'Chưa có mã QR nào đang chờ trả tiền. Hãy chọn gói và bấm Thanh toán trước.'; },
      expireQr: function () {
        step();
        if (!s || s.state !== 'AWAITING_PAYMENT') return 'Chưa có mã QR nào đang chờ trả tiền.';
        s.expiresAt = now(); step(); return '';
      },
      skipWash: function () {
        step();
        if (m.state !== 'washing') return 'Máy chưa ở bước rửa.';
        m.t0 = now() - (planTotal(m.plan) - 4) / T.washSpeed * 1000; return '';
      },
      fault: function () {
        step();
        if (m.state === 'estop') return 'Máy đang dừng khẩn.';
        m.errorCode = 12; setMachine('fault'); log('GIẢ LẬP: máy báo lỗi 12'); step(); return '';
      },
      estop: function (on) {
        step();
        if (on) { m.estop = true; m.errorCode = 1; setMachine('estop'); log('GIẢ LẬP: bấm nút dừng khẩn'); }
        else { if (!m.estop) return 'Nút dừng khẩn chưa được bấm.'; m.estop = false; log('GIẢ LẬP: nhả nút dừng khẩn (còn phải xóa lỗi máy)'); }
        step(); return '';
      },
      noCar: function (on) { m.noCar = !!on; log('GIẢ LẬP: ' + (on ? 'xe sẽ không vào vị trí' : 'xe vào vị trí bình thường')); return ''; },
      reset: function () {
        step();
        if (m.estop) return 'Nút dừng khẩn còn đang bấm. Hãy nhả nút trước.';
        if (m.state !== 'fault' && m.state !== 'estop') return 'Máy không có lỗi nào cần xóa.';
        m.errorCode = 0; setMachine('ready'); log('Nhân viên xóa lỗi máy'); return '';
      },
      setPaused: function (on) { paused = !!on; return ''; },
      info: function () {
        step();
        return { machine: m.state, estop: m.estop, noCar: m.noCar, paused: paused, session: s ? s.state : null, plateSource: s ? s.plateSource : null };
      }
    };

    log('Mở bản thử trên web');
    return { bridge: bridge, test: test, timings: T, snapshot: snapshotObj };
  }

  // ---------- Chạy trong Node (kiểm thử) ----------
  if (typeof module !== 'undefined' && module.exports) { module.exports = { createSim: createSim, DEMO_QR_PREFIX: DEMO_QR_PREFIX, STAFF_PIN: STAFF_PIN }; return; }

  // ---------- Chạy trong trình duyệt ----------
  if (!root || !root.document) return;
  // Trong ứng dụng Android cầu nối thật đã có sẵn: tuyệt đối không ghi đè.
  if (root.Kiosk || String(root.location && root.location.href).indexOf('file:///android_asset/') === 0) return;

  var sim = createSim();
  root.Kiosk = sim.bridge;
  var doc = root.document;

  var MACHINE = { ready: 'sẵn sàng', waiting_position: 'chờ xe vào vị trí', washing: 'đang rửa', done: 'vừa rửa xong', fault: 'đang báo lỗi', estop: 'đang dừng khẩn' };
  var SESSION = {
    CREATING: 'đang tạo mã thanh toán', AWAITING_PAYMENT: 'đang chờ trả tiền', PAID: 'đã trả tiền', POSITIONING: 'xe đang vào vị trí', WASHING: 'đang rửa',
    COMPLETED: 'rửa xong', FAULTED: 'máy lỗi sau khi đã trả tiền', ABANDONED: 'xe không vào vị trí', EXPIRED: 'mã QR hết hạn', CANCELLED: 'khách đã hủy'
  };
  function h(text) { return String(text).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function boot() {
    var extra = doc.getElementById('bannerExtra');
    if (!extra) return;
    var btn = doc.createElement('button');
    btn.type = 'button'; btn.id = 'simOpen'; btn.textContent = 'Tình huống thử';
    extra.appendChild(btn);
    var panel = doc.createElement('div');
    panel.id = 'simPanel'; panel.className = 'overlay hidden';
    doc.body.appendChild(panel);
    var msg = '';

    function draw() {
      var i = sim.test.info();
      panel.innerHTML = '<div class="sheet"><h2>Tình huống thử</h2>' +
        '<p class="hint">Đây là bản thử trên web: máy chủ và máy rửa đều là giả lập, không thu tiền thật. Các nút dưới đây đóng vai những việc xảy ra ngoài đời để bạn xem kiosk phản ứng thế nào.</p>' +
        '<p>Máy rửa: <span class="tag ' + (i.machine === 'fault' || i.machine === 'estop' ? 'bad' : 'ok') + '">' + h(MACHINE[i.machine] || i.machine) + '</span> · Lượt hiện tại: <span class="tag">' + h(i.session ? (SESSION[i.session] || i.session) : 'chưa có') + '</span>' +
        (i.paused ? ' · <span class="tag bad">đang tạm ngưng bán</span>' : '') + '</p>' +
        '<div class="err" id="simMsg">' + h(msg) + '</div>' +
        '<h3>Khách và tiền</h3><div class="grid">' +
        '<button data-t="detectPlate">Camera đọc được biển số 51K-123.45</button>' +
        '<button class="ok" data-t="pay">Tiền đã về</button>' +
        '<button class="quiet" data-t="expireQr">Mã QR hết hạn ngay</button>' +
        '<button class="quiet" data-t="skipWash">Tua nhanh tới cuối chu trình rửa</button></div>' +
        '<h3>Sự cố</h3><div class="grid">' +
        '<button class="bad" data-t="fault">Máy báo lỗi</button>' +
        (i.estop ? '<button data-t="estopOff">Nhả nút dừng khẩn</button>' : '<button class="bad" data-t="estopOn">Bấm nút dừng khẩn</button>') +
        (i.noCar ? '<button data-t="noCarOff">Cho xe vào vị trí bình thường</button>' : '<button class="quiet" data-t="noCarOn">Xe không vào vị trí (chờ 20 giây thay vì 5 phút)</button>') +
        '<button class="quiet" data-t="reset">Xóa lỗi máy</button></div>' +
        '<h3>Nhân viên</h3><div class="grid">' +
        '<button class="quiet" data-t="staff">Mở menu nhân viên (PIN ' + STAFF_PIN + ')</button>' +
        '<button class="ok" data-t="close">Đóng</button></div>' +
        '<p class="hint">Đường đi bình thường: Chạm để bắt đầu, chọn gói, bấm Thanh toán, rồi bấm nút đỏ "THỬ: giả lập tiền về" ngay trên màn hình trả tiền.</p></div>';
    }
    function open() { msg = ''; draw(); panel.classList.remove('hidden'); }
    function close() { panel.classList.add('hidden'); panel.innerHTML = ''; }
    btn.addEventListener('click', open);
    panel.addEventListener('click', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-t');
      if (!t) { if (e.target === panel) close(); return; }
      if (t === 'close') return close();
      if (t === 'staff') { close(); if (root.KioskUI) root.KioskUI.openStaff(); return; }
      var r = t === 'estopOn' ? sim.test.estop(true) : t === 'estopOff' ? sim.test.estop(false)
        : t === 'noCarOn' ? sim.test.noCar(true) : t === 'noCarOff' ? sim.test.noCar(false) : sim.test[t]();
      if (root.KioskUI) root.KioskUI.refresh();
      // Việc làm được và thấy ngay trên màn hình kiosk thì đóng bảng lại cho dễ nhìn.
      if (!r && (t === 'detectPlate' || t === 'pay' || t === 'expireQr' || t === 'skipWash' || t === 'fault' || t === 'estopOn')) return close();
      msg = r || (t === 'estopOff' ? 'Đã nhả nút. Bấm "Xóa lỗi máy" để máy sẵn sàng trở lại.' : 'Đã làm.'); draw();
    });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : null);
