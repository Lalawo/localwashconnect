# Đặc tả localwashconnect (spec-driven development)

Dự án này làm theo hướng **đặc tả trước, mã sau**. Thư mục này là nguồn sự thật; mã và kiểm thử phải khớp với nó.

| File | Nội dung |
| --- | --- |
| [01-quy-trinh-dich-vu.md](01-quy-trinh-dich-vu.md) | Quy trình phục vụ khách từ lúc xe đến tới lúc xe ra: Tự rửa và Rửa tự động, trả bằng mã QR hoặc tiền mặt, có nhận diện biển số (ANPR) |
| [02-yeu-cau.md](02-yeu-cau.md) | Yêu cầu có mã số, tiêu chí nghiệm thu và kiểm thử tương ứng |
| [03-hop-dong-api.md](03-hop-dong-api.md) | Hợp đồng giữa kiosk và máy chủ WashConnect |
| [04-cau-truc-du-lieu.md](04-cau-truc-du-lieu.md) | Cấu trúc dữ liệu: cấu hình quy trình và công đoạn nhận từ WashConnect, phiên rửa trên kiosk, trạng thái đưa cho màn hình |
| [../docs/BANG-THANH-GHI-PLC.md](../docs/BANG-THANH-GHI-PLC.md) | Hợp đồng giữa kiosk và máy rửa |

## Quy tắc làm việc

1. Muốn đổi hành vi: **sửa đặc tả trước** (thêm hoặc sửa một yêu cầu có mã, ví dụ `ANPR-02`).
2. Viết hoặc sửa kiểm thử, ghi mã yêu cầu trong chú thích hoặc tên của kiểm thử.
3. Sửa mã cho tới khi kiểm thử đạt.
4. `node tools/check-spec-coverage.js` (chạy tự động trên GitHub) báo lỗi nếu có yêu cầu đánh dấu "tự động" mà không có kiểm thử nào nhắc tới.

## Toàn hệ thống (fullstack)

| Tầng | Ở đâu | Vai trò |
| --- | --- | --- |
| Giao diện cảm ứng | `android/app/src/main/assets/ui` | Hiển thị, nhận thao tác của khách |
| Bản thử trên web | `web-preview/` | Cùng giao diện, chạy trong trình duyệt với máy chủ và máy rửa giả lập, để xem và bấm thử |
| Agent tại máy | `android/.../kiosk/core` | Máy trạng thái lượt rửa, bộ đếm giờ từng công đoạn, lưu SQLite, nói chuyện với máy rửa và máy chủ |
| Máy rửa và thiết bị tự rửa | PLC hoặc module relay, qua Modbus TCP | Chạy chương trình rửa tự động; bật tắt nước, xà phòng cho khoang tự rửa; đếm xung máy nhận tiền giấy; giữ an toàn |
| Máy chủ | repo `Lalawo/Washconnect`, nhóm `/api/device/*` | Giá, quy trình và thời gian từng công đoạn (3 cấp Hệ thống, Đối tác, Trạm), lượt rửa, xác nhận tiền, ANPR, credit, lệnh từ xa |
| Cổng tiền | SePay/Casso, MoMo, ZaloPay, VNPay gọi về máy chủ | Báo tiền đã về |
| Camera biển số | Camera ANPR gửi sự kiện về máy chủ | Nhận diện xe và khách |
