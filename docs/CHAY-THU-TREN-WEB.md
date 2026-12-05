# Chạy thử kiosk trên web

Dành cho người không lập trình. Bản thử trên web cho bạn bấm thử toàn bộ màn hình của kiosk ngay trong trình duyệt
(máy tính hoặc điện thoại), không cần Android box và không cần máy rửa.

## Bản thử này là gì, và không phải là gì

| | Bản thử trên web | Ứng dụng Android trên thiết bị thật |
| --- | --- | --- |
| Giao diện | Giống hệt, dùng chung một bộ file | Giống hệt |
| Máy chủ WashConnect | **Giả lập** ngay trong trình duyệt | Thật |
| Tiền | **Không thu tiền.** Mã QR chỉ là chữ mẫu, quét không ra lệnh trả tiền | Thật, chỉ đi tiếp khi máy chủ báo tiền về |
| Máy rửa | **Giả lập**, chạy nhanh gấp 5 lần | Thật, qua Modbus TCP |
| Cài đặt kết nối, khóa kiosk | Không có | Có |

Trên cùng màn hình luôn có dải màu cam ghi "BẢN THỬ TRÊN WEB". Không dùng bản này để bán hàng.

## Thử những gì

Đường đi bình thường: **Chạm để bắt đầu**, chọn gói, **Tiếp tục**, **Thanh toán**, rồi bấm nút đỏ
**THỬ: giả lập tiền về** trên màn hình trả tiền. Sau đó màn hình tự chuyển: Tiến lên, Dừng lại, Đang rửa, Rửa xong.

Nút **Tình huống thử** ở góc trên bên phải mở bảng các việc xảy ra ngoài đời:

| Nút | Xem được gì |
| --- | --- |
| Camera đọc được biển số 51K-123.45 | Màn hình chờ chào khách kèm biển số, biển số được điền sẵn ở bước sau |
| Tiền đã về | Giống nút đỏ trên màn hình trả tiền |
| Mã QR hết hạn ngay | Màn hình báo mã hết hạn, khách không bị tính tiền |
| Tua nhanh tới cuối chu trình rửa | Khỏi chờ, tới ngay màn hình rửa xong và đánh giá sao |
| Máy báo lỗi | Đang rửa mà máy lỗi: kiosk xin lỗi, ghi nhận tiền để hoàn hoặc rửa lại, rồi ngừng bán |
| Bấm nút dừng khẩn / Nhả nút dừng khẩn | Kiosk ngừng bán cho tới khi nhả nút **và** xóa lỗi máy |
| Xe không vào vị trí | Khách trả tiền nhưng không lái xe vào: lượt bị bỏ, tiền được giữ cho khách (bản thử chờ 20 giây thay vì 5 phút) |
| Xóa lỗi máy | Việc nhân viên làm sau khi xử lý xong sự cố |
| Mở menu nhân viên | Menu nhân viên như trên thiết bị, mã PIN của bản thử là `1234` |

## Cách 1: chạy trên Vibe Hosting (Nhân Hòa)

Repo này chạy thẳng được trên Vibe Hosting, không cần build trước và không cần cơ sở dữ liệu.

Điền các ô của Project như sau (ô nào trang Vibe không có thì bỏ qua):

| Ô | Điền |
| --- | --- |
| Nguồn code | `https://github.com/Lalawo/localwashconnect.git` |
| Nhánh (Branch) | `main` |
| Build Type | `Railpack` |
| Cổng ứng dụng (Port) | `3000` |
| Biến môi trường (Environment variables) | Để trống, không cần biến nào |
| Lệnh cài đặt, lệnh build, lệnh chạy (nếu có ô) | Để trống, Vibe tự nhận ra |
| Health check (nếu có ô) | `/healthz` |
| Auto deploy (nếu có) | Bật, để mỗi lần mã cập nhật Vibe tự chạy bản mới |

Sau đó bấm **Deploy** (Triển khai), chờ khoảng 1 đến 3 phút rồi mở tên miền của Project.

Kiểm tra nhanh: mở `https://<tên-miền>/healthz`, thấy chữ `ok` là máy chủ đang chạy.

Nếu trang không lên:

1. Mở **Logs** của Project. Dòng đúng là `Bản thử kiosk localwashconnect đang chạy ở cổng 3000`.
2. Thấy dòng đó mà trang vẫn không mở được: kiểm tra ô Cổng ứng dụng đã là `3000` chưa.
3. Không thấy dòng đó: chụp màn hình phần chữ đỏ trong Logs và gửi lại cho người hỗ trợ kỹ thuật.

Gói nhỏ nhất (512 MB RAM) là đủ: bản thử chỉ là một máy chủ web rất nhẹ, không cài thêm gói nào.

Vì sao Vibe tự chạy được: ở thư mục gốc có `package.json` với lệnh `start` là `node web-preview/server.js`,
và `railpack.json` ghi rõ đây là ứng dụng Node. Máy chủ nghe ở cổng lấy từ biến `PORT`, nếu không có thì dùng `3000`.

## Cách 2: chạy trên máy tính của bạn

1. Cài Node.js bản 22 trở lên từ <https://nodejs.org>.
2. Tải mã nguồn về (nút **Code**, **Download ZIP** trên GitHub) rồi giải nén.
3. Mở cửa sổ dòng lệnh tại thư mục vừa giải nén, gõ `npm start`.
4. Mở trình duyệt vào <http://localhost:3000>.

## Cho người làm kỹ thuật

- `web-preview/server.js`: máy chủ web, chỉ phục vụ `index.html`, `style.css`, `app.js`, `qrcode.js` (lấy từ
  `android/app/src/main/assets/ui`) và `sim.js`. Có `/healthz`.
- `web-preview/sim.js`: bộ giả lập đóng vai `window.Kiosk` (trong ứng dụng thật là `KioskBridge.java`). Không nằm trong APK.
- `npm test`: kiểm thử bộ giả lập và máy chủ web. `npm run export-web`: xuất bản file tĩnh ra `web-preview/dist`.
- Yêu cầu tương ứng trong đặc tả: `WEB-01` đến `WEB-04`, `UI-01`, `UI-02`, `PAY-08` ở `specs/02-yeu-cau.md`.
