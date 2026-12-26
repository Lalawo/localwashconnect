# Quy trình dịch vụ rửa xe: Tự rửa và Rửa tự động (có ANPR)

Trạm có hai hình thức rửa. Khách chọn ngay trên màn hình kiosk:

- **Rửa tự động:** khách ngồi trong xe, máy tự rửa. Máy báo xong là lượt đóng.
- **Tự rửa:** khách tự xịt nước, xịt xà phòng và chà rửa theo từng công đoạn có đồng hồ đếm ngược. Kiosk bật, tắt nước và xà phòng đúng giờ.

Không có nhân viên bắt buộc. "Rửa xong là xong": không kiểm tra chất lượng, không bàn giao.

Mọi nội dung bán hàng (gói, giá, quy trình, tên công đoạn, số giây của từng công đoạn, cách trả tiền) do **WashConnect** cấu hình và kiosk tự đồng bộ về. Kiosk không viết cứng tên công đoạn hay thời gian nào.

## Bố trí tại trạm

```
 [Camera biển số VÀO] -> [Màn hình kiosk, tầm với tay tài xế] -> [Khu vực rửa: khoang tự rửa hoặc buồng rửa tự động] -> [Lối ra] (camera RA, nếu có)
```

Mỗi kiosk phục vụ một khu vực rửa. Khu vực đó được WashConnect khai báo là Tự rửa, Rửa tự động, hoặc cả hai. Kiosk chỉ hỏi "Tự rửa hay Rửa tự động" khi cấu hình có gói của cả hai hình thức.

## Phần chung: từ lúc xe đến tới lúc trả tiền

| # | Bước | Ai làm | Hệ thống làm gì | Lượt rửa trên WashConnect |
| --- | --- | --- | --- | --- |
| 1 | Xe đến, **nhận diện biển số** (bước đầu tiên) | Camera | Màn hình chờ mời khách chạy xe vào, ghi rõ camera sẽ tự đọc biển số. Camera đọc biển số, gửi về máy chủ. Kiosk hỏi máy chủ 3 giây một lần. Đọc được biển số thì kiosk **tự chuyển sang bước tiếp theo**, khách không phải chạm để bắt đầu và **không phải nhập biển số**. Khách chạm màn hình trước khi camera đọc xong: kiosk hiện "Đang nhận diện biển số xe", đọc được thì tự đi tiếp. Camera không đọc được (không có camera, camera hỏng, mất mạng): khách bấm **Nhập biển số** và gõ biển số ngay ở bước này. Chỉ khi trạm không bắt buộc thông tin chủ xe thì khách mới được bỏ qua biển số | chưa có |
| 1a | **Xác nhận biển số** (luôn có khi camera đọc được) | Khách | Kiosk hiện biển số thật lớn. Khách bấm **Xác nhận**, hoặc **Sửa biển số** nếu camera đọc sai. Máy chủ báo `needsConfirmation` thì có thêm dòng nhắc so lại với biển số trên xe | chưa có |
| 1b | **Chào khách quen, hoặc đăng ký khách mới** | Khách | Biển đã đăng ký trên WashConnect: kiosk chào **"Xin kính chào quý khách"** kèm tên đã che và biển số, rồi sang chọn dịch vụ. Biển chưa đăng ký: kiosk báo xe chưa đăng ký và mời **đăng ký** họ tên chủ xe, số điện thoại (nút **Đăng ký và tiếp tục**). Máy chủ tạo khách và xe khi tạo lượt. Đăng ký xong kiosk chào bằng tên vừa đăng ký (đã che, ví dụ TRAN T. B.). Biển khách tự gõ thì kiosk chưa biết đã đăng ký chưa: chào kèm biển số, máy chủ báo lúc tạo lượt nếu cần đăng ký | chưa có |
| 1c | **Chọn loại xe** (chỉ khi trạm rửa nhiều loại xe) | Khách | Trạm bán cho xe máy, ô tô, xe tải và xe khách (cấu hình `kiosk.vehicleTypes` trên WashConnect), mỗi loại một bảng giá: kiosk hỏi "Xe của quý khách là loại nào?". Xe đã đăng ký thì máy chủ biết loại xe, kiosk không hỏi | chưa có |
| 2 | **Chọn dịch vụ**: Tự rửa hoặc Rửa tự động | Khách | Hai thẻ ở đầu bảng dịch vụ, cùng màn hình với các gói. Không hiện thẻ nếu khu vực chỉ có một hình thức, hoặc loại xe chỉ có một hình thức (ví dụ xe máy chỉ tự rửa) | chưa có |
| 3 | **Chọn gói** | Khách | Chỉ hiện các gói của hình thức và loại xe đã chọn, với giá của loại xe đó, kèm danh sách công đoạn và thời gian lấy từ quy trình của gói | chưa có |
| 4 | Biển số, số điện thoại (chỉ khi khách đã bỏ qua biển số ở bước 1) | Khách | Trạm không bắt buộc thông tin chủ xe và khách bỏ qua biển số ở bước 1: khách tự nhập hoặc bỏ qua, như trước. Đã có biển số (camera đọc hoặc khách gõ ở bước 1) thì không có bước này | chưa có |
| 5 | **Trả tiền** | Khách | Kiosk tạo lượt. Khách quét mã QR (VietQR, MoMo, ZaloPay, VNPay) hoặc trả **tiền mặt**. Chỉ đi tiếp khi **máy chủ** báo đã trả | `waiting`, chưa trả rồi đã trả |

