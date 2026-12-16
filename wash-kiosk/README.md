# wash-kiosk: Kiosk Self-Service Car Wash tích hợp ANPR

Ứng dụng Kiosk Frontend độc lập (Next.js + TypeScript + Zustand + Tailwind CSS + Framer Motion) cho quy trình 5 bước:

| Bước | Màn hình | Ai làm | Chuyển bước khi |
| --- | --- | --- | --- |
| 01 ANPR | Nhận diện xe: camera, biển số, loại xe 2W/4W, độ tin cậy | Tự động | Khách xác nhận đúng xe (hoặc tự xác nhận nếu cấu hình cho phép) |
| 02 SERVICE | Chọn dịch vụ theo loại xe, giá, thời gian, mô tả | Khách | Đã chọn gói hợp lệ và platform tạo giao dịch |
| 03 PAYMENT | QR ngân hàng hoặc Tiền mặt, trạng thái chờ thanh toán | Chờ thanh toán | **Payment Engine báo PAID** (cổng thanh toán, bộ nhận tiền, nhân viên) |
| 04 WASHING | Tiến trình %, các công đoạn, thời gian còn lại, trạng thái máy | Máy rửa | **MCU báo COMPLETED** |
| 05 COMPLETED | Hoàn tất, biển số, dịch vụ, giao dịch thành công, hóa đơn | Hệ thống | Hết thời gian chờ thì về màn hình chờ xe tiếp theo |

Một trang duy nhất (`/kiosk`), màn hình đổi theo **trạng thái giao dịch**, không theo URL. Thư mục này tách hẳn khỏi kiosk Android
hiện có (`android/`, `web-preview/`) và không đổi gì ở đó.

## Chạy thử

```bash
cd wash-kiosk
npm install
npm run dev            # http://localhost:3100/kiosk  (Demo Mode, thiết bị giả lập)
npm test               # máy trạng thái + hành trình khách 2W/4W, tiền mặt, QR, lỗi máy, hết giờ thanh toán
npm run build && npm start
```

Ở Demo Mode có dải nút **DEMO · GIẢ LẬP** màu cam trên đầu màn hình (xe 4W/2W đến, camera đọc kém, không đọc được, ngân hàng báo tiền
về, đút tiền mặt, nhân viên xác nhận, máy báo lỗi) và dải chữ **CHẾ ĐỘ DEMO · KHÔNG THU TIỀN THẬT** ở chân màn hình. Mã QR ở Demo
Mode là chuỗi mẫu, quét không chuyển tiền. Thêm `?demoSpeed=40` vào địa chỉ để chu trình rửa chạy nhanh hơn.

Cấu hình qua biến môi trường (xem `.env.example`): `NEXT_PUBLIC_KIOSK_MODE=demo|live`, Kiosk ID, Wash Site ID, tên trạm, hotline,
địa chỉ Kiosk Backend / API Gateway, WebSocket trạng thái máy rửa.

## Deploy (Railpack, Vibe Host, Railway...)

- Thư mục gốc của dịch vụ: `wash-kiosk` (có sẵn `railpack.json`).
- Build: `npm ci && npm run build`. Start: `npm start` (nghe cổng `PORT` máy chủ cấp, mặc định 3100).
- Biến `NEXT_PUBLIC_*` được gắn vào lúc build: đổi chúng thì phải build lại.
- Trang kiosk: `/kiosk` (trang gốc tự chuyển tới đó).

## Ảnh màn hình (1920 × 1080)

| | Ô tô (4W) | Xe máy (2W) |
| --- | --- | --- |
| 01 Nhận diện | ![](docs/screens/4W-1-nhan-dien.png) | ![](docs/screens/2W-1-nhan-dien.png) |
| 02 Chọn dịch vụ | ![](docs/screens/4W-2-chon-dich-vu.png) | ![](docs/screens/2W-2-chon-dich-vu.png) |
| 03 Thanh toán | ![](docs/screens/4W-3-thanh-toan.png) (QR) | ![](docs/screens/2W-3-thanh-toan.png) (tiền mặt) |
| 04 Đang rửa | ![](docs/screens/4W-4-dang-rua.png) | ![](docs/screens/2W-4-dang-rua.png) |
| 05 Hoàn thành | ![](docs/screens/4W-5-hoan-thanh.png) | ![](docs/screens/2W-5-hoan-thanh.png) |

Thêm: [màn hình chờ xe](docs/screens/00-man-hinh-cho-xe.png), [không nhận diện được](docs/screens/x-khong-nhan-dien-duoc.png),
[nhập biển số](docs/screens/x-nhap-bien-so.png), [độ tin cậy thấp](docs/screens/x-do-tin-cay-thap.png),
[tiếng Anh](docs/screens/en-1-anpr.png), [máy lỗi, chờ hoàn tiền](docs/screens/x-may-loi-hoan-tien.png).
Chụp lại bằng `node docs/screens/chup-man-hinh.js <thư-mục-ra>` khi app đang chạy ở cổng 3100.

