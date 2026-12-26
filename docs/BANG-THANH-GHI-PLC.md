# Nối kiosk với máy rửa (dành cho kỹ thuật viên PLC / hãng máy)

Ở phía thiết bị, kiosk điều khiển tối đa ba thứ. Trạm có thứ nào thì nối thứ đó:

1. **Máy rửa tự động** (khách ngồi trong xe): kiosk gửi kế hoạch các công đoạn và số giây của từng công đoạn, rồi ra lệnh chạy.
2. **Khoang tự rửa** (khách tự cầm vòi): kiosk bật đúng một chức năng (nước, xà phòng...) theo từng công đoạn, có đếm giờ.
3. **Máy nhận tiền giấy**: kiosk mở khe khi khách chọn trả tiền mặt và đếm xung tiền vào.

Tên công đoạn, số giây và chức năng của từng công đoạn do WashConnect cấu hình (xem `specs/04-cau-truc-du-lieu.md`).
Kiosk không viết cứng con số nào. Mọi khóa liên động an toàn (cảm biến người, vị trí, áp suất, nút dừng khẩn) nằm trong PLC
và mạch an toàn. Kiosk không tham gia vào an toàn.

Kiosk hỗ trợ hai cách nối. Chọn trong menu **Cài đặt kết nối** của kiosk.

## Cách 1: PLC có Modbus TCP (khuyên dùng)

Kiosk là Modbus TCP client, PLC là server (cổng 502). Lập trình viên PLC ánh xạ bảng dưới vào chương trình PLC.

### Kiosk ghi (Holding Register, FC06/FC16)

| Địa chỉ | Tên | Ý nghĩa |
| --- | --- | --- |
| 40001 | CMD | 0 = không, 1 = bắt đầu rửa tự động, 2 = dừng mềm, 3 = reset lỗi, 4 = bật hoặc tắt chức năng tự rửa |
| 40002 | PROGRAM_ID / FUNCTION_CODE | Với lệnh 1: mã chương trình 1–20 (chỉ dùng khi không có kế hoạch, xem 40011). Với lệnh 4: mã chức năng ở bảng dưới, 0 = tắt hết |
| 40003 | OPTIONS / MAX_SECONDS | Với lệnh 1: bit tùy chọn (bit 0 rửa gầm, bit 1 sấy kỹ). Với lệnh 4: số giây tối đa được bật |
| 40004 | SESSION_SEQ | Số thứ tự lệnh (1–65535). PLC chép lại vào 30006 khi đã nhận lệnh |
| 40005 | HEARTBEAT_KIOSK | Kiosk tăng mỗi giây |
| 40006 | CASH_ENABLE | 1 = mở khe máy nhận tiền giấy, 0 = khóa. Chỉ ghi khi trạm có máy nhận tiền |
| 40011 | PLAN_COUNT | Số công đoạn trong kế hoạch rửa tự động, 0–12. Bằng 0 thì PLC chạy chương trình có sẵn theo 40002 |
| 40012–40035 | PLAN | Từng cặp (mã chức năng, số giây). Công đoạn 1 ở 40012–40013, công đoạn 2 ở 40014–40015, và cứ thế |

Cách gửi lệnh: kiosk ghi 40001–40004 trong một lệnh FC16, chờ 30006 = SESSION_SEQ (tối đa 3 giây), rồi ghi 40001 = 0.
Với lệnh 1 (bắt đầu), kiosk ghi kế hoạch 40011.. **trước**, trong một lệnh FC16 riêng.
PLC chỉ xử lý lệnh khi SESSION_SEQ khác lần trước. **Nếu PLC từ chối lệnh thì không chép SEQ** (kiosk sẽ báo lỗi và ghi credit cho khách).

### Mã chức năng

Dùng chung cho lệnh 4 (40002), kế hoạch (40012..) và chức năng đang bật (30008). Tên bên phải là giá trị `deviceFunction`
trong cấu hình quy trình của WashConnect.

