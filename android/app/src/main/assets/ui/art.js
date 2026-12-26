'use strict';
/*
 * Hình vẽ của màn hình kiosk: biểu tượng nét và cảnh xe trong khoang rửa. Toàn SVG viết sẵn, không tải gì từ ngoài.
 * Hàm thuần trả về chuỗi, không quyết định gì về quy trình. Chuyển động nằm trong style.css, chỉ dùng transform và opacity cho nhẹ máy.
 */
(function (root) {
  var PATHS = {
    camera: '<path d="M3 8.5h11.5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H3z"/><path d="M16.5 11.8L21 9.5v7l-4.5-2.3M6 17.5V21M3.5 21h5"/><circle cx="7" cy="13" r="1.6"/>',
    car: '<path d="M4 16.5v-4l2.2-5.2A2 2 0 0 1 8 6h8a2 2 0 0 1 1.8 1.3L20 12.500v4z"/><path d="M4.500 12h15M6 16.500V19M18 16.500V19M7.500 14.300h1.500M15 14.300h1.500"/>',
    bike: '<circle cx="5.500" cy="16.500" r="3"/><circle cx="18.500" cy="16.500" r="3"/><path d="M8.500 16.500h5.200l2-6.500h-2.500M15.700 10l2.800 6.500M4 11.500h6l1.500 5M14 6.500h2.500"/>',
    truck: '<path d="M2.500 6h11v10.500h-11zM13.500 9.500h4l3.500 3.500v3.500h-7.500"/><circle cx="6.500" cy="17.500" r="2"/><circle cx="17" cy="17.500" r="2"/>',
    spray: '<path d="M4 9h8l3 3H9.500L8 20H5l1-8H4z"/><path d="M18 7.500l2.500-1.500M18.500 11.500H21M18 15.500l2.500 1.500"/>',
    tunnel: '<path d="M3 20V9a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v11"/><path d="M7.500 20v-5l1.500-3.500h6l1.500 3.500v5M7.500 15.500h9M9 7.500v1M12 7v1.500M15 7.500v1"/>',
    drop: '<path d="M12 3s6.500 7 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 10 12 3 12 3z"/>',
    check: '<path d="M4.500 12.800l5 5L19.500 7"/>',
    clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5.300l3.500 2"/>',
    warn: '<path d="M12 3.500l9.500 16.500h-19z"/><path d="M12 10v4.500M12 17.200v.1"/>',
    undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.500 5.500 0 0 1 0 11H8"/>',
    form: '<path d="M6 3.500h9l3.500 3.500v13.500H6z"/><path d="M9 11h6.500M9 14.500h6.500M9 7.500h3"/>',
    cash: '<path d="M2.500 6.500h19v11h-19z"/><circle cx="12" cy="12" r="2.700"/><path d="M6 9.500v5M18 9.500v5"/>',
    phone: '<path d="M6 3.500h3.500L11 8 8.800 9.800a12 12 0 0 0 5.400 5.400L16 13l4.500 1.500V18a2.500 2.500 0 0 1-2.700 2.500A15.500 15.500 0 0 1 3.500 6.200 2.500 2.500 0 0 1 6 3.500z"/>',
    pay: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM17.500 17.500H20V20h-2.500z"/>',
    exit: '<path d="M12 4v13M6 11.500l6 6 6-6"/>',
    home: '<path d="M4 11l8-7 8 7v9h-5.500v-5.500h-5V20H4z"/>',
    list: '<path d="M8.500 6.500H20M8.500 12H20M8.500 17.500H20M4.500 6.500h.1M4.500 12h.1M4.500 17.500h.1"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3M12 14.500v2"/>',
    screen: '<rect x="3" y="4.500" width="18" height="12" rx="2"/><path d="M12 16.500V20M8 20h8"/>',
    play: '<path d="M8 5.500l10 6.500-10 6.500z"/>',
    pause: '<path d="M8.500 6v12M15.500 6v12"/>',
    refresh: '<path d="M19.500 12a7.500 7.500 0 1 1-2.200-5.300L19.500 9M19.500 4.500V9H15"/>',
    star: '<path d="M12 3.200l2.700 5.700 6.200.8-4.600 4.300 1.200 6.200L12 17.200l-5.500 3 1.200-6.200L3.100 9.700l6.200-.8z"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (PATHS[name] || PATHS.drop) + '</svg>';
  }

  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  /** Biển số gắn trên xe. two: biển vuông hai dòng của xe máy. */
  function plate(text, cx, y, two) {
    var w = two ? 104 : 164, h = two ? 74 : 44, x = cx - w / 2, i = String(text || '').indexOf('-');
    var out = '<rect x="' + (x - 4) + '" y="' + (y - 4) + '" width="' + (w + 8) + '" height="' + (h + 8) + '" rx="7" fill="#0b1526"/><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="4" fill="#fff"/>' +
      '<rect x="' + (x + 3) + '" y="' + (y + 3) + '" width="' + (w - 6) + '" height="' + (h - 6) + '" rx="2.500" fill="none" stroke="#0b1526" stroke-width="1.600"/>';
    if (!text) return out;
    var t = function (s, yy, size) { return '<text class="pt" x="' + cx + '" y="' + yy + '" font-size="' + size + '" text-anchor="middle" fill="#0b1526">' + esc(s) + '</text>'; };
    if (two && i > 0) return out + t(text.slice(0, i), y + 32, 31) + t(text.slice(i + 1), y + 64, 34);
    return out + t(text, y + 34, two ? 20 : 34);
  }

  function car(p) {
    return '<ellipse cx="320" cy="560" rx="196" ry="17" fill="#04143d" opacity=".5"/>' +
      '<rect x="170" y="496" width="64" height="66" rx="15" fill="#111a2c"/><rect x="406" y="496" width="64" height="66" rx="15" fill="#111a2c"/>' +
      '<path d="M174 362c-22-10-32-24-30-36 2-8 14-10 30-7 9 2 15 8 17 17l4 24z" fill="#e58a06"/><path d="M466 362c22-10 32-24 30-36-2-8-14-10-30-7-9 2-15 8-17 17l-4 24z" fill="#c97603"/>' +
      '<path d="M200 368c12-60 34-106 58-116 34-9 90-9 124 0 24 10 46 56 58 116z" fill="#f5a70f"/>' +
      '<path d="M222 356c11-46 28-80 46-87 29-7 75-7 104 0 18 7 35 41 46 87-60-10-136-10-196 0z" fill="url(#gl)"/>' +
      '<path d="M252 349c9-36 22-64 36-73l34-4-46 75z" fill="#fff" opacity=".28"/>' +
      '<path d="M154 424c2-38 20-58 52-65 62-13 166-13 228 0 32 7 50 27 52 65l6 62c2 28-8 46-26 50H174c-18-4-28-22-26-50z" fill="url(#bd)"/>' +
      '<path d="M320 349c54 0 90 4 114 10 32 7 50 27 52 65l6 62c2 28-8 46-26 50H398c30-40 34-140-78-187z" fill="#d97f00" opacity=".28"/>' +
      '<path d="M226 372c14 12 20 26 22 44M414 372c-14 12-20 26-22 44" stroke="#c97603" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M170 414l72 13c4 19-6 31-26 31l-40-7c-9-6-11-24-6-37z" fill="#f4fbff"/><path d="M470 414l-72 13c-4 19 6 31 26 31l40-7c9-6 11-24 6-37z" fill="#f4fbff"/>' +
      '<circle cx="204" cy="439" r="11" fill="#9fd8ff"/><circle cx="436" cy="439" r="11" fill="#9fd8ff"/>' +
      '<path d="M262 424h116l-8 26H270z" fill="#15213a"/><path d="M268 433h104M271 441h98" stroke="#4b5d80" stroke-width="2"/>' +
      '<path d="M190 494h260l-14 30H204z" fill="#15213a"/>' + plate(p, 320, 468, false);
  }
  function bike(p) {
    return '<ellipse cx="320" cy="574" rx="112" ry="13" fill="#04143d" opacity=".5"/>' +
      '<path d="M214 300c-22-28-32-48-28-58 12-10 48-6 54 8 3 12-2 24-10 34zM426 300c22-28 32-48 28-58-12-10-48-6-54 8-3 12 2 24 10 34z" fill="#15213a"/>' +
      '<path d="M204 322c40-20 192-20 232 0" stroke="#15213a" stroke-width="15" fill="none" stroke-linecap="round"/>' +
      '<rect x="294" y="470" width="52" height="106" rx="23" fill="#111a2c"/>' +
      '<path d="M262 330c20-14 96-14 116 0l16 58c-40 14-108 14-148 0z" fill="#223152"/>' +
      '<path d="M236 384c44-16 124-16 168 0 16 34 12 72-14 98H250c-26-26-30-64-14-98z" fill="url(#bd)"/>' +
      '<path d="M278 404c22-9 62-9 84 0l-9 22h-66z" fill="#ff4d3d"/><circle cx="242" cy="424" r="10" fill="#ffe2a8"/><circle cx="398" cy="424" r="10" fill="#ffe2a8"/>' + plate(p, 320, 448, true);
  }
  function truck(p) {
    return '<ellipse cx="320" cy="564" rx="204" ry="16" fill="#04143d" opacity=".5"/>' +
      '<rect x="172" y="500" width="62" height="64" rx="13" fill="#111a2c"/><rect x="406" y="500" width="62" height="64" rx="13" fill="#111a2c"/>' +
      '<path d="M156 190h328v316H156z" fill="#dfe9f7"/><path d="M320 190h164v316H320z" fill="#b9cae4"/>' +
      '<path d="M182 260c4-18 14-28 32-30h212c18 2 28 12 32 30l10 166v104H172V426z" fill="url(#bd)"/>' +
      '<path d="M200 276c2-10 8-16 18-16h204c10 0 16 6 18 16l12 106H188z" fill="url(#gl)"/><path d="M232 260h52l-56 122h-32z" fill="#fff" opacity=".25"/>' +
      '<rect x="186" y="428" width="50" height="30" rx="8" fill="#f4fbff"/><rect x="404" y="428" width="50" height="30" rx="8" fill="#f4fbff"/><path d="M252 412h136v36H252z" fill="#15213a"/>' + plate(p, 320, 466, false);
  }

  function drops() {
    var s = '', i;
    for (i = 0; i < 5; i++) s += '<g class="jet j' + (i % 3) + '"><path d="M' + (66 + i * 5) + ' ' + (220 + i * 46) + 'q90 ' + (-34 + i * 8) + ' 168 ' + (26 - i * 4) + '" /><path d="M' + (574 - i * 5) + ' ' + (220 + i * 46) + 'q-90 ' + (-34 + i * 8) + ' -168 ' + (26 - i * 4) + '"/></g>';
    var b = [[214, 300, 24], [250, 262, 30], [300, 246, 26], [352, 250, 32], [398, 278, 26], [430, 322, 20], [190, 350, 20], [284, 286, 16], [376, 300, 14], [330, 280, 12]];
    return '<g class="jets" fill="none" stroke="#dff6ff" stroke-width="6" stroke-linecap="round" stroke-dasharray="3 17">' + s + '</g><g class="foam">' +
      b.map(function (c) { return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="#fff" opacity=".93"/><circle cx="' + (c[0] - c[2] / 3) + '" cy="' + (c[1] - c[2] / 3) + '" r="' + c[2] / 4 + '" fill="#bfe8ff"/>'; }).join('') + '</g>';
  }
  function brackets(color, two) {
    var x = two ? 252 : 220, X = 640 - x, y = two ? 432 : 446, Y = two ? 538 : 534;
    return '<g class="brk" fill="none" stroke="' + color + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M' + x + ' ' + (y + 22) + 'V' + y + 'h24M' + (X - 24) + ' ' + y + 'H' + X + 'v22M' + X + ' ' + (Y - 22) + 'V' + Y + 'h-24M' + (x + 24) + ' ' + Y + 'H' + x + 'v-22"/></g>';
  }
  function sparkles() {
    return '<g fill="#fff">' + [[150, 250, 26], [492, 214, 32], [516, 400, 18], [132, 420, 16], [268, 214, 14]].map(function (s, i) {
      var x = s[0], y = s[1], r = s[2];
      return '<path class="spk s' + (i % 3) + '" d="M' + x + ' ' + (y - r) + 'q' + r / 6 + ' ' + r * 5 / 6 + ' ' + r + ' ' + r + 'q' + -r * 5 / 6 + ' ' + r / 6 + ' ' + -r + ' ' + r + 'q' + -r / 6 + ' ' + -r * 5 / 6 + ' ' + -r + ' ' + -r + 'q' + r * 5 / 6 + ' ' + -r / 6 + ' ' + r + ' ' + -r + 'z"/>';
    }).join('') + '</g>';
  }

  /** Loại xe đoán theo biển: 59X1-123.45 là xe máy. Chỉ để vẽ hình cho đúng, không dùng để tính tiền. */
  function kindOf(plateNumber, vehicleType) {
    if (vehicleType === 'motorcycle' || vehicleType === 'commercial' || vehicleType === 'car') return vehicleType;
    return /^\d{2}[A-Z]\d{6}$/.test(plateNumber || '') ? 'motorcycle' : 'car';
  }

  /**
   * Cảnh xe đang chạy tới, nhìn từ camera. mode: arrive (mời vào), scan (đang đọc biển), found (đã đọc), wash (đang rửa), out (rửa xong, chạy ra).
   * label: biển số viết lên xe, để trống nếu chưa biết.
   */
  function scene(mode, label, kind) {
    var two = kind === 'motorcycle', v = two ? bike(label) : kind === 'commercial' ? truck(label) : car(label);
    var wall = '<rect width="640" height="640" fill="url(#wl)"/>' +
      '<path d="M96 640V212c0-84 56-138 140-138h168c84 0 140 54 140 138v428z" fill="#0d3fd0"/><path d="M126 640V222c0-72 46-118 118-118h152c72 0 118 46 118 118v418z" fill="url(#in)"/>' +
      '<path d="M0 640l150-118h340l150 118z" fill="#0a2c94"/><path d="M150 522h340l24 19H126z" fill="#123fbf"/>' +
      '<g class="lamps" fill="#d9f3ff"><rect x="232" y="118" width="176" height="9" rx="4.500"/><rect x="138" y="236" width="8" height="150" rx="4"/><rect x="494" y="236" width="8" height="150" rx="4"/></g>';
    var cam = mode === 'arrive' || mode === 'scan' || mode === 'found' || mode === 'empty';
    var beam = cam ? '<path class="beam" d="M320 176L' + (two ? '244 540h152' : '196 540h248') + 'z" fill="url(#bm)"/>' : '';
    var eye = cam ? '<path d="M312 104h16v34h-16z" fill="#0b1f63"/><rect x="284" y="132" width="72" height="42" rx="12" fill="#f7fbff"/><path d="M320 132h24a12 12 0 0 1 12 12v18a12 12 0 0 1-12 12h-24z" fill="#cfdcf5"/><circle cx="320" cy="154" r="15" fill="#0b1526"/><circle class="led" cx="320" cy="154" r="7" fill="#38d6ff"/>' : '';
    var floor = mode === 'out' ? '<g class="go" fill="none" stroke="#ffd23f" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path class="g0" d="M282 580l38 16 38-16"/><path class="g1" d="M272 606l48 20 48-20"/></g>' : '';
    return '<svg class="scene m-' + mode + '" viewBox="0 0 640 640" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>' +
      '<linearGradient id="wl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b56f0"/><stop offset="1" stop-color="#0e39bd"/></linearGradient>' +
      '<linearGradient id="in" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2aa5f5"/><stop offset="1" stop-color="#9be4ff"/></linearGradient>' +
      '<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd045"/><stop offset="1" stop-color="#f79c0a"/></linearGradient>' +
      '<linearGradient id="gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12306f"/><stop offset="1" stop-color="#4f9be8"/></linearGradient>' +
      '<linearGradient id="bm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
      wall + floor + (mode === 'empty' ? '' : '<g class="veh">' + v + '</g>') + beam + eye +
      (mode === 'scan' ? brackets('#ffffff', two) + '<path class="line" d="M' + (two ? '258 440h124' : '226 454h188') + '" stroke="#38d6ff" stroke-width="6" stroke-linecap="round"/>' : '') +
      (mode === 'stop' ? '<path d="M320 176l64 108H256z" fill="#ffd23f" stroke="#0b1f3a" stroke-width="8" stroke-linejoin="round"/><path d="M320 212v34M320 262v4" stroke="#0b1f3a" stroke-width="11" stroke-linecap="round"/>' : '') +
      (mode === 'found' ? brackets('#28e08a', two) : '') + (mode === 'wash' ? drops() : '') + (mode === 'out' ? sparkles() : '') + '</svg>';
  }

  var api = { icon: icon, scene: scene, kindOf: kindOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Art = api;
})(typeof window !== 'undefined' ? window : null);