Màn hình luôn có thanh 6 bước: **1. Nhận diện xe**, **2. Xác nhận**, **3. Chọn dịch vụ**, **4. Thanh toán**, **5. Rửa xe**, **6. Xong, xe ra** (chủ trạm yêu cầu ngày 25/12/2026). Chủ trạm yêu cầu ngày 06/12/2026: nhận diện biển số bằng camera là bước đầu tiên, khách quen được chào, khách mới đăng ký, rồi mới chọn tự rửa hay rửa tự động.

Chế độ thử (máy chủ `demo`, bản thử trên web) không có camera thật: kiosk **giả định camera đọc được biển số**. Khách chạm để bắt đầu thì sau 2 giây camera giả lập đọc biển số, lần lượt khách quen rồi xe chưa đăng ký, để xem đủ hai nhánh chào và đăng ký.

Thông tin chủ xe:

- Bắt buộc hay được bỏ qua là cấu hình của WashConnect (`ownerInfo`: tắt, không bắt buộc, bắt buộc). **Mặc định bắt buộc** (chủ trạm đã chọn ngày 05/12/2026). Máy chủ chưa hỗ trợ lưu thông tin chủ xe thì kiosk không hỏi, để không thu dữ liệu mà không lưu được.
- Họ tên gõ chữ in hoa không dấu (như trên thẻ ngân hàng), số điện thoại di động 10 số bắt đầu bằng 0.
- Màn hình ghi rõ trạm lưu họ tên, số điện thoại và biển số để hỗ trợ và hoàn tiền khi cần. Khách bấm **Đăng ký và tiếp tục** là đồng ý.
- Kiosk không bao giờ hiện lại họ tên hay số điện thoại đầy đủ của khách.
- Khi bắt buộc mà khách nhập tay một biển số chưa đăng ký (camera không đọc được), kiosk không biết trước. Máy chủ báo lúc tạo lượt, kiosk tự chuyển sang màn hình điền thông tin chủ xe rồi tạo lại lượt với gói đã chọn. Lúc đó khách chưa bị thu tiền.

Khi tạo lượt, kiosk gửi kèm loại xe để máy chủ tính đúng bảng giá. Máy chủ **chụp lại quy trình** của gói (các công đoạn và số giây đã tính theo Hệ thống, Đối tác, Trạm). Lượt đang chạy giữ bản chụp đó, đổi cấu hình sau không ảnh hưởng.

### Tiền mặt (bật trong cấu hình của WashConnect)

