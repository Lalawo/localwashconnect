# Hướng dẫn cài kiosk lên thiết bị tại máy rửa

Làm lần lượt từ Bước 1 đến Bước 6. Bước 1 đến 3 làm được ngay tại nhà, chưa cần máy rửa.

## Cần chuẩn bị

- Một Android box hoặc máy tính bảng **Android 8 trở lên**, có màn hình cảm ứng (nên từ 10 inch).
- Mạng Internet cho thiết bị (Wi-Fi hoặc dây mạng; nên có thêm 4G dự phòng).
- Một USB (hoặc dùng trình duyệt trên chính thiết bị) để đưa file cài đặt vào.

## Bước 1. Tải file cài đặt

1. Trên máy tính, mở trang `https://github.com/Lalawo/localwashconnect/releases/latest` (đăng nhập GitHub tài khoản Lalawo).
2. Tải đúng file của mô hình ở màn hình đó:
   - **localwashconnect-mohinh1.apk**: Mô hình 1, màn hình riêng của một khoang.
   - **localwashconnect-mohinh2.apk**: Mô hình 2, một màn hình dùng chung cho 2 đến 8 khoang.
3. Chép file này vào USB, cắm USB vào Android box.

## Bước 2. Cài ứng dụng

1. Trên Android box, mở ứng dụng **Tệp** (Files / Quản lý tệp), vào USB, chạm vào file APK vừa chép.
2. Android hỏi "Cho phép cài ứng dụng từ nguồn này?": bật **Cho phép**, quay lại, bấm **Cài đặt**.
3. Cài xong bấm **Mở**.

## Bước 3. Chạy thử (chưa cần máy chủ, chưa cần máy rửa)

1. Màn hình hiện "Chào mừng". Bấm **Cài đặt kiosk**.
2. Giữ nguyên: Địa chỉ máy chủ = `demo`, Cách nối = **Máy giả lập**.
3. Đặt **mã PIN nhân viên** (4 đến 8 chữ số, ghi lại để nhớ). Bấm **Lưu và khởi động**.
4. Thử như một khách: Chạm để bắt đầu. Chế độ thử không có camera thật nên 2 giây sau camera giả lập đọc biển khách quen
   51K-123.45 và kiosk chào "Xin kính chào quý khách" (nút đỏ **THỬ** ở màn hình chờ để chọn khách quen hay xe chưa đăng ký). Chọn
   **Rửa tự động**, chọn gói, bấm **Tiếp tục**. Ở màn hình mã QR bấm nút đỏ
   **THỬ: giả lập tiền về**. Bạn sẽ thấy hướng dẫn tiến xe, đồng hồ rửa với tên từng công đoạn, rồi "Rửa xong".
5. Thử **Tự rửa**: làm lại bước nhận diện xe như trên, chọn Tự rửa, chọn gói, Tiếp tục, chọn ô **Tiền mặt**, bấm các tờ tiền đỏ dưới chữ "CHẾ ĐỘ THỬ" cho đủ số tiền.
   Màn hình hiện **BẮT ĐẦU RỬA**. Bấm vào để chạy lần lượt: xịt nước, xịt xà phòng, tự chà, xịt nước lần cuối, xác nhận xong.
   Mỗi công đoạn có đồng hồ đếm ngược. Thử cả nút **Tạm dừng** và **Xong bước này**.

Dải màu cam "CHẾ ĐỘ THỬ" luôn hiện ở trên cùng khi đang chạy thử. Khi nối máy chủ thật, nút giả lập tiền về biến mất hoàn toàn.
Mã QR ở chế độ thử chỉ là chữ mẫu: quét bằng app ngân hàng sẽ không ra lệnh trả tiền, nên không ai mất tiền vì quét nhầm.

Muốn xem trước các màn hình mà chưa có thiết bị: dùng bản thử trên web, xem [CHAY-THU-TREN-WEB.md](CHAY-THU-TREN-WEB.md).

## Bước 3b. Hai mô hình màn hình

Mô hình đi theo file đã cài, không đổi trong Cài đặt. Muốn đổi mô hình thì cài file của mô hình kia, rồi gỡ bản cũ.

| Mô hình | Khi nào dùng | Khai báo |
| --- | --- | --- |
| **Mô hình 1**: màn hình riêng của một khoang | Mỗi khoang có một màn hình | **Số khoang** để hiện to trên màn hình, ví dụ `3`. Trạm chỉ có một khoang thì để trống |
| **Mô hình 2**: màn hình dùng chung | Một màn hình phục vụ 2 đến 8 khoang | **Số khoang**, rồi mỗi khoang một tên, một khóa thiết bị `wcd_...` và một địa chỉ IP của tủ điều khiển |

