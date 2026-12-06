# Cấu trúc dữ liệu của kiosk

File này thuyết minh bằng dữ liệu: kiosk nhận gì từ WashConnect, giữ gì trong một phiên, và đưa gì cho màn hình. Cấu trúc bảng trong cơ sở dữ liệu của máy chủ nằm ở `docs/specs/wash-workflow.md` của repo `Lalawo/Washconnect`.

```
WashConnect (cấu hình 3 cấp: Hệ thống -> Đối tác -> Trạm)
        |  GET /device/config  (đã tính xong số giây từng công đoạn)
        v
Kiosk: cấu hình đã lưu  --khách chọn gói-->  Phiên (bản chụp quy trình)  --mỗi 0,3 giây-->  Trạng thái cho màn hình
                                                   |
                                                   +--> lệnh cho máy rửa / van nước, xà phòng
                                                   +--> sự kiện gửi về WashConnect (stage.*, wash.*, cash.inserted)
```

## 1. Cấu hình kiosk nhận từ WashConnect

Ví dụ rút gọn của `GET /device/config` cho một khu vực có cả hai hình thức:

```json
{
  "configVersion": "c-2026-12-05-01",
  "serverTime": "2026-12-05T13:00:00Z",
  "washModel": "AUTOMATIC_WASH",
  "location": { "name": "Trạm Lalawo Quận 7", "hotline": "1900 0000" },
  "bay": { "name": "Khu rửa 1", "type": "AUTOMATIC_BAY" },
  "workflows": [
    {
      "code": "WF-SELF-001", "name": "Tự rửa tiêu chuẩn", "version": 1, "isDefault": false,
      "washModel": "SELF_WASH", "totalSeconds": 150,
      "stages": [
        { "sequenceNo": 1, "stageCode": "PRE_RINSE", "stageName": "Xịt nước", "controlType": "TIMER_DEVICE", "deviceFunction": "WATER",
          "targetSeconds": 30, "minSeconds": 10, "warningBeforeSeconds": 5, "autoComplete": true, "autoAdvance": true,
          "confirmationBy": "any", "pauseAllowed": true, "timeoutAction": "advance", "overtimeLimitSeconds": null },
        { "sequenceNo": 2, "stageCode": "FOAM", "stageName": "Xịt xà phòng", "controlType": "TIMER_DEVICE", "deviceFunction": "FOAM", "targetSeconds": 20 },
        { "sequenceNo": 3, "stageCode": "BRUSH_WASH", "stageName": "Tự lấy cọ chà rửa", "controlType": "MANUAL", "deviceFunction": null,
          "targetSeconds": 60, "autoComplete": false, "confirmationBy": "customer", "timeoutAction": "advance", "overtimeLimitSeconds": 300 },
        { "sequenceNo": 4, "stageCode": "FINAL_RINSE", "stageName": "Xịt nước lần cuối", "controlType": "TIMER_DEVICE", "deviceFunction": "WATER", "targetSeconds": 30 },
        { "sequenceNo": 5, "stageCode": "COMPLETION_CHECK", "stageName": "Xác nhận hoàn thành", "controlType": "MANUAL", "deviceFunction": null,
          "targetSeconds": 10, "autoComplete": false, "timeoutAction": "advance", "overtimeLimitSeconds": 120 }
      ]
    },
    {
      "code": "WF-AUTO-001", "name": "Rửa tự động tiêu chuẩn", "version": 1, "isDefault": true,
      "washModel": "AUTOMATIC_WASH", "totalSeconds": 135,
      "stages": [
        { "sequenceNo": 1, "stageCode": "VEHICLE_POSITIONING", "stageName": "Đưa xe vào vị trí", "controlType": "DEVICE", "deviceFunction": null, "targetSeconds": 30 },
        { "sequenceNo": 2, "stageCode": "PRE_RINSE", "stageName": "Xịt nước", "controlType": "TIMER_DEVICE", "deviceFunction": "WATER", "targetSeconds": 20 },
        { "sequenceNo": 3, "stageCode": "FOAM", "stageName": "Xịt xà phòng", "controlType": "TIMER_DEVICE", "deviceFunction": "FOAM", "targetSeconds": 15 },
        { "sequenceNo": 4, "stageCode": "ROTATING_BRUSH", "stageName": "Chổi quay", "controlType": "DEVICE", "deviceFunction": "BRUSH", "targetSeconds": 40 },
        { "sequenceNo": 5, "stageCode": "FINAL_RINSE", "stageName": "Xịt nước lần cuối", "controlType": "TIMER_DEVICE", "deviceFunction": "WATER", "targetSeconds": 20 },
        { "sequenceNo": 6, "stageCode": "MACHINE_COMPLETED", "stageName": "Máy báo hoàn tất", "controlType": "DEVICE", "deviceFunction": null, "targetSeconds": 10 }
      ]
    }
  ],
  "packages": [
    { "id": "SELF_BASIC", "name": "Tự rửa cơ bản", "price": 30000, "workflowCode": "WF-SELF-001", "options": [] },
    { "id": "BASIC", "name": "Rửa tự động cơ bản", "price": 50000, "programId": 1, "workflowCode": "WF-AUTO-001",
      "options": [ { "code": "UNDERBODY", "name": "Rửa gầm", "price": 20000, "bit": 0 } ] }
  ],
  "ownerInfo": "optional",
  "payment": {
    "methods": ["vietqr", "momo", "zalopay", "vnpay", "cash"],
    "cash": { "staff": true, "acceptor": true },
    "qrExpiresSeconds": 240
  }
}
```