| Cách | Khách làm gì | Ai xác nhận |
| --- | --- | --- |
| Đưa cho nhân viên | Chọn "Tiền mặt", đưa tiền cho nhân viên | Nhân viên bấm "Đã thu" trên ứng dụng WashConnect. Máy chủ báo đã trả, kiosk tự chuyển màn hình |
| Máy nhận tiền giấy (nếu trạm có lắp) | Đưa từng tờ tiền vào máy | Kiosk báo từng tờ về máy chủ (`cash.inserted`). Máy chủ cộng dồn, đủ tiền thì báo đã trả. Máy không thối tiền: phần thừa máy chủ ghi có cho khách |

Kiosk không bao giờ tự coi là đã trả, kể cả khi đã đếm đủ tiền giấy.

## Nhánh A: Rửa tự động

| # | Bước | Ai làm | Hệ thống làm gì | Lượt rửa |
| --- | --- | --- | --- | --- |
| A1 | **Xe vào buồng rửa** | Khách | Kiosk gửi cho máy danh sách công đoạn kèm số giây của từng công đoạn (lấy từ quy trình), rồi ra lệnh chạy. Màn hình báo Tiến, Dừng, Lùi theo cảm biến của máy | `washing` (công đoạn "Đưa xe vào vị trí") |
| A2 | **Chu trình rửa** | Máy | Máy chạy lần lượt các công đoạn, ví dụ Xịt nước, Xịt xà phòng, Chổi quay, Xịt nước lần cuối. Kiosk hiện công đoạn đang chạy và thời gian còn lại, báo máy chủ mỗi khi máy sang công đoạn mới | `washing` |
| A3 | **Máy báo xong, xe ra** | Máy, khách | **Máy báo xong là lượt đóng.** Không có bước nhân viên xác nhận xe ra. Máy giữ trạng thái xong tới khi xe rời khoang: màn hình mời khách lái xe ra, kiosk chưa bán lượt mới ("Xe phía trước đang ra khỏi khu rửa"). Máy về sẵn sàng thì kiosk gửi giờ xe ra thật (`vehicle.exited`) | `exited` (completed), giờ xe ra cập nhật khi xe rời khoang |
| A4 | Đánh giá | Khách | Mời đánh giá 1 đến 5 sao, hiện hotline | giữ `exited`, thêm số sao |

## Nhánh B: Tự rửa

Sau khi máy chủ báo đã trả, kiosk mời khách đưa xe vào khoang và bấm **BẮT ĐẦU RỬA**. Đồng hồ chỉ chạy từ lúc khách bấm. Quá 5 phút không bấm thì lượt bị bỏ dở và máy chủ ghi credit cho khách.

Quy trình mẫu (tên và số giây là cấu hình, đổi được trên WashConnect):

| # | Công đoạn | Loại | Kiosk làm gì | Kết thúc khi |
| --- | --- | --- | --- | --- |
| B1 | Xịt nước, 30 giây | Theo giờ, có thiết bị | Bật nước, đếm ngược | Hết giờ thì tự tắt nước và sang B2. Khách bấm "Sang bước tiếp" được sau thời gian tối thiểu |
| B2 | Xịt xà phòng, 20 giây | Theo giờ, có thiết bị | Bật xà phòng, đếm ngược | Hết giờ thì tự tắt và sang B3 |
| B3 | Tự lấy cọ chà rửa, 60 giây | Thủ công | Không bật gì. Đồng hồ chỉ để nhắc | Khách bấm "Chà xong". Quá giờ thêm 5 phút mà không bấm thì tự sang B4 |
| B4 | Xịt nước lần cuối, 30 giây | Theo giờ, có thiết bị | Bật nước, đếm ngược | Hết giờ thì tự tắt và sang B5 |
| B5 | Xác nhận hoàn thành | Thủ công | Hỏi khách đã rửa xong chưa | Khách bấm "Đã rửa xong". Quá 2 phút không bấm thì tự đóng lượt |
| B6 | Xe ra, đánh giá | Khách | Mời đánh giá 1 đến 5 sao | Lượt `exited` (completed) |