Thử Mô hình 2 khi chưa có máy: để máy chủ là `demo`, cách nối là **Máy giả lập**, chọn 4 khoang rồi lưu. Khoang 1 đến 3 là tự rửa,
khoang 4 là rửa tự động. Với trạm thật, phần mềm không cho hai khoang trùng khóa hoặc trùng tủ điều khiển, để không có chuyện
khách khoang này trả tiền mà máy khoang kia chạy.

Mô hình 2 dùng thế nào:

- Khách chọn gói, chọn khoang (màn hình gợi ý sẵn), trả tiền, rồi chạy xe vào đúng số khoang.
- Đang trả tiền mà có người chờ: bấm **Nhường màn hình cho người sau**. Mở lại lượt: chạm số khoang, nhập 3 số cuối biển số hoặc mã lượt.
- Người quản trị: bấm **Quản trị** ở chân màn hình, nhập PIN, mục **Tổng quan** thấy mọi khoang. Chạm một khoang để xử lý khoang đó.
- Chưa dùng được máy nhận tiền giấy. Khách trả mã QR, ví, hoặc đưa tiền cho nhân viên.
- Nên lắp nút **Bắt đầu** và **Tạm dừng** tại từng khoang tự rửa, để khách không phải quay lại màn hình. Lắp rồi thì chọn **Có** ở ô
  "Nút Bắt đầu, Tạm dừng tại khoang".

## Bước 4. Nối với WashConnect thật

1. Trong trang quản trị WashConnect: tạo một **thiết bị** cho kiosk, gắn nó với **khu rửa** mà kiosk phục vụ (làn rửa tự động
   hoặc khoang tự rửa), rồi bấm **cấp khóa thiết bị**. Khóa có dạng `wcd_...` và **chỉ hiện một lần**, hãy chép lại ngay.
   (Chi tiết ở `docs/kiosk-device-api.md` trong repo Washconnect.) Mỗi kiosk phục vụ một khu rửa.
2. Trạm cần khai báo tài khoản ngân hàng nhận tiền và nối cổng báo tiền về (SePay hoặc Casso); muốn nhận MoMo, ZaloPay, VNPay thì khai báo thêm thông tin merchant của từng ví.
   Muốn nhận **tiền mặt**: bật tiền mặt cho trạm, chọn nhân viên thu hay máy nhận tiền giấy (hoặc cả hai).
3. **Quy trình rửa** (các công đoạn, số giây từng công đoạn, chức năng thiết bị của từng công đoạn) và **gói** cấu hình trên WashConnect.
   Kiosk tự tải về, không cần sửa gì trên kiosk. Đổi cấu hình thì lượt sau áp dụng, lượt đang rửa vẫn chạy theo cấu hình cũ.
4. Trên kiosk: bấm **Quản trị** ở chân màn hình (hoặc giữ góc trên bên trái 3 giây), nhập PIN, chọn **Cài đặt**.
5. Điền **Địa chỉ máy chủ** (bắt đầu bằng `https://`) và **Khóa thiết bị**. Bấm **Lưu và khởi động**.
6. Kiểm tra: mở bảng quản trị, mục **Tổng quan**, ô "Máy chủ WashConnect" phải hiện **Đang kết nối**. Gói, giá và các công đoạn trên màn hình là của trạm bạn.

## Bước 4b. Để WashConnect đặt cấu hình trạm

Nhờ cách này, người lắp chỉ gõ địa chỉ máy chủ, khóa thiết bị của từng khoang và mã PIN. Tủ điều khiển và camera do quản trị đặt
trên WashConnect, đổi lúc nào kiosk tự nhận lúc đó, không phải tới trạm.

1. Trên kiosk, ở ô **Cách nối với máy rửa**, chọn **Lấy theo cấu hình trạm trên WashConnect**. Khi chưa nhận được cấu hình thì khoang chưa bán.
2. Trên WashConnect, đặt `kiosk.station` trong cấu hình của từng thiết bị: `driver`, `plcHost`, `plcPort`, `camera`...
   (Danh sách đầy đủ ở [specs/03-hop-dong-api.md](../specs/03-hop-dong-api.md).) Hiện WashConnect mới nhận qua API, chưa có ô để điền trên trang quản trị.
