# Yêu cầu và tiêu chí nghiệm thu

Cột "Kiểm" ghi `tự động` (có kiểm thử trong `android/app/src/test` hoặc `web-preview/test`, nhắc mã yêu cầu trong chú thích hoặc tên kiểm thử) hoặc `tay` (kiểm trên thiết bị thật hoặc xem bằng mắt theo hướng dẫn).

## Nhận diện biển số (ANPR)

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| ANPR-01 | Khi rảnh và đang mở bán, kiosk hỏi máy chủ biển số mới nhất của làn mình, không quá 3 giây một lần, và hiện lời chào kèm biển số | Có biển số mới thì trong 6 giây màn hình chờ hiện biển số và tên khách đã che | tự động |
| ANPR-02 | Biển số camera đọc được điền sẵn ở bước xác nhận. Khách sửa hoặc xóa được. Kiosk gửi `anprEventId` và `plateSource` = `anpr`, `anpr_corrected` hoặc `manual` | Giữ nguyên thì gửi `anpr`; sửa thì gửi `anpr_corrected` kèm biển số khách xác nhận | tự động |
| ANPR-03 | Không có ANPR (máy chủ chưa hỗ trợ, camera hỏng, mất mạng) không được chặn bán hàng | Máy chủ trả 404 thì kiosk vẫn bán, khách nhập tay, gửi `manual` | tự động |
| ANPR-04 | Một lần nhận diện chỉ dùng cho một lượt và hết hiệu lực sau 180 giây | Sau khi đã dùng, biển số đó không hiện lại cho xe sau | tự động |
| ANPR-05 | Kiosk không hiển thị tên đầy đủ hay số điện thoại đầy đủ của khách | Kiosk chỉ hiện trường `displayName` máy chủ đã che | tay |

## Bán hàng

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| SALE-01 | Khách chọn 1 gói và tùy chọn. Tổng tiền = giá gói + giá tùy chọn, gửi lên máy chủ để đối chiếu | Gói 70.000 + rửa gầm 20.000 thì lượt có số tiền 90.000 | tự động |
| SALE-02 | Chỉ bán khi: có cấu hình, máy rửa sẵn sàng, còn kết nối máy chủ, không bị tạm ngưng | Máy lỗi hoặc bị tạm ngưng thì chọn gói bị từ chối kèm lý do | tự động |

## Thanh toán

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| PAY-01 | Chỉ máy chủ xác nhận tiền. Kiosk không tự chuyển sang "đã trả" | Chưa có xác nhận thì phiên đứng ở chờ trả tiền dù chờ bao lâu | tự động |
| PAY-02 | Hết hạn mã QR mà chưa trả thì kiosk hủy lượt trên máy chủ | Phiên chuyển EXPIRED | tự động |
| PAY-03 | Khách đổi được phương thức trả trong lúc chờ | Đổi sang ví khác thì hiện mã QR của ví đó | tự động |
| PAY-04 | Hủy mà máy chủ báo đã trả (409) thì tiếp tục luồng rửa | Khách vẫn được rửa | tự động |
| PAY-05 | Khách bấm Hủy khi chưa trả thì lượt bị hủy, không trừ tiền | Phiên chuyển CANCELLED | tự động |
| PAY-06 | Mã VietQR đúng chuẩn, có số tiền và nội dung cố định | Mã kiểm tra CRC đúng; chứa số tiền và nội dung | tự động |
| PAY-07 | Chỉ ở chế độ thử mới có nút giả lập tiền về; nối máy rửa thật thì nút này đòi PIN | Máy chủ thật: không có nút | tay |
| PAY-08 | Ở chế độ thử, mã QR trên màn hình không được là mã chuyển khoản thật, để không ai quét nhầm mà mất tiền | Mã QR thử chỉ là chữ mẫu mang dòng "CHE DO THU", không theo chuẩn VietQR | tự động |