| Mã | Tên | Ý nghĩa |
| --- | --- | --- |
| 0 | | Không có chức năng riêng (trong kế hoạch: công đoạn máy tự xử lý theo chương trình của nó) |
| 1 | WATER | Xịt nước |
| 2 | FOAM | Xịt xà phòng / bọt |
| 3 | BRUSH | Chổi quay |
| 4 | WAX | Phủ bóng |
| 5 | DRY | Sấy |
| 6 | UNDERBODY | Rửa gầm |
| 7 | VACUUM | Hút bụi |
| 8 | AIR | Khí nén |

### Kiosk đọc (Input Register, FC04, đọc 30001–30013 mỗi 300 ms)

| Địa chỉ | Tên | Ý nghĩa |
| --- | --- | --- |
| 30001 | STATE | 0 sẵn sàng, 1 chờ xe vào vị trí, 2 đang rửa, 3 hoàn tất, 4 lỗi, 5 bảo trì, 6 dừng khẩn |
| 30002 | STAGE_INDEX | Thứ tự công đoạn đang chạy trong kế hoạch: 1, 2, 3... (chạy chương trình có sẵn thì là bước của máy) |
| 30003 | REMAINING_S | Số giây còn lại ước tính của cả chu trình |
| 30004 | POSITION | 0 chưa có xe, 1 tiến lên, 2 dừng đúng, 3 lùi lại |
| 30005 | ERROR_CODE | Mã lỗi của máy |
| 30006 | ACK_SEQ | SESSION_SEQ của lệnh PLC đã nhận |
| 30007 | HEARTBEAT_PLC | PLC tăng mỗi giây. Đứng yên quá 6 giây thì kiosk coi là mất kết nối và ngừng bán |
| 30008 | ACTIVE_FUNCTION | Chức năng tự rửa đang bật (mã ở bảng trên), 0 = không có |
| 30009 | FUNCTION_REMAINING_S | Số giây còn lại trước khi PLC tự tắt chức năng đang bật |
| 30010 | WASH_COUNTER | Bộ đếm số lượt rửa tự động đã hoàn tất (dùng đối soát và khôi phục sau mất điện) |
| 30011 | CASH_PULSES | Bộ đếm xung của máy nhận tiền giấy, đếm vòng 0–65535 |
| 30012 | START_PRESSES | Bộ đếm số lần bấm nút Bắt đầu / Tiếp tục tại khoang tự rửa, đếm vòng 0–65535. Không có nút thì trả 0 |
| 30013 | PAUSE_PRESSES | Bộ đếm số lần bấm nút Tạm dừng tại khoang tự rửa, đếm vòng 0–65535. Không có nút thì trả 0 |
| 30014 | BAY_CODE | Số khoang của tủ này (1, 2, 3...), ghi cố định khi lập trình. Kiosk đọc riêng mỗi 5 giây và **khóa bán** nếu khác số khoang đã khai báo, để khách trả tiền khoang này mà máy khoang khác không chạy nhầm. 0 hoặc không có thanh ghi này thì kiosk không kiểm tra |

Nút tại khoang chỉ báo số lần bấm: PLC **không tự mở nước** khi khách bấm. Kiosk kiểm tra đã trả tiền rồi mới gửi lệnh 4.
Nút dừng khẩn cấp vẫn đấu cứng, không đi qua hai thanh ghi này. Trạm dùng một màn hình cho nhiều khoang: mỗi khoang một tủ điều khiển
(một IP hoặc một Unit ID) với bảng thanh ghi này.

### Máy rửa tự động: vòng đời STATE mà kiosk mong đợi

```
0 SẴN SÀNG --(CMD=1)--> 1 CHỜ XE --(xe đúng vị trí)--> 2 ĐANG RỬA --> 3 HOÀN TẤT --(xe đã ra)--> 0 SẴN SÀNG
```