Giao diện tự đổi màu nhấn theo loại xe: **xanh dương cho 4W**, **xanh ngọc cho 2W** (thanh bước, nút chính, thẻ gói, vòng tiến trình).

## Cấu trúc mã

```
wash-kiosk/
├── public/assets/            logo, ảnh minh họa camera (Demo), vehicles/, animations/
├── src/
│   ├── app/                  layout.tsx, page.tsx (→ /kiosk), kiosk/page.tsx
│   ├── components/           CHỈ hiển thị UI, không gọi thiết bị
│   │   ├── layout/           KioskLayout (khung 1920×1080 co giãn), KioskHeader (VI|EN), StepProgress (5 bước), KioskFooter
│   │   ├── anpr/             AnprScreen, CameraPreview, PlateRecognition, VehicleInfo, ManualPlateEntry
│   │   ├── service/          ServiceSelector, ServiceCard, OrderSummary
│   │   ├── payment/          PaymentScreen, PaymentSelector, QRPayment, CashPayment, PaymentStatus
│   │   ├── washing/          WashingScreen, WashProgress, WashStages, MachineStatus
│   │   ├── completed/        CompletionScreen
│   │   ├── common/           ErrorScreen, StaffCallModal, Icons
│   │   ├── demo/             DemoPanel (chỉ Demo Mode)
│   │   └── KioskApp.tsx      chọn màn hình theo currentStep
│   ├── hooks/                điều phối theo vòng đời màn hình
│   │   ├── KioskProvider.tsx  tạo services + flow một lần
│   │   ├── useKiosk.ts        gắn các hook, timeout bỏ dở, tự về màn hình chờ
│   │   ├── useANPR.ts         nghe camera, tự xác nhận theo cấu hình
│   │   ├── usePayment.ts      đếm ngược mã, báo hết hạn
│   │   └── useWashController.ts  gửi lệnh rửa đúng một lần khi đã PAID
│   ├── lib/
│   │   ├── state-machine.ts  bảng chuyển trạng thái giao dịch
│   │   ├── kiosk-flow.ts     nghiệp vụ: nối store với adapter (không phụ thuộc React, có kiểm thử)
│   │   └── format.ts         tiền, thời gian, biển số Việt Nam
│   ├── services/             giao tiếp API, ANPR, Payment, MCU qua adapter
│   │   ├── adapters/types.ts hợp đồng adapter (AnprAdapter, PaymentAdapter, WashControllerAdapter, ...)
│   │   ├── anpr.service.ts, vehicle.service.ts, service-package.service.ts,
│   │   │   payment.service.ts, wash-controller.service.ts, transaction.service.ts   (bản live, gọi REST/WebSocket)
│   │   ├── http/api-client.ts
│   │   ├── demo/             thiết bị giả lập + dữ liệu mẫu (gói, giá minh họa, công đoạn)
│   │   └── index.ts          chọn demo hay live theo NEXT_PUBLIC_KIOSK_MODE
│   ├── store/kiosk.store.ts  Zustand: trạng thái toàn phiên, mọi chuyển bước đi qua bảng chuyển trạng thái
│   ├── types/                vehicle, service, payment, wash, transaction
│   ├── i18n/                 vi.ts, en.ts (TypeScript bắt buộc đủ khóa)
│   ├── config/               kiosk.config.ts (Kiosk ID, trạm, ngưỡng ANPR, timeout), theme.config.ts
│   └── styles/               kiosk.css (design system), animations.css, responsive.css
└── package.json
```

Nguyên tắc: component chỉ hiển thị; hook điều phối; `kiosk-flow` giữ nghiệp vụ; service nói với API/thiết bị; store giữ trạng thái.
Không có mã điều khiển camera, thanh toán hay MCU trong component.

## Máy trạng thái giao dịch

```
IDLE → VEHICLE_DETECTED → VEHICLE_CONFIRMED → SERVICE_SELECTED → PAYMENT_PENDING → PAYMENT_CONFIRMED → WASHING → COMPLETED → IDLE
 │            ▲                                      │                 │                    │              │
 └→ ANPR_FAILED (nhập tay)          PAYMENT_FAILED / PAYMENT_TIMEOUT ←─┘     MACHINE_ERROR / WASH_INTERRUPTED → REFUND_PENDING
```

- Không có đường nào tới `WASHING` mà không qua `PAYMENT_CONFIRMED`, và `PAYMENT_CONFIRMED` chỉ đến từ cập nhật `PAID` của
  Payment Adapter (kiểm thử: "không có đường tắt bỏ qua thanh toán").