Ở công đoạn cho phép, khách bấm **Tạm dừng** được: nước hoặc xà phòng tắt, đồng hồ đứng lại, bấm **Tiếp tục** thì chạy tiếp phần thời gian còn lại.

### Bốn loại công đoạn (trường `controlType` của cấu hình)

| Loại | Ý nghĩa | Ai kết thúc công đoạn |
| --- | --- | --- |
| `TIMER` | Chỉ đếm giờ, không bật thiết bị | Hết giờ |
| `TIMER_DEVICE` | Bật một chức năng (trường `deviceFunction`, ví dụ `WATER`, `FOAM`) trong đúng số giây | Hết giờ |
| `MANUAL` | Khách tự làm, đồng hồ chỉ để nhắc | Khách bấm, hoặc nhân viên xác nhận trên WashConnect |
| `DEVICE` | Máy tự làm (ví dụ chổi quay, đưa xe vào vị trí) | Chỉ tín hiệu của máy. Khách không bấm xong được |

### Ai giữ đồng hồ

- **Kiosk chạy, máy chủ ghi.** Kiosk tự đếm giờ từng công đoạn và tự tắt nước, xà phòng đúng giờ, kể cả khi mất mạng. Mỗi lần bắt đầu, kết thúc, tạm dừng, tiếp tục, kiosk gửi sự kiện kèm đúng thời điểm. Mất mạng thì gửi bù.
- Máy chủ dùng cùng công thức để ghi lại và hiện cho màn hình giám sát. Máy chủ không tự kết thúc hay báo lỗi một lượt khi kiosk đang im lặng.
- Nhân viên xác nhận hoặc bỏ qua một công đoạn trên WashConnect thì kiosk làm theo sau vài giây.

## Nhánh ngoại lệ

| Tình huống | Kiosk làm gì | Tiền của khách |
| --- | --- | --- |
| Camera không đọc được, hoặc trạm chưa có camera | Bỏ qua bước 1, khách nhập tay ở bước 4 | không liên quan |
| Camera đọc sai | Khách sửa ở bước 4, máy chủ ghi nhận biển số đúng | không liên quan |
| Hết hạn mà chưa trả | Hủy lượt, về màn hình chính | Tiền chuyển khoản về trễ: máy chủ ghi credit |
| Hủy hoặc hết hạn khi đã đút một phần tiền giấy | Báo rõ số tiền máy đã nhận và mã lượt | Máy chủ ghi credit đúng số tiền đã nhận |
| Khách bấm Hủy đúng lúc tiền về | Máy chủ từ chối hủy, kiosk tiếp tục cho rửa | Đã trả, được rửa |
| Đã trả, máy không nhận lệnh | Xin lỗi, hiện mã lượt và hotline | Máy chủ ghi credit theo SĐT/biển số |
| Rửa tự động: đã trả, 5 phút xe không vào vị trí | Hủy chờ, báo "lượt chưa thực hiện" | Máy chủ ghi credit |
| Tự rửa: đã trả, 5 phút không bấm Bắt đầu | Báo "lượt chưa thực hiện" | Máy chủ ghi credit |
| Tự rửa: khách bỏ đi giữa chừng | Công đoạn theo giờ tự chạy hết. Công đoạn thủ công quá giới hạn thì tự sang bước sau, tới hết quy trình thì đóng lượt | Đã dùng dịch vụ |
| Máy lỗi hoặc dừng khẩn cấp khi đang rửa | Tắt mọi chức năng, xin lỗi, ngừng bán tới khi nhân viên xóa lỗi | Máy chủ ghi credit |
| Tự rửa: mất kết nối với bộ điều khiển nước, xà phòng quá 20 giây | Dừng lượt, xin lỗi | Máy chủ ghi credit |
| Mất Internet | Lượt đang rửa vẫn chạy tiếp và đếm giờ đúng. Ngừng bán lượt mới | Không thu tiền khi không xác nhận được |
| Mất điện giữa lúc rửa tự động | Bật lại, kiosk đọc phiên dở và hỏi máy rửa để xử lý tiếp | Không mất |
| Mất điện giữa lúc tự rửa | Bật lại: tắt hết chức năng. Gián đoạn dưới 30 giây thì chạy tiếp theo mốc đã lưu, lâu hơn thì dừng lượt | Dừng lượt thì máy chủ ghi credit |

