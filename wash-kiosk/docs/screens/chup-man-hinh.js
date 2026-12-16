// Chụp ảnh các màn hình kiosk ở chế độ Demo. Cách dùng: npm run dev (hoặc npm start), rồi node docs/screens/chup-man-hinh.js <thư-mục-ra>
const { chromium } = require('playwright');
const OUT = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const demo = (label) => p.click(`[data-demo="${label}"]`);
  const shot = async (n) => { await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n); };
  async function journey(vt) {
    await p.goto('http://localhost:3100/kiosk?demoSpeed=40'); await p.waitForTimeout(800);
    if (vt === '4W') await shot('00-man-hinh-cho-xe');
    await demo(vt === '4W' ? 'Xe 4W đến' : 'Xe 2W đến');
    await shot(`${vt}-1-nhan-dien`);
    await p.getByRole('button', { name: /ĐÚNG, TIẾP TỤC/ }).click(); await p.waitForTimeout(800);
    await p.locator('button[aria-pressed]').filter({ hasText: vt === '4W' ? 'Rửa cao cấp' : 'Rửa nâng cao' }).click();
    await shot(`${vt}-2-chon-dich-vu`);
    await p.getByRole('button', { name: /TIẾP TỤC THANH TOÁN/ }).click(); await p.waitForTimeout(800);
    if (vt === '2W') { await p.getByRole('button', { name: /Tiền mặt/ }).click(); await p.waitForTimeout(500); await demo('+20.000đ'); }
    await shot(`${vt}-3-thanh-toan`);
    if (vt === '2W') await demo('+50.000đ'); else await demo('Ngân hàng báo tiền về');
    await p.waitForFunction(() => { const e = document.querySelector('[data-testid="wash-progress"]'); return e && parseInt(e.textContent) >= 45; }, null, { timeout: 60000 });
    await shot(`${vt}-4-dang-rua`);
    await p.getByText('RỬA XE HOÀN TẤT!').waitFor({ timeout: 90000 });
    await shot(`${vt}-5-hoan-thanh`);
  }
  await journey('4W');
  await journey('2W');
  // Ngoại lệ + tiếng Anh
  await p.goto('http://localhost:3100/kiosk?demoSpeed=40'); await p.waitForTimeout(500);
  await demo('Không đọc được'); await shot('x-khong-nhan-dien-duoc');
  await p.getByRole('button', { name: /Nhập biển số thủ công/ }).click(); await shot('x-nhap-bien-so');
  await p.goto('http://localhost:3100/kiosk?demoSpeed=40'); await p.waitForTimeout(500);
  await demo('Đọc kém (68%)'); await shot('x-do-tin-cay-thap');
  await p.getByRole('button', { name: 'EN', exact: true }).click(); await shot('en-1-anpr');
  await p.getByRole('button', { name: /YES, CONTINUE/ }).click(); await p.waitForTimeout(800);
  await p.locator('button[aria-pressed]').first().click();
  await p.getByRole('button', { name: /CONTINUE TO PAYMENT/ }).click(); await p.waitForTimeout(500);
  await demo('Ngân hàng báo tiền về');
  await p.waitForFunction(() => { const e = document.querySelector('[data-testid="wash-progress"]'); return e && parseInt(e.textContent) >= 20; }, null, { timeout: 60000 });
  await demo('Máy báo lỗi'); await p.waitForTimeout(500); await shot('x-may-loi-hoan-tien');
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
