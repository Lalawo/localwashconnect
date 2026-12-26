# Hợp đồng giữa kiosk và WashConnect

Nguồn chính thức: `lib/api-spec/openapi.yaml` (tag `device`) và `docs/specs/wash-workflow.md` trong repo `Lalawo/Washconnect`. File này tóm tắt phần kiosk dùng.
Mọi đường dẫn có tiền tố `/api`. Xác thực: `Authorization: Bearer wcd_...` (khóa thiết bị). JSON dùng camelCase. Lỗi: `{error, code}`.

| Kiosk gọi | Khi nào | Ghi chú |
| --- | --- | --- |
| `GET /device/config` | Khởi động, mỗi 5 phút, và khi `configVersion` đổi | Gói, giá, tùy chọn, **quy trình và công đoạn**, cách trả tiền. `If-None-Match` trả 304 nếu không đổi. Xem mục "Cấu hình" |
| `POST /device/heartbeat` | Mỗi 30 giây | Trả `serverTime`, `saleEnabled`, `configVersion`, `pendingCommands`. Kiosk dùng `serverTime` để chỉnh đồng hồ của mình |
| `GET /device/anpr/latest?maxAgeSeconds=180` | Mỗi 3 giây khi rảnh | `{detection: null hoặc {eventId, plateNumber, displayPlate, confidence, capturedAt, direction, needsConfirmation, vehicle, customer{displayName, tier, phoneMasked}}}`. 404 = chưa hỗ trợ |
| `POST /device/visits` | Khách bấm thanh toán | Header `Idempotency-Key`. Body: `packageId, optionCodes, expectedAmount, vehicleType, workflowCode?, plateNumber?, customerPhone?, anprEventId?, plateSource?, owner?`. Cấu hình có mỗi gói một lần cho mỗi loại xe (cùng `id`, giá riêng); máy chủ tìm gói theo `id` và `vehicleType` (thiếu thì lấy loại đầu tiên), nên kiosk luôn gửi `vehicleType` của gói khách chọn. Lỗi 422 `PACKAGE_UNAVAILABLE` nếu gói không bán cho loại xe đó. Máy chủ chụp quy trình và trả `steps[]`. Lỗi: 409 `BAY_BUSY`, `SALES_DISABLED`, `ANPR_ALREADY_USED`; 422 giá lệch, `ANPR_NOT_FOUND`, `WORKFLOW_UNAVAILABLE`, `OWNER_INVALID`, `OWNER_REQUIRED`. Xem mục "Thông tin chủ xe" |
| `GET /device/visits/{id}` | 3 giây một lần khi đang tự rửa | Để làm theo nhân viên (xác nhận, bỏ qua, gia hạn công đoạn). Xem mục "Lượt rửa" |
| `POST /device/visits/{id}/payment-intents` | Khách chọn ví hoặc tiền mặt | Body `{method: vietqr, momo, zalopay, vnpay, cash}`. Trả mã QR của ví, hoặc đơn tiền mặt. 409 `CASH_IN_PROGRESS` nếu máy đã nhận tiền giấy |
| `GET /device/visits/{id}/payment` | 2,5 giây một lần khi chờ tiền | `paymentStatus`: unpaid, paid, refunded, credited. `cashReceived`: tổng tiền giấy máy chủ đã ghi. `paidMethod` có thể là `cash`, `confirmedBy` có thể là `staff` hoặc `cash_acceptor` |
| `POST /device/visits/{id}/cancel` | Hết hạn hoặc khách hủy | 409 nếu đã trả. Đã có tiền giấy thì máy chủ ghi credit `underpayment` |
| `POST /device/events` | Liên tục, theo lô | Xem mục "Sự kiện". Idempotent theo `eventId`. Kết quả từng sự kiện: `accepted`, `duplicate`, `rejected` |
| `GET /device/commands`, `POST /device/commands/{id}/ack` | Mỗi 15 giây | `pause_sales, resume_sales, test_program, reset_error, restart_app, reload_config` |

Camera biển số gửi về cổng nhận trên màn hình kiosk (CAM-01), kiosk gửi tiếp `POST /device/anpr/events` bằng khóa của khoang có camera đó:
`{externalEventId, rawPlate, confidence, capturedAt, direction: entry}`, trả về cùng dạng `detection`. Khách mua ở khoang khác thì kiosk gửi lại
lần đọc bằng khóa của khoang đã chọn (`externalEventId` = `chuyen-<eventId>`), vì máy chủ chỉ nhận `anprEventId` của chính khoang đó.
Camera hoặc phần mềm tự gọi được `POST /device/anpr/events` thì vẫn dùng được như trước, không cần qua kiosk.
Cổng tiền (SePay, Casso, MoMo, ZaloPay, VNPay) gọi thẳng về máy chủ; kiosk không nhận thông báo tiền từ bất kỳ nguồn nào khác.

