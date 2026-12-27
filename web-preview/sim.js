'use strict';
/*
 * BẢN THỬ TRÊN WEB của kiosk localwashconnect.
 *
 * File này đóng vai "cầu nối" window.Kiosk mà trong ứng dụng Android do phần Java (Agent) cung cấp.
 * Ở đây KHÔNG có máy chủ WashConnect và KHÔNG có máy rửa: tất cả là giả lập chạy ngay trong trình duyệt,
 * để xem và bấm thử giao diện. Không có đồng tiền nào được thu, mã QR chỉ là chữ mẫu, tiền mặt chỉ là nút bấm.
 *
 * Có đủ hai hình thức rửa (Tự rửa, Rửa tự động) với quy trình và số giây từng công đoạn giống cấu hình mẫu
 * của máy chủ thử trong ứng dụng (core/DemoBackend.java), và tiền mặt theo hai cách (nhân viên, máy nhận tiền giấy).
 *
 * File này không nằm trong APK. Trong ứng dụng thật, window.Kiosk đã có sẵn nên file này không làm gì.
 * Hành vi bám theo core/Agent.java, core/StageEngine.java và core/PlcSimulator.java; kiểm thử ở web-preview/test/.
 */
(function (root) {
  var DEMO_QR_PREFIX = 'CHE DO THU - KHONG PHAI MA THANH TOAN';
  var STAFF_PIN = '1234';
  var SELF = 'SELF_WASH', AUTO = 'AUTOMATIC_WASH';

  // =====================================================================
  // Bộ đếm giờ từng công đoạn: cùng công thức và cùng luật với core/StageEngine.java
  //   đã chạy = (lúc tạm dừng hoặc bây giờ) - lúc bắt đầu - tổng thời gian tạm dừng
  //   còn lại = mục tiêu + gia hạn - đã chạy
  // =====================================================================
  var Stage = (function () {
    function isDone(s) { return s.status === 'completed' || s.status === 'skipped' || s.status === 'timed_out' || s.status === 'failed'; }
    function isLive(s) { return s.status === 'running' || s.status === 'paused'; }
    function timerDriven(s) { return s.controlType === 'TIMER' || s.controlType === 'TIMER_DEVICE'; }
    function budgetMs(s) { return Math.round((s.targetSeconds + (s.extendedSeconds || 0)) * 1000); }
    function elapsedMs(s, now) {
      if (!s.startedAt) return 0;
      var end = s.completedAt != null ? s.completedAt : (s.pausedAt != null ? s.pausedAt : now);
      return Math.max(0, end - s.startedAt - (s.pausedMs || 0));
    }
    function remainingMs(s, now) { return budgetMs(s) - elapsedMs(s, now); }
    function expiryAt(s) { return s.startedAt + budgetMs(s) + (s.pausedMs || 0); }
    function graceMs(s) { return Math.round((s.overtimeLimitSeconds || 0) * 1000); }
    function minMs(s) { return Math.round((s.minSeconds || 0) * 1000); }
    function current(steps) { for (var i = 0; i < steps.length; i++) if (isLive(steps[i])) return steps[i]; return null; }
    function find(steps, seq) { for (var i = 0; i < steps.length; i++) if (steps[i].sequenceNo === seq) return steps[i]; return null; }
    function nextPending(steps, after) {
      var best = null;
      steps.forEach(function (s) { if (s.sequenceNo > after && s.status === 'pending' && (!best || s.sequenceNo < best.sequenceNo)) best = s; });
      return best;
    }
    function allDone(steps) { return steps.length > 0 && steps.every(isDone); }
    /** Khách có được bấm xong công đoạn này không (công đoạn của máy thì không). */
    function customerAllowed(s) {
      if (s.controlType === 'DEVICE') return false;
      if (s.controlType === 'MANUAL') return s.confirmationBy !== 'staff';
      return true;
    }
    function begin(s, at) { s.status = 'running'; s.startedAt = at; delete s.pausedAt; }
    function finish(s, at, source, status) {
      if (s.status === 'paused' && s.pausedAt != null) { s.pausedMs = (s.pausedMs || 0) + Math.max(0, at - s.pausedAt); delete s.pausedAt; }
      s.status = status; s.completedAt = at; s.completionSource = source;
    }
    function after(steps, s, at) {
      if (s.autoAdvance === false) return;
      var n = nextPending(steps, s.sequenceNo);
      if (n) begin(n, at);
    }
    function startSession(steps, at) { if (!current(steps)) { var f = nextPending(steps, 0); if (f) begin(f, at); } }

    /** Đưa đồng hồ tới `now`. Trả null khi lượt còn chạy, hoặc completed | end_session | fault. */
    function advance(steps, now) {
      for (var guard = 0; guard < steps.length * 2 + 2; guard++) {
        var s = current(steps);
        if (!s || s.status !== 'running' || remainingMs(s, now) > 0) break;
        var endAt = expiryAt(s);
        if (timerDriven(s) && s.autoComplete) { finish(s, endAt, 'timer', 'completed'); after(steps, s, endAt); continue; }
        var limitAt = endAt + graceMs(s), action = s.timeoutAction || 'wait';
        if (now < limitAt || action === 'wait') break;
        if (action === 'advance') { finish(s, limitAt, 'timer', 'completed'); after(steps, s, limitAt); continue; }
        if (action === 'fault') { finish(s, limitAt, 'system', 'failed'); return 'fault'; }
        if (action === 'end_session') {
          finish(s, limitAt, 'system', 'timed_out');
          steps.forEach(function (x) { if (x.status === 'pending') finish(x, limitAt, 'system', 'skipped'); });
          return 'end_session';
        }
        break;
      }
      return allDone(steps) ? 'completed' : null;
    }

    /** Khách (hoặc nhân viên) báo một công đoạn đã xong. Trả { error } hoặc { outcome }. */
    function complete(steps, seq, at, source, skip) {
      var out = advance(steps, at);
      if (out) return { outcome: out };
      var s = find(steps, seq);
      if (!s) return { error: 'STEP_NOT_FOUND' };
      if (isDone(s)) return {};
      if (!isLive(s)) return { error: 'STEP_NOT_RUNNING' };
      if (source === 'customer' && !customerAllowed(s)) return { error: 'SOURCE_NOT_ALLOWED' };
      if (!skip && source === 'customer' && s.controlType !== 'MANUAL' && elapsedMs(s, at) < minMs(s)) return { error: 'MIN_DURATION_NOT_REACHED' };
      finish(s, at, source, skip ? 'skipped' : 'completed');
      after(steps, s, at);
      return { outcome: advance(steps, at) };
    }
    function pause(steps, seq, at, source) {
      var out = advance(steps, at);
      if (out) return { outcome: out };
      var s = find(steps, seq);
      if (!s) return { error: 'STEP_NOT_FOUND' };
      if (s.status === 'paused') return {};
      if (s.status !== 'running') return { error: 'STEP_NOT_RUNNING' };
      if (!s.pauseAllowed && source !== 'staff') return { error: 'PAUSE_NOT_ALLOWED' };
      s.status = 'paused'; s.pausedAt = at;
      return {};
    }
    function resume(steps, seq, at) {
      var s = find(steps, seq);
      if (!s) return { error: 'STEP_NOT_FOUND' };
      if (s.status === 'running') return {};
      if (s.status !== 'paused' || s.pausedAt == null) return { error: 'STEP_NOT_RUNNING' };
      s.pausedMs = (s.pausedMs || 0) + Math.max(0, at - s.pausedAt);
      delete s.pausedAt; s.status = 'running';
      return { outcome: advance(steps, at) };
    }
    function finishAll(steps, at, source) {
      steps.forEach(function (s) {
        if (isDone(s)) return;
        if (!s.startedAt) s.startedAt = at;
        finish(s, at, source, 'completed');
      });
    }
    function remainingTotalS(steps, now) {
      var total = 0;
      steps.forEach(function (s) { if (!isDone(s)) total += isLive(s) ? Math.max(0, remainingMs(s, now)) / 1000 : s.targetSeconds; });
      return Math.ceil(total);
    }
    function phase(s, now) {
      if (!isLive(s)) return null;
      var r = remainingMs(s, now);
      if (r <= 0) return 'overtime';
      var warn = Math.round((s.warningBeforeSeconds || 0) * 1000);
      return warn > 0 && r <= warn ? 'warning' : 'running';
    }
    /** Công đoạn đang chạy, dạng gọn cho giao diện (cùng tên trường với StageEngine.view). */
    function view(s, now) {
      var remaining = remainingMs(s, now), minLeft = minMs(s) - elapsedMs(s, now), manual = s.controlType === 'MANUAL';
      var can = isLive(s) && customerAllowed(s) && (manual || minLeft <= 0);
      var v = {
        seq: s.sequenceNo, code: s.stageCode, name: s.stageName, controlType: s.controlType, 'function': s.deviceFunction || null, status: s.status,
        targetS: Math.round(budgetMs(s) / 1000), remainingS: Math.ceil(Math.max(0, remaining) / 1000),
        overtimeS: remaining < 0 ? Math.floor(-remaining / 1000) : 0, phase: phase(s, now), canComplete: can,
        completeInS: manual || minLeft <= 0 ? 0 : Math.ceil(minLeft / 1000),
        canPause: s.status === 'running' && !!s.pauseAllowed, paused: s.status === 'paused', customerCanFinish: customerAllowed(s)
      };
      var action = s.timeoutAction || 'wait';
      if (remaining <= 0 && action !== 'wait' && s.status === 'running') v.autoInS = Math.ceil(Math.max(0, remaining + graceMs(s)) / 1000);
      return v;
    }
    return { isDone: isDone, isLive: isLive, current: current, find: find, startSession: startSession, advance: advance, complete: complete,
      pause: pause, resume: resume, finishAll: finishAll, remainingTotalS: remainingTotalS, view: view, remainingMs: remainingMs };
  })();

  // =====================================================================
  // Cấu hình mẫu: giống cấu hình của máy chủ thử trong ứng dụng (core/DemoBackend.java)
  // =====================================================================
  function st(seq, code, name, control, fn, sec, min, warn, autoComplete, by, pause, action, limit) {
    return { sequenceNo: seq, stageCode: code, stageName: name, controlType: control, deviceFunction: fn, targetSeconds: sec, minSeconds: min,
      warningBeforeSeconds: warn, autoAdvance: true, autoComplete: autoComplete, confirmationBy: by, pauseAllowed: pause, timeoutAction: action, overtimeLimitSeconds: limit };
  }
  function selfWorkflow(code, name, rinse, foam, brush, fin) {
    return { code: code, name: name, washModel: SELF, stages: [
      st(1, 'PRE_RINSE', 'Xịt nước', 'TIMER_DEVICE', 'WATER', rinse, 10, 5, true, 'any', true, 'advance', null),
      st(2, 'FOAM', 'Xịt xà phòng', 'TIMER_DEVICE', 'FOAM', foam, 10, 5, true, 'any', true, 'advance', null),
      st(3, 'BRUSH_WASH', 'Tự lấy cọ chà rửa', 'MANUAL', null, brush, 0, 10, false, 'customer', false, 'advance', 300),
      st(4, 'FINAL_RINSE', 'Xịt nước lần cuối', 'TIMER_DEVICE', 'WATER', fin, 10, 5, true, 'any', true, 'advance', null),
      st(5, 'COMPLETION_CHECK', 'Xác nhận hoàn thành', 'MANUAL', null, 10, 0, 0, false, 'any', false, 'advance', 120)
    ] };
  }
  function autoWorkflow(code, name, foam, brush, fin, premium) {
    var n = 1, stages = [
      st(n++, 'VEHICLE_POSITIONING', 'Đưa xe vào vị trí', 'DEVICE', null, 30, 0, 0, false, 'any', false, 'wait', null),
      st(n++, 'PRE_RINSE', 'Xịt nước', 'TIMER_DEVICE', 'WATER', 20, 0, 0, false, 'any', false, 'wait', null),
      st(n++, 'FOAM', 'Xịt xà phòng', 'TIMER_DEVICE', 'FOAM', foam, 0, 0, false, 'any', false, 'wait', null),
      st(n++, 'ROTATING_BRUSH', 'Chổi quay', 'DEVICE', 'BRUSH', brush, 0, 0, false, 'any', false, 'wait', null),
      st(n++, 'FINAL_RINSE', 'Xịt nước lần cuối', 'TIMER_DEVICE', 'WATER', fin, 0, 0, false, 'any', false, 'wait', null)
    ];
    if (premium) {
      stages.push(st(n++, 'WAX', 'Phủ bóng', 'TIMER_DEVICE', 'WAX', 20, 0, 0, false, 'any', false, 'wait', null));
      stages.push(st(n++, 'DRY', 'Sấy khô', 'TIMER_DEVICE', 'DRY', 40, 0, 0, false, 'any', false, 'wait', null));
    }
    stages.push(st(n, 'MACHINE_COMPLETED', 'Máy báo hoàn tất', 'DEVICE', null, 10, 0, 0, false, 'any', false, 'wait', null));
    return { code: code, name: name, washModel: AUTO, stages: stages };
  }
  /** Các công đoạn khách thấy và máy rửa chạy: bỏ công đoạn "của máy" không có thiết bị ở hai đầu (đưa xe vào, máy báo xong). */
  function washStages(wf) {
    if (wf.washModel === SELF) return wf.stages;
    var bare = function (x) { return x.controlType === 'DEVICE' && !x.deviceFunction; };
    var a = 0, b = wf.stages.length;
    while (a < b && bare(wf.stages[a])) a++;
    while (b > a && bare(wf.stages[b - 1])) b--;
    return wf.stages.slice(a, b);
  }

  /** Cài đặt mẫu cho trang Cài đặt của bảng quản trị: chỉ để xem, không lưu. */
  function sampleSettings(mode, no, count) {
    var rows = [];
    for (var i = 1; i <= (count || 0); i++) rows.push({ name: 'Khoang ' + i, deviceToken: 'wcd_mau_' + i, plcHost: '192.168.1.1' + i, plcPort: '502', plcUnitId: '1', camera: '192.168.1.6' + i });
    return { configured: true, screenMode: mode, bayNo: no || '', bayCount: String(count || 2), bayButtons: '0', backendUrl: 'https://washconnect.example', deviceToken: 'wcd_mau', driver: 'modbus-tcp',
      plcHost: '192.168.1.11', plcPort: '502', plcUnitId: '1', cashAcceptor: '0', cashPulseValue: '10000', cameraHost: '192.168.1.61', cameraPort: '8099', bays: rows, managed: [] };
  }

  function newServer() { return { seq: 1000, owners: { '51K12345': 'NGUYEN VAN AN' }, vehicleOf: { '51K12345': 'car' }, last: {} }; }

  function createSim(opts) {
    opts = opts || {};
    var now = opts.now || function () { return Date.now(); };

    // Thời gian của bản thử (mili giây thật). Rửa tự động chạy nhanh gấp washSpeed lần để khỏi chờ lâu;
    // tự rửa chạy đúng số giây cấu hình để thấy đúng đồng hồ đếm ngược ngoài đời.
    var T = {
      creatingMs: 700, qrS: 300, paidMs: 1200, posForwardMs: 5000, posStopMs: 3000, washSpeed: 5,
      doneS: 25, failS: 60, expiredS: 10, cancelledS: 8, positioningTimeoutS: 300, noCarTimeoutS: 20,
      doneToReadyMs: 2000, paidMachineWaitS: 15, anprMaxAgeS: 180, noticeMs: 4000,
      selfStartTimeoutS: 300, pauseMaxS: 120, cashConfirmMs: 800
    };
    var k;
    for (k in (opts.timings || {})) T[k] = opts.timings[k];

    var OPTIONS = [
      { code: 'UNDERBODY', name: 'Rửa gầm', price: 20000, bit: 0 },
      { code: 'EXTRA_DRY', name: 'Sấy kỹ', price: 15000, bit: 1 }
    ];
    var WORKFLOWS = {};
    [autoWorkflow('WF-AUTO-001', 'Rửa tự động tiêu chuẩn', 15, 40, 20, false),
      autoWorkflow('WF-AUTO-002', 'Rửa tự động kỹ', 25, 70, 30, false),
      autoWorkflow('WF-AUTO-003', 'Rửa tự động cao cấp', 25, 70, 30, true),
      selfWorkflow('WF-SELF-001', 'Tự rửa tiêu chuẩn', 30, 20, 60, 30),
      selfWorkflow('WF-SELF-002', 'Tự rửa kỹ', 45, 30, 90, 45)].forEach(function (w) { WORKFLOWS[w.code] = w; });
    var PACKAGES = [
      { id: 'SELF_BASIC', name: 'Tự rửa cơ bản', price: 30000, workflowCode: 'WF-SELF-001', options: [], sortOrder: 1 },
      { id: 'SELF_PLUS', name: 'Tự rửa kỹ', price: 45000, workflowCode: 'WF-SELF-002', options: [], sortOrder: 2 },
      { id: 'BASIC', name: 'Cơ bản', price: 50000, workflowCode: 'WF-AUTO-001', options: OPTIONS, sortOrder: 3 },
      { id: 'STANDARD', name: 'Tiêu chuẩn', price: 70000, workflowCode: 'WF-AUTO-002', options: OPTIONS, sortOrder: 4 },
      { id: 'PREMIUM', name: 'Cao cấp', price: 90000, workflowCode: 'WF-AUTO-003', options: OPTIONS, sortOrder: 5 }
    ];
    var METHODS = ['vietqr', 'momo', 'zalopay', 'vnpay', 'cash'];
    var CASH = { staff: true, acceptor: opts.acceptor !== false };
    var modelsOn = opts.models || [SELF, AUTO];   // trạm thử bán cả hai hình thức; bảng "Tình huống thử" đổi được
    // Loại xe trạm phục vụ, như cấu hình kiosk.vehicleTypes của WashConnect (mặc định chỉ ô tô). Mỗi loại xe có bảng giá riêng:
    // xe máy chỉ có tự rửa và rẻ hơn, xe tải, xe khách giá gấp đôi.
    var VEHICLE_ORDER = ['motorcycle', 'car', 'commercial'];
    var VEHICLE_NAMES = { motorcycle: 'xe máy', car: 'ô tô', commercial: 'xe tải, xe khách' };
    var MOTO_PRICES = { SELF_BASIC: 15000, SELF_PLUS: 25000 };
    var vehicleTypesOn = ['car'];

    var m = { state: 'ready', errorCode: 0, estop: false, t0: now(), plan: null, noCar: false, holdCar: false, test: false, fn: null };
    var s = null;           // lượt đang diễn ra
    var paused = false;
    var detected = null;    // biển số camera vừa đọc
    var linked;             // lần đọc khách đang dùng do giao diện nói rõ (ANPR-12), undefined = chưa nói
    var lastRead = null;    // lần đọc gần nhất, cho bảng liên kết
    var anprSeq = 0;
    var anprOn = true;      // máy chủ có trả biển số camera đọc (false: trạm không có camera)
    // Thông tin chủ xe: máy chủ thật mặc định "required" (bắt buộc). owners: biển số đã đăng ký và họ tên chủ xe (như bảng xe của máy chủ).
    var ownerInfo = 'required';
    // Trạm nhiều khoang: các khoang chung danh sách xe và chung dãy mã lượt, như cùng một máy chủ (opts.server).
    var server = opts.server || newServer();
    var owners = server.owners;
    var vehicleOf = server.vehicleOf;   // loại xe của xe đã đăng ký
    var history = [];
    var audit = [];
    var fnLog = [];         // nhật ký bật/tắt thiết bị tự rửa, ví dụ WATER, OFF, FOAM, OFF
    var exitWait = null;    // rửa tự động xong mà xe chưa ra khỏi khoang (máy giữ trạng thái xong)
    var exits = [];         // giờ xe ra kiosk đã gửi về WashConnect (vehicle.exited)
    var strayCash = 0;      // tiền giấy vào khi không có lượt nào chờ trả
    var notice = null, noticeAt = 0;
    var pinFails = 0, pinLockedUntil = 0;

    function log(text) {
      audit.unshift(new Date(now()).toISOString().replace('T', ' ').slice(0, 19) + '  ' + text);
      if (audit.length > 60) audit.pop();
    }
    function say(text) { notice = text; noticeAt = now(); }
    function wfOf(p) { return WORKFLOWS[p.workflowCode]; }
    /** Giá gói theo loại xe, null nếu không bán cho loại xe đó. */
    function priceFor(p, vt) {
      if (vt === 'motorcycle') return MOTO_PRICES[p.id] || null;
      return vt === 'commercial' ? p.price * 2 : p.price;
    }
    /** Như máy chủ thật: mỗi gói một mục cho mỗi loại xe, cùng mã gói, giá theo loại xe. */
    function sellable() {
      var out = [];
      vehicleTypesOn.forEach(function (vt) {
        PACKAGES.forEach(function (p) {
          var price = priceFor(p, vt);
          if (price != null && modelsOn.indexOf(wfOf(p).washModel) >= 0) out.push({ p: p, vt: vt, price: price });
        });
      });
      return out;
    }
    /** Gói theo mã và loại xe; không nói loại xe thì lấy loại đầu tiên, đúng như máy chủ mặc định. */
    function findPkg(id, vt) {
      var ps = sellable(), want = vt || vehicleTypesOn[0];
      for (var i = 0; i < ps.length; i++) if (ps[i].p.id === String(id) && ps[i].vt === want) return ps[i];
      return null;
    }
    function soldTypes() {
      var ps = sellable();
      return VEHICLE_ORDER.filter(function (vt) { return ps.some(function (x) { return x.vt === vt; }); });
    }
    function normPlate(p) { p = String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return p.length >= 5 && p.length <= 10 ? p : ''; }
    function normPhone(p) { p = String(p || '').replace(/\D/g, ''); return /^0\d{9}$/.test(p) ? p : ''; }
    /** Họ tên chủ xe như Agent.normName: bỏ dấu, in hoa, chỉ chữ cái và dấu cách, 2 đến 60 ký tự. Sai thì ''. */
    function normName(n) {
      n = String(n || '');
      if (n.normalize) n = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      n = n.replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '');
      return n.replace(/ /g, '').length >= 2 && n.length <= 60 ? n : '';
    }
    function ownerMode() { return ownerInfo === 'optional' || ownerInfo === 'required' ? ownerInfo : 'off'; }
    /** Tên đã che như máy chủ: "NGUYEN VAN AN" thành "NGUYEN V. A.". */
    function maskName(n) { var w = String(n).split(/\s+/); return w[0] + w.slice(1).map(function (x) { return ' ' + x.charAt(0) + '.'; }).join(''); }
    function displayPlate(k) { var mm = /^(\d{2}[A-Z]{1,2})(\d{4,5})$/.exec(k) || /^(\d{2}[A-Z]\d)(\d{5})$/.exec(k); return mm ? mm[1] + '-' + (mm[2].length === 5 ? mm[2].slice(0, 3) + '.' + mm[2].slice(3) : mm[2]) : k; }
    function isSelf() { return !!s && s.washModel === SELF; }

    /** Gói như giao diện nhận từ Agent: kèm hình thức, quy trình và các công đoạn để hiển thị. */
    function catalogEntry(offer) {
      var p = offer.p, wf = wfOf(p), total = 0;
      var stages = washStages(wf).map(function (x) { total += x.targetSeconds; return { name: x.stageName, seconds: x.targetSeconds }; });
      return { id: p.id, name: p.name, price: offer.price, vehicleType: offer.vt, durationSeconds: total, steps: stages.map(function (x) { return x.name; }), options: p.options,
        sortOrder: p.sortOrder, washModel: wf.washModel, workflowCode: wf.code, workflowName: wf.name, stages: stages, totalSeconds: total };
    }

    function setSession(state) { s.state = state; s.t0 = now(); log('Lượt ' + (s.visitCode || 'mới') + ': ' + state); }
    function setMachine(state) { m.state = state; m.t0 = now(); }
    function intent(method) {
      var content = 'WC' + s.visitId;
      if (method === 'cash') return { method: 'cash', amount: s.amount, transferContent: content, qrString: null, cashReceived: s.cashInserted };
      return {
        method: method, amount: s.amount, transferContent: content,
        // Chữ mẫu, không theo chuẩn VietQR hay ví nào: quét bằng app ngân hàng sẽ không ra lệnh trả tiền.
        qrString: DEMO_QR_PREFIX + ' | ' + method.toUpperCase() + ' | ' + content + ' | ' + s.amount + ' VND',
        bankName: 'Ngân hàng mẫu (bản thử)', accountNumber: '0000000000', accountName: 'TRAM THU WASHCONNECT'
      };
    }
    function closeSession(state, failReason, screenS) {
      s.failReason = failReason || null;
      if (state === 'COMPLETED' && s.plateNumber) server.last[s.plateNumber] = s.packageId;
      setSession(state);
      s.resultUntil = now() + screenS * 1000;
      if (s.cashInserted > 0 && !s.paidDone) log('Lượt ' + (s.visitCode || '') + ' không thành khi máy đã nhận ' + s.cashInserted + ' đ tiền giấy: máy chủ ghi có cho khách');
      history.unshift({
        at: new Date(now()).toISOString(), 'package': s.packageName, amount: s.amount, state: state,
        visitId: s.visitId || '', failReason: failReason || '', paidMethod: s.paidDone ? s.method : '',
        washModel: s.washModel, cashInserted: s.cashInserted || 0
      });
      if (history.length > 300) history.pop();
    }
    /** Kế hoạch gửi cho máy rửa tự động: tên và số giây từng công đoạn lấy từ quy trình. Tùy chọn của gói do máy làm thêm. */
    function planFor(p, codes) {
      var plan = washStages(wfOf(p)).map(function (x) { return [x.stageName, x.targetSeconds, x.sequenceNo]; });
      if (codes.indexOf('UNDERBODY') >= 0) plan[0][1] += 40;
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
      if (m.state === 'done') return 'exit_pending';   // xe vừa rửa chưa ra khỏi khoang
      if (m.state !== 'ready') return 'machine_busy';
      if (!sellable().length) return 'no_packages';
      return null;
    }
    /** Máy về sẵn sàng sau khi xe rời khoang. Kiosk ghi giờ xe ra của lượt vừa rửa và gửi về WashConnect. */
    function carLeft(t) {
      if (m.state === 'done') setMachine('ready');
      if (!exitWait) return;
      var waited = Math.round((t - exitWait.since) / 1000);
      exits.push({ visitId: exitWait.visitId, at: new Date(t).toISOString(), waitedSeconds: waited });
      log('Xe đã ra khỏi khu rửa sau ' + waited + ' giây: kiosk gửi giờ xe ra về WashConnect (vehicle.exited)');
      if (s && s.visitId === exitWait.visitId) s.exitedAt = t;
      exitWait = null;
    }
    function machineBad() { return m.state === 'fault' || m.state === 'estop'; }
    function faultSession() { s.errorCode = m.errorCode; closeSession('FAULTED', m.state === 'estop' ? 'estop' : 'machine_error', T.failS); }

    /** Thiết bị tự rửa phải bật lúc này: của công đoạn đang chạy (không tạm dừng), hoặc null. */
    function wantedFunction() {
      if (!s || s.state !== 'WASHING' || !isSelf()) return null;
      var c = Stage.current(s.stages);
      return c && c.status === 'running' ? (c.deviceFunction || null) : null;
    }
    function syncFunction() {
      var f = wantedFunction();
      if (f === m.fn) return;
      if (m.fn) fnLog.push('OFF');
      if (f) fnLog.push(f);
      m.fn = f;
      if (fnLog.length > 200) fnLog.splice(0, fnLog.length - 200);
    }
    function finishSelf(outcome) {
      if (outcome === 'fault') { closeSession('FAULTED', 'stage_timeout', T.failS); return; }
      s.selfOutcome = outcome;
      closeSession('COMPLETED', null, T.doneS);
    }

    // Tiến trạng thái theo đồng hồ. Gọi trước mọi thao tác và mọi lần đọc trạng thái.
    function step() {
      var t = now(), guard = 0;
      if (notice && t - noticeAt > T.noticeMs) notice = null;
      if (detected && s) detected.at = t;   // xe đang chờ khách trước rửa xong: chưa tính là quá hạn (ANPR-14)
      if (detected && t - detected.at > (opts.bayNo ? 600 : T.anprMaxAgeS) * 1000) detected = null;
      // Máy rửa
      if (m.state === 'washing' && washPos().t >= planTotal(m.plan)) { m.test = false; setMachine('done'); }
      if (m.state === 'done' && !m.holdCar && t - m.t0 >= T.doneToReadyMs && (!s || s.state !== 'WASHING')) carLeft(t);
      // Lượt rửa
      while (s && guard++ < 12) {
        var state = s.state, age = t - s.t0;
        if (state === 'CREATING' && age >= T.creatingMs && s.ownerRequired) {
          // Như máy chủ thật: bắt buộc thông tin chủ xe mà biển số chưa đăng ký (kể cả biển nhập tay) thì không tạo lượt.
          log('Máy chủ: biển số ' + s.plateNumber + ' chưa đăng ký, cần thông tin chủ xe (OWNER_REQUIRED)');
          closeSession('ERROR', 'OWNER_REQUIRED', T.failS);
        } else if (state === 'CREATING' && age >= T.creatingMs) {
          if (s.owner && s.plateNumber && !owners[s.plateNumber]) {
            owners[s.plateNumber] = s.owner;
            vehicleOf[s.plateNumber] = s.vehicleType;
            log('Máy chủ: đăng ký xe ' + s.plateNumber + ' cho khách mới, có sự đồng ý lưu thông tin');
          }
          s.visitId = ++server.seq; s.visitCode = 'WC' + s.visitId;
          s.expiresAt = t + T.qrS * 1000;
          s.payment = intent(s.method);
          setSession('AWAITING_PAYMENT');
        } else if (state === 'AWAITING_PAYMENT' && s.paid && t >= (s.paidAt || 0)) {
          s.paidDone = true;
          setSession('PAID');
        } else if (state === 'AWAITING_PAYMENT' && !s.paid && t >= s.expiresAt) {
          closeSession('EXPIRED', 'payment_timeout', T.expiredS);
        } else if (state === 'PAID' && age >= T.paidMs) {
          if (m.state === 'ready' && !m.estop) {
            if (isSelf()) setSession('SELF_READY');   // tự rửa: chờ khách bấm, chưa chạy đồng hồ
            else { m.plan = s.plan; m.test = false; setMachine('waiting_position'); setSession('POSITIONING'); }
          } else if (age >= T.paidMachineWaitS * 1000) {
            s.errorCode = m.errorCode; closeSession('FAULTED', 'machine_unavailable', T.failS);
          } else break;
        } else if (state === 'SELF_READY') {
          if (machineBad()) faultSession();
          else if (age >= T.selfStartTimeoutS * 1000) closeSession('ABANDONED', 'start_timeout', T.failS);
          else break;
        } else if (state === 'POSITIONING') {
          if (machineBad()) faultSession();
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
        } else if (state === 'WASHING' && isSelf()) {
          if (machineBad()) { faultSession(); continue; }
          // Tạm dừng quá lâu thì tự chạy tiếp, để khoang không bị giữ mãi.
          var cur = Stage.current(s.stages);
          if (cur && cur.pausedAt != null && t - cur.pausedAt > T.pauseMaxS * 1000) { Stage.resume(s.stages, cur.sequenceNo, cur.pausedAt + T.pauseMaxS * 1000); log('Tạm dừng quá lâu: tự chạy tiếp'); }
          var out = Stage.advance(s.stages, t);
          if (out) finishSelf(out); else break;
        } else if (state === 'WASHING') {
          if (machineBad()) faultSession();
          else if (m.state === 'done' || m.state === 'ready') {
            var carIn = m.state === 'done';
            closeSession('COMPLETED', null, T.doneS);
            exitWait = { visitId: s.visitId, since: t };
            if (!carIn) carLeft(t);
          }
          else break;
        } else if (s.resultUntil && t >= s.resultUntil) {
          s = null;
        } else break;
      }
      syncFunction();
    }

    function sessionJson() {
      if (!s) return null;
      var t = now(), self = isSelf();
      var o = {
        id: s.id, state: s.state, washModel: s.washModel, packageName: s.packageName, amount: s.amount, method: s.method, visitCode: s.visitCode || null,
        steps: s.steps, failReason: s.failReason || null, failMessage: null, errorCode: s.errorCode || 0,
        stateAgeS: Math.floor((t - s.t0) / 1000), stars: s.stars || 0, plateNumber: s.plateNumber || null, hasContact: !!(s.plateNumber || s.phone), registered: !!(s.plateNumber && owners[s.plateNumber])
      };
      if (s.state === 'AWAITING_PAYMENT') { o.payment = s.payment; o.expiresInS = Math.max(0, Math.ceil((s.expiresAt - t) / 1000)); }
      if (s.cashInserted > 0 || s.method === 'cash')
        o.cash = { inserted: s.cashInserted, received: s.cashInserted, staff: CASH.staff, acceptor: CASH.acceptor, open: gateOpen() };
      if (s.state === 'POSITIONING') {
        var el = t - m.t0, limit = m.noCar ? T.noCarTimeoutS : T.positioningTimeoutS;
        o.position = !m.noCar && el >= T.posForwardMs ? 2 : 1;
        o.positioningLeftS = Math.max(0, Math.ceil(limit - el / 1000));
      }
      if (s.state === 'SELF_READY') o.selfStartLeftS = Math.max(0, Math.ceil(T.selfStartTimeoutS - (t - s.t0) / 1000));
      var currentPos = -1, list;
      if (self) {
        list = s.stages;
        if (s.state === 'WASHING') {
          var cur = Stage.current(list);
          if (cur) { o.stage = Stage.view(cur, t); currentPos = list.indexOf(cur); }
          o.remainingS = Stage.remainingTotalS(list, t);
        }
        o.stages = list.map(function (x, i) {
          var mark = s.state === 'COMPLETED' || Stage.isDone(x) ? 'done' : i === currentPos ? 'current' : 'pending';
          return { seq: x.sequenceNo, name: x.stageName, seconds: Math.round(x.targetSeconds), mark: mark };
        });
      } else {
        if (s.state === 'WASHING' && m.state === 'washing') { var w = washPos(); o.step = w.step; o.stepName = w.stepName; o.remainingS = w.remainingS; currentPos = w.step - 1; }
        o.stages = s.plan.map(function (x, i) {
          var mark = s.state === 'COMPLETED' ? 'done' : currentPos < 0 ? 'pending' : i < currentPos ? 'done' : i === currentPos ? 'current' : 'pending';
          return { seq: x[2], name: x[0], seconds: x[1], mark: mark };
        });
      }
      if (s.resultUntil) o.resultLeftS = Math.max(0, Math.ceil((s.resultUntil - t) / 1000));
      if (s.state === 'COMPLETED' && s.endedBy) o.endedBy = s.endedBy;
      if (s.state === 'COMPLETED' && !self) {
        if (exitWait && exitWait.visitId === s.visitId) o.exitPending = true;
        if (s.exitedAt) o.exited = true;
      }
      return o;
    }

    /** Khe nhận tiền chỉ mở khi lượt đang chờ trả bằng tiền mặt. */
    function gateOpen() { return !!s && s.state === 'AWAITING_PAYMENT' && s.method === 'cash' && CASH.acceptor && !s.paid; }

    function snapshotObj() {
      step();
      var br = s ? null : blockReason();
      var mach = { online: true, state: m.state, errorCode: m.errorCode, step: 0, remainingS: 0, position: 0, 'function': m.fn };
      if (m.state === 'washing') { var w = washPos(); mach.step = w.step; mach.remainingS = w.remainingS; }
      var o = {
        now: new Date(now()).toISOString(), demo: true, simulator: true, webPreview: true, version: 'web-thu',
        salesOpen: !s && !br, blockReason: br, stationName: 'Trạm thử Washconnect', hotline: '1900 0000', bayName: opts.bayName || 'Khu rửa 1', bayNo: opts.singleNo || '',
        packages: sellable().map(catalogEntry), models: modelsOn.slice(), vehicleTypes: soldTypes(),
        methods: METHODS, cash: { staff: CASH.staff, acceptor: CASH.acceptor }, machine: mach, backendOnline: true, outbox: 0
      };
      if (notice) o.notice = notice;
      o.ownerInfo = ownerMode();
      o.anpr = anprOn;
      if (detected && !s) o.detected = { id: detected.id, plateNumber: detected.plateNumber, displayPlate: detected.displayPlate,
        needsConfirmation: detected.needsConfirmation, registered: !!detected.customerName, customerName: detected.customerName,
        confidence: detected.confidence, capturedAt: detected.capturedAt, entrance: detected.entrance,
        vehicleType: detected.customerName ? (vehicleOf[detected.plateNumber] || null) : null, lastPackageId: server.last[detected.plateNumber] || null };
      var sj = sessionJson();
      if (sj) o.session = sj;
      return o;
    }

    /** Một dòng của bảng liên kết (LNK-02), cùng dạng với core/StationLinks.java. */
    function linkRow() {
      var no = opts.bayNo || opts.singleNo || '', name = no ? 'Khoang ' + no : 'Khoang này';
      return { no: opts.bayNo || 0, name: name, ok: true, items: [
        { part: 'Máy chủ', level: 'ok', text: (opts.bayName || 'Khu rửa 1') + ' (giả lập)' },
        { part: 'Tủ điều khiển', level: 'warn', text: 'Máy giả lập, chưa nối máy thật' },
        !anprOn ? { part: 'Camera', level: 'warn', text: 'Chưa khai báo camera, khách tự gõ biển số' }
          : { part: 'Camera', level: 'ok', text: 'Camera giả lập' + (lastRead ? ': đọc ' + lastRead : '') }] };
    }
    function pinOk(pin) { return String(pin) === STAFF_PIN; }

    /** Khách bấm một nút ở công đoạn tự rửa đang chạy. Trả '' nếu được nhận, hoặc mã từ chối (cùng mã với Agent). */
    function stageOp(op) {
      step();
      if (!s || s.state !== 'WASHING' || !isSelf()) return 'STEP_NOT_RUNNING';
      var cur = Stage.current(s.stages);
      if (!cur) return 'STEP_NOT_RUNNING';
      var t = now(), r;
      if (op === 'done') r = Stage.complete(s.stages, cur.sequenceNo, t, 'customer', false);
      else if (op === 'pause') r = Stage.pause(s.stages, cur.sequenceNo, t, 'customer');
      else r = Stage.resume(s.stages, cur.sequenceNo, t);
      if (r.error) return r.error;
      log('Khách bấm ' + (op === 'done' ? 'xong' : op === 'pause' ? 'tạm dừng' : 'tiếp tục') + ' ở công đoạn ' + cur.sequenceNo + ' (' + cur.stageName + ')');
      if (r.outcome) finishSelf(r.outcome);
      step();
      return '';
    }

    // ---------- Cầu nối: cùng tên hàm với KioskBridge.java ----------
    var bridge = {
      snapshot: function () { return JSON.stringify(snapshotObj()); },
      /** Lần camera đọc khách đang dùng, '' nếu khách tự gõ. Gọi ngay trước select, như KioskBridge.java. */
      linkDetection: function (json) { try { linked = json ? JSON.parse(json) : null; } catch (e) { linked = null; } },
      links: function (pin) { return pinOk(pin) ? JSON.stringify({ bays: [linkRow()], problems: [], cameraUrl: 'http://192.168.1.50:8099/' }) : ''; },
      select: function (packageId, optionCodesJson, method, plate, phone, ownerName, vehicleType) {
        step();
        var cam = linked === undefined ? detected : linked, camKnown = cam && (cam.registered || cam.customerName);
        linked = undefined;
        if (s) return 'session_active';
        var br = blockReason(); if (br) return br;
        var offer = findPkg(packageId, vehicleType || null);
        if (!offer) return vehicleType && findPkg(packageId, null) ? 'Gói này không bán cho loại xe đã chọn' : 'Gói không tồn tại';
        var p = offer.p;
        if (METHODS.indexOf(method) < 0) method = 'vietqr';
        // Thông tin chủ xe: cùng cách kiểm tra và cùng câu báo lỗi với Agent (OWNER-01..03).
        var mode = ownerMode(), owner = '', pn = normPhone(phone), plt = normPlate(plate);
        if (mode !== 'off' && String(ownerName || '').replace(/\s/g, '')) {
          owner = normName(ownerName);
          if (!owner) return 'Họ tên chủ xe cần từ 2 đến 60 chữ cái';
          if (!pn) return 'Số điện thoại cần đủ 10 số, bắt đầu bằng số 0';
        }
        if (mode === 'required' && !owner && plt && cam && !camKnown && plt === cam.plateNumber) return 'Cần họ tên và số điện thoại chủ xe';
        var wf = wfOf(p);
        var codes = []; try { codes = JSON.parse(optionCodesJson || '[]') || []; } catch (e) { codes = []; }
        codes = codes.filter(function (c) { return p.options.some(function (o) { return o.code === c; }); });
        var amount = offer.price; p.options.forEach(function (o) { if (codes.indexOf(o.code) >= 0) amount += o.price; });
        var pl = normPlate(plate), source = 'manual';
        if (cam) { source = pl && pl === cam.plateNumber ? 'anpr' : (pl ? 'anpr_corrected' : 'manual'); }
        s = {
          id: 'web-' + (opts.bayNo || 1) + '-' + now(), state: 'CREATING', t0: now(), packageId: p.id, packageName: p.name, amount: amount, washModel: wf.washModel,
          workflowCode: wf.code, method: method, options: codes, plateNumber: pl, phone: normPhone(phone), plateSource: source, camId: cam && pl ? cam.id : null,
          paid: false, cashInserted: 0, owner: owner || null, vehicleType: offer.vt,
          ownerRequired: mode === 'required' && !!pl && pl.length >= 2 && !owners[pl] && !owner
        };
        if (wf.washModel === SELF) {
          // Bản chụp quy trình của lượt: đổi cấu hình sau đó không ảnh hưởng lượt đang chạy.
          s.stages = wf.stages.map(function (x) { var c = {}, key; for (key in x) c[key] = x[key]; c.status = 'pending'; return c; });
          s.steps = s.stages.map(function (x) { return x.stageName; });
        } else {
          s.plan = planFor(p, codes);
          s.steps = s.plan.map(function (x) { return x[0]; });
        }
        if (cam && detected && detected.id === cam.id) detected = null; // một lần nhận diện chỉ dùng cho một lượt
        log('Khách chọn gói ' + p.name + ' (' + (wf.washModel === SELF ? 'tự rửa' : 'rửa tự động') + ', quy trình ' + wf.code + '), ' + amount + ' đ' +
          (vehicleTypesOn.length > 1 ? ', ' + VEHICLE_NAMES[offer.vt] : '') + ', biển số ' + (pl || 'không nhập') + ' (' + source + ')' +
          (owner ? ', khách điền thông tin chủ xe' : ''));
        return '';
      },
      cancel: function () { step(); if (s && s.state === 'AWAITING_PAYMENT' && !s.paid) closeSession('CANCELLED', 'customer_cancelled', T.cancelledS); },
      changeMethod: function (method) {
        step();
        if (!s || s.state !== 'AWAITING_PAYMENT' || s.paid || METHODS.indexOf(method) < 0 || method === s.method) return;
        if (s.cashInserted > 0) { say('Máy đã nhận tiền giấy nên không đổi cách trả được'); return; }
        s.method = method; s.payment = intent(method); log('Đổi cách trả tiền: ' + method);
      },
      softStop: function () {
        step();
        if (!s || isSelf()) return;
        if (s.state === 'WASHING' && m.state === 'washing') { s.softStop = true; setMachine('done'); log('Khách yêu cầu dừng, máy kết thúc sớm'); }
        else if (s.state === 'POSITIONING' && m.state === 'waiting_position') { s.softStop = true; setMachine('ready'); }
        step();
      },
      // ----- Tự rửa -----
      selfStart: function () {
        step();
        if (!s || s.state !== 'SELF_READY') return;
        setSession('WASHING');
        Stage.startSession(s.stages, now());
        log('Khách bấm BẮT ĐẦU RỬA');
        step();
      },
      stageDone: function () { return stageOp('done'); },
      stagePause: function () { return stageOp('pause'); },
      stageResume: function () { return stageOp('resume'); },
      dismiss: function () { step(); if (s && s.resultUntil) s = null; },
      rate: function (n) { step(); n = parseInt(n, 10); if (s && s.state === 'COMPLETED' && n >= 1 && n <= 5) { s.stars = n; log('Khách đánh giá ' + n + ' sao'); } },
      /** GIẢ LẬP máy chủ báo đã trả: tiền chuyển khoản/ví về, hoặc (với tiền mặt) nhân viên bấm "Đã thu" trên WashConnect. */
      demoPay: function () {
        step();
        if (!s || s.state !== 'AWAITING_PAYMENT' || s.paid) return false;
        s.paid = true; s.paidAt = now();
        log(s.method === 'cash' ? 'GIẢ LẬP: nhân viên bấm Đã thu cho ' + s.visitCode : 'GIẢ LẬP: máy chủ báo tiền đã về cho ' + s.visitCode);
        step();
        return true;
      },
      /** GIẢ LẬP camera đọc biển số (ANPR-10): known = khách quen 51K-123.45, new = xe chưa đăng ký 30A-999.99. */
      demoDetect: function (kind) { return (kind === 'known' || kind === 'new') && test.detectPlate(kind) === ''; },
      /** GIẢ LẬP khách đút một tờ tiền vào máy nhận tiền. Trả false nếu khe đang khóa (máy trả lại tờ tiền). */
      demoCash: function (amount) {
        step();
        amount = parseInt(amount, 10);
        if (!(amount > 0) || !gateOpen()) return false;
        s.cashInserted += amount;
        s.payment = intent('cash');
        log('GIẢ LẬP: máy nhận tiền +' + amount + ' đ, tổng ' + s.cashInserted + ' đ cho ' + s.visitCode);
        if (s.cashInserted >= s.amount) {
          // Kiosk chỉ báo số tiền về máy chủ; máy chủ cộng đủ rồi mới báo đã trả (ở đây giả lập trễ một chút).
          s.paid = true; s.paidAt = now() + T.cashConfirmMs;
          if (s.cashInserted > s.amount) log('Tiền thừa ' + (s.cashInserted - s.amount) + ' đ: máy chủ ghi có cho khách');
        }
        step();
        return true;
      },
      checkPin: function (pin) {
        if (now() < pinLockedUntil) return false;
        if (pinOk(pin)) { pinFails = 0; return true; }
        if (++pinFails >= 5) { pinFails = 0; pinLockedUntil = now() + 60000; log('Nhập sai PIN 5 lần, khóa 1 phút'); }
        return false;
      },
      getSettings: function () { return JSON.stringify(sampleSettings('single', opts.singleNo)); },
      saveSettings: function () { return 'Bản thử trên web không lưu cài đặt. Trên thiết bị Android, bấm Lưu là máy chạy theo cài đặt mới.'; },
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
          case 'end_session': return test.staffEndSession();
          case 'test':
            if (s || m.state !== 'ready' || m.estop) return 'Máy đang bận hoặc đang có lượt rửa';
            var autos = PACKAGES.filter(function (x) { return wfOf(x).washModel === AUTO; });
            var p = autos[Math.max(1, Math.min(autos.length, parseInt(arg, 10) || 1)) - 1];
            m.plan = planFor(p, []); m.test = true; setMachine('washing'); log('Chạy thử chương trình ' + arg); return '';
          case 'sim_anpr': return test.detectPlate('known');
          case 'sim_anpr_new': return test.detectPlate('new');
          case 'sim_anpr_unsure': return test.detectPlate('unsure');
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
      /**
       * Camera đọc biển số. kind: 'known' khách quen 51K-123.45 (mặc định), 'new' xe chưa đăng ký 30A-999.99,
       * 'unsure' đọc chưa chắc chắn 51K-128.45, hoặc một biển số bất kỳ.
       */
      detectPlate: function (kind, conf, entrance) {
        step();
        var unsure = kind === 'unsure' || conf < 90; // máy chủ thật cũng hỏi lại khách khi dưới 90
        if (!anprOn) return 'Trạm đang không có camera. Bật lại camera ở phần Camera đọc biển số.';
        var plate = kind === 'new' ? '30A99999' : kind === 'unsure' ? '51K12845' : !kind || kind === 'known' ? '51K12345' : normPlate(kind);
        if (!plate) return 'Biển số không hợp lệ';
        if (s && s.plateNumber === plate) return 'Xe này đang được phục vụ nên camera đọc lại cũng không mời.';
        var name = owners[plate];
        detected = { id: 'anpr-web-' + (opts.bayNo || 1) + '-' + (++anprSeq), plateNumber: plate, displayPlate: displayPlate(plate), needsConfirmation: unsure,
          customerName: name ? maskName(name) : null, entrance: !!entrance, at: now(), capturedAt: new Date(now()).toISOString(), confidence: conf >= 0 ? Math.round(conf) : kind === 'unsure' ? 72 : 96 };
        lastRead = detected.displayPlate;
        log('GIẢ LẬP: camera đọc được biển số ' + detected.displayPlate + (name ? ' (khách quen)' : ' (chưa đăng ký)') + (unsure ? ', chưa chắc chắn' : ''));
        return '';
      },
      /** Vài lượt mẫu từ đầu ngày để bảng quản trị của bản thử có số liệu. Chỉ trang web gọi, kiểm thử thì không. */
      seedHistory: function () {
        var t = now(), day = new Date(t); day.setHours(0, 0, 0, 0);
        var from = Math.max(day.getTime(), t - 9 * 3600000), off = PACKAGES.filter(function (p) { return modelsOn.indexOf(wfOf(p).washModel) >= 0; }), n = 9 + (opts.bayNo || 2) % 4;
        for (var i = 0; i < n; i++) {
          var p = off[(i * 3 + (opts.bayNo || 0)) % off.length], late = i === 4, bad = i === n - 3 && (opts.bayNo || 3) === 3;
          history.unshift({ at: new Date(from + (t - from) * (i + 0.3 + (i * 7 % 5) / 8) / (n + 1)).toISOString(), 'package': p.name, amount: p.price, state: late ? 'EXPIRED' : bad ? 'FAULTED' : 'COMPLETED',
            visitId: 900 + (opts.bayNo || 0) * 20 + i, failReason: late ? 'payment_timeout' : bad ? 'machine_error' : '', paidMethod: late ? '' : ['vietqr', 'vietqr', 'momo', 'cash'][i % 4], washModel: wfOf(p).washModel, cashInserted: 0 });
        }
      },
      /**
       * Gói và số phút gần với trạm thật ở Việt Nam: tự rửa 17 phút 35.000 đ, 25 phút 45.000 đ; rửa tự động 5 đến 9 phút.
       * Chỉ bản web dùng; kiểm thử giữ thời gian ngắn.
       */
      marketPackages: function () {
        var secs = { 'WF-SELF-001': [180, 120, 420, 290], 'WF-SELF-002': [240, 180, 660, 410], 'WF-AUTO-001': [30, 60, 60, 120, 60], 'WF-AUTO-002': [30, 80, 80, 180, 80], 'WF-AUTO-003': [30, 80, 80, 180, 80, 40, 80] };
        Object.keys(secs).forEach(function (c) { secs[c].forEach(function (n, i) { WORKFLOWS[c].stages[i].targetSeconds = n; }); });
        PACKAGES[0].name = 'Tự rửa 17 phút'; PACKAGES[0].price = 35000; PACKAGES[1].name = 'Tự rửa 25 phút';
      },
      /** Gói lần trước của một xe, như trạm đã phục vụ xe này rồi (RET-01). */
      setLast: function (plate, packageId) { server.last[normPlate(plate)] = packageId; },
      detectKnown: function () { return test.detectPlate('known'); },
      detectNew: function () { return test.detectPlate('new'); },
      detectUnsure: function () { return test.detectPlate('unsure'); },
      /** Trạm có camera đọc biển số hay không (máy chủ trả 404 cho ANPR khi không có). */
      setAnpr: function (on) {
        anprOn = !!on;
        if (!anprOn) detected = null;
        log('GIẢ LẬP: ' + (anprOn ? 'trạm có camera đọc biển số' : 'trạm không có camera, khách gõ biển số'));
        return '';
      },
      cameraOff: function () { return test.setAnpr(false); },
      cameraOn: function () { return test.setAnpr(true); },
      /** Cấu hình ownerInfo trên WashConnect: off, optional, required. */
      setOwnerInfo: function (mode) { ownerInfo = mode; log('Cấu hình: thông tin chủ xe ' + mode); return ''; },
      ownerOf: function (plate) { return owners[normPlate(plate)] || null; },
      pay: function () { return bridge.demoPay('') ? '' : 'Chưa có mã QR nào đang chờ trả tiền. Hãy chọn gói và bấm Thanh toán trước.'; },
      /** Khách đút một tờ tiền giấy. Chỉ được khi màn hình đang chờ trả bằng tiền mặt. */
      insertNote: function (amount) {
        step();
        if (bridge.demoCash(amount)) return '';
        if (!s) { strayCash += amount; log('GIẢ LẬP: tiền giấy ' + amount + ' đ vào khi không có lượt nào, báo về máy chủ để đối soát'); return 'Khe nhận tiền đang khóa vì không có lượt nào chờ trả. Ngoài đời máy sẽ trả lại tờ tiền.'; }
        return 'Khe nhận tiền đang khóa. Hãy chọn "Tiền mặt" ở màn hình trả tiền trước.';
      },
      expireQr: function () {
        step();
        if (!s || s.state !== 'AWAITING_PAYMENT') return 'Chưa có lượt nào đang chờ trả tiền.';
        s.expiresAt = now(); step(); return '';
      },
      skipWash: function () {
        step();
        if (m.state !== 'washing') return 'Máy rửa tự động chưa ở bước rửa.';
        m.t0 = now() - (planTotal(m.plan) - 4) / T.washSpeed * 1000; return '';
      },
      // ----- Tự rửa -----
      /** Tua đồng hồ của công đoạn đang chạy tới còn 3 giây. */
      skipStage: function () {
        step();
        var cur = s && s.state === 'WASHING' && isSelf() ? Stage.current(s.stages) : null;
        if (!cur) return 'Chưa có công đoạn tự rửa nào đang chạy.';
        if (cur.status !== 'running') return 'Công đoạn đang tạm dừng. Bấm Tiếp tục trước.';
        var left = Stage.remainingMs(cur, now());
        if (left > 3000) cur.startedAt -= left - 3000;
        log('GIẢ LẬP: tua công đoạn ' + cur.sequenceNo + ' tới 3 giây cuối');
        return '';
      },
      /** Khách đã trả tiền nhưng không bấm Bắt đầu: cho hết thời gian chờ ngay. */
      expireStart: function () {
        step();
        if (!s || s.state !== 'SELF_READY') return 'Chưa có lượt tự rửa nào đang chờ khách bấm Bắt đầu.';
        s.t0 = now() - T.selfStartTimeoutS * 1000; step(); return '';
      },
      /** Nhân viên xác nhận xong công đoạn đang chạy trên màn hình giám sát của WashConnect. */
      staffCompleteStage: function () {
        step();
        var cur = s && s.state === 'WASHING' && isSelf() ? Stage.current(s.stages) : null;
        if (!cur) return 'Chưa có công đoạn tự rửa nào đang chạy.';
        var r = Stage.complete(s.stages, cur.sequenceNo, now(), 'staff', false);
        log('GIẢ LẬP: nhân viên xác nhận xong công đoạn ' + cur.sequenceNo + ' trên WashConnect');
        if (r.outcome) finishSelf(r.outcome);
        step(); return '';
      },
      /** Nhân viên gia hạn công đoạn đang chạy thêm 30 giây trên WashConnect. */
      staffExtendStage: function () {
        step();
        var cur = s && s.state === 'WASHING' && isSelf() ? Stage.current(s.stages) : null;
        if (!cur) return 'Chưa có công đoạn tự rửa nào đang chạy.';
        cur.extendedSeconds = (cur.extendedSeconds || 0) + 30;
        log('GIẢ LẬP: nhân viên gia hạn công đoạn ' + cur.sequenceNo + ' thêm 30 giây'); return '';
      },
      /** Nhân viên kết thúc lượt tự rửa đang kẹt tại kiosk (menu nhân viên). */
      staffEndSession: function () {
        step();
        if (!s || !isSelf() || (s.state !== 'WASHING' && s.state !== 'SELF_READY')) return 'Không có lượt tự rửa nào đang chạy';
        if (s.state === 'SELF_READY') closeSession('ABANDONED', 'staff_ended', T.failS);
        else { Stage.finishAll(s.stages, now(), 'staff'); s.endedBy = 'staff'; closeSession('COMPLETED', null, T.doneS); }
        log('Nhân viên kết thúc lượt tự rửa');
        step(); return '';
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
      /** Rửa xong xe vẫn đứng trong khoang: máy giữ trạng thái xong tới khi bấm "Xe đã ra". */
      holdCar: function (on) { m.holdCar = !!on; log('GIẢ LẬP: ' + (on ? 'rửa xong xe chưa ra, chờ bấm "Xe đã ra"' : 'rửa xong xe ra ngay')); return ''; },
      carLeaves: function () {
        step();
        m.holdCar = false;
        if (m.state !== 'done') return 'Không có xe nào vừa rửa xong đang đứng trong khoang.';
        carLeft(now()); return '';
      },
      exits: function () { return exits.slice(); },
      /** Nút bấm gắn tại khoang (BTN-01): Bắt đầu / Tiếp tục / Sang bước, và Tạm dừng. Cùng luật với nút trên màn hình. */
      pressStart: function () {
        step();
        if (!s || !isSelf()) return 'Khoang này không có lượt tự rửa nào.';
        if (s.state === 'SELF_READY') { bridge.selfStart(); return ''; }
        var c = s.state === 'WASHING' ? Stage.current(s.stages) : null;
        if (!c) return 'Chưa trả tiền nên nút tại khoang chưa có tác dụng.';
        return stageOp(c.status === 'paused' ? 'resume' : 'done') ? 'Bước này chưa chuyển được.' : '';
      },
      pressPause: function () {
        step();
        var c = s && s.state === 'WASHING' && isSelf() ? Stage.current(s.stages) : null;
        if (!c) return 'Khoang này không có lượt tự rửa nào đang chạy.';
        return stageOp(c.status === 'paused' ? 'resume' : 'pause') ? 'Bước này không tạm dừng được.' : '';
      },
      releaseDetection: function (id) { if (detected && detected.id === id) detected = null; },
      reset: function () {
        step();
        if (m.estop) return 'Nút dừng khẩn còn đang bấm. Hãy nhả nút trước.';
        if (m.state !== 'fault' && m.state !== 'estop') return 'Máy không có lỗi nào cần xóa.';
        m.errorCode = 0; setMachine('ready'); log('Nhân viên xóa lỗi máy'); return '';
      },
      setPaused: function (on) { paused = !!on; return ''; },
      /** Trạm bán hình thức nào: 'both', 'self' hoặc 'auto'. Một hình thức thì kiosk bỏ qua bước chọn hình thức. */
      /** Loại xe trạm phục vụ, ví dụ ['motorcycle', 'car']. Nhiều loại thì kiosk hỏi khách loại xe trước khi chọn gói. */
      setVehicleTypes: function (list) {
        step();
        if (s) return 'Đang có lượt rửa. Chờ lượt này xong rồi đổi.';
        var l = (list || []).filter(function (x) { return VEHICLE_ORDER.indexOf(x) >= 0; });
        vehicleTypesOn = l.length ? l : ['car'];
        log('GIẢ LẬP: trạm phục vụ ' + vehicleTypesOn.map(function (x) { return VEHICLE_NAMES[x]; }).join(', '));
        return '';
      },
      /** Thêm một xe đã đăng ký với loại xe cho trước (khách quen). */
      registerVehicle: function (plate, name, vt) { owners[plate] = name; vehicleOf[plate] = vt; return ''; },
      vehicleOf: function (plate) { return vehicleOf[plate] || null; },
      setModels: function (which) {
        step();
        if (s) return 'Đang có lượt rửa. Chờ lượt này xong rồi đổi.';
        modelsOn = which === 'self' ? [SELF] : which === 'auto' ? [AUTO] : [SELF, AUTO];
        log('GIẢ LẬP: trạm bán ' + (which === 'self' ? 'chỉ Tự rửa' : which === 'auto' ? 'chỉ Rửa tự động' : 'cả hai hình thức'));
        return '';
      },
      info: function () {
        step();
        return { machine: m.state, estop: m.estop, noCar: m.noCar, paused: paused, session: s ? s.state : null, plateSource: s ? s.plateSource : null, camId: s ? s.camId : null,
          washModel: s ? s.washModel : null, method: s ? s.method : null, cashInserted: s ? s.cashInserted : 0, gateOpen: gateOpen(),
          plateNumber: s ? s.plateNumber : null, owner: s ? s.owner : null, ownerInfo: ownerMode(), anpr: anprOn,
          holdCar: !!m.holdCar, exitPending: !!exitWait, exits: exits.length, vehicleTypes: vehicleTypesOn.slice(), vehicleType: s ? s.vehicleType : null,
          'function': m.fn, functionLog: fnLog.slice(), strayCash: strayCash, models: modelsOn.slice() };
      }
    };

    log('Mở bản thử trên web');
    return { bridge: bridge, test: test, timings: T, setNo: function (no) { opts.singleNo = String(no); }, snapshot: snapshotObj, linkRow: linkRow };
  }

  // =====================================================================
  // MÔ HÌNH 2: một màn hình dùng chung cho nhiều khoang. Mỗi khoang là một bộ giả lập riêng, như mỗi khoang một Agent
  // trên thiết bị thật (core/BayGroup.java). Khoang cuối là rửa tự động, các khoang còn lại là tự rửa.
  // =====================================================================
  function createStation(opts) {
    opts = opts || {};
    var count = Math.max(2, Math.min(8, opts.count || 4)), server = newServer(), sims = [], cur = 0, buttons = !!opts.bayButtons;
    for (var i = 1; i <= count; i++) sims.push(createSim({ now: opts.now, timings: opts.timings, server: server, bayNo: i, bayName: 'Khoang ' + i,
      models: [i === count ? AUTO : SELF], acceptor: false }));
    function sim(no) { return sims[no - 1] || null; }
    function each(fn) { sims.forEach(fn); return ''; }
    var bridge = {
      snapshot: function () {
        return JSON.stringify({ mode: 'shared', version: 'web-thu', bayButtons: buttons, bays: sims.map(function (x, k) {
          var o = x.snapshot(); o.no = k + 1; o.name = 'Khoang ' + (k + 1); return o;
        }) });
      },
      useBay: function (no) { cur = sim(no) ? no : 0; return cur === no; },
      releaseDetection: function (id) { each(function (x) { x.test.releaseDetection(id); }); },
      linkDetection: function (json) {
        if (!cur) return;
        sim(cur).bridge.linkDetection(json);
      },
      links: function (pin) {
        return String(pin) === STAFF_PIN ? JSON.stringify({ bays: sims.map(function (x) { return x.linkRow(); }), problems: [], cameraUrl: 'http://192.168.1.50:8099/' }) : '';
      },
      demoDetect: function (kind) { return (cur ? sim(cur) : sims[0]).bridge.demoDetect(kind); },
      checkPin: sims[0].bridge.checkPin,
      staff: function (pin, action, arg) {
        if (cur) return sim(cur).bridge.staff(pin, action, arg);
        if (String(pin) !== STAFF_PIN) return 'Sai mã PIN';
        if (action === 'pause_all' || action === 'resume_all') return each(function (x) { x.test.setPaused(action === 'pause_all'); });
        return 'Chức năng này chỉ có trên thiết bị Android.';
      },
      staffInfo: function (pin) { return cur ? sim(cur).bridge.staffInfo(pin) : '{}'; },
      getSettings: function () { return JSON.stringify(sampleSettings('shared', '', count)); },
      saveSettings: sims[0].bridge.saveSettings
    };
    // Mọi lệnh của khách đi tới đúng khoang đang chọn; chưa chọn khoang thì không làm gì.
    var none = { select: 'no_agent', stageDone: 'no_agent', stagePause: 'no_agent', stageResume: 'no_agent', demoPay: false, demoCash: false };
    ['select', 'cancel', 'changeMethod', 'softStop', 'selfStart', 'stageDone', 'stagePause', 'stageResume', 'dismiss', 'rate', 'demoPay', 'demoCash'].forEach(function (f) {
      bridge[f] = function () { return cur ? sim(cur).bridge[f].apply(null, arguments) : none[f]; };
    });
    return { bridge: bridge, bays: sims, count: count,
      /** Camera ở làn lane đọc được biển số. lane 0 là camera ở lối vào chung: khoang nào còn trống thì giữ hộ lần đọc, khách chọn khoang sau. */
      scan: function (lane, plate, conf) {
        if (!lane) {
          var key = String(plate).toUpperCase().replace(/[^A-Z0-9]/g, ''), all = sims.map(function (x) { return x.snapshot(); });
          if (all.some(function (o) { return o.session && o.session.plateNumber === key; })) return 'Xe này đang được phục vụ nên camera đọc lại cũng không mời.';
          var free = all.map(function (o, k) { return o.session ? 9 : !o.salesOpen ? 6 : o.detected ? 3 : 0; }), best = free.indexOf(Math.min.apply(null, free));
          return sims[best].test.detectPlate(plate, conf, true);
        }
        return sim(lane) ? sim(lane).test.detectPlate(plate, conf) : 'Không có làn ' + lane;
      },
      current: function () { return cur; }, setBayButtons: function (on) { buttons = !!on; } };
  }

  // ---------- Chạy trong Node (kiểm thử) ----------
  if (typeof module !== 'undefined' && module.exports) { module.exports = { createSim: createSim, createStation: createStation, DEMO_QR_PREFIX: DEMO_QR_PREFIX, STAFF_PIN: STAFF_PIN, Stage: Stage }; return; }

  // ---------- Chạy trong trình duyệt ----------
  if (!root || !root.document) return;
  // Trong ứng dụng Android cầu nối thật đã có sẵn: tuyệt đối không ghi đè.
  if (root.Kiosk || String(root.location && root.location.href).indexOf('file:///android_asset/') === 0) return;

  // Mở /?mohinh=2 để xem Mô hình 2 (thêm &khoang=6 để đổi số khoang, 2 đến 8). Không ghi gì là Mô hình 1.
  var query = String(root.LWC_QUERY || root.location && root.location.search || ''), many = /[?&]mohinh=2\b/.test(query);
  var qn = /[?&]khoang=(\w{1,3})/.exec(query);
  var station = many ? createStation({ count: qn ? parseInt(qn[1], 10) || 4 : 4 }) : null;
  var sim = many ? null : createSim({ singleNo: qn ? qn[1] : '' });
  root.Kiosk = many ? station.bridge : sim.bridge;
  if (root.LWC_QUERY) root.LWC_SIM = many ? station : sim; // cho scan/auto.js khi màn hình được nhúng vào trang quét biển số
  var doc = root.document;
  // Trang thử chạy theo cách khuyên dùng: khách chưa có app vẫn rửa bình thường, không bắt điền họ tên (OWNER-02).
  (many ? station.bays : [sim]).forEach(function (x) {
    if (/[?&]gia=thucte\b/.test(query)) x.test.marketPackages();
    x.test.setOwnerInfo('optional'); x.test.seedHistory();
    x.test.setLast('51K12345', x.snapshot().models.indexOf('AUTOMATIC_WASH') >= 0 ? 'STANDARD' : 'SELF_BASIC');
  });
  if (/[?&]xe=mc\b/.test(query)) (many ? station.bays : [sim]).forEach(function (x) { x.test.setVehicleTypes(['motorcycle', 'car']); });

  // Trang quét biển số (web-preview/scan) nhúng màn hình này và gửi biển số vừa quét sang (SCAN-04). Chỉ nhận từ trang đang nhúng nó.
  root.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || m.type !== 'lwc-scan' || e.source !== root.parent || root.parent === root) return;
    var r = many ? station.scan(m.lane, m.plate, m.confidence) : sim.test.detectPlate(m.plate, m.confidence);
    if (root.KioskUI) root.KioskUI.refresh();
    root.parent.postMessage({ type: 'lwc-scan-result', plate: m.plate, error: r }, '*');
  });

  var MACHINE = { ready: 'sẵn sàng', waiting_position: 'chờ xe vào vị trí', washing: 'đang rửa', done: 'vừa rửa xong', fault: 'đang báo lỗi', estop: 'đang dừng khẩn' };
  var SESSION = {
    CREATING: 'đang tạo lượt', AWAITING_PAYMENT: 'đang chờ trả tiền', PAID: 'đã trả tiền', SELF_READY: 'đã trả tiền, chờ khách bấm Bắt đầu',
    POSITIONING: 'xe đang vào vị trí', WASHING: 'đang rửa', COMPLETED: 'rửa xong', FAULTED: 'máy lỗi sau khi đã trả tiền',
    ABANDONED: 'đã trả tiền nhưng không rửa', EXPIRED: 'hết hạn trả tiền', CANCELLED: 'khách đã hủy'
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
    // Việc làm được và thấy ngay trên màn hình kiosk thì đóng bảng lại cho dễ nhìn.
    var CLOSE_AFTER = { carLeaves: 1, detectKnown: 1, detectNew: 1, detectUnsure: 1, cameraOff: 1, pay: 1, note20: 1, note50: 1, expireQr: 1, skipWash: 1, skipStage: 1, expireStart: 1, staffCompleteStage: 1, staffExtendStage: 1, fault: 1, estopOn: 1 };

    function draw() {
      var i = sim.test.info();
      var self = i.washModel === 'SELF_WASH';
      var which = i.models.length > 1 ? 'both' : i.models[0] === 'SELF_WASH' ? 'self' : 'auto';
      function modelBtn(id, label) { return '<button class="' + (which === id ? 'ok' : 'quiet') + '" data-t="models_' + id + '">' + (which === id ? '✓ ' : '') + label + '</button>'; }
      var vts = i.vehicleTypes.join(','), vwhich = vts === 'car' ? 'car' : vts === 'motorcycle,car' ? 'mc' : vts === 'motorcycle,car,commercial' ? 'all' : '';
      function vehBtn(id, label) { return '<button class="' + (vwhich === id ? 'ok' : 'quiet') + '" data-t="vehicles_' + id + '">' + (vwhich === id ? '✓ ' : '') + label + '</button>'; }
      function ownerBtn(id, label) { return '<button class="' + (i.ownerInfo === id ? 'ok' : 'quiet') + '" data-t="owner_' + id + '">' + (i.ownerInfo === id ? '✓ ' : '') + label + '</button>'; }
      panel.innerHTML = '<div class="sheet"><h2>Tình huống thử</h2>' +
        '<p class="hint">Đây là bản thử trên web: máy chủ và máy rửa đều là giả lập, không thu tiền thật. Các nút dưới đây đóng vai những việc xảy ra ngoài đời để bạn xem kiosk phản ứng thế nào.</p>' +
        '<p>Máy rửa: <span class="tag ' + (i.machine === 'fault' || i.machine === 'estop' ? 'bad' : 'ok') + '">' + h(MACHINE[i.machine] || i.machine) + '</span>' +
        (i['function'] ? ' · Thiết bị đang bật: <span class="tag">' + h(i['function']) + '</span>' : '') +
        ' · Lượt hiện tại: <span class="tag">' + h(i.session ? (self ? 'Tự rửa, ' : '') + (SESSION[i.session] || i.session) : 'chưa có') + '</span>' +
        (i.paused ? ' · <span class="tag bad">đang tạm ngưng bán</span>' : '') + '</p>' +
        '<div class="err" id="simMsg">' + h(msg) + '</div>' +
        '<h3>Camera đọc biển số</h3><div class="grid">' +
        (i.anpr ? '<button data-t="detectKnown">Khách quen 51K-123.45</button>' +
          '<button data-t="detectNew">Xe chưa đăng ký 30A-999.99</button>' +
          '<button data-t="detectUnsure">Đọc chưa rõ 51K-128.45</button>' +
          '<button class="quiet" data-t="cameraOff">Trạm không có camera (khách gõ biển số)</button>'
          : '<button class="ok" data-t="cameraOn">Bật lại camera đọc biển số</button>') + '</div>' +
        '<h3>Xe chưa đăng ký thì hỏi thông tin chủ xe</h3><div class="grid">' +
        ownerBtn('required', 'Hỏi, bắt buộc điền') + ownerBtn('optional', 'Hỏi, cho bỏ qua') + ownerBtn('off', 'Không hỏi') + '</div>' +
        '<h3>Khách và tiền</h3><div class="grid">' +
        '<button class="ok" data-t="pay">Tiền đã về (chuyển khoản, ví, hoặc nhân viên bấm Đã thu)</button>' +
        '<button data-t="note20">Khách đút tờ 20.000 đ</button>' +
        '<button data-t="note50">Khách đút tờ 50.000 đ</button>' +
        '<button class="quiet" data-t="expireQr">Hết hạn trả tiền ngay</button></div>' +
        '<h3>Tự rửa</h3><div class="grid">' +
        '<button class="quiet" data-t="skipStage">Tua công đoạn đang chạy tới 3 giây cuối</button>' +
        '<button class="quiet" data-t="expireStart">Khách không bấm Bắt đầu (hết thời gian chờ)</button>' +
        '<button data-t="staffCompleteStage">Nhân viên xác nhận xong công đoạn trên WashConnect</button>' +
        '<button data-t="staffExtendStage">Nhân viên gia hạn công đoạn thêm 30 giây</button></div>' +
        '<h3>Rửa tự động</h3><div class="grid">' +
        '<button class="quiet" data-t="skipWash">Tua nhanh tới cuối chu trình rửa</button>' +
        (i.noCar ? '<button data-t="noCarOff">Cho xe vào vị trí bình thường</button>' : '<button class="quiet" data-t="noCarOn">Xe không vào vị trí (chờ 20 giây thay vì 5 phút)</button>') +
        (i.machine === 'done' ? '<button class="ok" data-t="carLeaves">Xe đã ra khỏi khu rửa</button>'
          : i.holdCar ? '<button data-t="holdCarOff">Rửa xong xe ra ngay</button>'
          : '<button class="quiet" data-t="holdCarOn">Rửa xong xe chưa ra (chờ bấm "Xe đã ra")</button>') + '</div>' +
        '<h3>Sự cố</h3><div class="grid">' +
        '<button class="bad" data-t="fault">Máy báo lỗi</button>' +
        (i.estop ? '<button data-t="estopOff">Nhả nút dừng khẩn</button>' : '<button class="bad" data-t="estopOn">Bấm nút dừng khẩn</button>') +
        '<button class="quiet" data-t="reset">Xóa lỗi máy</button></div>' +
        '<h3>Trạm bán hình thức nào</h3><div class="grid">' + modelBtn('both', 'Cả Tự rửa và Rửa tự động') + modelBtn('self', 'Chỉ Tự rửa') + modelBtn('auto', 'Chỉ Rửa tự động') + '</div>' +
        '<h3>Trạm rửa loại xe nào</h3><div class="grid">' + vehBtn('car', 'Chỉ ô tô') + vehBtn('mc', 'Xe máy và ô tô (xe máy chỉ tự rửa)') + vehBtn('all', 'Xe máy, ô tô, xe tải và xe khách') + '</div>' +
        '<h3>Nhân viên</h3><div class="grid">' +
        '<button class="quiet" data-t="staff">Mở bảng quản trị (PIN ' + STAFF_PIN + ')</button>' +
        '<button class="quiet" data-t="model2">Sang Mô hình 2 (một màn hình, 4 khoang)</button>' +
        '<button class="ok" data-t="close">Đóng</button></div>' +
        '<p class="hint">Đường đi bình thường: bấm một nút ở phần Camera như khi xe chạy vào. Khách quen được chào "Xin kính chào quý khách", xe chưa đăng ký thì đăng ký. ' +
        'Rồi chọn Tự rửa hoặc Rửa tự động, chọn gói, bấm Thanh toán, và bấm nút đỏ "THỬ" ngay trên màn hình trả tiền. Với Tự rửa, bấm BẮT ĐẦU RỬA và làm theo từng bước. ' +
        'Chạm màn hình khi camera chưa đọc thì kiosk chờ camera, có nút Nhập biển số nếu camera không đọc được.</p></div>';
    }
    function open() { msg = ''; draw(); panel.classList.remove('hidden'); }
    function close() { panel.classList.add('hidden'); panel.innerHTML = ''; }
    btn.addEventListener('click', open);
    panel.addEventListener('click', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-t');
      if (!t) { if (e.target === panel) close(); return; }
      if (t === 'close') return close();
      if (t === 'model2') { root.location.search = '?mohinh=2'; return; }
      if (t === 'staff') { close(); if (root.KioskUI) root.KioskUI.openStaff(); return; }
      var r = t === 'estopOn' ? sim.test.estop(true) : t === 'estopOff' ? sim.test.estop(false)
        : t === 'noCarOn' ? sim.test.noCar(true) : t === 'noCarOff' ? sim.test.noCar(false)
        : t === 'holdCarOn' ? sim.test.holdCar(true) : t === 'holdCarOff' ? sim.test.holdCar(false)
        : t === 'note20' ? sim.test.insertNote(20000) : t === 'note50' ? sim.test.insertNote(50000)
        : t.indexOf('models_') === 0 ? sim.test.setModels(t.slice(7))
        : t.indexOf('vehicles_') === 0 ? sim.test.setVehicleTypes({ car: ['car'], mc: ['motorcycle', 'car'], all: ['motorcycle', 'car', 'commercial'] }[t.slice(9)])
        : t.indexOf('owner_') === 0 ? sim.test.setOwnerInfo(t.slice(6)) : sim.test[t]();
      if (root.KioskUI) root.KioskUI.refresh();
      if (!r && CLOSE_AFTER[t]) return close();
      msg = r || (t === 'estopOff' ? 'Đã nhả nút. Bấm "Xóa lỗi máy" để máy sẵn sàng trở lại.' : 'Đã làm.'); draw();
    });
  }

  // ----- Bảng "Tình huống thử" của Mô hình 2: chọn khoang rồi bấm việc xảy ra ở khoang đó -----
  function bootStation() {
    var extra = doc.getElementById('bannerExtra');
    if (!extra) return;
    var btn = doc.createElement('button');
    btn.type = 'button'; btn.id = 'simOpen'; btn.textContent = 'Tình huống thử';
    extra.appendChild(btn);
    var panel = doc.createElement('div');
    panel.id = 'simPanel'; panel.className = 'overlay hidden';
    doc.body.appendChild(panel);
    var no = 1, msg = '', buttons = false;
    function b(t, label, cls) { return '<button class="' + (cls || '') + '" data-t="' + t + '">' + label + '</button>'; }
    function draw() {
      var i = station.bays[no - 1].test.info(), self = no < station.count, on = '';
      for (var k = 1; k <= station.count; k++) on += '<button class="' + (k === no ? 'ok' : 'quiet') + '" data-t="no_' + k + '">Khoang ' + k + '</button>';
      panel.innerHTML = '<div class="sheet"><h2>Tình huống thử · màn hình dùng chung</h2>' +
        '<p class="hint">Bản thử trên web: ' + station.count + ' khoang, máy chủ và máy rửa đều giả lập, không thu tiền thật. Chọn một khoang rồi bấm việc xảy ra ở khoang đó.</p>' +
        '<div class="grid">' + on + '</div><p>Khoang ' + no + ' (' + (self ? 'tự rửa' : 'rửa tự động') + '): <span class="tag ' + (i.machine === 'fault' || i.machine === 'estop' ? 'bad' : 'ok') + '">' + h(MACHINE[i.machine] || i.machine) + '</span>' +
        ' · Lượt: <span class="tag">' + h(i.session ? SESSION[i.session] || i.session : 'chưa có') + '</span>' + (i['function'] ? ' · Đang bật: <span class="tag">' + h(i['function']) + '</span>' : '') + '</p>' +
        '<div class="err" id="simMsg">' + h(msg) + '</div><div class="grid">' + b('pay', 'Tiền đã về', 'ok') +
        (self ? b('pressStart', 'Khách bấm nút BẮT ĐẦU tại khoang') + b('pressPause', 'Khách bấm nút TẠM DỪNG tại khoang') + b('skipStage', 'Tua công đoạn tới 3 giây cuối', 'quiet')
          : b('skipWash', 'Tua tới cuối chu trình rửa', 'quiet')) +
        b('fault', 'Máy báo lỗi', 'bad') + b('reset', 'Xóa lỗi máy', 'quiet') + '</div>' +
        '<h3>Cả trạm</h3><div class="grid">' + b('known', 'Camera: khách quen 51K-123.45') + b('new', 'Camera: xe chưa đăng ký 30A-999.99') +
        b('fill', 'Cho mọi khoang đều có xe', 'quiet') + b('buttons', (buttons ? '✓ ' : '') + 'Khoang có nút bấm riêng', buttons ? 'ok' : 'quiet') +
        b('staff', 'Mở bảng quản trị (PIN ' + STAFF_PIN + ')', 'quiet') + b('model1', 'Sang Mô hình 1 (màn hình riêng từng khoang)', 'quiet') + b('close', 'Đóng', 'ok') + '</div></div>';
    }
    function close() { panel.classList.add('hidden'); panel.innerHTML = ''; }
    function fill() {
      station.bays.forEach(function (x, k) {
        var pkg = k + 1 < station.count ? 'SELF_PLUS' : 'PREMIUM';
        if (x.bridge.select(pkg, '[]', 'vietqr', '', '', '', '') !== '') return;
        var timer = root.setInterval(function () { if (x.bridge.demoPay('')) { root.clearInterval(timer); if (pkg === 'SELF_PLUS') root.setTimeout(function () { x.bridge.selfStart(); }, 1600); } }, 300);
      });
      return '';
    }
    btn.addEventListener('click', function () { msg = ''; draw(); panel.classList.remove('hidden'); });
    panel.addEventListener('click', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-t');
      if (!t) { if (e.target === panel) close(); return; }
      if (t === 'close') return close();
      if (t === 'model1') { root.location.search = '?khoang=1'; return; }
      if (t.indexOf('no_') === 0) { no = parseInt(t.slice(3), 10); msg = ''; return draw(); }
      if (t === 'buttons') { buttons = !buttons; station.setBayButtons(buttons); msg = ''; return draw(); }
      if (t === 'staff') { close(); if (root.KioskUI) root.KioskUI.openStaff(); return; }
      var r = t === 'known' || t === 'new' ? station.bays[0].test.detectPlate(t) : t === 'fill' ? fill() : station.bays[no - 1].test[t]();
      if (root.KioskUI) root.KioskUI.refresh();
      if (!r) return close();
      msg = r; draw();
    });
  }
  /** ?quantri=1: mở thẳng bảng quản trị của bản thử, tự nhập PIN mẫu. Không có trong ứng dụng Android. */
  function openAdmin() {
    if (!/[?&]quantri=1\b/.test(query) || !root.KioskUI) return;
    root.KioskUI.openStaff();
    STAFF_PIN.split('').concat('OK').forEach(function (k) { var b = doc.querySelector('#overlay [data-k="' + k + '"]'); if (b) b.click(); });
  }
  var go = function () { (many ? bootStation : boot)(); openAdmin(); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', go); else go();
})(typeof window !== 'undefined' ? window : null);
