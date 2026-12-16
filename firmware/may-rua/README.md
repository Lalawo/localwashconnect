# Chương trình điều khiển máy rửa tự động

Chương trình chạy trọn một chu trình rửa của máy (cổng chạy dọc xe, 2 chổi đứng, ray dẫn bánh) và nói chuyện với kiosk
theo bảng thanh ghi trong [`docs/BANG-THANH-GHI-PLC.md`](../../docs/BANG-THANH-GHI-PLC.md).

| Thư mục | Dành cho | Tình trạng |
| --- | --- | --- |
| `MayRua/` | ESP32 + module Ethernet W5500 + bo relay. Có sẵn Modbus TCP, nối thẳng kiosk | Lõi `wash_core.c` và `modbus_tcp.c` đã kiểm thử tự động. Sketch `MayRua.ino` mới kiểm cú pháp, chưa nạp lên bo thật |
| `st/MayRua.st` | PLC có Structured Text (CODESYS, GX Works2/3 cho FX3U/FX5U, Delta ISPSoft) | Viết theo đúng máy trạng thái của lõi C, **chưa biên dịch thử** trên phần mềm PLC |
| `host/` | Chạy lõi C trên máy tính, nói Modbus TCP như máy thật | Dùng cho kiểm thử `tools/test/plc-firmware.test.js` và để thử kiosk |

Lõi C, bản ST và kiểm thử dùng chung một máy trạng thái và một bảng mã lỗi. Sửa một bên thì sửa cả bên kia.

## 1. Chọn bộ điều khiển

Kiosk chỉ nói **Modbus TCP** (dây mạng LAN). Bo PLC xanh lá trong tủ hiện tại nhiều khả năng là bo FX "clone" (giống
Mitsubishi FX1N/FX2N/FX3U) chỉ có cổng RS485. Có ba hướng:

| Hướng | Cần thêm | Ưu | Nhược |
| --- | --- | --- | --- |
| **A. Giữ bo FX clone** + bộ chuyển Modbus TCP ↔ RTU (RS485) | Bộ chuyển (gateway) loại "Modbus TCP to RTU", ví dụ USR-TCP232-410S, khoảng 0,5–1 triệu | Giữ tủ cũ | Bo phải làm được **Modbus RTU slave** và hỗ trợ **FC04** (đọc input register). Nhiều bo clone chỉ có FC03. Bo FX1N/FX2N clone thường không có ST, phải viết lại bằng ladder theo bản ST |
| **B. ESP32 + W5500** chạy `MayRua/` | ESP32, W5500, MCP23017, module opto 24V 11 kênh, module relay 12 kênh | Code đã kiểm thử, có sẵn Modbus TCP, rẻ | Tự lắp mạch. Thiết bị dân dụng, phải giữ đủ mạch an toàn cứng ở mục 4 |
| **C. PLC có cổng Ethernet** (Delta AS/DVP-SE, Mitsubishi FX5U, Siemens S7-1200, PLC CODESYS) chạy `st/MayRua.st` | PLC mới | Bền, chuẩn công nghiệp, có Modbus TCP sẵn | Đắt hơn |

Khuyên: **C** nếu ngân sách cho phép, **B** nếu muốn làm nhanh và rẻ. Chỉ chọn **A** sau khi đã biết đúng mã bo và bo có Modbus RTU slave với FC04.

## 2. Giả định về phần cứng (cần xác nhận)

Chưa có sơ đồ điện, nên chương trình giả định như sau. Sai chỗ nào thì đổi bảng I/O ở mục 3 và phần ánh xạ ngõ ra.

1. Máy kiểu **cổng chạy dọc xe** (rollover): xe đỗ yên trên ray dẫn bánh, cổng mang 2 chổi đứng chạy tới hết ray rồi lùi về.
2. 4 contactor CHINT: **K1 cổng chạy tới, K2 cổng chạy lùi, K3 hai động cơ chổi, K4 bơm nước**.
3. 4 relay trung gian: **R1 van/bơm xà phòng, R2 van phủ bóng, R3 van rửa gầm, R4 quạt sấy** (quạt sấy lớn thì R4 đóng contactor riêng).
4. Đèn đỏ/vàng/xanh 24V chạy thẳng từ ngõ ra PLC (hoặc qua relay).
5. Cần lắp thêm: 2 công tắc hành trình (gốc, cuối ray), 3 cảm biến xe (có xe, đúng vị trí dừng, quá vạch), rơ le nhiệt cho
   từng động cơ, rơ le an toàn cho nút dừng khẩn. Cảm biến áp nước nên có (không có thì nối cầu ngõ vào lên 24V).