Khi kiosk gặp `ANPR_ALREADY_USED` hoặc `ANPR_NOT_FOUND`, nó tạo lại lượt không kèm `anprEventId` để khách không bị chặn.

## Thông tin chủ xe (máy chủ đã làm, commit 19c5fea và 4a72bcc)

- `GET /device/anpr/latest`: `customer` rỗng nghĩa là biển số chưa đăng ký. `needsConfirmation` nghĩa là kiosk hỏi khách xác nhận biển bằng một chạm. Máy chủ chỉ trả lần đọc ở chiều xe vào (`entry`), nên xe đi ra không làm kiosk tự chuyển bước.
- `GET /device/config` có thêm `ownerInfo`: `off`, `optional` hoặc `required` (từ `configuration.kiosk.ownerInfo`; chưa cài hoặc giá trị lạ thì máy chủ dùng `required`). Máy chủ đời cũ thiếu trường này thì kiosk coi là `off`: không hỏi, không gửi.
- `POST /device/visits` có thêm `owner: {name, phone, consent: true}`. Kiosk gửi `name` in hoa không dấu (máy chủ cắt khoảng trắng thừa rồi kiểm 2 đến 60 ký tự), `phone` di động 10 số bắt đầu bằng 0, và vẫn gửi `customerPhone` = `owner.phone`.
- Máy chủ: chỉ khi biển số của lượt chưa khớp xe nào thì tìm khách theo số điện thoại hoặc tạo khách mới, ghi lại sự đồng ý (nguồn kiosk), tạo xe với biển số đó, rồi gắn lượt với khách và xe. Biển đã đăng ký, hoặc `ownerInfo` = `off`, thì bỏ qua `owner`. Số điện thoại là của nhân viên thì không đăng ký gì, lượt vẫn tạo như khách vãng lai.
- Lỗi: 422 `OWNER_INVALID` (họ tên, số điện thoại sai, hoặc `consent` không phải true): `optional` thì kiosk tạo lại lượt không kèm `owner` để khách vẫn mua được; `required` thì kiosk mời khách sửa rồi tạo lại lượt. 422 `OWNER_REQUIRED` (`ownerInfo` = `required`, lượt có biển số chưa đăng ký mà thiếu `owner`, kể cả biển khách nhập tay; lượt không có biển số thì không sao): kiosk mời khách điền thông tin chủ xe rồi tạo lại lượt (OWNER-05).
- Gửi lại cùng `Idempotency-Key` không tạo trùng khách hay xe. Hai kiosk cùng đăng ký một biển thì bên sau dùng lại bản đăng ký của bên trước.

## Cấu hình (`GET /device/config`)

Ngoài các trường cũ (`configVersion, serverTime, saleEnabled, device, bay, location, packages, payment`), có thêm:

| Trường | Ý nghĩa |
| --- | --- |
| `washModel` | `SELF_WASH` hoặc `AUTOMATIC_WASH`: hình thức của khoang gắn kiosk |
| `workflows[]` | Các quy trình có hiệu lực tại khoang, quy trình mặc định đứng đầu: `code, name, version, isDefault, totalSeconds, washModel, stages[]`. Thiếu `washModel` thì kiosk dùng `washModel` của khoang |
| `workflows[].stages[]` | `sequenceNo, stageCode, stageName, controlType, deviceFunction, targetSeconds, minSeconds, warningBeforeSeconds, autoAdvance, autoComplete, confirmationBy, pauseAllowed, timeoutAction, overtimeLimitSeconds` |
| `packages[].workflowCode` | Quy trình của gói. `null` = quy trình mặc định |
| `payment.methods` | Có thể có `cash` |
| `payment.cash` | `{staff, acceptor}`: nhân viên xác nhận trên WashConnect, và máy nhận tiền giấy ở kiosk |
| `ownerInfo` | `off`, `optional`, `required`: hỏi thông tin chủ xe khi biển số chưa đăng ký. Máy chủ mặc định `required`; máy chủ đời cũ thiếu trường này thì kiosk coi là `off` |

