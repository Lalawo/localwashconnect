'use strict';
/*
 * BẢNG QUẢN TRỊ của màn hình kiosk (specs/02-yeu-cau.md, nhóm ADM): mã PIN, tổng quan, khoang rửa, lượt rửa, liên kết thiết bị,
 * cài đặt từng bước và nhật ký. Dùng chung cho Mô hình 1 (một khoang) và Mô hình 2 (nhiều khoang).
 *
 * File này chỉ hiển thị và gửi lệnh qua cầu nối Kiosk. Mã PIN được Java kiểm tra lại ở từng lệnh, nên ẩn hay hiện một nút ở đây
 * không phải là lớp bảo vệ. Số liệu chỉ lấy từ sổ lượt rửa ghi trên chính máy này; đối soát tiền vẫn làm trên WashConnect.
 */
(function (root) {
  var CLOSE_AFTER_S = 300, LIVE_S = 2, LINKS_S = 20, ROWS = 80;
  var TABS = [['home', 'Tổng quan', 'home'], ['bays', 'Khoang rửa', 'tunnel'], ['wash', 'Lượt rửa', 'list'], ['links', 'Liên kết', 'link'], ['settings', 'Cài đặt', 'gear'], ['log', 'Nhật ký', 'form']];
  // Kết quả một lượt, viết cho người trực đọc: [chữ, màu].
  var RESULT = { COMPLETED: ['Đã rửa xong', 'ok'], EXPIRED: ['Hết giờ trả tiền', ''], CANCELLED: ['Khách hủy', ''], FAULTED: ['Máy dừng giữa chừng', 'bad'],
    ABANDONED: ['Đã trả tiền, chưa rửa', 'bad'], ERROR: ['Không tạo được lượt', 'warn'] };
  var WHY = { payment_timeout: 'Khách không trả tiền kịp', estop: 'Bấm dừng khẩn', machine_error: 'Máy báo lỗi', machine_unavailable: 'Máy không sẵn sàng', start_timeout: 'Khách không bấm bắt đầu',
    positioning_timeout: 'Xe không vào vị trí', customer_stopped: 'Khách bấm dừng', plc_returned_ready: 'Máy tự về chờ', stage_timeout: 'Công đoạn chạy quá giờ', OWNER_REQUIRED: 'Cần thông tin chủ xe',
    OWNER_INVALID: 'Thông tin chủ xe chưa đúng', backend_offline: 'Mất kết nối máy chủ', customer_cancelled: 'Khách bấm hủy' };
  var MACHINE = { ready: 'Sẵn sàng', waiting_position: 'Chờ xe vào vị trí', washing: 'Đang rửa', done: 'Rửa xong, chờ xe ra', fault: 'Đang báo lỗi', estop: 'Đang dừng khẩn', maintenance: 'Đang bảo trì', offline: 'Mất kết nối' };
  var FN = { WATER: 'Vòi nước', FOAM: 'Vòi xà phòng', BRUSH: 'Chổi', WAX: 'Phủ bóng', DRY: 'Quạt sấy', UNDERBODY: 'Rửa gầm', VACUUM: 'Hút bụi', AIR: 'Vòi khí' };
  var PAID_BY = { vietqr: 'Ngân hàng', momo: 'MoMo', zalopay: 'ZaloPay', vnpay: 'VNPay', cash: 'Tiền mặt' };
  // Việc không quay lại được ngay hoặc làm máy chạy thật thì hỏi lại trước khi làm (ADM-04).
  var ASK = {
    test: ['Chạy thử máy rửa?', 'Máy sẽ chạy thật. Hãy chắc chắn trong khoang không có người và không có xe của khách.', 'Chạy thử'],
    end_session: ['Kết thúc lượt đang rửa?', 'Nước và thiết bị ở khoang này tắt ngay. Khách không rửa tiếp được bằng lượt này.', 'Kết thúc lượt'],
    restart: ['Khởi động lại phần mềm?', 'Màn hình ngưng phục vụ trong vài giây rồi tự chạy lại.', 'Khởi động lại'],
    exit: ['Thoát ra Android?', 'Màn hình không bán hàng cho tới khi mở lại ứng dụng.', 'Thoát']
  };
  var SECS = [['model', 'Màn hình', 'screen'], ['server', 'Máy chủ', 'link'], ['machine', 'Máy rửa', 'tunnel'], ['self', 'Tự rửa, tiền mặt', 'cash'], ['camera', 'Camera', 'camera'], ['pin', 'Mã PIN', 'lock']];
  var BAY_KEYS = ['name', 'deviceToken', 'plcHost', 'plcPort', 'plcUnitId', 'camera'];
  var KEYS = ['backendUrl', 'deviceToken', 'driver', 'plcHost', 'plcPort', 'plcUnitId', 'ioProgramCoils', 'ioInRunning', 'ioInFault', 'ioInPosition', 'ioInEstop', 'ioStopCoil', 'ioResetCoil',
    'ioFunctionCoils', 'cashAcceptor', 'cashPulseValue', 'ioCashCounterReg', 'ioCashCounterHolding', 'ioCashEnableCoil', 'screenMode', 'bayNo', 'bayCount', 'bayButtons', 'cameraHost', 'cameraEntrance', 'cameraPort'];

  root.Admin = function (c) {
    var K = c.K, S = c.S, A = c.A, ov = c.ov, $ = c.$, esc = c.esc, vnd = c.vnd;
    var st = null;   // null: bảng quản trị đang đóng

    function snap() { return c.snap(); }
    function parse(s) { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } }
    function two(n) { return ('0' + n).slice(-2); }
    function tag(cls, text) { return '<span class="tag ' + cls + '">' + text + '</span>'; }
    function btn(s, text, cls, a, bay, ic) {
      return '<button class="' + (cls || '') + '" data-s="' + s + '"' + (a !== undefined && a !== null ? ' data-a="' + a + '"' : '') + (bay ? ' data-b="' + bay + '"' : '') + '>' + (ic ? A.icon(ic) + ' ' : '') + '<span>' + text + '</span></button>';
    }
    /** Giờ tại trạm, không phải giờ UTC trong sổ. */
    function when(at) {
      var d = new Date(at); if (!at || isNaN(d.getTime())) return '';
      return two(d.getHours()) + ':' + two(d.getMinutes()) + (isToday(at) ? '' : ' ' + two(d.getDate()) + '/' + two(d.getMonth() + 1));
    }
    function isToday(at) { var d = new Date(at), n = new Date(Date.now()); return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate(); }

    // ---------- Số liệu ----------
    /** Mọi khoang của màn hình này, cùng một dạng cho cả hai mô hình. x: tóm tắt cho người xem, b: trạng thái đầy đủ. */
    function bays() {
      var raw = c.raw();
      if (snap().shared) return (raw.bays || []).map(function (b, i) { return { no: b.no, name: b.name || 'Khoang ' + b.no, b: b, x: S.summary(b), i: i }; });
      var x = S.summary(raw); x.no = 0;
      return [{ no: 0, name: raw.bayNo ? 'Khoang ' + raw.bayNo : 'Khoang này', b: raw, x: x, i: 0 }];
    }
    function info(no) { return parse(c.withBay(no, function () { return K.staffInfo(st.pin); })); }
    function load() {
      var list = bays(), all = [];
      list.forEach(function (y) {
        y.info = y.b.startError ? {} : info(y.no);
        (y.info.sessions || []).forEach(function (s) { s.bay = y; all.push(s); });
      });
      all.sort(function (p, q) { return (Date.parse(q.at) || 0) - (Date.parse(p.at) || 0); });
      if (!st.links || Date.now() - st.linksAt > LINKS_S * 1000) { st.links = parse(K.links(st.pin)); st.linksAt = Date.now(); }
      return { bays: list, sessions: all };
    }
    function paid(s) { return !!s.paidMethod; }
    /** Khách đã trả tiền mà không được rửa xong: phải có người xem lại. */
    function owed(s) { return paid(s) && (s.state === 'FAULTED' || s.state === 'ABANDONED' || s.state === 'ERROR'); }
    function result(s) { return RESULT[s.state] || ['Đang phục vụ', 'run']; }

    /** Việc cần người trực làm (ADM-02), việc gấp đứng trước. Suy ra từ trạng thái thật, không ghi riêng. */
    function todo(d) {
      var hot = [], warm = [], multi = snap().shared;
      function add(l, title, text, act) { l.push({ hot: l === hot, title: title, text: text, act: act }); }
      d.bays.forEach(function (y) {
        var b = y.b, m = b.machine || {}, r = b.blockReason, nm = y.name, code = m.errorCode ? ' Mã lỗi ' + m.errorCode + '.' : '';
        var open = btn('bay', 'Xem khoang', '', y.no, 0), bl = c.BLOCK[r] || ['', ''];
        if (b.startError) return add(hot, nm + ' chưa chạy được', b.startError, btn('go', 'Mở cài đặt', '', 'settings'));
        if (m.state === 'estop' || r === 'estop') add(hot, nm + ' đang dừng khẩn cấp', 'Kiểm tra trong khoang, nhả nút dừng khẩn rồi xóa lỗi máy.', open);
        else if (m.state === 'fault' || r === 'machine_fault') add(hot, nm + ' máy đang báo lỗi', 'Kiểm tra máy rồi xóa lỗi để bán lại.' + code, open);
        else if (r === 'plc_offline' || r === 'wrong_machine') add(hot, nm + ': ' + bl[1].charAt(0).toLowerCase() + bl[1].slice(1), m.offlineReason || 'Kiểm tra dây mạng và nguồn của tủ điều khiển.', btn('go', 'Xem liên kết', '', 'links'));
        else if (r === 'no_packages' || r === 'no_payment_method' || r === 'no_config') add(warm, nm + ' chưa bán được', bl[1] + '. Kiểm tra cấu hình khoang này trên WashConnect.', open);
        if (y.info.paused) add(warm, nm + ' đang tạm ngưng bán', 'Khách không mua được lượt mới ở khoang này.', btn('resume', 'Mở bán lại', 'ok', null, y.no));
        else if (y.info.pausedRemote || r === 'sale_disabled') add(warm, nm + ' đang ngưng bán theo lệnh từ WashConnect', 'Mở bán lại trên WashConnect.', open);
        if (b.backendOnline === false && r !== 'no_config') add(hot, nm + ' mất kết nối máy chủ', 'Không nhận được tiền chuyển khoản. Kiểm tra mạng của màn hình.' + (b.outbox ? ' Còn ' + b.outbox + ' sự kiện chờ gửi.' : ''), btn('go', 'Xem liên kết', '', 'links'));
      });
      (st.links.problems || []).forEach(function (p) { add(hot, 'Thiết bị nối chưa đúng', p, btn('go', 'Xem liên kết', '', 'links')); });
      d.sessions.filter(function (s) { return owed(s) && isToday(s.at); }).forEach(function (s) {
        add(warm, 'Khách đã trả ' + vnd(s.amount) + ' nhưng chưa rửa xong', (multi ? s.bay.name + ', lúc ' : 'Lúc ') + when(s.at) + ', lượt ' + (s.visitId || 'chưa có mã') + '. Xem lại và bồi hoàn trên WashConnect.', btn('go', 'Xem lượt rửa', '', 'wash:owed'));
      });
      return hot.concat(warm);
    }

    // ---------- Mảnh dùng lại ----------
    var BAY_LINE = { free: 'Sẵn sàng đón xe', leaving: 'Chờ xe ra khỏi khoang', busy: 'Máy đang bận', off: 'Không bán lượt mới', fault: 'Cần kiểm tra máy', closing: 'Sắp trống' };
    function mode(y) { var s = y.x.status; return s === 'washing' || s === 'pausedWash' ? 'wash' : s === 'leaving' ? 'out' : s === 'fault' || s === 'off' || s === 'down' ? 'stop' : s === 'busy' || s === 'closing' ? 'wash' : y.x.hasSession ? 'arrive' : y.x.waitPlate ? 'found' : 'empty'; }
    function picture(y) { var p = y.x.plate || y.x.waitPlate; return A.scene(mode(y), p ? c.fmtPlate(p) : '', A.kindOf(p)); }
    function bayStatus(y) { return y.x.waitPlate ? 'Xe đang chờ' : c.BAY_TEXT[y.x.status] || ''; }
    function bayLine(y) {
      var x = y.x, m = y.b.machine || {};
      if (y.b.startError) return esc(y.b.startError);
      if (m.offlineReason) return esc(m.offlineReason);
      if (x.plate || x.waitPlate) return '<span class="pl">' + esc(c.fmtPlate(x.plate || x.waitPlate)) + '</span>' + (x.stageName && x.status === 'washing' ? ' ' + esc(x.stageName) : '');
      return BAY_LINE[x.status] || (c.BLOCK[x.reason] || ['', ''])[1] || esc(x.stageName || '');
    }
    function bayCard(y) {
      var x = y.x;
      return '<button class="bc st-' + x.status + '" data-s="bay" data-a="' + y.no + '"><span class="bp">' + picture(y) + '</span><span class="bt"><b>' + esc(y.name) + '</b> <span class="bs">' + bayStatus(y) +
        (x.remainingS != null ? ' ' + c.mmss(x.remainingS) : '') + '</span> <span class="bl">' + bayLine(y) + '</span></span></button>';
    }
    function kpi(ic, label, value, note) { return '<div class="kp"><i>' + A.icon(ic) + '</i><div><small>' + label + '</small><b>' + value + '</b>' + (note ? '<em>' + note + '</em>' : '') + '</div></div>'; }
    function tasks(list) {
      return list.map(function (t) {
        return '<div class="task' + (t.hot ? ' hot' : '') + '"><i>' + A.icon(t.hot ? 'warn' : 'clock') + '</i><div><b>' + esc(t.title) + '</b><p>' + esc(t.text) + '</p></div>' + (t.act || '') + '</div>';
      }).join('');
    }
    /** Tiền khách trả theo giờ hôm nay. Một dãy số nên một màu, chỉ ghi số ở cột cao nhất; chạm một cột để xem số của giờ đó. */
    function chart(list) {
      var sum = {}, h, lo = 24, hi = 0, top = 0, now = new Date(Date.now()).getHours();
      list.forEach(function (s) { h = new Date(s.at).getHours(); sum[h] = (sum[h] || 0) + (s.amount || 0); lo = Math.min(lo, h); });
      if (lo === 24) return '<p class="empty">Hôm nay chưa có khách trả tiền ở màn hình này.</p>';
      hi = Math.max(now, lo); lo = Math.max(0, Math.min(lo, hi - 7));
      for (h = lo; h <= hi; h++) top = Math.max(top, sum[h] || 0);
      var pick = sum[st.hour] !== undefined ? st.hour : null, out = '', best = false;
      for (h = lo; h <= hi; h++) {
        var v = sum[h] || 0, mark = pick === null ? v === top && !best : h === pick;
        if (v === top) best = true;
        out += '<div class="col" data-s="hour" data-a="' + h + '" title="' + h + ' giờ: ' + vnd(v) + '"><div class="cv"><span class="bar' + (mark ? ' on' : '') + '" style="height:' + (v ? Math.max(3, Math.round(v / top * 78)) : 0) + '%">' + (mark && v ? '<em>' + vnd(v) + '</em>' : '') + '</span></div><small>' + h + 'h</small></div>';
      }
      return '<div class="chart">' + out + '</div>';
    }
    function rows(list, full) {
      var multi = snap().shared;
      if (!list.length) return '<p class="empty">Chưa có lượt nào.</p>';
      return '<table class="tb"><thead><tr><th>Giờ</th>' + (multi ? '<th>Khoang</th>' : '') + '<th>Gói rửa</th><th class="r">Tiền</th><th>Kết quả</th>' + (full ? '<th class="w">Trả bằng</th><th class="w">Mã lượt</th>' : '') + '</tr></thead><tbody>' +
        list.map(function (s) {
          var r = result(s);
          return '<tr><td>' + when(s.at) + '</td>' + (multi ? '<td>' + esc(s.bay.no) + '</td>' : '') + '<td><b>' + esc(s['package']) + '</b></td><td class="r">' + vnd(s.amount) + '</td><td>' + tag(r[1], r[0]) +
            (full && s.failReason ? '<br><small>' + esc(WHY[s.failReason] || s.failReason) + '</small>' : '') + '</td>' +
            (full ? '<td class="w">' + (paid(s) ? esc(PAID_BY[s.paidMethod] || s.paidMethod) : 'Chưa trả') + (s.cashInserted ? '<br><small>Tiền giấy ' + vnd(s.cashInserted) + '</small>' : '') + '</td><td class="w">' + esc(s.visitId || '') + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table>';
    }
    function card(title, body, more, cls) { return '<section class="cd ' + (cls || '') + '"><div class="ch"><h3>' + title + '</h3>' + (more || '') + '</div>' + body + '</section>'; }

    // ---------- Các trang ----------
    var PAGE = {};
    PAGE.home = function (d) {
      var t = todo(d), hot = t.filter(function (x) { return x.hot; }).length, multi = snap().shared, n = d.bays.length;
      var today = d.sessions.filter(function (s) { return isToday(s.at); }), done = today.filter(function (s) { return s.state === 'COMPLETED'; }), money = today.filter(paid);
      var selling = d.bays.filter(function (y) { return y.b.salesOpen || y.x.hasSession; }).length, washing = d.bays.filter(function (y) { return y.x.status === 'washing' || y.x.status === 'pausedWash'; }).length;
      var wait = d.bays.reduce(function (a, y) { return a + (y.b.outbox || 0); }, 0), sum = money.reduce(function (a, s) { return a + (s.amount || 0); }, 0);
      var title = hot ? hot + ' việc cần xử lý ngay' : t.length ? t.length + ' việc cần xem' : multi ? 'Trạm đang chạy tốt' : d.bays[0].name + ' đang chạy tốt';
      var anyPaused = d.bays.some(function (y) { return y.info.paused; }), allPaused = d.bays.every(function (y) { return y.info.paused; });
      var head = '<div class="hd"><div><h2>' + title + '</h2><p>' + (multi ? selling + ' trên ' + n + ' khoang đang phục vụ khách.' : 'Tình trạng máy và các lượt rửa trong ngày.') + '</p></div><div class="ha">' +
        (multi ? (anyPaused ? btn('resume_all', 'Mở bán lại cả trạm', 'ok', null, 0, 'play') : '') + (allPaused ? '' : btn('pause_all', 'Tạm ngưng cả trạm', 'ghost', null, 0, 'pause')) : '') + '</div></div>';
      var kp = '<div class="kps">' + kpi('drop', 'Đã rửa xong hôm nay', done.length + ' lượt') + kpi('cash', 'Khách đã trả hôm nay', vnd(sum), money.length + ' lượt') +
        (multi ? kpi('tunnel', 'Đang rửa', washing + ' khoang') : kpi('tunnel', 'Máy rửa', MACHINE[(d.bays[0].b.machine || {}).state] || 'Chưa rõ')) +
        kpi('link', 'Máy chủ WashConnect', d.bays.some(function (y) { return y.b.backendOnline === false; }) ? 'Mất kết nối' : 'Đang kết nối', wait ? wait + ' sự kiện chờ gửi' : '') + '</div>';
      var money2 = card('Tiền khách trả theo giờ hôm nay', chart(money)), last = card('Lượt gần đây', rows(d.sessions.slice(0, 5)), btn('go', 'Xem tất cả', 'link2', 'wash'));
      var list = '<div class="tasks">' + tasks(t.slice(0, 4)) + (t.length > 4 ? '<p class="empty">Còn ' + (t.length - 4) + ' việc nữa.</p>' : '') + '</div>';
      if (multi) return head + list + '<div class="bcs' + (n > 4 ? ' many' : '') + '">' + d.bays.map(bayCard).join('') + '</div>' + kp + '<div class="duo">' + money2 + last + '</div>';
      return head + list + '<div class="duo one"><div class="bcs">' + bayCard(d.bays[0]) + '</div><div>' + kp + money2 + '</div></div>' + last;
    };

    PAGE.bays = function (d) {
      var multi = snap().shared, y = d.bays.filter(function (z) { return z.no === st.bay; })[0] || (multi ? null : d.bays[0]);
      if (!y) return '<div class="hd"><div><h2>Khoang rửa</h2><p>Chạm một khoang để ngưng bán, xóa lỗi máy hoặc chạy thử.</p></div></div><div class="bcs' + (d.bays.length > 4 ? ' many' : '') + '">' + d.bays.map(bayCard).join('') + '</div>';
      var b = y.b, m = b.machine || {}, s = b.session, bad = m.state === 'fault' || m.state === 'estop' || m.online === false, inf = y.info;
      function fact(k, v) { return '<div><span>' + k + '</span><b>' + v + '</b></div>'; }
      var facts = '<div class="facts2">' + fact('Máy rửa', tag(bad ? 'bad' : 'ok', MACHINE[m.online === false ? 'offline' : m.state] || esc(m.state || 'Chưa rõ')) + (m.errorCode ? ' mã lỗi ' + m.errorCode : '')) +
        fact('Bán hàng', inf.paused || inf.pausedRemote ? tag('bad', 'Đang tạm ngưng') : s ? tag('run', 'Đang phục vụ khách') : b.salesOpen ? tag('ok', 'Đang mở') : tag('bad', esc((c.BLOCK[b.blockReason] || ['Chưa bán được'])[0]))) +
        fact('Máy chủ', tag(b.backendOnline === false ? 'bad' : 'ok', b.backendOnline === false ? 'Mất kết nối' : 'Đang kết nối') + (b.outbox ? ' ' + b.outbox + ' sự kiện chờ gửi' : '')) +
        (m['function'] ? fact('Đang bật', esc(FN[m['function']] || m['function'])) : '') + fact('Cách nối máy', esc(inf.driver || 'Chưa rõ')) +
        (s ? fact('Lượt đang mở', esc(s.packageName || '') + (s.visitCode ? ', mã ' + esc(s.visitCode) : '')) : '') + '</div>';
      var selfRun = s && s.washModel === 'SELF_WASH' && (s.state === 'WASHING' || s.state === 'SELF_READY');
      function acts(title, text, buttons) { return '<div class="ac"><div><b>' + title + '</b><p>' + text + '</p></div><div class="ab">' + buttons + '</div></div>'; }
      var sale = inf.paused ? acts('Bán hàng', 'Khoang đang ngưng, khách không mua được lượt mới.', btn('resume', 'Mở bán lại', 'ok', null, y.no, 'play'))
        : acts('Bán hàng', 'Ngưng nhận khách mới. Lượt đang rửa vẫn chạy hết.', btn('pause', 'Tạm ngưng bán', 'ghost', null, y.no, 'pause'));
      var body = sale + (selfRun ? acts('Lượt đang rửa', 'Dùng khi khách đã đi mà lượt chưa đóng.', btn('end_session', 'Kết thúc lượt', 'bad', null, y.no)) : '') +
        acts('Lỗi máy', 'Bấm sau khi đã kiểm tra trong khoang.', btn('reset', 'Xóa lỗi máy', bad ? 'ok' : 'ghost', null, y.no, 'refresh')) +
        acts('Giá và gói rửa', 'Lấy ngay bản mới nhất từ WashConnect.', btn('reload', 'Tải lại giá', 'ghost', null, y.no, 'refresh')) +
        acts('Chạy thử máy', 'Chọn chương trình 1 đến 4. Khoang phải trống.', '<span class="nums">' + [1, 2, 3, 4].map(function (n) { return btn('test', n, 'ghost', n, y.no); }).join('') + '</span>');
      var sim = snap().simulator && b.simulator !== false ? card('Máy giả lập', '<div class="simb">' + (b.demo ? btn('sim_anpr', 'Camera: khách quen', '', null, y.no) + btn('sim_anpr_new', 'Camera: xe mới', '', null, y.no) + btn('sim_anpr_unsure', 'Camera đọc chưa rõ', '', null, y.no) : '') +
        btn('sim_fault', 'Tạo lỗi máy', '', null, y.no) + btn('sim_estop_on', 'Bấm dừng khẩn', '', null, y.no) + btn('sim_estop_off', 'Nhả dừng khẩn', '', null, y.no) + btn('sim_nocar_on', 'Xe không vào', '', null, y.no) + btn('sim_nocar_off', 'Xe vào bình thường', '', null, y.no) + '</div>') : '';
      return '<div class="hd"><div>' + (multi ? btn('back', 'Mọi khoang', 'link2', null, 0, 'undo') : '') + '<h2>' + esc(y.name) + '</h2></div></div><div class="duo one"><div><div class="bcs big1">' + bayCard(y) + '</div>' + facts + '</div>' +
        card('Điều khiển', body, '', 'acts2') + '</div>' + sim + card('Lượt gần đây', rows(d.sessions.filter(function (q) { return q.bay === y; }).slice(0, 5)), btn('go', 'Xem tất cả', 'link2', 'wash'));
    };

    PAGE.wash = function (d) {
      var f = st.filter || 'today', list = d.sessions.filter(function (s) { return f === 'all' || (f === 'owed' ? owed(s) : isToday(s.at)); });
      function chip(k, t) { return '<button class="cp' + (f === k ? ' on' : '') + '" data-s="filter" data-a="' + k + '">' + t + '</button>'; }
      return '<div class="hd"><div><h2>Lượt rửa</h2><p>Các lượt mua tại màn hình này. Đối soát tiền trên WashConnect.</p></div><div class="ha">' + chip('today', 'Hôm nay') + chip('owed', 'Đã trả, chưa rửa xong') + chip('all', 'Tất cả') + '</div></div>' +
        card(list.length + ' lượt', rows(list.slice(0, ROWS), true) + (list.length > ROWS ? '<p class="empty">Đang hiện ' + ROWS + ' lượt mới nhất.</p>' : ''));
    };

    PAGE.links = function () {
      var d = st.links || {}, ICON = { 'Máy chủ': 'link', 'Tủ điều khiển': 'tunnel', Camera: 'camera' };
      return '<div class="hd"><div><h2>Liên kết thiết bị theo khoang</h2><p>' + esc(d.station || 'Mỗi khoang phải nối đúng máy chủ, tủ điều khiển và camera của mình.') + '</p></div><div class="ha">' + btn('again', 'Kiểm tra lại', 'ghost', null, 0, 'refresh') + '</div></div>' +
        (d.problems || []).map(function (p) { return '<p class="prob">✕ ' + esc(p) + '</p>'; }).join('') +
        '<div class="lks">' + (d.bays || []).map(function (b) {
          return card(esc(b.name), (b.items || []).map(function (i) {
            var v = i.level === 'ok' ? 'ok' : i.level === 'bad' ? 'bad' : 'warn';
            return '<div class="lk ' + v + '"><i>' + A.icon(ICON[i.part] || 'link') + '</i><div><b>' + (v === 'ok' ? '✓' : v === 'bad' ? '✕' : '!') + ' ' + esc(i.part) + '</b> <span>' + esc(i.text) + '</span></div></div>';
          }).join(''));
        }).join('') + '</div>' +
        (d.cameraUrl ? card('Địa chỉ điền vào camera', '<p class="url">' + esc(d.cameraUrl) + '</p><p class="hint">Trong cài đặt của camera, mở mục gửi sự kiện qua HTTP rồi điền địa chỉ này.</p>') : '');
    };

    PAGE.log = function (d) {
      var multi = snap().shared, y = d.bays.filter(function (z) { return z.no === st.logBay; })[0] || d.bays[0];
      return '<div class="hd"><div><h2>Nhật ký</h2><p>Những việc màn hình đã làm, mới nhất ở trên.</p></div><div class="ha">' + (multi ? d.bays.map(function (z) { return '<button class="cp' + (z === y ? ' on' : '') + '" data-s="logbay" data-a="' + z.no + '">' + z.no + '</button>'; }).join('') : '') + '</div></div>' +
        card(esc(y.name), '<div class="lg">' + ((y.info.audit || []).map(function (l) {
          var m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)\S*\s+(.*)$/.exec(l);
          return '<div><span>' + (m ? when(m[1] + 'T' + m[2] + 'Z') : '') + '</span><p>' + esc(m ? m[3] : l) + '</p></div>';
        }).join('') || '<p class="empty">Chưa có gì.</p>') + '</div>');
    };

    // ---------- Khung ----------
    function top(title) {
      var s = snap(), n = new Date(Date.now()), web = s.webPreview;
      return '<div class="at"><div class="al"><span class="logo">' + A.icon('drop') + '</span><div><b>' + title + '</b><small>' + esc(s.stationName || 'LocalWashConnect') + (web ? ' (số liệu mẫu)' : '') + '</small></div></div>' +
        '<div class="ar"><span class="ac1">' + two(n.getHours()) + ':' + two(n.getMinutes()) + '</span>' + (st.pin || s.setup !== true ? btn('close', 'Về màn hình khách', 'exit', null, 0, 'exit') : btn('close', 'Đóng', 'exit')) + '</div></div>';
    }
    function shell(body) {
      var s = snap();
      return '<div class="adm" data-k="main"><div class="' + (st.tab === 'settings' ? 'aw set' : 'aw') + '" data-k="' + st.tab + (st.tab === 'bays' ? st.bay : '') + '">' + top('Quản trị trạm') + '<div class="am"><div class="an">' + TABS.map(function (t) {
        var name = t[0] === 'bays' && !s.shared ? 'Máy rửa' : t[1];
        return '<button class="' + (t[0] === st.tab ? 'on' : '') + '" data-s="go" data-a="' + t[0] + '">' + A.icon(t[2]) + '<span>' + name + '</span></button>';
      }).join('') + '<p>' + (s.shared ? 'Mô hình 2<br>Một màn hình, ' + (s.bays || []).length + ' khoang' : 'Mô hình 1<br>Mỗi khoang một màn hình') + '<br>Bản ' + esc(s.version || '') + '</p></div><div class="ab1" id="admBody"><div class="err" id="serr">' + esc(st.err || '') + '</div>' + body + '</div></div></div>' + ask() + '</div>';
    }
    function ask() {
      if (!st.ask) return '';
      var t = ASK[st.ask.s];
      return '<div class="aa"><div class="sheet narrow confirm"><h2>' + t[0] + '</h2><p>' + t[1] + '</p><div class="grid">' + btn('no', 'Không', 'quiet') + btn('yes', t[2], 'bad') + '</div></div></div>';
    }
    /** Vẽ lại. Cùng một trang thì chỉ sửa chỗ đổi, để không mất vị trí cuộn và cú chạm. */
    function paint(html) {
      var a = ov.firstChild, same = document.createElement && a && a.className === 'adm';
      if (same) {
        var box = document.createElement('div'); box.innerHTML = html;
        var x = a.firstChild, y = box.firstChild.firstChild;
        if (x && y && x.getAttribute('data-k') === y.getAttribute('data-k')) return c.patch(a, box.firstChild);
      }
      ov.innerHTML = html;
    }
    function draw() {
      ov.classList.remove('hidden');
      if (st.tab === 'settings') return drawSettings();
      paint(shell(PAGE[st.tab](load())));
      ov.onclick = click;
    }

    function find(e, attr) {
      var t = e.target;
      if (t.closest) t = t.closest('[' + attr + ']');
      return t && t.getAttribute && t.getAttribute(attr) !== null && t.getAttribute(attr) !== undefined ? t : null;
    }
    function click(e) {
      var el = find(e, 'data-s'); if (!el) return;
      touch();
      var s = el.getAttribute('data-s'), a = el.getAttribute('data-a') || '', b = el.getAttribute('data-b');
      st.err = '';
      switch (s) {
        case 'close': return close();
        case 'go': return go(a);
        case 'links': case 'settings': return go(s);
        case 'bay': st.tab = 'bays'; st.bay = parseInt(a, 10) || 0; return draw();
        case 'back': st.tab = snap().shared ? 'bays' : 'home'; st.bay = 0; return draw();
        case 'again': st.links = null; return draw();
        case 'filter': st.filter = a; return draw();
        case 'logbay': st.logBay = parseInt(a, 10); return draw();
        case 'hour': st.hour = st.hour === parseInt(a, 10) ? null : parseInt(a, 10); return draw();
        case 'no': st.ask = null; return draw();
        case 'yes': var q = st.ask; st.ask = null; return q ? run(q.s, q.a, q.b) : draw();
      }
      var bay = b !== null && b !== undefined ? parseInt(b, 10) || 0 : /_all$|^restart$|^exit$|^relock$/.test(s) ? 0 : st.bay || 0;
      if (ASK[s]) { st.ask = { s: s, a: a, b: bay }; return draw(); }
      run(s, a, bay);
    }
    function run(s, a, bay) {
      var r = c.withBay(bay, function () { return K.staff(st.pin, s, a); });
      if (r) { st.err = r; draw(); if ($('admBody')) $('admBody').scrollTop = 0; return; }
      if (s === 'exit') return close();
      c.poll(); draw();
      if (DONE[s]) c.toast(DONE[s]);
      setTimeout(function () { if (st) { c.poll(); draw(); } }, 600);
    }
    var DONE = { pause: 'Đã tạm ngưng bán', resume: 'Đã mở bán lại', pause_all: 'Đã tạm ngưng cả trạm', resume_all: 'Đã mở bán lại cả trạm', reset: 'Đã gửi lệnh xóa lỗi', reload: 'Đang tải lại giá', test: 'Máy đang chạy thử', restart: 'Đang khởi động lại' };
    function go(a) {
      var p = a.split(':');
      st.tab = p[0]; st.bay = 0; st.ask = null; if (p[0] === 'wash') st.filter = p[1] || 'today'; if (p[0] === 'links') st.links = null;
      draw();
    }
    function touch() { if (st) st.t = Date.now(); }
    function close() { st = null; c.closeOv(); c.poll(); }

    // ---------- Cài đặt ----------
    /** Các ô luôn có đủ trong trang, chỉ ẩn hiện theo mục và theo cách nối máy, nên lưu ở mục nào cũng gửi đủ (ADM-03). */
    function drawSettings() {
      var s = parse(K.getSettings(st.pin)), first = !s.configured, sys = !first, secs = sys ? SECS.concat([['app', 'Phần mềm', 'refresh']]) : SECS;
      st.sec = st.sec || 'model';
      function lab(t) { return '<label>' + t + '</label>'; }
      function sel(k, label, options) {
        return '<div>' + lab(label) + '<select id="f_' + k + '">' + options.map(function (o) {
          return '<option value="' + o[0] + '"' + (String(s[k] || options[0][0]) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>';
      }
      function inp(k, label, ph) { return '<div>' + lab(label) + '<input id="f_' + k + '" value="' + esc(s[k] || '') + '" placeholder="' + (ph || '') + '" autocomplete="off" autocapitalize="off" spellcheck="false"></div>'; }
      function sec(k, title, text, body) { return '<div class="se se-' + k + '"><h2>' + title + '</h2><p class="lead">' + text + '</p>' + body + '</div>'; }
      var rowsHtml = '';
      for (var b = 1; b <= 8; b++) {
        var have = (s.bays || [])[b - 1] || {};
        BAY_KEYS.forEach(function (k) { s['b' + b + '_' + k] = have[k]; });
        rowsHtml += '<div class="bayrow" id="bayrow' + b + '"><h3><b>' + b + '</b> Khoang ' + b + '</h3><div class="two">' + inp('b' + b + '_name', 'Tên khoang', 'Khoang ' + b) + inp('b' + b + '_deviceToken', 'Khóa thiết bị của khoang', 'wcd_...') + '</div>' +
          '<div class="three plc">' + inp('b' + b + '_plcHost', 'IP của tủ điều khiển', '192.168.1.1' + b) + inp('b' + b + '_plcPort', 'Cổng', '502') + inp('b' + b + '_plcUnitId', 'Unit ID', '1') + '</div>' + inp('b' + b + '_camera', 'IP của camera biển số (không có thì để trống)', '192.168.1.6' + b) + '</div>';
      }
      var DRV = [['simulator', 'Máy giả lập (chạy thử, chưa nối máy thật)'], ['washconnect', 'Lấy theo cấu hình trạm trên WashConnect (chưa có thì chưa bán)'], ['modbus-tcp', 'PLC qua Modbus TCP (bảng thanh ghi Washconnect)'], ['modbus-io', 'Module relay, I-O Modbus TCP (máy chỉ có nút bấm)']];
      var MODEL = s.screenMode === 'shared' ? ['shared', 'Mô hình 2: màn hình dùng chung cho nhiều khoang'] : ['single', 'Mô hình 1: màn hình riêng của một khoang'];
      var form =
        sec('model', 'Màn hình này phục vụ khoang nào?', 'Mô hình theo file đã cài. Muốn đổi mô hình thì cài file APK của mô hình kia.', sel('screenMode', 'Mô hình', [MODEL]) + '<div class="two"><div class="m1">' + inp('bayNo', 'Số khoang ghi trên màn hình', '1') + '</div>' +
          '<div class="m2">' + sel('bayCount', 'Số khoang', ['2', '3', '4', '5', '6', '7', '8'].map(function (n) { return [n, n + ' khoang']; })) + '</div>' + sel('bayButtons', 'Nút Bắt đầu, Tạm dừng tại khoang', [['0', 'Không có, khách bấm trên màn hình'], ['1', 'Có, nối vào PLC (30012, 30013)']]) + '</div>') +
        sec('server', 'Nối với máy chủ WashConnect', 'Lấy địa chỉ và khóa thiết bị trên trang WashConnect. Gõ demo để chạy thử không cần máy chủ.', inp('backendUrl', 'Địa chỉ máy chủ', 'https://...') + '<div class="m1">' + inp('deviceToken', 'Khóa thiết bị', 'wcd_...') + '</div><p class="hint m2">Mỗi khoang có một khóa riêng, điền ở mục Máy rửa.</p>') +
        sec('machine', 'Nối với máy rửa', 'Mỗi khoang là một thiết bị trên WashConnect và một tủ điều khiển riêng.', sel('driver', 'Cách nối', DRV) +
          '<div class="m1 plc three">' + inp('plcHost', 'IP của tủ điều khiển', '192.168.1.10') + inp('plcPort', 'Cổng', '502') + inp('plcUnitId', 'Unit ID', '1') + '</div>' +
          '<div class="m2">' + rowsHtml + '</div><div class="io"><h3>Module relay, I-O</h3>' + inp('ioProgramCoils', 'Chương trình và relay', '1:0,2:1,3:2,4:3') +
          '<div class="two">' + inp('ioInRunning', 'Ngõ vào "máy đang chạy"', '0') + inp('ioInFault', 'Ngõ vào "máy lỗi"', '1') + inp('ioInPosition', 'Ngõ vào "xe đúng vị trí" (-1 là không có)', '-1') + inp('ioInEstop', 'Ngõ vào "dừng khẩn" (-1 là không có)', '-1') +
          inp('ioStopCoil', 'Relay "dừng" (-1 là không có)', '-1') + inp('ioResetCoil', 'Relay "xóa lỗi" (-1 là không có)', '-1') + '</div></div>') +
        sec('self', 'Tự rửa và tiền mặt', 'Bỏ qua mục này nếu trạm không có tự rửa và không có máy nhận tiền giấy.', '<div class="m1">' + sel('cashAcceptor', 'Máy nhận tiền giấy', [['0', 'Không có'], ['1', 'Có, nối vào PLC hoặc module I-O']]) + '</div>' +
          '<p class="hint m2">Màn hình dùng chung chưa nhận tiền giấy bằng máy. Khách trả bằng mã QR, ví, hoặc đưa tiền cho nhân viên.</p>' +
          '<div class="io">' + inp('ioFunctionCoils', 'Tự rửa: chức năng và relay', 'WATER:4,FOAM:5') + '</div>' +
          '<div class="m1 cashon">' + inp('cashPulseValue', 'Mỗi xung của máy nhận tiền là bao nhiêu đồng', '10000') + '<div class="io"><div class="two">' + inp('ioCashEnableCoil', 'Relay cho phép nhận tiền (-1 là không có)', '-1') +
          inp('ioCashCounterReg', 'Thanh ghi đếm xung tiền (-1 là không có)', '-1') + sel('ioCashCounterHolding', 'Loại thanh ghi đếm', [['0', 'Input register (3xxxx)'], ['1', 'Holding register (4xxxx)']]) + '</div></div></div>') +
        sec('camera', 'Camera đọc biển số', 'Dùng loại camera tự đọc được biển số (ANPR). Trạm không có camera thì để trống.', '<div class="two"><div class="m1">' + inp('cameraHost', 'IP của camera ở khoang này', '192.168.1.64') + '</div><div class="m2">' + inp('cameraEntrance', 'IP của camera ở lối vào chung, nếu có', '192.168.1.60') + '</div>' +
          inp('cameraPort', 'Cổng nhận biển số trên màn hình này', '8099') + '</div><p class="hint">Lưu xong, mở trang <b>Liên kết</b> để lấy địa chỉ điền vào camera.</p>') +
        sec('pin', first ? 'Đặt mã PIN quản trị' : 'Đổi mã PIN quản trị', 'Mã PIN gồm 4 đến 8 chữ số, dùng để mở bảng quản trị trên màn hình này.', '<div>' + lab(first ? 'Mã PIN' : 'Mã PIN mới (để trống nếu không đổi)') + '<input id="f_pin" inputmode="numeric" type="password" autocomplete="off"></div>') +
        (sys ? sec('app', 'Phần mềm trên màn hình', 'Bản ' + esc(snap().version || '') + '.', '<div class="ac"><div><b>Khởi động lại</b><p>Dùng khi màn hình đứng hoặc vừa đổi mạng.</p></div><div class="ab">' + btn('restart', 'Khởi động lại', 'ghost', null, 0, 'refresh') + '</div></div>' +
          (snap().deviceOwner ? '<div class="ac"><div><b>Khóa màn hình</b><p>Khách không thoát ra ngoài ứng dụng được.</p></div><div class="ab">' + btn('relock', 'Khóa lại', 'ghost', null, 0, 'lock') + '</div></div>' : '') +
          '<div class="ac"><div><b>Thoát ra Android</b><p>Màn hình ngưng bán cho tới khi mở lại ứng dụng.</p></div><div class="ab">' + btn('exit', 'Thoát', 'ghost', null, 0, 'exit') + '</div></div>') : '');
      var nav = '<div class="sn">' + secs.map(function (x, i) { return '<button data-s="sec" data-a="' + x[0] + '" id="sn_' + x[0] + '"><b>' + (first ? i + 1 : A.icon(x[2])) + '</b><span>' + x[1] + '</span></button>'; }).join('') + '</div>';
      var foot = '<div class="sf"><div class="err" id="ferr"></div>' + (first ? btn('prev', 'Quay lại', 'ghost') + btn('next', 'Tiếp tục', 'ok') : '') + '<button class="ok" data-s="save" id="fsave">' + (first ? 'Lưu và khởi động' : 'Lưu cài đặt') + '</button></div>';
      var body = nav + '<div class="sb" id="sform"><div class="sc sheet-f">' + form + '</div></div>' + foot;
      if (first) ov.innerHTML = '<div class="adm" data-k="setup"><div class="aw set first" data-k="setup">' + top('Cài đặt lần đầu') + body + '</div></div>';
      else ov.innerHTML = shell(body);

      function val(k) { return $('f_' + k).value; }
      function layout() {
        var shared = val('screenMode') === 'shared', n = parseInt(val('bayCount'), 10), i, d = val('driver');
        $('sform').className = 'sb on-' + st.sec + (shared ? ' mode-shared' : ' mode-single') + (d === 'modbus-io' ? ' with-io' : '') + (d === 'modbus-io' || d === 'modbus-tcp' ? ' with-plc' : '') + (val('cashAcceptor') === '1' ? ' with-cash' : '');
        for (i = 1; i <= 8; i++) $('bayrow' + i).className = i <= n ? 'bayrow' : 'bayrow hidden';
        var at = 0;
        secs.forEach(function (x, j) { if (x[0] === st.sec) at = j; });
        secs.forEach(function (x, j) { $('sn_' + x[0]).className = j === at ? 'on' : first && j < at ? 'done' : ''; });
        if (first) { $('fsave').className = at === secs.length - 1 ? 'ok' : 'hidden'; hide('next', at === secs.length - 1); hide('prev', !at); } else $('fsave').className = st.sec === 'app' ? 'hidden' : 'ok';
        st.at = at;
      }
      function hide(s, on) { var e = ov.querySelector && ov.querySelector('.sf [data-s=' + s + ']'); if (e) e.style.display = on ? 'none' : ''; }
      ['screenMode', 'bayCount', 'driver', 'cashAcceptor'].forEach(function (k) { $('f_' + k).onchange = layout; });
      layout();
      // Ô do WashConnect đặt: hiện giá trị đang dùng, không sửa ở đây (STC-04).
      (s.managed || []).forEach(function (k) {
        var f = $('f_' + k); if (!f) return;
        f.disabled = true; f.title = 'WashConnect đang đặt mục này';
        if (f.previousSibling && f.previousSibling.tagName === 'LABEL') f.previousSibling.textContent += ' · WashConnect đặt';
      });
      function sect(k) { st.sec = k; $('ferr').textContent = ''; layout(); $('sform').scrollTop = 0; }
      ov.onclick = function (e) {
        var el = find(e, 'data-s'); if (!el) return;
        touch();
        var a = el.getAttribute('data-s');
        if (a === 'sec') return sect(el.getAttribute('data-a'));
        if (a === 'next' || a === 'prev') return sect(secs[Math.max(0, Math.min(secs.length - 1, st.at + (a === 'next' ? 1 : -1)))][0]);
        if (a !== 'save') return click(e);
        var out = {};
        KEYS.forEach(function (k) { out[k] = val(k); });
        out.bays = [];
        for (var i = 1; i <= parseInt(out.bayCount, 10); i++) {
          var row = {};
          BAY_KEYS.forEach(function (k) { row[k] = val('b' + i + '_' + k); });
          out.bays.push(row);
        }
        var r = K.saveSettings(st.pin, JSON.stringify(out), val('pin'));
        if (r) {
          // Mở đúng mục có ô cần sửa.
          var to = /PIN/.test(r) ? 'pin' : /camera/i.test(r) ? 'camera' : /PLC|tủ|IP|relay|điều khiển/i.test(r) ? 'machine' : '';
          if (to) sect(to);
          $('ferr').textContent = r; return;
        }
        close(); c.toast('Đã lưu. Đang khởi động…'); setTimeout(c.poll, 800);
      };
    }

    // ---------- Mã PIN ----------
    function askPin(cb, title) {
      var pin = '';
      function drawPin(msg) {
        ov.innerHTML = '<div class="login"><div class="li"><span class="logo">' + A.icon('lock') + '</span><h2>' + (title || 'Quản trị trạm') + '</h2><p>Xem tình trạng máy, lượt rửa trong ngày và cài đặt màn hình.</p></div>' +
          '<div class="lp"><h3>Nhập mã PIN</h3><div class="dots">' + (pin ? '●'.repeat(pin.length) : '<em>4 đến 8 chữ số</em>') + '</div><div class="err">' + (msg || '') + '</div>' +
          '<div class="pinpad">' + '123456789'.split('').map(function (d) { return '<button data-k="' + d + '">' + d + '</button>'; }).join('') +
          '<button class="tx" data-k="X">Đóng</button><button data-k="0">0</button><button class="tx" data-k="DEL">Xóa</button><button class="ok" data-k="OK">Vào</button></div></div></div>';
      }
      ov.classList.remove('hidden'); drawPin();
      ov.onclick = function (e) {
        var el = find(e, 'data-k'), k = el && el.getAttribute('data-k'); if (!k) return;
        if (k === 'X') return c.closeOv();
        if (k === 'DEL') { pin = pin.slice(0, -1); return drawPin(); }
        if (k === 'OK') { if (K.checkPin(pin)) { var p = pin; c.closeOv(); cb(p); } else { pin = ''; drawPin('Sai mã PIN (sai 5 lần sẽ khóa 1 phút)'); } return; }
        if (pin.length < 8) pin += k; drawPin();
      };
    }
    function start(pin, tab) { st = { pin: pin, tab: tab || 'home', bay: 0, t: Date.now(), at: 0, drawn: Date.now() }; draw(); }

    return {
      askPin: askPin,
      open: function () { askPin(function (pin) { start(pin); }); },
      setup: function () { start('', 'settings'); },
      isOpen: function () { return !!st; },
      touch: touch,
      /** Gọi sau mỗi lần đọc trạng thái: số liệu tự cập nhật; bỏ quên thì tự đóng để khách không vào được (ADM-05). */
      tick: function () {
        if (!st) return;
        if (st.pin && Date.now() - st.t > CLOSE_AFTER_S * 1000) return close();
        if (st.tab === 'settings' || Date.now() - st.drawn < LIVE_S * 1000) return;
        st.drawn = Date.now(); draw();
      }
    };
  };
})(window);