3. Khoảng 30 giây sau kiosk tự đổi, nếu đang có khách thì đợi xong lượt. Mở bảng quản trị, mục **Liên kết** để xem đã đúng chưa.

Mục nào WashConnect đặt thì ô đó trong Cài đặt bị khóa. Mục nào không đặt thì vẫn gõ tại máy như Bước 5. Cấu hình sai thì kiosk giữ
cấu hình đang chạy và báo lý do ở bảng Liên kết thiết bị.

## Bước 5. Nối với máy rửa

Việc đấu dây và cấu hình PLC do kỹ thuật viên của hãng máy làm, theo tài liệu [BANG-THANH-GHI-PLC.md](BANG-THANH-GHI-PLC.md). Hãy gửi họ file đó.

Máy rửa cần cho kiosk biết tối thiểu: **máy sẵn sàng, đang rửa, rửa xong, lỗi**, và nên có **xe đúng vị trí** cùng **xe đã ra**.

Sau khi kỹ thuật viên cho bạn địa chỉ IP:

1. Cắm Android box và tủ điều khiển máy rửa vào cùng một bộ chia mạng (switch/router).
2. Bảng quản trị, **Cài đặt**, mục nối với máy rửa:
   - Máy có PLC hỗ trợ Modbus: chọn **PLC qua Modbus TCP**, điền IP và cổng (thường là 502).
   - Máy chỉ có nút bấm: chọn **Module relay/I-O**, điền IP của module và số relay của từng chương trình. Nên điền cả ngõ vào
     **"xe đúng vị trí"**: có ngõ này kiosk mới biết lúc xe ra khỏi khu rửa (xem Cách 2 trong bảng thanh ghi).
3. Lưu. Trong bảng quản trị, máy rửa phải hiện **Sẵn sàng**.
4. Ở mục **Khoang rửa** (Mô hình 1 là **Máy rửa**), phần **Chạy thử máy**, bấm số 1 khi không có xe để xem máy có chạy đúng không.

### Khoang tự rửa và máy nhận tiền giấy (bỏ qua nếu trạm không có)

Điền ở phần tự rửa và tiền mặt trong mục **Cài đặt** của bảng quản trị:

| Ô cài đặt | Điền gì |
| --- | --- |
| Module I-O, tự rửa: chức năng:relay | Chỉ khi nối qua module relay: relay nào bật chức năng nào, ví dụ `WATER:4,FOAM:5`. Nối qua PLC thì để trống |
| Máy nhận tiền giấy | **Có** nếu trạm lắp máy nhận tiền giấy nối vào PLC hoặc module I-O |
| Mỗi xung của máy nhận tiền = bao nhiêu đồng | Theo cài đặt của máy nhận tiền, thường là `10000` |
| Module I-O: relay cho phép nhận tiền | Số relay nối chân cho phép nhận tiền của máy nhận tiền, `-1` nếu không có |
| Module I-O: thanh ghi đếm xung tiền | Số thanh ghi đếm xung của module, `-1` nếu không có |
| Module I-O: loại thanh ghi đếm | Theo tài liệu của module: Input register (3xxxx) hoặc Holding register (4xxxx) |

Kiosk chỉ bán gói tự rửa khi mọi chức năng mà quy trình cần (nước, xà phòng...) đều đã nối. Thiếu chức năng nào thì gói đó tự ẩn.

**Thử khoang tự rửa khi không có xe:** để Địa chỉ máy chủ = `demo` nhưng chọn cách nối là PLC hoặc module thật. Bán một lượt
Tự rửa, ở màn hình trả tiền bấm nút đỏ **THỬ** và nhập PIN, rồi bấm BẮT ĐẦU RỬA. Xem nước và xà phòng có bật, tắt đúng lúc
như trên màn hình không. Kỹ thuật viên phải kiểm tra thêm: rút dây mạng của kiosk khi nước đang chảy thì nước phải tự tắt
trong khoảng 10 giây.

## Bước 5b. Camera nhận diện biển số (không bắt buộc)

Nhận diện xe là **bước 1** trên màn hình kiosk (thanh bước: 1. Nhận diện xe, 2. Xác nhận, 3. Chọn dịch vụ, 4. Thanh toán, 5. Rửa xe, 6. Xong, xe ra). Màn hình
chờ mời khách chạy xe vào. Có camera đọc biển số (ANPR) ở lối vào thì khách **không phải nhập biển số** và không phải chạm để bắt
đầu: xe vừa vào, camera đọc được biển số là kiosk hiện biển số, khách chỉ cần bấm **Xác nhận**.

