# Chạy thử kiosk trên web

Dành cho người không lập trình. Bản thử trên web cho bạn bấm thử toàn bộ màn hình của kiosk ngay trong trình duyệt
(máy tính hoặc điện thoại), không cần Android box và không cần máy rửa.

## Bản thử này là gì, và không phải là gì

| | Bản thử trên web | Ứng dụng Android trên thiết bị thật |
| --- | --- | --- |
| Giao diện | Giống hệt, dùng chung một bộ file | Giống hệt |
| Máy chủ WashConnect | **Giả lập** ngay trong trình duyệt | Thật |
| Tiền | **Không thu tiền.** Mã QR chỉ là chữ mẫu, quét không ra lệnh trả tiền. Tiền mặt chỉ là nút bấm | Thật, chỉ đi tiếp khi máy chủ báo tiền về |
| Gói, quy trình, số giây từng công đoạn | Cấu hình mẫu cố định | Lấy từ WashConnect |
| Máy rửa tự động | **Giả lập**, chạy nhanh gấp 5 lần | Thật, qua Modbus TCP |
| Khoang tự rửa | **Giả lập**, đồng hồ chạy đúng số giây thật | Thật, qua PLC hoặc module relay |
| Cài đặt kết nối, khóa kiosk | Không có | Có |

Trên cùng màn hình luôn có dải màu cam ghi "BẢN THỬ TRÊN WEB". Không dùng bản này để bán hàng.

## Xem hai mô hình

- **Mô hình 1**, mỗi khoang một màn hình: mở trang như bình thường. Thêm `?khoang=3` vào cuối địa chỉ để thấy số khoang.
- **Mô hình 2**, một màn hình cho nhiều khoang: thêm `?mohinh=2` vào cuối địa chỉ (4 khoang), hoặc `?mohinh=2&khoang=6` cho 6 khoang.
  Trong **Tình huống thử** cũng có nút chuyển qua lại. Bấm **Cho mọi khoang đều có xe** để xem màn hình lúc trạm kín chỗ.

## Thử những gì

Màn hình có thanh 6 bước: **1. Nhận diện xe**, **2. Xác nhận**, **3. Chọn dịch vụ**, **4. Thanh toán**, **5. Rửa xe**, **6. Xong, xe ra**. Bước đầu là camera đọc biển số
(xem "Camera đọc biển số" bên dưới): khách quen được chào **"Xin kính chào quý khách"**, xe chưa đăng ký thì đăng ký. Trạm thử bán
cả hai hình thức, nên sau khi bấm **Xác nhận** khách chọn **Tự rửa** hoặc **Rửa tự động**.

Bản thử không có camera thật nên **giả định camera đọc được biển số**: chạm **Chạm để bắt đầu**, kiosk hiện "Đang nhận diện biển số
xe", 2 giây sau camera giả lập đọc biển số, lần lượt khách quen 51K-123.45 rồi xe chưa đăng ký 30A-999.99. Muốn chọn ngay thì bấm
nút đỏ **THỬ: khách quen** hoặc **THỬ: xe chưa đăng ký** ở màn hình chờ (như xe vừa chạy vào). Nút **Nhập biển số** để gõ tay khi
camera không đọc được. Ở phần Camera của **Tình huống thử** có nút **Trạm không có camera**: khi đó chạm để bắt đầu là kiosk
mời gõ biển số luôn.

**Rửa tự động:** chọn gói, **Tiếp tục**, **Thanh toán**, rồi bấm nút đỏ **THỬ: giả lập tiền về** trên màn hình trả tiền.
Sau đó màn hình tự chuyển: Tiến lên, Dừng lại, Đang rửa (có tên từng công đoạn: xịt nước, xịt xà phòng, chổi quay, xịt nước lần cuối),
Rửa xong.

**Tự rửa:** chọn gói, **Thanh toán**, trả tiền, rồi bấm **BẮT ĐẦU RỬA**. Màn hình chạy lần lượt từng công đoạn với đồng hồ đếm ngược:
xịt nước 30 giây, xịt xà phòng 20 giây, tự chà rửa 1 phút, xịt nước lần cuối 30 giây, xác nhận xong. Công đoạn có vòi nước hoặc
xà phòng tự chuyển khi hết giờ, khách được bấm **Sang bước tiếp** sau 10 giây và bấm **Tạm dừng** (đồng hồ đứng, vòi tắt).
Công đoạn tự chà chờ khách bấm **Xong bước này**.

