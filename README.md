# localwashconnect

Phần mềm kiosk Android đặt tại khu rửa xe, kết nối với WashConnect.
Khách chọn **Tự rửa** hoặc **Rửa tự động**, chọn gói trên màn hình cảm ứng, trả tiền bằng mã QR (VietQR, MoMo, ZaloPay, VNPay)
hoặc tiền mặt (đưa nhân viên, hoặc đút vào máy nhận tiền giấy). Rửa tự động thì máy tự rửa theo từng công đoạn;
tự rửa thì kiosk bật nước, xà phòng theo từng công đoạn có đồng hồ đếm ngược.

Có camera đọc biển số ở lối vào thì khách không phải nhập biển số: camera đọc được là kiosk tự chuyển bước. Khách có app
được chào bằng tên đã che và bấm một nút là rửa như lần trước. Khách chưa có app xác nhận biển số rồi rửa bình thường, không
bắt điền họ tên, khi trạm để `kiosk.ownerInfo` là `optional`. Máy chủ mặc định `required` thì kiosk vẫn phải hỏi.

Gói, giá, quy trình rửa, tên và số giây của từng công đoạn đều cấu hình trên WashConnect. Kiosk tự tải về, không viết cứng.

Một phần mềm, hai mô hình, chọn lúc cài đặt: **Mô hình 1** mỗi khoang một màn hình; **Mô hình 2** một màn hình dùng chung cho 2 đến 8 khoang.

- **Đặc tả (nguồn sự thật, làm theo spec-driven development):** xem [specs/](specs/README.md)
- **Chạy thử trên web (không cần thiết bị, không cần máy rửa):** xem [docs/CHAY-THU-TREN-WEB.md](docs/CHAY-THU-TREN-WEB.md)
- **Cài lên thiết bị:** xem [docs/HUONG-DAN-CAI-DAT.md](docs/HUONG-DAN-CAI-DAT.md)
- **Nối với máy rửa (cho kỹ thuật viên PLC):** xem [docs/BANG-THANH-GHI-PLC.md](docs/BANG-THANH-GHI-PLC.md)
- **File cài đặt (APK):** trang [Releases](../../releases/latest), GitHub tự đóng gói mỗi lần cập nhật mã. Mỗi mô hình một file, từ cùng mã nguồn; mỗi lần đóng gói đều chạy thử cả hai trên máy Android giả lập.

## Nguyên tắc

1. **Tiền chỉ do máy chủ xác nhận.** Kiosk hiện mã QR rồi hỏi WashConnect vài giây một lần. Chỉ khi máy chủ báo "đã trả"
   (nhờ ngân hàng/ví báo về máy chủ, nhân viên bấm Đã thu, hoặc máy chủ cộng đủ tiền giấy kiosk báo về) kiosk mới cho rửa.
   Kiosk không có cách nào tự coi là đã trả.
2. **Kiosk không làm phần an toàn.** Với máy rửa tự động, kiosk gửi kế hoạch công đoạn rồi lệnh "chạy" và đọc trạng thái.
   Với khoang tự rửa, kiosk bật đúng một chức năng mỗi lúc, luôn kèm số giây tối đa để bộ điều khiển tự tắt nếu kiosk treo.
   An toàn (dừng khẩn cấp, khóa liên động) nằm ở PLC và mạch điện của máy.
3. **Kiosk chạy, máy chủ ghi.** Kiosk tự đếm giờ từng công đoạn và tự bật, tắt thiết bị kể cả khi mất mạng, rồi báo từng mốc
   về WashConnect (gửi bù khi có mạng lại). Kiosk chỉ làm theo máy chủ khi nhân viên xác nhận hoặc gia hạn một công đoạn.
4. **Không mất tiền của khách.** Mọi bước được ghi vào bộ nhớ thiết bị trước khi làm. Mất điện giữa chừng thì khi bật lại
   kiosk hỏi máy rửa đang ở đâu rồi xử lý tiếp. Máy lỗi sau khi khách trả tiền, hoặc tiền giấy đã vào mà lượt không thành,
   thì báo máy chủ để ghi credit cho khách.
5. **Máy xong là xong.** Rửa tự động: máy báo hoàn tất là lượt đóng, không có bước nhân viên xác nhận.

## Cấu trúc