Cách kiosk đọc:

| Câu hỏi | Kiosk lấy từ đâu |
| --- | --- |
| Gói thuộc hình thức nào | Quy trình của gói (`packages[].workflowCode`, không có thì quy trình `isDefault`), rồi `workflows[].washModel`, không có thì `washModel` của khoang |
| Có hỏi "Tự rửa hay Rửa tự động" không | Có, khi các gói bán được thuộc hai hình thức |
| Tên và số giây từng công đoạn | `workflows[].stages[]`. Không có nguồn nào khác |
| Có bán gói này không | Không, nếu một công đoạn tự rửa cần chức năng mà kiosk chưa khai báo thiết bị |
| Có nhận tiền mặt không | `payment.methods` có `cash`, và (`cash.staff`, hoặc `cash.acceptor` cùng với máy nhận tiền đã khai báo trên kiosk) |

Mã chức năng thiết bị (`deviceFunction`) mà kiosk hiểu: `WATER` nước áp lực, `FOAM` xà phòng, `BRUSH` chổi, `WAX` phủ bóng, `DRY` sấy, `UNDERBODY` rửa gầm, `VACUUM` hút bụi, `AIR` khí nén. Cách nối từng chức năng với máy nằm ở [BANG-THANH-GHI-PLC.md](../docs/BANG-THANH-GHI-PLC.md).

## 2. Phiên rửa trên kiosk

Một phiên là một bản ghi JSON, lưu SQLite trước mỗi lần đổi trạng thái:

```json
{
  "id": "0b6c...-uuid", "state": "WASHING",
  "data": {
    "packageId": "SELF_BASIC", "packageName": "Tự rửa cơ bản", "amount": 30000,
    "washModel": "SELF_WASH", "workflowCode": "WF-SELF-001", "workflowVersion": 1,
    "method": "cash", "visitId": "1203", "visitCode": "WC1203",
    "cashInserted": 30000, "paidAmount": 30000, "paidMethod": "cash",
    "plateNumber": "51K12345", "plateSource": "anpr", "anprEventId": "8f0c...-uuid",
    "ownerName": "NGUYEN VAN AN", "customerPhone": "0901234567",
    "stages": [
      { "sequenceNo": 1, "stageCode": "PRE_RINSE", "stageName": "Xịt nước", "controlType": "TIMER_DEVICE", "deviceFunction": "WATER",
        "targetSeconds": 30, "minSeconds": 10, "warningBeforeSeconds": 5, "autoComplete": true, "autoAdvance": true,
        "pauseAllowed": true, "timeoutAction": "advance", "overtimeLimitSeconds": null,
        "status": "completed", "startedAt": 1796479200000, "pausedMs": 0, "extendedSeconds": 0,
        "completedAt": 1796479230000, "completionSource": "device" },
      { "sequenceNo": 2, "stageCode": "FOAM", "stageName": "Xịt xà phòng", "status": "running", "startedAt": 1796479230000, "pausedMs": 0 },
      { "sequenceNo": 3, "stageCode": "BRUSH_WASH", "status": "pending" }
    ]
  }
}
```

Phần trên của mỗi công đoạn là **bản chụp cấu hình** (không đổi trong suốt lượt). Phần dưới là **trạng thái chạy**:

| Trường | Ý nghĩa |
| --- | --- |
| `status` | `pending, running, paused, completed, skipped, timed_out, failed` |
| `startedAt`, `completedAt` | Mốc thời gian (mili giây, giờ máy chủ) |
| `pausedAt`, `pausedMs` | Đang tạm dừng từ lúc nào, và tổng thời gian đã tạm dừng |
| `extendedSeconds` | Số giây nhân viên gia hạn thêm |
| `completionSource` | `device, customer, staff, timer, system` |

Công thức: `đã chạy = (pausedAt hoặc bây giờ) − startedAt − pausedMs`; `còn lại = targetSeconds + extendedSeconds − đã chạy`.
Pha hiển thị: `running`; `warning` khi còn lại không quá `warningBeforeSeconds`; `overtime` khi hết giờ.

## 3. Trạng thái kiosk đưa cho màn hình

Giao diện chỉ đọc một bản JSON (mỗi 0,5 giây) và gửi lại ý định của khách. Các phần mới:

```json
{
  "models": ["SELF_WASH", "AUTOMATIC_WASH"],
  "cash": { "staff": true, "acceptor": true },
  "methods": ["vietqr", "momo", "zalopay", "vnpay", "cash"],
  "packages": [
    { "id": "SELF_BASIC", "name": "Tự rửa cơ bản", "price": 30000, "washModel": "SELF_WASH", "workflowCode": "WF-SELF-001",
      "totalSeconds": 150, "stages": [ { "name": "Xịt nước", "seconds": 30 }, { "name": "Xịt xà phòng", "seconds": 20 } ] }
  ],
  "session": {
    "state": "WASHING", "washModel": "SELF_WASH", "packageName": "Tự rửa cơ bản", "amount": 30000,
    "stages": [ { "seq": 1, "name": "Xịt nước", "seconds": 30, "status": "completed" }, { "seq": 2, "name": "Xịt xà phòng", "seconds": 20, "status": "running" } ],
    "stage": { "seq": 2, "name": "Xịt xà phòng", "controlType": "TIMER_DEVICE", "function": "FOAM", "status": "running",
               "targetS": 20, "remainingS": 12, "phase": "running", "canComplete": true, "completeInS": 0, "canPause": true },
    "remainingS": 112,
    "cash": { "inserted": 30000, "staff": true, "acceptor": true }
  }
}
```

Khi camera vừa đọc biển số (chưa dùng cho lượt nào), trạng thái có thêm:

```json
{
  "ownerInfo": "optional",
  "detected": { "id": "8f0c...-uuid", "plateNumber": "30A99999", "displayPlate": "30A-999.99",
                "needsConfirmation": false, "registered": false, "customerName": null, "vehicleType": null }
}
```

`anpr` (luôn có) = máy chủ có trả biển số camera đọc; `false` khi máy chủ báo chưa hỗ trợ, lúc đó giao diện mời gõ biển số luôn thay vì
chờ camera (ANPR-08).

`registered` = biển đã đăng ký trên WashConnect (khi đó `customerName` là tên đã che, ví dụ "NGUYEN V. A.", và `vehicleType` là loại
xe đã đăng ký). Giao diện dùng `id` để mỗi lần đọc chỉ tự chuyển màn hình một lần.

Loại xe: `vehicleTypes` liệt kê loại xe có gói bán được, theo thứ tự `motorcycle`, `car`, `commercial` (rỗng nếu máy chủ đời cũ không
ghi loại xe). Mỗi mục của `packages` có `vehicleType`; cùng `id` lặp lại cho mỗi loại xe với giá riêng. Có từ hai loại trở lên thì
giao diện hỏi loại xe, lọc gói theo loại đó, và gửi loại xe khi chọn gói.

Rửa tự động xong: phiên `COMPLETED` có `exitPending: true` khi máy còn giữ HOÀN TẤT (xe chưa ra), `exited: true` khi xe đã ra lúc màn
hình cảm ơn còn hiện. Hết phiên mà xe chưa ra thì `blockReason` là `exit_pending`.

Ý định giao diện gửi cho Agent: chọn gói (`select`, luôn đủ 7 tham số: gói, tùy chọn, cách trả, biển số, số điện thoại, họ tên chủ xe, loại xe), đổi cách trả (`changeMethod`), hủy (`cancel`), bắt đầu tự rửa (`selfStart`), xong công đoạn (`stageDone`), tạm dừng (`stagePause`), tiếp tục (`stageResume`), yêu cầu dừng máy (`softStop`), đánh giá (`rate`).
Giao diện không tự đếm giờ và không tự quyết định gì về tiền hay thiết bị.