Số giây của từng công đoạn trong `stages[]` là số đã tính xong theo ba cấp Hệ thống, Đối tác, Trạm. Kiosk không tự tính lại.
Máy chủ đời cũ không trả `workflows`: kiosk coi mọi gói là rửa tự động và chạy như trước.

### Cấu hình trạm (`device.configuration.kiosk.station`)

Máy chủ hiện đã trả nguyên `device.configuration` trong `GET /device/config` và cho sửa qua `PATCH /api/devices/{id}` (quyền `devices.manage`), nên kiosk dùng được ngay, máy chủ không phải đổi. Lưu ý `PATCH` thay cả trường `configuration`: phải đọc cấu hình cũ, thêm `kiosk.station` rồi gửi lại đủ.

```json
{ "kiosk": { "station": {
  "screenMode": "shared",
  "driver": "modbus-tcp", "plcHost": "192.168.1.21", "plcPort": 502, "plcUnitId": 1,
  "camera": "192.168.1.61",
  "cameraEntrance": "", "cameraPort": 8099, "bayButtons": false
} } }
```

| Trường | Ý nghĩa |
| --- | --- |
| `screenMode` | `single` (Mô hình 1) hoặc `shared` (Mô hình 2). Không bắt buộc; có thì phải khớp với file APK đang cài |
| `driver` | `modbus-tcp` hoặc `modbus-io`. Có `driver` thì phải có `plcHost` |
| `plcHost`, `plcPort`, `plcUnitId` | Tủ điều khiển của khoang này |
| `camera` | IP, hoặc IP/kênh, của camera biển số ở khoang này. Chuỗi rỗng là không có |
| `io...` | Như các ô Module I-O trong Cài đặt của kiosk |
| `bayButtons`, `cameraPort`, `driver`, `io...`, `cameraEntrance` | Dùng chung cho cả màn hình. Mô hình 2: khoang nào ghi thì phải ghi giống nhau. `cameraEntrance` chỉ có ở Mô hình 2 |
| `bayNo`, `cashAcceptor`, `cashPulseValue`, `ioCash...` | Chỉ Mô hình 1 |

Khóa thiết bị không nằm trong cấu hình này: mỗi khoang vẫn phải gõ khóa của mình tại máy một lần.

## Lượt rửa (`DeviceVisit`)

Phản hồi của `POST /device/visits` và `GET /device/visits/{id}` có thêm:

| Trường | Ý nghĩa |
| --- | --- |
| `washModel`, `workflow {code, name, version}` | Hình thức và quy trình đã chụp cho lượt |
| `serverTime` | Giờ máy chủ lúc trả lời |
| `currentStep` | Số thứ tự công đoạn đang chạy hoặc đang tạm dừng, hoặc `null` |
| `steps[]` | `sequenceNo, stageCode, stageName, controlType, deviceFunction, status, targetSeconds (đã gồm gia hạn), minSeconds, timeoutAction, overtimeLimitSeconds, elapsedSeconds, remainingSeconds, phase, startedAt, completedAt, completionSource, canComplete, canPause` |
| `payment.cashReceived` | Tổng tiền giấy đã ghi nhận cho lượt |

`steps[].status`: `pending, running, paused, completed, skipped, timed_out, failed`. `completionSource`: `timer, device, customer, staff, system`.

Kiosk lấy `steps[]` trả về khi tạo lượt làm **bản chụp quy trình** của lượt. Nếu phản hồi không có `steps[]` thì dùng quy trình trong cấu hình.

## Sự kiện (`POST /device/events`)

Mỗi sự kiện: `{eventId, type, occurredAt, visitId?, severity, errorCode?, message?, data?}`. `occurredAt` là thời điểm việc đó xảy ra tại kiosk, tính theo giờ máy chủ. Máy chủ dùng đúng mốc này để ghi, nên gửi bù sau khi mất mạng vẫn ra lịch sử đúng.

**Kiểu dữ liệu:** `visitId` (và `currentVisitId` của heartbeat) là **số nguyên**. Máy chủ kiểm thân yêu cầu bằng zod: chỉ một trường sai kiểu là **cả lô bị 400** (`INVALID_BODY`), kể cả loại sự kiện máy chủ chưa biết. Kiosk khi đó gửi lại từng sự kiện một và chỉ bỏ sự kiện vẫn bị 400 (EVT-02). `ContractTest` và `tools/check-contract.mjs` kiểm mọi yêu cầu theo đúng bộ kiểm của máy chủ (API-01).