```
android/app/src/main/java/vn/localwashconnect/kiosk/
  core/   Lõi, không phụ thuộc Android (chạy kiểm thử trên máy tính được)
    Agent.java            Máy trạng thái lượt rửa, đồng bộ máy chủ, lệnh từ xa, tiền mặt
    BayGroup.java         Mô hình 2: các khoang của một màn hình, mỗi khoang một Agent
    StageEngine.java      Đồng hồ từng công đoạn (cùng công thức với máy chủ)
    Functions.java        Mã chức năng tự rửa: nước, xà phòng, chổi...
    Backend.java          Giao diện API thiết bị của WashConnect
    HttpBackend.java      Gọi API thật qua HTTPS (Bearer wcd_...)
    DemoBackend.java      Máy chủ giả cho CHẾ ĐỘ THỬ
    MachineDriver.java    Giao diện chung cho mọi loại máy rửa (thay được)
    RegisterDriver.java   Máy có PLC theo bảng thanh ghi Washconnect
    ModbusIoDriver.java   Máy chỉ có nút bấm: điều khiển qua module relay Modbus
    PlcSimulator.java     Máy rửa giả lập (rửa tự động, khoang tự rửa, máy nhận tiền giấy)
    ModbusTcpClient.java  Modbus TCP
  app/    Phần Android: màn hình, chế độ kiosk, tự mở khi bật máy, SQLite
android/app/src/main/assets/ui/   Giao diện cảm ứng (HTML/CSS/JS), dùng chung cho ứng dụng và bản thử trên web
  station.js                      Mô hình 2: gộp trạng thái các khoang thành sơ đồ trạm
  admin.js                        Bảng quản trị: tổng quan, khoang rửa, lượt rửa, liên kết, cài đặt, nhật ký
  art.js                          Hình xe, khoang rửa và biểu tượng (SVG vẽ sẵn, không tải từ ngoài)
web-preview/server.js             Máy chủ web của bản thử (npm start, cổng 3000)
web-preview/web/                  Bản web của hai mô hình: giao diện trong APK gắn camera đọc biển số của trình duyệt (npm run export-web)
web-preview/sim.js                Bộ giả lập máy chủ và máy rửa cho bản thử trên web, không nằm trong APK
tools/plc-simulator.js            Máy rửa giả nói Modbus TCP, chạy trên máy tính để thử qua mạng LAN
```

`wash-kiosk/` là ứng dụng Kiosk Frontend riêng (Next.js, TypeScript) cho quy trình ANPR 5 bước: Nhận diện xe, Chọn dịch vụ, Thanh toán, Rửa xe, Hoàn thành. Có chế độ Demo với thiết bị giả lập và adapter để nối ANPR, thanh toán, máy rửa. Xem [wash-kiosk/README.md](wash-kiosk/README.md).

## Thêm một loại máy rửa mới

Viết một lớp mới theo `MachineDriver`, rồi thêm một nhánh trong `KioskApp.startAgent()`.
Phần còn lại của kiosk không đổi.

## Kiểm thử

```
cd android && gradle testMohinh1ReleaseUnitTest     # lõi kiosk (Java)
npm test                                     # bản thử trên web và máy rửa giả (Node)
node tools/check-spec-coverage.js            # mọi yêu cầu "tự động" đều có kiểm thử
```

Kiểm mọi yêu cầu kiosk gửi lên bằng chính bộ kiểm của máy chủ WashConnect (cần repo Washconnect đã `pnpm install`):

```
# 1. Chạy ContractTest với -Dcontract.out=/tmp/kiosk-requests.jsonl (ghi lại mọi yêu cầu trong các luồng chính)
# 2. Kiểm bằng zod của máy chủ:
node --experimental-strip-types tools/check-contract.mjs <Washconnect>/lib/api-zod/src/generated/api.ts /tmp/kiosk-requests.jsonl
```

Các kịch bản được kiểm: trả tiền rồi rửa xong; đổi ví rồi hủy; QR hết hạn; máy lỗi giữa chừng; khách không vào vị trí;
mất điện giữa lúc rửa rồi khôi phục; Modbus TCP qua mạng thật; tự rửa từng công đoạn (tạm dừng, thời gian tối thiểu, quá giờ,
mất mạng, mất điện, nhân viên xác nhận hoặc gia hạn); tiền mặt qua nhân viên và qua máy nhận tiền giấy (đút thừa, hủy giữa chừng,
tiền vào khi khe khóa); đổi cấu hình quy trình giữa lúc đang rửa; camera đọc biển số (khách quen, xe chưa đăng ký điền thông tin
chủ xe, đọc chưa chắc chắn rồi khách sửa, máy chủ bắt buộc thông tin chủ xe); rửa tự động xong mà xe chưa ra khỏi khu rửa
(chưa bán lượt mới, gửi giờ xe ra); máy chủ từ chối một sự kiện lạ mà hàng đợi vẫn chạy; trạm rửa nhiều loại xe (hỏi loại xe,
chỉ hiện gói và giá của loại xe đó, xe đã đăng ký thì không hỏi). Riêng các màn hình còn được bấm thử tự động:
`web-preview/test/ui-flow.test.js` chạy đúng file giao diện của ứng dụng trên bộ giả lập.

## API WashConnect

Kiosk dùng nhóm `/api/device/*` (PR "kiosk device api" và PR "wash workflow config" ở repo Washconnect): config (kèm quy trình rửa),
heartbeat, visits (kèm thông tin chủ xe), payment-intents, payment, cancel, events (kèm `stage.*`, `cash.inserted` và `vehicle.exited`), commands, anpr/latest. Chi tiết ở
[specs/03-hop-dong-api.md](specs/03-hop-dong-api.md) và [specs/04-cau-truc-du-lieu.md](specs/04-cau-truc-du-lieu.md).