- **Rất quan trọng:** PLC chỉ quay về 0 (sẵn sàng) khi **xe đã rời khoang**. Kiosk bán lượt mới ngay khi thấy STATE = 0.
- Máy báo hoàn tất (STATE = 3) là kiosk đóng lượt. Không có bước nhân viên xác nhận xe ra.
- Có kế hoạch (40011 > 0): chạy lần lượt từng công đoạn với chức năng và số giây trong kế hoạch, báo thứ tự công đoạn ở 30002.
  Kiosk chỉ gửi các công đoạn rửa. Công đoạn "đưa xe vào vị trí" và "máy báo hoàn tất" là việc của PLC như trước.
- Tùy chọn của gói (bit ở 40003) do máy làm thêm, ví dụ rửa gầm thêm ở công đoạn đầu, sấy kỹ thêm ở công đoạn cuối.
- Ở STATE 1, nếu nhận CMD = 2 (dừng mềm) hoặc quá lâu không có xe, PLC quay về 0 mà không rửa.
- Lỗi bất kỳ: STATE = 4 và ERROR_CODE khác 0. Dừng khẩn cấp: STATE = 6.
- Nếu PLC không thấy HEARTBEAT_KIOSK tăng trong 10 giây khi đang rửa: cứ hoàn tất chu trình an toàn, không treo.

### Khoang tự rửa: lệnh 4

Kiosk tự đếm giờ từng công đoạn. Đầu mỗi công đoạn có thiết bị, kiosk gửi lệnh 4 với mã chức năng và số giây tối đa.
Hết công đoạn, khi khách bấm tạm dừng, hoặc khi lượt kết thúc, kiosk gửi lệnh 4 với mã 0 để tắt.

PLC phải làm đúng các điều sau:

- **Chỉ một chức năng bật một lúc.** Nhận mã mới thì tắt chức năng cũ rồi mới bật chức năng mới.
- **Tự tắt khi hết số giây tối đa** (40003), dù kiosk không gửi lệnh tắt. Kiosk luôn gửi số giây còn lại của công đoạn cộng thêm 5 giây,
  và gửi lại khi công đoạn được kéo dài (nhân viên gia hạn, hoặc khách tiếp tục sau tạm dừng).
- **Tự tắt khi HEARTBEAT_KIOSK (40005) đứng yên quá 10 giây** (kiosk treo, mất điện, đứt dây mạng).
- Chỉ nhận lệnh bật khi STATE = 0, không lỗi, không dừng khẩn, và biết mã chức năng. Từ chối thì không chép SEQ.
  Kiosk thử lại vài lần, vẫn không được thì đóng lượt ở trạng thái lỗi để máy chủ ghi credit cho khách.
- Đang bật chức năng tự rửa thì từ chối lệnh 1 (bắt đầu rửa tự động) nếu hai việc dùng chung thiết bị.
- Báo chức năng đang bật ở 30008 và số giây còn lại ở 30009, để nhân viên xem trên menu nhân viên.

Sau khi kiosk khởi động lại, lệnh đầu tiên luôn là tắt hết (mã 0), vì kiosk không biết van nào đang mở.

### Máy nhận tiền giấy

- Dùng máy nhận tiền chạy **chế độ xung**: mỗi xung ứng với một số tiền cố định (ví dụ 10.000 đ). Khai báo số này trong
  cài đặt kiosk, mục "Mỗi xung của máy nhận tiền = bao nhiêu đồng".
- PLC đếm xung vào 30011, đếm vòng 0–65535. Nên lưu bộ đếm vào vùng nhớ giữ được khi mất điện. Nếu bộ đếm nhảy bất thường
  (hơn 2.000 xung một lúc, ví dụ PLC vừa xóa bộ nhớ), kiosk bỏ qua lần nhảy đó và ghi vào nhật ký.
- PLC điều khiển chân cho phép nhận tiền (inhibit/enable) của máy nhận tiền theo 40006. Kiosk chỉ mở khe khi khách đang ở màn
  hình trả tiền mặt, và khóa ngay khi đủ tiền hoặc khi rời màn hình đó.
- Tiền vào lúc khe đang khóa (ví dụ máy nhận tiền không có chân khóa) vẫn được kiosk báo về WashConnect để đối soát.
- Máy không thối tiền. Tiền thừa, hoặc tiền đã đút mà khách hủy, được WashConnect ghi có cho khách.
- Trong cài đặt kiosk chọn "Máy nhận tiền giấy" = "Có".

