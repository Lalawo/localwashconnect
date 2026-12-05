# localwashconnect

Phần mềm kiosk Android đặt tại máy rửa xe tự động, kết nối với WashConnect.
Khách tự chọn gói rửa trên màn hình cảm ứng, quét mã trả tiền (VietQR, MoMo, ZaloPay, VNPay), máy tự rửa.

- **Đặc tả (nguồn sự thật, làm theo spec-driven development):** xem [specs/](specs/README.md)
- **Chạy thử trên web (không cần thiết bị, không cần máy rửa):** xem [docs/CHAY-THU-TREN-WEB.md](docs/CHAY-THU-TREN-WEB.md)
- **Cài lên thiết bị:** xem [docs/HUONG-DAN-CAI-DAT.md](docs/HUONG-DAN-CAI-DAT.md)
- **Nối với máy rửa (cho kỹ thuật viên PLC):** xem [docs/BANG-THANH-GHI-PLC.md](docs/BANG-THANH-GHI-PLC.md)
- **File cài đặt (APK):** trang [Releases](../../releases/latest), GitHub tự đóng gói mỗi lần cập nhật mã.

## Nguyên tắc

1. **Tiền chỉ do máy chủ xác nhận.** Kiosk hiện mã QR rồi hỏi WashConnect vài giây một lần. Chỉ khi máy chủ báo "đã trả"
   (nhờ ngân hàng/ví báo về máy chủ) kiosk mới ra lệnh cho máy. Kiosk không có cách nào tự coi là đã trả.
2. **Kiosk không điều khiển bơm, van, động cơ.** Nó chỉ gửi lệnh cấp cao "chạy chương trình N" và đọc trạng thái.
   An toàn (dừng khẩn cấp, khóa liên động) nằm ở PLC và mạch điện của máy.
3. **Không mất tiền của khách.** Mọi bước được ghi vào bộ nhớ thiết bị trước khi làm. Mất điện giữa chừng thì khi bật lại
   kiosk hỏi máy rửa đang ở đâu rồi xử lý tiếp. Máy lỗi sau khi khách trả tiền thì báo máy chủ để ghi credit.
4. **Rửa xong là xong.** Lượt rửa đi thẳng: chờ → đang rửa → đã ra. Không kiểm tra, không bàn giao.

## Cấu trúc

```
android/app/src/main/java/vn/localwashconnect/kiosk/
  core/   Lõi, không phụ thuộc Android (chạy kiểm thử trên máy tính được)
    Agent.java            Máy trạng thái lượt rửa, đồng bộ máy chủ, lệnh từ xa
    Backend.java          Giao diện API thiết bị của WashConnect
    HttpBackend.java      Gọi API thật qua HTTPS (Bearer wcd_...)
    DemoBackend.java      Máy chủ giả cho CHẾ ĐỘ THỬ
    MachineDriver.java    Giao diện chung cho mọi loại máy rửa (thay được)
    RegisterDriver.java   Máy có PLC theo bảng thanh ghi Washconnect
    ModbusIoDriver.java   Máy chỉ có nút bấm: điều khiển qua module relay Modbus
    PlcSimulator.java     Máy rửa giả lập
    ModbusTcpClient.java  Modbus TCP
  app/    Phần Android: màn hình, chế độ kiosk, tự mở khi bật máy, SQLite
android/app/src/main/assets/ui/   Giao diện cảm ứng (HTML/CSS/JS), dùng chung cho ứng dụng và bản thử trên web
web-preview/server.js             Máy chủ web của bản thử (npm start, cổng 3000)
web-preview/sim.js                Bộ giả lập máy chủ và máy rửa cho bản thử trên web, không nằm trong APK
tools/plc-simulator.js            Máy rửa giả nói Modbus TCP, chạy trên máy tính để thử qua mạng LAN
```

## Thêm một loại máy rửa mới

Viết một lớp mới theo `MachineDriver` (6 hàm), rồi thêm một nhánh trong `KioskApp.startAgent()`.
Phần còn lại của kiosk không đổi.

## Kiểm thử

```
cd android && gradle testReleaseUnitTest     # lõi kiosk (Java)
npm test                                     # bản thử trên web (Node)
node tools/check-spec-coverage.js            # mọi yêu cầu "tự động" đều có kiểm thử
```

Các kịch bản được kiểm: trả tiền rồi rửa xong; đổi ví rồi hủy; QR hết hạn; máy lỗi giữa chừng; khách không vào vị trí;
mất điện giữa lúc rửa rồi khôi phục; Modbus TCP qua mạng thật.

## API WashConnect

Kiosk dùng nhóm `/api/device/*` (PR "kiosk device api" ở repo Washconnect): config, heartbeat, visits,
payment-intents, payment, cancel, events, commands.
