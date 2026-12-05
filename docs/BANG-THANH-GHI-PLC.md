# Nối kiosk với máy rửa (dành cho kỹ thuật viên PLC / hãng máy)

Kiosk hỗ trợ hai cách nối. Chọn trong menu **Cài đặt kết nối** của kiosk.

## Cách 1: PLC có Modbus TCP (khuyên dùng)

Kiosk là Modbus TCP client, PLC là server (cổng 502). Lập trình viên PLC ánh xạ bảng dưới vào chương trình PLC.

### Kiosk ghi (Holding Register, FC06/FC16)

| Địa chỉ | Tên | Ý nghĩa |
| --- | --- | --- |
| 40001 | CMD | 0 = không, 1 = bắt đầu, 2 = dừng mềm, 3 = reset lỗi |
| 40002 | PROGRAM_ID | Mã chương trình rửa 1–20 |
| 40003 | OPTIONS | Bit tùy chọn: bit 0 rửa gầm, bit 1 sấy kỹ... |
| 40004 | SESSION_SEQ | Số thứ tự lệnh (1–65535). PLC chép lại vào 30006 khi đã nhận lệnh |
| 40005 | HEARTBEAT_KIOSK | Kiosk tăng mỗi giây |

Kiosk ghi 40001–40004 trong một lệnh FC16, chờ 30006 = SESSION_SEQ (tối đa 3 giây), rồi ghi 40001 = 0.
PLC chỉ xử lý lệnh khi SESSION_SEQ khác lần trước. **Nếu PLC từ chối lệnh thì không chép SEQ** (kiosk sẽ báo lỗi và ghi credit cho khách).

### Kiosk đọc (Input Register, FC04, đọc 30001–30013 mỗi 300 ms)

| Địa chỉ | Tên | Ý nghĩa |
| --- | --- | --- |
| 30001 | STATE | 0 sẵn sàng, 1 chờ xe vào vị trí, 2 đang rửa, 3 hoàn tất, 4 lỗi, 5 bảo trì, 6 dừng khẩn |
| 30002 | STEP | Bước đang chạy: 1 xịt áp lực, 2 bọt, 3 chà, 4 xả, 5 wax, 6 sấy, 7 rửa gầm |
| 30003 | REMAINING_S | Số giây còn lại ước tính |
| 30004 | POSITION | 0 chưa có xe, 1 tiến lên, 2 dừng đúng, 3 lùi lại |
| 30005 | ERROR_CODE | Mã lỗi của máy |
| 30006 | ACK_SEQ | SESSION_SEQ của lệnh PLC đã nhận |
| 30007 | HEARTBEAT_PLC | PLC tăng mỗi giây. Đứng yên quá 6 giây thì kiosk coi là mất kết nối và ngừng bán |
| 30010 | WASH_COUNTER | Bộ đếm số lượt rửa đã hoàn tất (dùng đối soát và khôi phục sau mất điện) |

### Vòng đời STATE mà kiosk mong đợi

```
0 SẴN SÀNG --(CMD=1)--> 1 CHỜ XE --(xe đúng vị trí)--> 2 ĐANG RỬA --> 3 HOÀN TẤT --(xe đã ra)--> 0 SẴN SÀNG
```

- **Rất quan trọng:** PLC chỉ quay về 0 (sẵn sàng) khi **xe đã rời khoang**. Kiosk bán lượt mới ngay khi thấy STATE = 0.
- Ở STATE 1, nếu nhận CMD = 2 (dừng mềm) hoặc quá lâu không có xe, PLC quay về 0 mà không rửa.
- Lỗi bất kỳ: STATE = 4 và ERROR_CODE khác 0. Dừng khẩn cấp: STATE = 6.
- Nếu PLC không thấy HEARTBEAT_KIOSK tăng trong 10 giây khi đang rửa: cứ hoàn tất chu trình an toàn, không treo.
- Mọi khóa liên động an toàn (cảm biến người, vị trí, áp suất, E-Stop) nằm trong PLC và mạch an toàn. Kiosk không tham gia.

## Cách 2: Máy chỉ có nút bấm / tiếp điểm (không có Modbus)

Dùng một module relay/I-O Modbus TCP (ví dụ Advantech ADAM-6050/6060, Moxa ioLogik E1212/E1214) làm cầu nối:

- **Relay ra:** mỗi chương trình rửa nối song song với một nút "chạy chương trình" của máy. Kiosk đóng relay 0,6 giây = bấm nút.
  Khai báo trong kiosk dạng `chương trình:relay`, ví dụ `1:0,2:1,3:2,4:3`.
- **Ngõ vào số (FC02):** "máy đang chạy" (bắt buộc), "máy lỗi" (bắt buộc), "xe đúng vị trí" và "dừng khẩn" (nếu có).
- Tùy chọn: relay "dừng" và relay "reset lỗi".

Với cách này máy không báo bước rửa, kiosk hiện đồng hồ đếm theo thời lượng gói. Tín hiệu "máy đang chạy" phải giữ mức 1
cho tới khi **xe đã ra** thì kiosk mới không bán chồng lượt.

## Thử trước khi nối máy thật

Trên một máy tính cùng mạng LAN với kiosk (cần Node.js):

```
node tools/plc-simulator.js 5020
```

Trong kiosk chọn "PLC qua Modbus TCP", IP = IP máy tính, cổng 5020. Gõ `f` + Enter để tạo lỗi, `e` dừng khẩn, `r` nhả, `n` xe không vào.