6. Mặc định máy **chưa có quạt sấy**: kế hoạch có công đoạn sấy (`DRY`) bị từ chối. Có quạt sấy thì bật bit 5 trong `fn_mask`
   (`cfg.fn_mask |= WC_FN_BIT(FN_DRY)` ở ESP32, `wFnMask := 16#007F` ở ST). Quy trình trên WashConnect chỉ nên có các chức năng máy làm được.

**Cần anh/chị gửi:** mã in trên bo PLC (thường ở mặt dưới hoặc tem, ví dụ `FX2N-24MR`, `FX3U-32MT`), ảnh 2 mặt bo, và mỗi contactor đang
đóng cho động cơ nào.

## 3. Bảng I/O

| Ngõ vào | Tên trong code | Thiết bị | Mức 1 nghĩa là |
| --- | --- | --- | --- |
| X0 | `estop_ok` | Tiếp điểm phụ (NO) của rơ le an toàn dừng khẩn | Mạch an toàn bình thường |
| X1 | `thermal_ok` | Tiếp điểm 95-96 (NC) của các rơ le nhiệt, nối tiếp | Không động cơ nào quá tải |
| X2 | `car_present` | Cảm biến quang thu-phát ngang khoang (hoặc vòng từ) | Còn xe trong khoang |
| X3 | `car_stop_ok` | Cảm biến bánh trước ở vạch dừng | Xe đúng chỗ |
| X4 | `car_too_far` | Cảm biến quá vạch | Xe chạy quá, phải lùi |
| X5 | `gantry_home` | Công tắc hành trình đầu ray | Cổng ở gốc |
| X6 | `gantry_end` | Công tắc hành trình cuối ray | Cổng ở cuối ray |
| X7 | `water_ok` | Công tắc áp suất / phao bồn | Có nước |
| X10 | `reset_btn` | Nút reset ở tủ | Đang bấm |
| X11 | `maint_sw` | Công tắc bảo trì (tay) | Đang bảo trì |
| X12 | `cash_pulse` | Ngõ ra xung của máy nhận tiền giấy | Có xung |

| Ngõ ra | Tên trong code | Thiết bị |
| --- | --- | --- |
| Y0 | `gantry_fwd` | K1 cổng chạy tới |
| Y1 | `gantry_rev` | K2 cổng chạy lùi |
| Y2 | `brushes` | K3 hai động cơ chổi |
| Y3 | `pump` | K4 bơm nước |
| Y4 | `foam` | R1 xà phòng |
| Y5 | `wax` | R2 phủ bóng |
| Y6 | `underbody` | R3 rửa gầm |
| Y7 | `dryer` | R4 quạt sấy |
| Y10 | `lamp_green` | Đèn xanh: mời tiến vào / mời ra |
| Y11 | `lamp_yellow` | Đèn vàng: lùi lại / đang rửa / đang về gốc |
| Y12 | `lamp_red` | Đèn đỏ: dừng |
| Y13 | `cash_enable` | Chân cho phép nhận tiền của máy nhận tiền giấy |

Bo FX có ngõ vào đếm tốc độ cao ở X0–X5. Máy nhận tiền phát xung 50–100 ms nên ngõ thường là đủ; chương trình lọc nhiễu 20 ms.

## 4. An toàn: phần bắt buộc làm bằng dây, không phải bằng code

Chương trình chỉ là lớp thứ hai. Các điều sau phải có trong mạch điện trước khi chạy xe thật:

1. **Dừng khẩn cắt cứng.** Nút dừng khẩn (NC, nấm đỏ, tự giữ) đưa vào rơ le an toàn. Tiếp điểm rơ le an toàn cắt nguồn cuộn hút
   của **cả 4 contactor và nguồn van**. Một tiếp điểm phụ báo về X0. Không được làm dừng khẩn chỉ bằng ngõ vào PLC.
2. **Khóa chéo tới/lùi.** Tiếp điểm NC của K1 nối tiếp cuộn K2 và ngược lại. Nên dùng cặp contactor có khóa cơ khí.
3. **Công tắc hành trình cuối cắt cứng.** Ngoài 2 công tắc báo về PLC, lắp thêm 2 công tắc giới hạn an toàn ở xa hơn một chút,
   tiếp điểm NC nối tiếp cuộn K1 (phía cuối ray) và K2 (phía đầu ray).
4. **Rơ le nhiệt** cho từng động cơ (cổng, 2 chổi, bơm), tiếp điểm 95-96 cắt cuộn hút contactor của động cơ đó và nối tiếp về X1.
5. **Chống giật:** CB chống dòng rò (RCD/RCBO 30 mA) cho toàn bộ phần 220V gần nước, nối đất vỏ máy, vỏ tủ, khung cổng.
6. Ngõ ra PLC/relay chỉ đóng **cuộn hút** contactor, không đóng thẳng động cơ.
7. ESP32 (hướng B): đã bật watchdog 2 giây. Chương trình treo thì bo tự khởi động lại và mọi relay nhả.

