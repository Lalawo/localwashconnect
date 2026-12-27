/*
 * BẢN WEB của kiosk: gắn camera đọc biển số thẳng vào màn hình khách, thay cho camera ANPR ở trạm (WEB-01 đến WEB-04).
 * Chạy cùng app.js của ứng dụng, không nằm trong APK. Đọc biển số ngay trong trình duyệt bằng scan/ocr.js, hình không gửi đi đâu.
 *  - Lúc mời xe vào: ô hình bên trái là hình trực tiếp từ camera.
 *  - Lúc xác nhận: ô hình là ảnh xe vừa chụp, khung vàng quanh biển số, để khách so lại.
 */
(function (root) {
  'use strict';
  /** Ô hình nên hiện gì ở bước đang làm (1 là nhận diện xe, 2 là xác nhận, 0 là màn hình chờ). */
  function mode(step, live, photo) {
    if (step === 2) return photo ? 'photo' : '';
    return step < 2 && live ? 'live' : step < 2 && photo ? 'photo' : '';
  }
  /** Phần hình cắt ra để thấy rõ biển số mà vẫn thấy đầu xe, cùng tỉ lệ với ô hình. Trả [x, y, w, h] trong hình gốc. */
  function crop(w, h, box, aspect) {
    var cw = box ? Math.max(box[2] * 2.6, box[3] * 5 * aspect) : w, k = Math.min(1, w / cw, h / (cw / aspect));
    cw *= k; var ch = cw / aspect, cx = box ? box[0] + box[2] / 2 : w / 2, cy = box ? box[1] + box[3] / 2 : h / 2;
    return [Math.max(0, Math.min(w - cw, cx - cw / 2)), Math.max(0, Math.min(h - ch, cy - ch * 0.62)), cw, ch];
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { mode: mode, crop: crop }; return; }

  var doc = root.document, SIM = root.LWC_SIM, many = !!SIM.bays, TOTAL = 35700000;
  var lane = 0, bay = 3, stream = null, video = doc.createElement('video'), busy = false, ready = false, seq = 0, wait = {};
  var gate = PlateOcr.createGate(5000), photo = null, status = 'Đang tải bộ đọc biển số…', failed = false, sheet = doc.createElement('div'), pic = doc.createElement('canvas');
  var worker = new Worker('worker.js'), openBtn = doc.createElement('button');
  video.muted = true; video.setAttribute('playsinline', '');
  pic.className = 'camview'; sheet.className = 'overlay hidden'; sheet.id = 'camSheet';
  openBtn.type = 'button'; openBtn.id = 'camOpen';
  doc.body.appendChild(sheet);
  doc.querySelector('footer').insertBefore(openBtn, doc.getElementById('staffBtn'));
  delete root.Kiosk.demoDetect;   // biển số chỉ đến từ camera hoặc ảnh, không tự giả lập
  try { bay = parseInt(root.localStorage.getItem('lwc-khoang'), 10) || bay; } catch (e) { /* trình duyệt không cho nhớ */ }
  if (!many) SIM.setNo(bay);

  // ---------- Bộ đọc biển số ----------
  worker.onmessage = function (e) {
    var m = e.data;
    if (m.type === 'progress') { if (!ready) say('Đang tải bộ đọc biển số: ' + Math.min(99, Math.round(m.bytes / TOTAL * 100)) + '%'); }
    else if (m.type === 'ready') { ready = true; status = ''; draw(); }
    else if (m.type === 'failed') noReader();
    else if (m.type === 'result') { var f = wait[m.id]; delete wait[m.id]; if (f) f(m.plates); }
  };
  worker.onerror = noReader;
  function noReader() { failed = true; say('Trình duyệt này không chạy được bộ đọc biển số. Hãy mở bằng Chrome hoặc Safari bản mới.'); }
  function read(src, w, h, far, done) {
    var k = Math.min(1, 1920 / Math.max(w, h)), c = doc.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0, c.width, c.height);
    var d = g.getImageData(0, 0, c.width, c.height), id = ++seq;
    wait[id] = function (plates) { done(plates[0] || null, c); };
    worker.postMessage({ id: id, data: d.data, width: c.width, height: c.height, far: far }, [d.data.buffer]);
  }
  /** Đưa biển số vừa đọc vào quy trình, đúng chỗ camera thật đưa vào. */
  function arrive(p, canvas) {
    var err = many ? SIM.scan(lane, p.plate, p.confidence) : SIM.test.detectPlate(p.plate, p.confidence);
    if (!err) photo = { canvas: canvas, box: p.box, plate: p.plate };
    root.KioskUI.refresh(); place();
    return err;
  }

  // ---------- Camera trực tiếp ----------
  function tick() {
    if (!stream) return;
    if (doc.hidden || busy || !video.videoWidth) return void setTimeout(tick, 300);
    var mine = stream; busy = true;
    read(video, video.videoWidth, video.videoHeight, false, function (p, c) {
      busy = false;
      if (stream !== mine) return;
      if (gate.see(p ? p.plate : null, Date.now())) arrive(p, c);
      setTimeout(tick, 200);
    });
  }
  function stopCam() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; video.srcObject = null; gate.reset(); label();
  }
  async function startCam() {
    try {
      if (!root.navigator.mediaDevices) throw new Error('none');
      stream = await root.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      stream.getVideoTracks()[0].onended = function () { stopCam(); show('Camera vừa bị ngắt. Hãy bật lại.'); };
      video.srcObject = stream; await video.play();
      photo = null; label(); close(); tick();
    } catch (err) {
      stopCam();
      say(err && err.name === 'NotFoundError' ? 'Máy này không có camera. Hãy chọn ảnh.' : 'Chưa dùng được camera. Hãy cho phép trang dùng camera rồi bấm lại, hoặc chọn ảnh.');
    }
  }
  function still(img) {
    if (!ready || busy) return;
    stopCam(); busy = true; say('Đang đọc biển số…');
    read(img, img.naturalWidth, img.naturalHeight, true, function (p, c) {
      busy = false;
      if (!p) return say('Không thấy biển số trong hình. Hãy chụp gần hơn, thẳng hơn và đủ sáng.');
      var err = arrive(p, c);
      if (err) say(err); else close();
    });
  }
  function stillFile(f) {
    if (!f) return;
    var url = URL.createObjectURL(f), i = new Image();
    i.onload = function () { still(i); URL.revokeObjectURL(url); };
    i.onerror = function () { say('Không mở được file này. Hãy chọn một ảnh JPG hoặc PNG.'); };
    i.src = url;
  }

  // ---------- Ô hình trên màn hình khách ----------
  function place() {
    var box = doc.querySelector('#main .pic'), on = doc.querySelector('#main .stepbar .on b'), done = doc.querySelector('#main .stepbar .done');
    var m = box ? mode(on ? parseInt(on.textContent, 10) : done ? 6 : 0, !!stream && video.videoWidth > 0, !!photo) : '';
    // Ảnh chỉ đi với đúng xe đã chụp: khách sửa biển số hoặc tới lượt xe khác thì về hình vẽ.
    if (m === 'photo') {
      var shown = doc.querySelector('#main .side .plate');
      if (!shown || shown.textContent.replace(/[^0-9A-Z]/g, '') !== photo.plate) m = '';
    }
    if (!m) { if (pic.parentNode) pic.parentNode.removeChild(pic); return; }
    if (pic.parentNode !== box) box.appendChild(pic);
    var W = box.clientWidth, H = box.clientHeight, dpr = Math.min(2, root.devicePixelRatio || 1), g = pic.getContext('2d');
    if (!W || !H) return;
    if (pic.width !== Math.round(W * dpr) || pic.height !== Math.round(H * dpr)) { pic.width = Math.round(W * dpr); pic.height = Math.round(H * dpr); }
    var src = m === 'live' ? video : photo.canvas, w = m === 'live' ? video.videoWidth : src.width, h = m === 'live' ? video.videoHeight : src.height;
    var c = crop(w, h, m === 'live' ? null : photo.box, W / H), k = pic.width / c[2];
    g.drawImage(src, c[0], c[1], c[2], c[3], 0, 0, pic.width, pic.height);
    if (m === 'photo') {
      var b = photo.box, pad = b[3] * 0.18;
      g.strokeStyle = '#ffd23f'; g.lineWidth = Math.max(4, pic.width / 110); g.lineJoin = 'round';
      g.strokeRect((b[0] - c[0] - pad) * k, (b[1] - c[1] - pad) * k, (b[2] + pad * 2) * k, (b[3] + pad * 2) * k);
    }
  }
  // Màn hình khách vẽ lại lúc nào thì gắn lại ô hình ngay lúc đó, không để chớp về hình vẽ.
  new MutationObserver(function (list) {
    if (list.some(function (r) { return r.target !== pic.parentNode && !pic.contains(r.target); })) place();
  }).observe(doc.getElementById('main'), { childList: true, subtree: true });
  root.setInterval(place, 80);

  // ---------- Bảng camera ----------
  function label() { openBtn.innerHTML = '<i class="' + (stream ? 'on' : '') + '"></i>' + (stream ? 'Camera đang quét' : 'Bật camera'); }
  function say(text) { status = text; var n = doc.getElementById('camMsg'); if (n) n.textContent = text; }
  function choice(id, text, on) { return '<button type="button" data-c="' + id + '" class="' + (on ? 'ok' : 'quiet') + '" aria-pressed="' + !!on + '">' + text + '</button>'; }
  function draw() {
    if (sheet.classList.contains('hidden')) return;
    var off = ready ? '' : ' disabled', list = '', i;
    if (many) for (i = 0; i <= SIM.count; i++) list += choice('lane' + i, i ? 'Làn ' + i : 'Lối vào chung', lane === i);
    else for (i = 1; i <= 6; i++) list += choice('bay' + i, String(i), bay === i);
    sheet.innerHTML = '<div class="sheet cams"><h2>Camera đọc biển số</h2>' +
      '<h3>' + (many ? 'Camera đang nhìn vào' : 'Màn hình này đặt ở khoang') + '</h3><div class="pick">' + list + '</div>' +
      '<div class="two"><button type="button" class="ok go" data-c="cam"' + off + '>' + (stream ? 'Tắt camera' : 'Bật camera') + '</button>' +
      '<label class="go filebtn' + (ready ? '' : ' off') + '">Chọn ảnh xe<input type="file" accept="image/*"' + off + '></label></div>' +
      '<p id="camMsg" class="msg" aria-live="polite"></p>' +
      '<h3>Chưa có xe thì bấm một ảnh mẫu</h3><div class="samples">' + ['Ô tô khách quen', 'Ô tô chưa đăng ký', 'Xe máy, biển hai dòng', 'Ô tô biển vàng'].map(function (t, n) {
        return '<button type="button" data-c="mau"' + off + ' title="' + t + '"><img src="mau-' + (n + 1) + '.jpg" alt="' + t + '"></button>';
      }).join('') + '</div><div class="foot"><p class="hint">Hình được đọc ngay trên máy này, không gửi đi đâu.</p>' + choice('close', 'Về màn hình khách', false) + '</div></div>';
    say(status);
    sheet.querySelector('input').onchange = function () { stillFile(this.files[0]); this.value = ''; };
  }
  function show(text) { if (text != null) status = text; sheet.classList.remove('hidden'); draw(); }
  function close() { if (ready && !failed) status = ''; sheet.classList.add('hidden'); sheet.innerHTML = ''; }
  openBtn.onclick = function () { show(); };
  sheet.onclick = function (e) {
    var b = e.target.closest('[data-c]'), c = b && !b.disabled && b.getAttribute('data-c');
    if (!c) return;
    if (c === 'close') close();
    else if (c === 'cam') { if (stream) { stopCam(); draw(); } else startCam(); }
    else if (c === 'mau') still(b.firstChild);
    else if (c.indexOf('lane') === 0) { lane = +c.slice(4); gate.reset(); draw(); }
    else if (c.indexOf('bay') === 0) {
      bay = +c.slice(3); SIM.setNo(bay);
      try { root.localStorage.setItem('lwc-khoang', bay); } catch (err) { /* không nhớ được thì lần sau chọn lại */ }
      root.KioskUI.refresh(); draw();
    }
  };
  label(); show();
})(typeof window !== 'undefined' ? window : null);