## Vòng đời một phiên trên kiosk

```
Rửa tự động:  CREATING -> AWAITING_PAYMENT -> PAID -> POSITIONING -> WASHING -> COMPLETED
Tự rửa:       CREATING -> AWAITING_PAYMENT -> PAID -> SELF_READY  -> WASHING -> COMPLETED
                               |  |             |          |            |
                               |  +-> CANCELLED |          +-> ABANDONED +-> FAULTED
                               +-> EXPIRED      +-> FAULTED
```

## Dữ liệu cá nhân

Kiosk chỉ nhận tên và số điện thoại **đã che bớt** từ máy chủ. Biển số và số điện thoại khách nhập chỉ lưu trong phiên trên thiết bị và gửi lên máy chủ.

## Đối chiếu với quy trình vận hành 8 bước (bản chủ trạm gửi ngày 05/12/2026)

Mỗi kiosk đặt tại một khu vực rửa, nên bước "phân khu vực rửa" là chính khu vực của kiosk. Phần quản trị (bảng dữ liệu, trang
Super Admin, Đối tác, Nhân viên trạm, hàng đợi, hoàn tiền) là việc của WashConnect, không nằm trong kiosk.

| Bước của quy trình | Kiosk làm gì | Bước ở tài liệu này |
| --- | --- | --- |
| 01 Xe đến | Camera đọc biển số, kiosk tự rời màn hình chờ | 1 |
| 02 Nhận diện biển số, tra khách, xe, lịch sử | Bước 1 trên màn hình kiosk. Máy chủ tra và trả về khách quen (tên đã che), loại xe: kiosk chào "Xin kính chào quý khách". Biển chưa đăng ký thì **bắt buộc đăng ký** họ tên, số điện thoại chủ xe (tài liệu cho phép tiếp tục như khách vãng lai, nhưng chủ trạm đã chọn bắt buộc) | 1, 1a, 1b, 1c |
| 03 Chọn hình thức rửa | Tự rửa hoặc Rửa tự động, chỉ hiện hình thức có gói cho loại xe | 2 |
| 04 Dịch vụ và thanh toán | Chọn gói, trả bằng QR hoặc tiền mặt. Chỉ máy chủ xác nhận đã trả (PENDING, PROCESSING, PAID, FAILED, REFUNDED là trạng thái của WashConnect) | 3, 4, 5 |
| 05 Phân khu vực rửa | Khu vực của chính kiosk. Máy đang bận hoặc xe trước chưa ra thì kiosk chưa bán | Bố trí tại trạm, WASH-05, EXIT-01 |
| 06A Tự rửa 5 bước | Đếm giờ từng công đoạn theo quy trình WashConnect gửi, bật tắt nước và xà phòng, khách bấm xong công đoạn thủ công | Nhánh B |
| 06B Rửa tự động | Đưa xe vào vị trí, các công đoạn của máy. Chỉ đánh dấu xong công đoạn khi máy báo (AUTO-04) | Nhánh A |
| 07 Hoàn tất | Màn hình cảm ơn, đánh giá sao | A3, A4, B |
| 08 Xe ra | Rửa tự động: chờ máy báo xe rời khoang, gửi giờ xe ra thật về WashConnect, rồi mới bán lượt mới. Máy chỉ có nút bấm thì cần nối cảm biến "xe đúng vị trí" mới biết xe ra, không có thì kiosk không đoán giờ xe ra. Tự rửa: giờ xe ra lấy từ camera cổng ra nếu có | A3, EXIT-03 |