## 5. Chu trình (máy trạng thái)

```
                 bật nguồn: cổng ở gốc, không có xe
                              │
          ┌──────────────── 0 SẴN SÀNG ◄──────────────────────────────────────┐
          │                    │  lệnh 1 (kiosk ghi kế hoạch rồi lệnh chạy)     │
          │                    ▼                                                │
          │   quá 120 s /  1 CHỜ XE  đèn xanh: tiến · đỏ: dừng · vàng: lùi      │
          │◄── dừng mềm ───────│  xe đứng yên đúng vạch liền 2 s                │
          │                    ▼                                                │
          │               2 ĐANG RỬA  công đoạn 1..N, cổng chạy qua lại         │
          │                    │  hết công đoạn (hoặc dừng mềm): tắt chức năng, │
          │                    │  cổng lùi về gốc                               │
          │                    ▼                                                │
          │               3 HOÀN TẤT  đèn xanh: mời ra                          │
          │                    │  không còn xe liền 2 s ────────────────────────┘
          │
   lỗi bất kỳ ──► 4 LỖI (mã ở 30005)        dừng khẩn ──► 6 DỪNG KHẨN (mã 900)
                    │  reset (lệnh 3 hoặc nút ở tủ), khi nguyên nhân đã hết
                    ▼
               5 BẢO TRÌ: cổng tự lùi về gốc, rồi chờ xe ra ──► 0 SẴN SÀNG
```

- Mỗi công đoạn trong kế hoạch là (mã chức năng, số giây). Trong suốt công đoạn, cổng chạy tới hết ray, nghỉ 0,5 s, chạy lùi về gốc,
  nghỉ 0,5 s, lặp lại. Hết số giây thì sang công đoạn sau ngay, cổng không dừng.
- Hết công đoạn cuối: tắt bơm, van, chổi; cổng lùi về gốc rồi mới báo HOÀN TẤT và tăng bộ đếm lượt rửa (30010).
- PLC chỉ báo SẴN SÀNG khi xe đã rời khoang, đúng như kiosk yêu cầu.
- Kiosk mất kết nối khi đang rửa: máy cứ rửa xong chu trình.
- Bật nguồn mà cổng không ở gốc: báo lỗi 106, **không tự chạy cổng**. Người vận hành nhìn khoang trống rồi bấm reset thì cổng mới về gốc.

### Chức năng → ngõ ra

| Mã | Chức năng | Bật |
| --- | --- | --- |
| 0 | máy tự xử lý | bơm + chổi |
| 1 | WATER | bơm |
| 2 | FOAM | bơm + R1 xà phòng |
| 3 | BRUSH | bơm + chổi |
| 4 | WAX | bơm + R2 phủ bóng |
| 5 | DRY | R4 quạt sấy (mặc định chưa có) |
| 6 | UNDERBODY | bơm + R3 rửa gầm |
| 7, 8 | VACUUM, AIR | máy này không có: kế hoạch có mã này bị từ chối |

Tùy chọn gói ở 40003: bit 0 rửa gầm thêm 40 s ở công đoạn đầu (R3 bật suốt công đoạn đầu), bit 1 sấy kỹ thêm 30 s ở công đoạn cuối (chỉ khi có quạt sấy).

Chương trình có sẵn khi kiosk không gửi kế hoạch (40011 = 0): 1 cơ bản, 2 có phủ bóng, 3 có rửa gầm. Mã khác bị từ chối.

### Khóa liên động trong chương trình

- Không bao giờ bật K1 và K2 cùng lúc; đảo chiều luôn nghỉ 0,5 s.
- Cổng ở cuối ray thì không chạy tới, ở gốc thì không chạy lùi.
- Mất mạch dừng khẩn hoặc rơ le nhiệt tác động: tắt mọi động cơ và van ngay trong vòng quét đó.
- Chỉ bắt đầu rửa khi xe đứng yên đúng vạch liền 2 s. Xe rời vạch quá 1,5 s khi đang rửa: lỗi 104.
- Lệnh 1 chỉ nhận khi SẴN SÀNG và không có chức năng tự rửa nào đang bật. Lệnh bị từ chối thì không chép số thứ tự lệnh (kiosk ghi credit cho khách).
- Khoang tự rửa (lệnh 4) mặc định **tắt** vì dùng chung bơm với máy tự động. Lệnh 4 với mã 0 (tắt hết) luôn được nhận.

## 6. Mã lỗi (30005)