| Camera đọc được | Kiosk làm gì |
| --- | --- |
| Biển số của khách quen (đã đăng ký trên WashConnect) | Chào **"Xin kính chào quý khách NGUYEN V. A."** (tên đã che) kèm biển số, rồi mời chọn Tự rửa hay Rửa tự động |
| Biển số chưa đăng ký | Trạm để `optional`: khách bấm **Xác nhận** rồi chọn dịch vụ, trả tiền, rửa như bình thường. Khách muốn thì bấm **Lưu xe vào app (không bắt buộc)**. Trạm để `required` (mặc định của WashConnect): khách phải **đăng ký họ tên chủ xe và số điện thoại** mới đi tiếp được. Khách bấm **Đăng ký và tiếp tục** là đồng ý cho trạm lưu, lần sau xe đó là khách quen |
| Biển số nhưng chưa chắc chắn | Màn hình xác nhận có thêm dòng nhắc so lại với biển số trên xe. Khách bấm **Xác nhận**, hoặc **Sửa biển số** rồi sửa bằng bàn phím trên màn hình |
| Không đọc được (không có camera, camera hỏng, mất mạng) | Khách chạm để bắt đầu: kiosk hiện "Đang nhận diện biển số xe" và vẫn chờ camera. Khách bấm **Nhập biển số** để gõ biển số ngay ở bước 1. Kiosk chưa biết biển gõ tay đã đăng ký chưa: nếu chưa, WashConnect báo lúc thanh toán và kiosk mời đăng ký trước khi thu tiền. Chỉ khi trạm không bắt buộc thông tin chủ xe thì khách mới bỏ qua được biển số |

Sau đó khách chọn Tự rửa hay Rửa tự động, chọn gói rồi trả tiền như bình thường. Xe đi ra không làm kiosk tự chuyển bước, vì
WashConnect chỉ báo cho kiosk các lần đọc ở chiều xe vào.

**Phần mềm không tự đọc biển số từ camera thường.** Cần camera ANPR, tức là loại tự đọc được biển số (dòng ANPR/LPR của
Hikvision, Dahua), và phải hỏi người bán xác nhận camera đọc được biển số **Việt Nam**, gồm cả biển xe máy nếu trạm rửa xe máy. Camera
thường chỉ dùng được khi có thêm một máy chạy phần mềm đọc biển số gửi kết quả về màn hình.

**Xe vào làn là quy trình tự chạy.** Mô hình 1: camera đọc biển số thì màn hình tự sang chọn dịch vụ. Mô hình 2, mỗi khoang một camera: xe vào làn
nào thì màn hình tự mở gói của khoang đó, không hỏi chọn khoang; nhiều xe cùng vào thì mời lần lượt. Mô hình 2 với một camera ở lối vào
chung: màn hình tự mở danh sách gói và khách chọn khoang trước khi trả tiền. Xe vào khi khách trước chưa xong thì được nhớ và mời khi tới lượt.
Khách vẫn phải chọn gói và trả tiền. Khoang tự rửa thì khách bấm Bắt đầu; máy rửa tự động tự chạy khi đã nhận tiền.

Cài camera:

1. Lắp camera cùng mạng nội bộ với màn hình và đặt IP cố định cho cả hai. Mỗi khoang một camera nhìn vào đầu xe. Mô hình 2 cũng dùng được một camera ở lối vào chung.
2. Trên màn hình: bảng quản trị, **Cài đặt**, điền IP camera của từng khoang (hoặc camera lối vào chung), rồi lưu.
3. Mở bảng quản trị, mục **Liên kết**, ghi lại địa chỉ hiện ở cuối bảng, ví dụ `http://192.168.1.50:8099/`.
4. Trên trang cài đặt của camera, điền địa chỉ đó. Hikvision: mục HTTP Listening (hoặc Alarm Server). Dahua: mục ITSAPI (hoặc Platform Server), điền IP và cổng. Tên mục có thể khác theo đời camera.
5. Cho một xe đỗ trước camera. Màn hình tự chuyển bước, và mục **Liên kết** ghi biển số vừa đọc ở đúng khoang đó.
6. Thử ít nhất 50 xe, cả ban ngày, ban đêm và lúc trời mưa, ghi lại bao nhiêu xe đọc đúng, trước khi mở cho khách.

### Kiểm tra liên kết từng khoang