**Tiền mặt:** ở màn hình trả tiền chọn ô **Tiền mặt**. Bấm các tờ 10.000, 20.000, 50.000, 100.000 dưới chữ "CHẾ ĐỘ THỬ" để giả lập
khách đút tiền vào máy nhận tiền giấy: màn hình cộng dồn và báo còn thiếu bao nhiêu, đủ tiền thì tự chuyển. Hoặc bấm
**THỬ: nhân viên bấm Đã thu** để giả lập khách trả cho nhân viên. Đã đút tiền rồi thì không đổi sang cách trả khác được, và bấm Hủy
sẽ hỏi lại vì máy không trả lại tiền giấy (số tiền được ghi có cho khách).

**Camera đọc biển số:** mở **Tình huống thử**, bấm một trong ba nút ở phần "Camera đọc biển số" (như khi xe chạy vào). Kiosk tự
rời màn hình chờ, không cần chạm và không hỏi nhập biển số:

- **Khách quen 51K-123.45:** chào "Xin kính chào quý khách NGUYEN V. A." kèm biển số, rồi mời chọn dịch vụ ngay trên màn hình đó.
- Khách quen đã rửa ở trạm rồi thì có nút **Xác nhận, rửa như lần trước**: bấm một lần là sang trả tiền.
- **Xe chưa đăng ký 30A-999.99:** bấm **Xác nhận** rồi chọn gói, trả tiền, rửa như bình thường, không phải điền họ tên. Khách muốn
  thì bấm **Lưu xe vào app (không bắt buộc)** để điền họ tên và số điện thoại; lần sau kiosk chào xe đó như khách quen.
- **Đọc chưa rõ 51K-128.45:** hỏi khách biển số có đúng không. Bấm **Không phải, sửa lại** để sửa bằng bàn phím trên màn hình.

Ba nút ở phần "Xe chưa đăng ký thì hỏi thông tin chủ xe" đổi cài đặt: **Hỏi, bắt buộc điền** (mặc định của máy chủ thật, không có nút Bỏ qua;
khách nhập tay một biển chưa đăng ký thì sau khi bấm Thanh toán kiosk tự chuyển sang màn hình điền), **Hỏi, cho bỏ qua** (bản thử dùng, chỉ hỏi khi khách tự bấm), **Không hỏi**.

Nút **Tình huống thử** ở góc trên bên phải mở bảng các việc xảy ra ngoài đời:

