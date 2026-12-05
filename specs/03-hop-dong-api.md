# Hợp đồng giữa kiosk và WashConnect

Nguồn chính thức: `lib/api-spec/openapi.yaml` (tag `device`) trong repo `Lalawo/Washconnect`. File này tóm tắt phần kiosk dùng.
Mọi đường dẫn có tiền tố `/api`. Xác thực: `Authorization: Bearer wcd_...` (khóa thiết bị). JSON dùng camelCase. Lỗi: `{error, code}`.

| Kiosk gọi | Khi nào | Ghi chú |
| --- | --- | --- |
| `GET /device/config` | Khởi động, mỗi 5 phút | Gói, giá, tùy chọn, phương thức trả. `If-None-Match` trả 304 nếu không đổi |
| `POST /device/heartbeat` | Mỗi 30 giây | Trả `saleEnabled`, `configVersion`, `pendingCommands` |
| `GET /device/anpr/latest?maxAgeSeconds=180` | Mỗi 3 giây khi rảnh | `{detection: null hoặc {eventId, plateNumber, displayPlate, confidence, capturedAt, direction, needsConfirmation, vehicle, customer{displayName, tier, phoneMasked}}}`. 404 = chưa hỗ trợ |
| `POST /device/visits` | Khách bấm thanh toán | Header `Idempotency-Key`. Body: `packageId, optionCodes, expectedAmount, plateNumber?, customerPhone?, anprEventId?, plateSource?`. Lỗi: 409 `BAY_BUSY`, `SALES_DISABLED`, `ANPR_ALREADY_USED`; 422 giá lệch, `ANPR_NOT_FOUND` |
| `POST /device/visits/{id}/payment-intents` | Khách chọn ví | Body `{method: vietqr, momo, zalopay, vnpay}`. Trả mã QR của ví |
| `GET /device/visits/{id}/payment` | 2,5 giây một lần khi chờ tiền | `paymentStatus`: unpaid, paid, refunded, credited |
| `POST /device/visits/{id}/cancel` | Hết hạn hoặc khách hủy | 409 nếu đã trả |
| `POST /device/events` | Liên tục, theo lô | `wash.started, wash.progress, wash.completed, wash.faulted, wash.abandoned, visit.rated, machine.error, machine.estop, machine.recovered, plc.offline, plc.online, kiosk.started, kiosk.config_applied`. Idempotent theo `eventId` |
| `GET /device/commands`, `POST /device/commands/{id}/ack` | Mỗi 15 giây | `pause_sales, resume_sales, test_program, reset_error, restart_app, reload_config` |

Camera biển số gửi sự kiện thẳng về máy chủ qua `POST /device/anpr/events` (không qua kiosk).
Cổng tiền (SePay, Casso, MoMo, ZaloPay, VNPay) gọi thẳng về máy chủ; kiosk không nhận thông báo tiền từ bất kỳ nguồn nào khác.

Khi kiosk gặp `ANPR_ALREADY_USED` hoặc `ANPR_NOT_FOUND`, nó tạo lại lượt không kèm `anprEventId` để khách không bị chặn.