Bảng **Liên kết thiết bị** cho biết mỗi khoang đang nối với khoang nào trên WashConnect, tủ điều khiển nào và camera nào. Dấu đỏ là nối sai hoặc mất
kết nối. Hai khoang trùng khóa, trùng tủ hoặc trùng camera thì Cài đặt không cho lưu. Tủ điều khiển có ghi số khoang (thanh ghi 30014) mà khác số
khoang đã khai báo thì khoang đó tự khóa bán. Tủ không ghi số khoang thì người lắp phải bấm **Chạy thử chương trình** ở từng khoang và nhìn đúng máy chạy.

**Hỏi thông tin chủ xe hay không** là cài đặt của từng kiosk trên WashConnect (trường `ownerInfo` trong cấu hình thiết bị,
mục `kiosk`). Chưa cài gì thì WashConnect dùng **bắt buộc điền**.
**Nên đổi sang `optional` trước khi mở trạm**, để khách chưa có app vẫn rửa được ngay như ở các trạm tự phục vụ khác.

| Cài đặt | Kiosk làm gì với xe chưa đăng ký |
| --- | --- |
| `required` (mặc định) | Hỏi, không có nút Bỏ qua. Khách nhập tay một biển số chưa đăng ký (không có camera) thì sau khi bấm Thanh toán kiosk tự chuyển sang màn hình điền, điền xong mới hiện mã trả tiền. Khách chưa bị thu tiền |
| `optional` (khuyên dùng) | Không chặn khách. Chỉ hỏi khi khách tự bấm **Lưu xe vào app** |
| `off` | Không hỏi |

Kiosk không bao giờ hiện lại họ tên hay số điện thoại đầy đủ của khách. WashConnect bản cũ chưa có phần này thì kiosk không hỏi.

Thử khi chưa có camera: ở chế độ thử (Địa chỉ máy chủ = `demo`), vào bảng quản trị, mục **Khoang rửa**, phần **Máy giả lập**, bấm **Camera: khách quen**,
**Camera: xe mới** hoặc **Camera đọc chưa rõ**, rồi bấm **Về màn hình khách** để xem kiosk tự chuyển bước.

## Bước 5c. Trạm rửa nhiều loại xe (không bắt buộc)

Mặc định WashConnect chỉ bán gói cho **ô tô**. Trạm rửa cả xe máy, hoặc xe tải và xe khách, thì khai báo trong cấu hình thiết bị
trên WashConnect, mục `kiosk`, trường `vehicleTypes`, ví dụ `["motorcycle", "car"]` (xe máy và ô tô). Giá của từng loại xe đặt ở
bảng giá dịch vụ của WashConnect.

Khi đó kiosk hỏi khách **"Xe của quý khách là loại nào?"** rồi chỉ hiện hình thức và gói bán cho loại xe đó, với giá của loại xe đó.
Xe đã đăng ký thì WashConnect biết loại xe, kiosk không hỏi lại. Trạm chỉ bán một loại xe thì không có bước này.

## Bước 6. Khóa thiết bị thành kiosk

**Tự mở khi bật máy:** bấm nút Home của thiết bị, Android hỏi chọn ứng dụng màn hình chính, chọn **LocalWash Mô hình 1** (hoặc **2**) và **Luôn luôn**.
Từ đó bật máy lên là vào thẳng kiosk.

**Không cho màn hình tắt:** vào Cài đặt Android, Màn hình, Thời gian chờ: chọn "Không bao giờ" (hoặc dài nhất). Cài đặt, Pin: tắt "tối ưu hóa pin" cho ứng dụng này.

**Khóa cứng (không bắt buộc, nên làm khi mở cho khách):** khách sẽ không thoát ra Android được kể cả vuốt cạnh màn hình. Cần làm một lần, bằng máy tính:

1. Thiết bị phải **chưa đăng nhập tài khoản Google nào** (nếu có, vào Cài đặt, Tài khoản, xóa đi).
2. Trên thiết bị: Cài đặt, Giới thiệu, chạm 7 lần vào "Số bản dựng" để bật tùy chọn nhà phát triển; rồi bật **Gỡ lỗi USB**.
3. Nối thiết bị với máy tính bằng cáp USB. Trên máy tính đã cài công cụ `adb`, chạy đúng một lệnh:

   ```
   adb shell dpm set-device-owner vn.localwashconnect.kiosk.mohinh1/vn.localwashconnect.kiosk.app.AdminReceiver
   ```

   Màn hình cài bản Mô hình 2 thì thay `mohinh1` bằng `mohinh2`.

4. Mở lại ứng dụng. Từ giờ muốn ra Android phải vào bảng quản trị, mục **Cài đặt**, bấm **Thoát**.

## Dùng hằng ngày

