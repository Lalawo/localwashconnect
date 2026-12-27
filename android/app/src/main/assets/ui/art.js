'use strict';
/*
 * Hình vẽ của màn hình kiosk: biểu tượng nét và bảng điện ở đầu khoang rửa. Toàn SVG viết sẵn, không tải gì từ ngoài.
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
  /** Biển số như trên xe thật: ô tô một dòng dài, xe máy hai dòng gần vuông. cx, y là giữa cạnh trên. */
  function plate(text, cx, y, two) {
    text = String(text || '');
    var i = text.indexOf('-'), split = two && i > 0, w = split ? 236 : 404, h = split ? 172 : 100, x = cx - w / 2;
    var line = function (t, yy, size) { return '<text class="pt" x="' + cx + '" y="' + yy + '" font-size="' + size + '" text-anchor="middle" fill="#111">' + esc(t) + '</text>'; };
    return '<g class="sp"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9" fill="#fff"/><rect x="' + (x + 5) + '" y="' + (y + 5) + '" width="' + (w - 10) + '" height="' + (h - 10) + '" rx="6" fill="none" stroke="#111" stroke-width="4"/>' +
      (split ? line(text.slice(0, i), y + 78, 78) + line(text.slice(i + 1), y + 154, 88) : line(text, y + 79, 84)) + '</g>';
  }

  /** Loại xe đoán theo biển: 59X1-123.45 là xe máy. Chỉ để vẽ hình cho đúng, không dùng để tính tiền. */
  function kindOf(plateNumber, vehicleType) {
    if (vehicleType === 'motorcycle' || vehicleType === 'commercial' || vehicleType === 'car') return vehicleType;
    return /^\d{2}[A-Z]\d{6}$/.test(plateNumber || '') ? 'motorcycle' : 'car';
  }

  // Bảng điện ở đầu khoang: chữ lớn, câu nhỏ, có mũi tên hay không. Màu g xanh (đi), y vàng (chờ), r đỏ (dừng).
  var SIGNS = {
    arrive: ['g', 'MỜI VÀO', 'Chạy chậm vào khoang', 'up'],
    scan: ['r', 'DỪNG XE', 'Camera đang đọc biển số'],
    found: ['g', 'ĐÃ ĐỌC BIỂN SỐ', ''],
    wash: ['y', 'ĐANG RỬA', 'Xe sau vui lòng chờ'],
    full: ['y', 'HẾT CHỖ', 'Xe sau vui lòng chờ'],
    out: ['g', 'MỜI RA', 'Rửa xong', 'up'],
    empty: ['g', 'TRỐNG', ''],
    stop: ['r', 'TẠM NGƯNG', 'Không cho xe vào']
  };
  var LED = { g: '#35e07a', y: '#ffc21a', r: '#ff4a3d' };

  /**
   * Bảng điện của khoang rửa, cùng kiểu với bảng treo ở đầu khoang ngoài trạm. mode: arrive (mời vào), scan (đang đọc biển), found (đã đọc),
   * wash (đang rửa), full (hết chỗ), out (mời ra), empty (trống), stop (tạm ngưng). label: biển số của xe, để trống nếu chưa biết.
   */
  function scene(mode, label, kind) {
    var g = SIGNS[mode] || SIGNS.empty, two = kind === 'motorcycle' && String(label || '').indexOf('-') > 0, ph = label ? (two ? 172 : 100) : 0;
    var arrow = g[3] && !two, size = g[1].length > 10 ? 88 : 138;
    // Xếp mũi tên, chữ lớn, câu nhỏ, biển số thành một cột ở giữa bảng.
    var parts = [arrow ? (ph ? 130 : 190) : 0, size * 0.78, g[2] ? 34 : 0, ph], n = parts.filter(function (x) { return x; }).length;
    var y = (560 - parts.reduce(function (a, x) { return a + x; }, 0) - (n - 1) * 38) / 2, out = '', fill = 'url(#led-' + g[0] + ')';
    if (arrow) { out += '<path class="go" transform="translate(320 ' + y.toFixed(1) + ') scale(' + (parts[0] / 100) + ')" d="M0 0l58 54H24v46h-48V54h-34z" fill="' + fill + '"/>'; y += parts[0] + 38; }
    out += '<text class="big1" x="320" y="' + (y + parts[1]).toFixed(1) + '" font-size="' + size + '" text-anchor="middle" fill="' + fill + '">' + g[1] + '</text>'; y += parts[1] + 38;
    if (g[2]) { out += '<text class="lit" x="320" y="' + (y + 30).toFixed(1) + '" font-size="40" text-anchor="middle" fill="' + LED[g[0]] + '">' + g[2] + '</text>'; y += parts[2] + 38; }
    if (label) out += plate(label, 320, y, two);
    return '<svg class="scene m-' + mode + '" viewBox="0 0 640 560" aria-hidden="true"><defs>' + Object.keys(LED).map(function (k) {
      return '<pattern id="led-' + k + '" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="' + LED[k] + '" opacity=".38"/><circle cx="3" cy="3" r="2.5" fill="' + LED[k] + '"/></pattern>';
    }).join('') + '</defs>' + out + '</svg>';
  }

  var api = { icon: icon, scene: scene, kindOf: kindOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Art = api;
})(typeof window !== 'undefined' ? window : null);