## Cách 2: Máy chỉ có nút bấm / tiếp điểm (không có Modbus)

Dùng một module relay/I-O Modbus TCP (ví dụ Advantech ADAM-6050/6060, Moxa ioLogik E1212/E1214) làm cầu nối:

- **Relay ra:** mỗi chương trình rửa nối song song với một nút "chạy chương trình" của máy. Kiosk đóng relay 0,6 giây = bấm nút.
  Khai báo trong kiosk dạng `chương trình:relay`, ví dụ `1:0,2:1,3:2,4:3`.
- **Ngõ vào số (FC02):** "máy đang chạy" (bắt buộc), "máy lỗi" (bắt buộc), "xe đúng vị trí" và "dừng khẩn" (nếu có).
- Tùy chọn: relay "dừng" và relay "reset lỗi".

Với cách này máy không báo bước rửa, kiosk hiện đồng hồ đếm theo thời lượng gói.

**Biết lúc xe ra (nên có):** nối ngõ vào **"xe đúng vị trí"** với một cảm biến báo mức 1 khi còn xe trong khu rửa. Rửa xong, kiosk
giữ trạng thái HOÀN TẤT tới khi ngõ này về 0 liền 2 giây, rồi mới bán lượt mới và gửi giờ xe ra về WashConnect. Không nối ngõ này
thì kiosk không biết xe ra lúc nào: tín hiệu "máy đang chạy" phải giữ mức 1 cho tới khi **xe đã ra** thì kiosk mới không bán chồng
lượt, và kiosk không gửi giờ xe ra (không đoán giờ).

**Khoang tự rửa qua module relay:** mỗi chức năng một relay (relay đóng thì bơm hoặc van của chức năng đó chạy). Khai báo trong
kiosk dạng `chức năng:relay`, ví dụ `WATER:4,FOAM:5`. Kiosk chỉ bán gói tự rửa mà mọi chức năng cần dùng đều đã khai báo.

> **Bắt buộc:** module relay không tự đếm giờ như PLC. Phải bật chế độ an toàn khi mất kết nối của module
> (communication watchdog, đặt giá trị an toàn của các relay chức năng là **nhả**), thời gian vài giây. Nếu không, khi kiosk
> treo hoặc đứt dây mạng, nước hoặc xà phòng có thể chạy mãi.

**Máy nhận tiền giấy qua module I-O:** nối ngõ ra xung của máy nhận tiền vào một ngõ vào của module ở chế độ đếm xung (counter),
rồi khai báo trong kiosk số thanh ghi đếm và loại thanh ghi (3xxxx hay 4xxxx). Nếu máy nhận tiền có chân cho phép nhận tiền,
nối qua một relay và khai báo relay đó.

## Thử trước khi nối máy thật

Trên một máy tính cùng mạng LAN với kiosk (cần Node.js):

```
node tools/plc-simulator.js 5020
```

Trong kiosk chọn "PLC qua Modbus TCP", IP = IP máy tính, cổng 5020. Máy rửa giả làm được cả rửa tự động, khoang tự rửa và
máy nhận tiền giấy. Màn hình máy tính in ra trạng thái máy, chức năng đang bật, khe tiền mở hay khóa, và kế hoạch kiosk gửi.

Gõ rồi Enter:

| Gõ | Việc giả lập |
| --- | --- |
| `f` | Máy báo lỗi |
| `e` / `r` | Bấm / nhả nút dừng khẩn |
| `n` / `c` | Xe không vào vị trí / xe vào bình thường |
| `10`, `20`, `50`, `100`, `200`, `500` | Khách đút tờ tiền bấy nhiêu nghìn đồng (chỉ nhận khi kiosk đang mở khe) |

Muốn thử tiền giấy: trong cài đặt kiosk chọn "Máy nhận tiền giấy" = "Có" và "Mỗi xung = 10000".