| Nút | Xem được gì |
| --- | --- |
| Camera: khách quen / xe chưa đăng ký / đọc chưa rõ | Kiosk tự chuyển bước như mô tả ở trên |
| Hỏi, bắt buộc điền / Hỏi, cho bỏ qua / Không hỏi | Cài đặt hỏi thông tin chủ xe của xe chưa đăng ký |
| Tiền đã về | Giống nút đỏ trên màn hình trả tiền |
| Khách đút tờ 20.000 đ / 50.000 đ | Giống các nút tờ tiền trên màn hình. Khe tiền đang khóa (chưa chọn Tiền mặt) thì máy trả lại tờ tiền |
| Hết hạn trả tiền ngay | Màn hình báo hết hạn, khách không bị tính tiền |
| Tua công đoạn đang chạy tới 3 giây cuối | Tự rửa: khỏi chờ, xem đồng hồ chuyển màu vàng rồi sang công đoạn sau |
| Khách không bấm Bắt đầu | Tự rửa: trả tiền rồi bỏ đi, lượt bị bỏ và tiền được giữ cho khách |
| Nhân viên xác nhận xong công đoạn trên WashConnect | Tự rửa: kiosk sang công đoạn sau như khi khách bấm |
| Nhân viên gia hạn công đoạn thêm 30 giây | Tự rửa: đồng hồ dài thêm 30 giây |
| Tua nhanh tới cuối chu trình rửa | Rửa tự động: khỏi chờ, tới ngay màn hình rửa xong và đánh giá sao |
| Rửa xong xe chưa ra / Xe đã ra khỏi khu rửa | Rửa tự động: rửa xong mà xe còn trong khoang thì màn hình mời lái xe ra, hết màn hình cảm ơn thì kiosk báo "Xe phía trước đang ra khỏi khu rửa" và chưa bán lượt mới. Bấm **Xe đã ra khỏi khu rửa** thì kiosk ghi giờ xe ra và mở bán lại |
| Máy báo lỗi | Đang rửa mà máy lỗi: kiosk xin lỗi, ghi nhận tiền để hoàn hoặc rửa lại, rồi ngừng bán |
| Bấm nút dừng khẩn / Nhả nút dừng khẩn | Kiosk ngừng bán cho tới khi nhả nút **và** xóa lỗi máy |
| Xe không vào vị trí | Khách trả tiền nhưng không lái xe vào: lượt bị bỏ, tiền được giữ cho khách (bản thử chờ 20 giây thay vì 5 phút) |
| Xóa lỗi máy | Việc nhân viên làm sau khi xử lý xong sự cố |
| Cả Tự rửa và Rửa tự động / Chỉ Tự rửa / Chỉ Rửa tự động | Trạm chỉ bán một hình thức thì kiosk bỏ qua bước chọn hình thức |
| Chỉ ô tô / Xe máy và ô tô / Xe máy, ô tô, xe tải và xe khách | Trạm rửa nhiều loại xe thì kiosk hỏi "Xe của quý khách là loại nào?" và chỉ hiện gói, giá của loại xe đó. Bản thử: xe máy chỉ có tự rửa, giá 15.000 đ và 25.000 đ; xe tải, xe khách giá gấp đôi ô tô |
| Mở bảng quản trị (PIN 1234) | Bảng quản trị như trên thiết bị, với số liệu mẫu. Thêm `?quantri=1` vào địa chỉ thì bảng mở sẵn |

## Bản web của từng mô hình, có camera đọc biển số

`npm run export-web` tạo hai thư mục `web-preview/dist/web/mo-hinh-1` và `mo-hinh-2`, mỗi mô hình một trang như mỗi mô hình một file APK.
Đưa từng thư mục lên một chỗ chứa web có https (camera chỉ chạy trên https hoặc localhost).

- Bấm **Bật camera** để đọc biển số thật từ camera của máy, hoặc chọn một ảnh xe. Hình được đọc ngay trên máy, không gửi đi đâu.
- Mô hình 1: chọn màn hình đặt ở khoang nào. Mở trang trên mỗi máy một khoang.
- Mô hình 2: chọn camera nhìn lối vào chung hay một làn.
- Máy chủ, tiền và máy rửa vẫn là giả lập. Trình duyệt không nối thẳng được với tủ điều khiển máy rửa, bán thật thì dùng APK.

## Cách 1: chạy trên Vibe Hosting (Nhân Hòa)

Repo này chạy thẳng được trên Vibe Hosting, không cần build trước và không cần cơ sở dữ liệu.
Gói nào cũng đủ (Starter 2 GB RAM đã dư): bản thử chỉ là một máy chủ web rất nhẹ, không cài thêm gói nào, dùng khoảng 50 MB RAM.
Với gói Builder (5 Project), bản thử chiếm 1 Project, còn 4 Project cho việc khác, ví dụ máy chủ WashConnect sau này.

**Bước 1. Chọn nguồn code.** Repo `Lalawo/localwashconnect` để **công khai (public)**, nên chỉ cần chọn nguồn **Git**
và dán `https://github.com/Lalawo/localwashconnect.git`, không cần đăng nhập. Nếu Vibe có nút **Kết nối GitHub** thì dùng nút đó
cũng được, lợi hơn ở chỗ Vibe tự triển khai lại mỗi lần có mã mới.

Nếu sau này chuyển repo về **riêng tư (private)**, Vibe sẽ báo `could not read Username for 'https://github.com'`. Khi đó
cấp quyền đọc bằng một trong hai cách: tạo khóa SSH ở mục **SSH Keys** của Vibe, thêm Public key vào **Settings, Deploy keys**
của repo (không tích quyền ghi) rồi đổi đường dẫn thành `git@github.com:Lalawo/localwashconnect.git`; hoặc tạo Fine-grained
token chỉ đọc (Contents: Read-only) cho đúng repo này và dùng đường dẫn `https://<mã>@github.com/Lalawo/localwashconnect.git`.