| Loại | Khi nào | `data` |
| --- | --- | --- |
| `wash.started` | Rửa tự động: máy bắt đầu rửa. Tự rửa: khách bấm Bắt đầu | `washModel, workflowCode, sessionSeq?, programId?` |
| `stage.started` | Một công đoạn bắt đầu | `{sequenceNo, source}` |
| `stage.completed` | Một công đoạn kết thúc | `{sequenceNo, source}` |
| `stage.paused`, `stage.resumed` | Khách tạm dừng, tiếp tục | `{sequenceNo, source}` |
| `wash.completed` | Lượt xong: máy báo hoàn tất, hoặc công đoạn cuối của tự rửa xong | `washModel, endedBy?` |
| `wash.faulted`, `wash.abandoned` | Lỗi sau khi đã trả, hoặc khách không vào rửa | `reason` |
| `cash.inserted` | Máy nhận tiền giấy báo tiền vào | `{amount, noteId}` |
| `vehicle.exited` | Rửa tự động: kiosk thấy máy chuyển từ HOÀN TẤT về SẴN SÀNG (xe đã rời khoang), gửi sau `wash.completed` của cùng lượt. Máy chủ (commit 26cd09b) dời giờ xe ra của lượt tới mốc này nếu muộn hơn, ghi lịch sử `machine_exit`, không đổi trạng thái. Từ chối: `VISIT_REQUIRED`, `VISIT_NOT_FOUND`, `VISIT_NOT_FINISHED` | `{source: "machine", waitedSeconds}` |
| `wash.progress, visit.rated, machine.error, machine.estop, machine.recovered, plc.offline, plc.online, kiosk.started, kiosk.config_applied` | Như trước | |

`source` là `device` (đồng hồ của kiosk hoặc tín hiệu của máy) hoặc `customer` (khách bấm).

Quy ước đã thống nhất với phần máy chủ:

1. **Kiosk chạy, máy chủ ghi.** Kiosk tự chạy bộ đếm theo cùng công thức với máy chủ: `đã chạy = (lúc tạm dừng hoặc bây giờ) − lúc bắt đầu − tổng thời gian tạm dừng`, `còn lại = mục tiêu + gia hạn − đã chạy`.
2. Sự kiện đến trễ hoặc trùng thì máy chủ bỏ qua êm, không làm hỏng cả lô. Các mã từ chối có thể gặp: `STEP_NOT_FOUND, STEP_NOT_RUNNING, SOURCE_NOT_ALLOWED, PAUSE_NOT_ALLOWED, MIN_DURATION_NOT_REACHED`. Kiosk ghi nhật ký rồi bỏ sự kiện đó khỏi hàng đợi.
3. Máy chủ **không** tự báo lỗi hay tự kết thúc một lượt theo đồng hồ của nó. Nó chỉ tự hoàn thành công đoạn theo giờ có `autoComplete`, và công đoạn có `timeoutAction = advance` sau khi hết `overtimeLimitSeconds`. Lỗi do kiosk báo bằng `wash.faulted`.
4. `timeoutAction`: `advance` = quá giờ thêm `overtimeLimitSeconds` thì tự sang công đoạn sau; `end_session` = quá giới hạn thì đóng lượt; `fault` = quá giới hạn thì báo lỗi; `wait` = chờ tiếp.
5. Kiosk chỉ làm theo trạng thái công đoạn của máy chủ khi `completionSource = staff` (nhân viên xác nhận hoặc bỏ qua trên WashConnect), và khi `targetSeconds` của công đoạn đang chạy tăng lên (nhân viên gia hạn).
6. Rửa tự động: `stage.started(1)` khi máy nhận lệnh chạy; `stage.started(n)` mỗi khi máy báo sang công đoạn n (máy chủ tự đóng công đoạn trước); `wash.completed` khi máy báo xong, máy chủ đóng mọi công đoạn còn lại. Máy không báo số thứ tự công đoạn thì chỉ có `wash.started` và `wash.completed`.
7. Tiền giấy: `cash.inserted` được nhận khi lượt đang chờ trả tiền và cấu hình có `cash.acceptor`. Máy chủ tự chuyển đơn sang tiền mặt, đủ tiền thì `paid`, thừa thì ghi credit `overpayment`. Tiền vào sau khi lượt không còn chờ trả thì ghi credit `late_payment` hoặc `duplicate_payment`.