| Việc | Cách làm |
| --- | --- |
| Mở bảng quản trị | Bấm **Quản trị** ở chân màn hình, nhập PIN. Không chạm gì 5 phút thì bảng tự đóng |
| Xem trạm hôm nay | Mục **Tổng quan**: việc cần xử lý, từng khoang, số lượt, tiền khách trả. Số liệu tính từ các lượt trên màn hình này, đối soát vẫn làm trên WashConnect |
| Tạm ngưng bán / mở lại | Mục **Khoang rửa**, **Tạm ngưng bán** / **Mở bán lại**. Mô hình 2 có thêm **Tạm ngưng cả trạm** ở Tổng quan |
| Máy báo lỗi, đã xử lý xong | Mục **Khoang rửa**, **Xóa lỗi máy** |
| Vừa đổi giá trên WashConnect | Tự cập nhật trong 5 phút, hoặc bấm **Tải lại giá** ở mục **Khoang rửa** |
| Xem các lượt gần đây | Mục **Lượt rửa**, lọc theo hôm nay hoặc các lượt đã trả tiền mà chưa rửa xong |
| Khách trả tiền mặt cho nhân viên | Khách đọc mã lượt trên màn hình (dạng `WC1234`). Nhân viên nhận tiền rồi xác nhận đã thu cho mã lượt đó trên WashConnect. Màn hình kiosk tự chuyển sang bước rửa |
| Lượt tự rửa bị kẹt (khách bỏ đi giữa chừng) | Mục **Khoang rửa**, **Kết thúc lượt**. Kiosk tắt hết thiết bị và đóng lượt |
| Khách tự rửa cần thêm giờ | Trên WashConnect, gia hạn công đoạn đang chạy. Đồng hồ trên kiosk dài thêm trong vài giây |
| Cập nhật phần mềm | Tải file APK mới ở trang Releases, cài đè lên (giữ nguyên cài đặt) |

## Màn hình báo "Tạm ngưng" nghĩa là gì

| Màn hình ghi | Nguyên nhân | Cách xử lý |
| --- | --- | --- |
| Mất kết nối với máy rửa | Dây mạng tới PLC lỏng, PLC tắt, sai IP | Kiểm tra dây và nguồn tủ điều khiển |
| Máy đang gặp sự cố | Máy rửa báo lỗi | Xử lý lỗi tại máy, rồi bấm Xóa lỗi máy |
| Máy đang dừng khẩn cấp | Có người bấm nút đỏ | Kiểm tra an toàn, nhả nút đỏ, rồi Xóa lỗi máy |
| Tạm ngưng nhận thanh toán | Mất Internet, không xác nhận được tiền | Kiểm tra Wi-Fi/4G. Kiosk tự bán lại khi có mạng |
| Tạm ngưng phục vụ | Nhân viên hoặc quản trị đã tạm ngưng | Mở bán lại ở bảng quản trị hoặc trên WashConnect |
| Xe phía trước đang ra khỏi khu rửa | Rửa tự động: máy đã rửa xong nhưng xe chưa rời khoang (máy còn báo HOÀN TẤT) | Mời xe ra. Kiosk tự bán lại khi máy báo sẵn sàng. Xe đã ra mà vẫn báo vậy thì kiểm tra cảm biến xe của máy |
| Trạm chưa có gói rửa nào dùng được với thiết bị này | Gói trên WashConnect cần chức năng chưa nối vào kiosk (ví dụ tự rửa mà chưa khai báo relay nước) | Kiểm tra mục 3 trong Cài đặt, hoặc quy trình của gói trên WashConnect |

## Khi khách đã trả tiền mà không rửa được

Kiosk tự báo về WashConnect; máy chủ ghi một khoản **credit** kèm số điện thoại hoặc biển số khách đã nhập.
Màn hình hiện mã lượt (dạng `WC1234`) và hotline. Quản trị viên xem và hoàn tiền trong WashConnect.

Tiền mặt cũng vậy: máy nhận tiền giấy **không thối tiền**. Khách đút thừa, hoặc đã đút một phần rồi hủy, thì số tiền máy đã nhận
được ghi có cho khách theo mã lượt. Màn hình nói rõ số tiền và mã lượt để khách đọc cho nhân viên.

## An toàn

Phần mềm kiosk không thay thế nút dừng khẩn cấp. Nút đỏ E-Stop phải nối thẳng vào mạch an toàn của máy rửa, và cần kỹ sư tự động hóa
kiểm tra an toàn trước khi mở cho khách.
