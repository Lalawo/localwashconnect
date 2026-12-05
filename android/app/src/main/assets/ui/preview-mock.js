'use strict';
/* CHỈ để xem trước giao diện trên trình duyệt máy tính. Trong ứng dụng Android, window.Kiosk là cầu nối thật
   nên file này không làm gì; và không bao giờ chạy khi trang được mở từ trong ứng dụng. */
(function () {
  if (window.Kiosk || location.href.indexOf('file:///android_asset/') === 0) return;
  var opts = [{ code: 'UNDERBODY', name: 'Rửa gầm', price: 20000, bit: 0 }, { code: 'EXTRA_DRY', name: 'Sấy kỹ', price: 15000, bit: 1 }];
  function p(id, name, price, d, steps) { return { id: id, name: name, price: price, durationSeconds: d, steps: steps, options: opts }; }
  var S = {
    demo: true, simulator: true, version: 'xem-truoc', salesOpen: true, blockReason: null, stationName: 'Trạm thử Washconnect', hotline: '1900 0000', bayName: 'Làn 1',
    packages: [p('BASIC', 'Cơ bản', 50000, 170, ['Xịt nước áp lực', 'Chà rửa', 'Xả sạch', 'Sấy khô']), p('STANDARD', 'Tiêu chuẩn', 70000, 220, ['Xịt nước áp lực', 'Phun bọt', 'Chà rửa', 'Xả sạch', 'Sấy khô']),
      p('PREMIUM', 'Cao cấp', 90000, 270, ['Xịt nước áp lực', 'Phun bọt', 'Chà rửa', 'Xả sạch', 'Phủ wax', 'Sấy khô']), p('PREMIUM_WAX', 'Cao cấp + phủ wax', 120000, 330, ['Xịt nước áp lực', 'Phun bọt', 'Chà rửa kỹ', 'Xả sạch', 'Phủ wax bóng', 'Sấy khô'])],
    methods: ['vietqr', 'momo', 'zalopay', 'vnpay'], machine: { online: true, state: 'ready' }, backendOnline: true, outbox: 0
  };
  var t0 = 0;
  function set(st) { S.session.state = st; t0 = Date.now(); }
  var q = new URLSearchParams(location.search);
  window.Kiosk = {
    snapshot: function () {
      var s = S.session, el = (Date.now() - t0) / 1000;
      if (s) {
        if (s.state === 'AWAITING_PAYMENT') s.expiresInS = Math.max(0, 240 - el);
        if (s.state === 'PAID' && el > 1) set('POSITIONING');
        if (s.state === 'POSITIONING') { s.position = el > 4 ? 2 : 1; s.positioningLeftS = 300 - el; if (el > 6) set('WASHING'); }
        if (s.state === 'WASHING') { s.remainingS = Math.max(0, 40 - el); s.stepName = ['Xịt nước áp lực', 'Phun bọt', 'Chà rửa', 'Xả sạch', 'Sấy khô'][Math.min(4, Math.floor(el / 8))]; if (el > 40) set('COMPLETED'); }
        if (s.state === 'COMPLETED') { s.resultLeftS = 25 - el; if (el > 25) S.session = null; }
      }
      return JSON.stringify(S);
    },
    select: function (id, o, m, plate, phone) {
      var pk = S.packages.filter(function (x) { return x.id === id; })[0], codes = JSON.parse(o), amt = pk.price;
      opts.forEach(function (x) { if (codes.indexOf(x.code) >= 0) amt += x.price; });
      S.session = { state: 'AWAITING_PAYMENT', packageName: pk.name, amount: amt, method: m, visitCode: 'WC1001', hasContact: !!(plate || phone), stars: 0,
        payment: { method: m, qrString: '00020101021238540010A00000072701240006970436011000000000000208QRIBFTTA53037045405' + amt + '5802VN62100806WC10016304ABCD', transferContent: 'WC1001', bankName: 'Vietcombank', accountNumber: '0000000000', accountName: 'TRAM THU WASHCONNECT' } };
      t0 = Date.now(); return '';
    },
    cancel: function () { S.session = null; }, changeMethod: function (m) { S.session.payment.method = m; S.session.method = m; },
    softStop: function () { }, dismiss: function () { S.session = null; }, rate: function (n) { S.session.stars = n; },
    demoPay: function () { set('PAID'); return true; }, checkPin: function () { return true; },
    getSettings: function () { return JSON.stringify({ backendUrl: 'demo', driver: 'simulator', plcHost: '192.168.1.10', plcPort: '502', plcUnitId: '1', configured: true }); },
    saveSettings: function () { return ''; }, staff: function () { return ''; },
    staffInfo: function () { return JSON.stringify({ sessions: [], audit: [], driver: 'simulator' }); }
  };
  if (q.get('anpr')) S.detected = { plateNumber: '51K12345', displayPlate: '51K-123.45', customerName: 'Anh N*** V** A' };
  if (q.get('state')) { window.Kiosk.select('STANDARD', '["UNDERBODY"]', 'vietqr', '51A12345', ''); if (q.get('state') !== 'AWAITING_PAYMENT') set(q.get('state')); if (q.get('state') === 'WASHING') t0 -= 12000; }
})();