**Bước 2. Điền các ô của Project** (ô nào trang Vibe không có thì bỏ qua):

| Ô | Điền |
| --- | --- |
| Loại ứng dụng / Runtime | `Node.js`, bản 22 trở lên |
| Repo / Git URL | `https://github.com/Lalawo/localwashconnect.git` |
| Nhánh (Branch) | `main` |
| Build Type | `Railpack` (nếu không có thì chọn `Dockerfile`, repo có sẵn `Dockerfile`) |
| Cổng ứng dụng (Port) | `3000` |
| Biến môi trường (Environment variables) | Để trống, không cần biến nào |
| Lệnh cài đặt, lệnh build | Để trống |
| Lệnh chạy (nếu có ô và bắt buộc điền) | `npm start` |
| Health check (nếu có ô) | `/healthz` |
| Auto deploy (nếu có) | Bật, để mỗi lần mã lên nhánh `main` Vibe tự chạy bản mới |

**Bước 3.** Bấm **Deploy** (Triển khai), chờ khoảng 1 đến 3 phút rồi mở tên miền Vibe cấp cho Project.

**Bước 4 (không bắt buộc). Gắn tên miền riêng.** Trong phần Domain của Project, thêm tên miền (ví dụ `thu.tenmien.vn`),
rồi ở nơi quản lý tên miền tạo bản ghi DNS theo đúng hướng dẫn Vibe hiện ra. Vibe tự cấp và gia hạn SSL (https) miễn phí.

Kiểm tra nhanh: mở `https://<tên-miền>/healthz`, thấy chữ `ok` là máy chủ đang chạy.

Nếu trang không lên:

1. Mở **Logs** của Project. Dòng đúng là `Bản thử kiosk localwashconnect đang chạy ở cổng 3000`.
2. Thấy dòng đó mà trang vẫn không mở được: kiểm tra ô Cổng ứng dụng đã là `3000` chưa.
3. Báo `could not read Username` hoặc không có quyền: repo đang riêng tư, làm theo đoạn cuối Bước 1.
4. Không thấy dòng đó: chụp màn hình phần chữ đỏ trong Logs và gửi lại cho người hỗ trợ kỹ thuật.

Vì sao Vibe tự chạy được: ở thư mục gốc có `package.json` với lệnh `start` là `node web-preview/server.js`,
`railpack.json` ghi rõ đây là ứng dụng Node, và `Dockerfile` cho nơi nào chỉ chạy Docker. Máy chủ nghe ở cổng lấy từ
biến `PORT`, nếu không có thì dùng `3000`.

## Cách 2: chạy trên máy tính của bạn

1. Cài Node.js bản 22 trở lên từ <https://nodejs.org>.
2. Tải mã nguồn về (nút **Code**, **Download ZIP** trên GitHub) rồi giải nén.
3. Mở cửa sổ dòng lệnh tại thư mục vừa giải nén, gõ `npm start`.
4. Mở trình duyệt vào <http://localhost:3000>.

## Cho người làm kỹ thuật

- `web-preview/server.js`: máy chủ web, chỉ phục vụ `index.html`, `style.css`, `app.js`, `station.js`, `art.js`, `admin.js`, `qrcode.js` và phông chữ `.woff2` (lấy từ
  `android/app/src/main/assets/ui`) và `sim.js`. Có `/healthz`.
- `web-preview/sim.js`: bộ giả lập đóng vai `window.Kiosk` (trong ứng dụng thật là `KioskBridge.java`). Không nằm trong APK.
- `npm test`: kiểm thử bộ giả lập và máy chủ web. `npm run export-web`: xuất bản file tĩnh ra `web-preview/dist`.
- Yêu cầu tương ứng trong đặc tả: `WEB-01` đến `WEB-05`, `UI-01`, `UI-02`, `PAY-08` ở `specs/02-yeu-cau.md`.
- Cấu hình mẫu (gói, quy trình, số giây) trong `sim.js` giống cấu hình mẫu của chế độ thử trong ứng dụng (`core/DemoBackend.java`).