- Không có nút "Đã thanh toán" cho khách. QR: ngân hàng báo về Payment Gateway. Tiền mặt: bộ nhận tiền đếm đủ, hoặc nhân viên xác nhận.
- Lệnh chạy máy gửi đúng một lần cho mỗi giao dịch (kèm Idempotency-Key), kể cả khi hook chạy lại.
- Có tiền mặt trong máy thì không đổi phương thức, không quay lại.
- `COMPLETED` chỉ khi MCU báo `machineState = COMPLETED`; thanh tiến trình và công đoạn hiển thị nguyên số liệu MCU gửi.
- Máy lỗi sau khi đã thu tiền: `MACHINE_ERROR`/`WASH_INTERRUPTED` → báo platform → `REFUND_PENDING`, màn hình ghi rõ số tiền, mã
  giao dịch, mã lỗi.
- Đang rửa thì không reset kiosk. Bỏ dở ở bước 1–2 quá 90 giây thì về màn hình chờ. Hoàn tất tự về sau 20 giây.
- Không tự chuyển sang chọn dịch vụ ngay khi camera đọc được: mặc định khách bấm xác nhận
  (`kioskConfig.anpr.autoConfirmThreshold`, đặt ≤ 1 để cho phép tự xác nhận khi độ tin cậy đủ cao).

## API (bản live)

Kiosk gọi **Kiosk Backend / API Gateway**. Backend (và Kiosk Local Service tại trạm) mới nói với camera, bộ nhận tiền và MCU; trình
duyệt không giữ thông tin xác thực thiết bị.

| API | Adapter | Dùng ở |
| --- | --- | --- |
| `POST /api/anpr/recognize` | `anpr.service.ts` | Hỏi kết quả nhận diện mới nhất của camera làn (1,5 giây/lần) |
| `GET /api/vehicles/{plate}` | `vehicle.service.ts` | Khách quen, loại xe đã đăng ký |
| `GET /api/wash-services?siteId&kioskId&vehicleType` | `service-package.service.ts` | Gói và giá theo trạm, theo loại xe |
| `POST /api/transactions` | `transaction.service.ts` | Tạo giao dịch (kèm giá khách thấy, Idempotency-Key) |
| `POST /api/payments` | `payment.service.ts` | Tạo QR riêng cho giao dịch hoặc phiên tiền mặt |
| `GET /api/payments/{id}/status` | `payment.service.ts` | Trạng thái thanh toán (2 giây/lần) |
| `POST /api/payments/{id}/cancel` | `payment.service.ts` | Đổi phương thức, khách quay lại, hết giờ |
| `POST /api/wash/start` | `wash-controller.service.ts` | Lệnh chạy chương trình (backend chỉ nhận khi đã PAID) |
| `GET /api/wash/{id}/status` hoặc WebSocket | `wash-controller.service.ts` | Trạng thái MCU theo thời gian thực |
| `POST /api/wash/{id}/stop` | `wash-controller.service.ts` | Khách yêu cầu dừng (MCU quyết định dừng an toàn) |
| `POST /api/transactions/{id}/complete` | `transaction.service.ts` | Lưu giao dịch, lịch sử rửa theo biển số, đồng bộ ParkOS / Wash Platform |
| `POST /api/transactions/{id}/status` | `transaction.service.ts` | Ngoại lệ: PAYMENT_TIMEOUT, MACHINE_ERROR, REFUND_PENDING... |

Máy chủ Washconnect hiện có dùng nhóm `/api/device/*` (xem `specs/03-hop-dong-api.md`). Có hai cách nối: dựng Kiosk Backend làm
cổng chuyển các đường trên sang `/api/device/*`, hoặc viết bộ adapter mới trong `src/services/` gọi thẳng `/api/device/*`. Giao diện
không phải đổi trong cả hai cách.

## Design system

| Thành phần | Giá trị |
| --- | --- |
| Màn hình | Ngang 16:9, khung thiết kế 1920 × 1080, co giãn đều theo màn hình thật |
| Màu chính | Navy `#0B1F3A`; nền `#F4F7FB`; nhấn 4W `#2563EB`, 2W `#0D9488` |
| Trạng thái | Thành công `#16A34A`, cảnh báo `#F59E0B`, lỗi `#DC2626` |
| Chữ | Inter / Roboto, tiêu đề 36–72 px, nội dung 18–26 px |
| Nút | Cao tối thiểu 64 px (nút chính 96 px), bo góc 16 px; thẻ bo 20 px |
| Ngôn ngữ | Tiếng Việt, tiếng Anh (nút VI | EN trên header) |

## Đã làm và còn lại

| Giai đoạn | Trạng thái |
| --- | --- |
| Phase 1: UX/UI 5 màn hình 2W và 4W | Xong (Demo Mode) |
| Phase 2: State Management + Transaction | Xong, có kiểm thử |
| Phase 3: API + ANPR + Payment | Có adapter REST theo bảng trên; cần backend thật để thử |
| Phase 4: MCU + Wash Controller | Có adapter REST/WebSocket; cần Kiosk Local Service nối PLC/MCU |

Chưa làm: màn hình quản trị khóa bằng tài khoản riêng, chế độ kiosk toàn màn hình của hệ điều hành (Chrome `--kiosk`), giám sát
sức khỏe thiết bị gửi về platform, bố cục màn hình dọc.