## Rửa xe

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| WASH-01 | Chỉ ra lệnh chạy khi phiên đã trả và máy sẵn sàng. Ghi SQLite trước khi gửi | Sau xác nhận tiền, máy nhận đúng chương trình và tùy chọn | tự động |
| WASH-02 | Gửi `wash.started` khi máy bắt đầu, `wash.completed` khi máy báo xong. Lượt đóng ngay, không kiểm tra | Hai sự kiện có trong hàng đợi và được máy chủ nhận | tự động |
| WASH-03 | Máy lỗi hoặc dừng khẩn cấp sau khi khách đã trả: phiên FAULTED, gửi `wash.faulted` | Tạo lỗi giữa lúc rửa thì có `wash.faulted` và `machine.error` | tự động |
| WASH-04 | Đã trả mà quá hạn xe không vào vị trí: phiên ABANDONED, gửi `wash.abandoned` | Xe không vào thì có `wash.abandoned` | tự động |
| WASH-05 | Chỉ bán lượt mới khi máy báo sẵn sàng (xe trước đã ra) | Sau khi rửa xong, kiosk mở bán lại khi máy về sẵn sàng | tự động |
| REC-01 | Mất điện giữa lúc rửa: bật lại đọc phiên dở, đối chiếu với máy, hoàn tất lượt | Dừng agent giữa lúc rửa, khởi động lại thì phiên về COMPLETED | tự động |
| EVT-01 | Sự kiện nằm trong hàng đợi trên thiết bị tới khi máy chủ nhận | Sau một lượt, hàng đợi về 0 | tự động |
| RATE-01 | Màn hình rửa xong cho đánh giá 1 đến 5 sao, gửi `visit.rated` | Bấm 5 sao thì có sự kiện `visit.rated` | tự động |

## Máy rửa

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| PLC-01 | Lệnh chỉ coi là đã nhận khi máy chép lại số thứ tự lệnh. Không gửi lại mù | Lệnh hợp lệ được xác nhận qua Modbus TCP | tự động |
| PLC-02 | Máy từ chối lệnh (đang lỗi) thì kiosk báo lỗi, không coi là đang rửa | Gửi lệnh khi máy lỗi thì nhận lỗi | tự động |
| PLC-03 | Mất kết nối máy rửa quá 6 giây thì ngừng bán | Rút dây mạng PLC: màn hình báo tạm ngưng | tay |

## Vận hành

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| OPS-01 | Menu nhân viên và cài đặt cần PIN; sai 5 lần khóa 1 phút | Thử trên thiết bị | tay |
| OPS-02 | Lệnh từ xa `pause_sales`, `resume_sales` có hiệu lực và được báo lại máy chủ | Gửi lệnh tạm ngưng thì kiosk ngừng bán và báo `verified` | tự động |
| OPS-03 | Nhân viên xóa lỗi máy từ menu để mở bán lại | Sau khi xóa lỗi, kiosk mở bán | tự động |
| OPS-04 | Bật thiết bị là vào kiosk; khách không thoát ra Android được | Thử trên thiết bị theo Bước 6 của hướng dẫn | tay |

## Giao diện và bản thử trên web

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| UI-01 | Giao diện vừa màn hình ngang lẫn dọc, từ điện thoại tới màn hình kiosk, không nút nào bị cắt | Xem ảnh chụp ở 1280×800, 1920×1080, 800×1280, 1080×1920 và 390×844 | tay |
| UI-02 | Ứng dụng chạy được từ Android 8: không gọi lệnh chỉ có ở Android mới hơn khi chưa kiểm tra phiên bản; giao diện không dùng tính năng mà WebView đời cũ chưa có (flex gap, inset, min/max/clamp) | Biên dịch được với thư viện Android 8 (API 26), trừ các chỗ đã kiểm tra phiên bản; thử trên thiết bị Android 8 đến 10 | tay |
| WEB-01 | Bản thử trên web dùng đúng các file giao diện của ứng dụng Android, chỉ thay cầu nối sang phần Java bằng bộ giả lập. Bộ giả lập không nằm trong APK | Trang thử nạp `sim.js` trước `app.js`; các file giao diện máy chủ trả về giống hệt file trong APK | tự động |
| WEB-02 | Bản thử trên web ghi rõ trên màn hình là giả lập, không gọi máy chủ WashConnect và không bao giờ hiện mã chuyển khoản thật | Trạng thái có `webPreview`; mã QR của cả 4 cách trả tiền chỉ là chữ mẫu "CHE DO THU" | tự động |
| WEB-03 | Bộ giả lập trên web đi đúng các nhánh của quy trình: trả tiền rồi rửa xong, QR hết hạn, hủy, máy lỗi, dừng khẩn, xe không vào vị trí, camera đọc biển số, tạm ngưng bán | Mỗi nhánh có một kiểm thử chạy bằng Node | tự động |
| WEB-04 | Máy chủ web của bản thử không cần cài thêm gói nào, nghe ở cổng lấy từ biến `PORT` (mặc định 3000), có `/healthz`, và không phục vụ file nào ngoài giao diện | `/healthz` trả 200; đường dẫn lạ hoặc cố leo ra ngoài thư mục trả 404 | tự động |