| Mã | Nghĩa | Kiểm tra |
| --- | --- | --- |
| 101 | Rơ le nhiệt tác động | Động cơ nào quá tải, kẹt chổi, kẹt cổng. Reset rơ le nhiệt rồi mới reset máy |
| 102 | Cổng chạy quá 40 s không tới công tắc hành trình | Kẹt cổng, đứt dây công tắc, hỏng contactor |
| 103 | Hai công tắc hành trình cùng báo | Chập dây, công tắc kẹt |
| 104 | Xe rời vạch dừng khi đang rửa | Khách cho xe chạy, cảm biến bẩn/lệch |
| 105 | Bơm chạy mà mất áp nước quá 3 s | Hết nước bồn, khóa van tổng, bơm hỏng |
| 106 | Cổng không ở gốc (khi bật nguồn) hoặc về gốc quá 40 s | Kiểm tra khoang trống rồi bấm reset |
| 900 | Dừng khẩn | Nhả nút dừng khẩn, kiểm tra khoang, bấm reset |

Reset (lệnh 3 từ menu nhân viên của kiosk, hoặc nút reset ở tủ) chỉ được nhận khi nút dừng khẩn đã nhả và rơ le nhiệt đã về.
Sau reset máy báo 5 BẢO TRÌ trong lúc cổng về gốc và chờ xe ra, rồi mới về 0.

## 7. Ánh xạ thanh ghi Modbus

| Nền tảng | 40001..40040 (kiosk ghi) | 30001..30013 (kiosk đọc) |
| --- | --- | --- |
| ESP32 `MayRua/` | Có sẵn | Có sẵn |
| CODESYS | Thiết bị Modbus TCP Slave: holding register 0..39 nối biến `gHR`, input register 0..12 nối `gIR` | |
| Bo FX clone qua bộ chuyển RTU | Thường D0 ↔ 40001. Dùng D200..D239 thì đặt độ lệch trong bộ chuyển hoặc trong bo | Bo phải có FC04. Không có thì hướng A không dùng được |

`gIR[9]` (bộ đếm lượt rửa) và `gIR[10]` (xung tiền) phải nằm ở vùng nhớ giữ khi mất điện (FX: D200 trở lên; CODESYS: `VAR_GLOBAL RETAIN`).

## 8. Nạp vào ESP32 (hướng B)

1. Cài Arduino IDE, thêm board "esp32 by Espressif" và thư viện "Ethernet" (của Arduino).
2. Mở `MayRua/MayRua.ino`. Sửa mục **CẤU HÌNH** ở đầu file: IP, chân GPIO, mức kích của module opto và module relay.
3. Board "ESP32 Dev Module", nạp. Đo bằng đồng hồ: lúc bật nguồn không relay nào được đóng.
4. Trong kiosk: Cài đặt kết nối → "PLC qua Modbus TCP", IP như trên, cổng 502.

## 9. Chạy thử trên máy tính

```
make -C firmware/may-rua/host
firmware/may-rua/host/may_rua_host 5020 --realtime
```

Đây là **đúng chương trình sẽ nạp vào ESP32**, chạy trên máy tính, có mô hình cổng chạy hết ray trong 6 giây. Gõ vào cửa sổ:
`car stop` (xe vào đúng vạch), `car none` (xe ra), `set estop_ok 0` (bấm dừng khẩn), `set thermal_ok 0`, `set water_ok 0`, `out` (xem ngõ ra).
Kiosk trỏ tới IP máy tính, cổng 5020.

Kiểm thử tự động: `npm test` (tệp `tools/test/plc-firmware.test.js`, cần `gcc` và `make`).

## 10. Nghiệm thu trước khi cho xe thật vào

Làm từng bước, khoang trống, có người đứng ở nút dừng khẩn:

1. Bấm dừng khẩn khi cổng đang chạy: mọi contactor nhả ngay (nghe tiếng), đèn đỏ sáng, kiosk báo dừng khẩn.
2. Nhấn tay công tắc hành trình cuối khi cổng đang chạy tới: K1 nhả.
3. Tháo dây công tắc hành trình gốc rồi cho về gốc: sau 40 s báo lỗi 106 và cổng dừng.
4. Ấn nút test của từng rơ le nhiệt: báo lỗi 101, mọi động cơ dừng.
5. Rửa thử với một xe: đèn hướng dẫn đúng, công đoạn trên kiosk khớp công đoạn máy chạy, xe ra thì kiosk mới bán lượt mới.
6. Giữa lúc rửa, cho xe nhích khỏi vạch: lỗi 104, mọi thứ dừng.
7. Rút dây mạng kiosk giữa lúc rửa: máy vẫn rửa xong và cổng về gốc.
