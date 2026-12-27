# Yêu cầu và tiêu chí nghiệm thu

Cột "Kiểm" ghi `tự động` (có kiểm thử trong `android/app/src/test` hoặc `web-preview/test`, nhắc mã yêu cầu trong chú thích hoặc tên kiểm thử) hoặc `tay` (kiểm trên thiết bị thật hoặc xem bằng mắt theo hướng dẫn).

## Đồng bộ cấu hình từ WashConnect

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| CFG-01 | Gói, giá, quy trình, tên công đoạn, số giây của từng công đoạn và cách trả tiền đều lấy từ `GET /device/config`. Kiosk không viết cứng tên công đoạn hay thời gian nào | Đổi tên và số giây một công đoạn trong cấu hình thì màn hình và bộ đếm của lượt sau đổi theo | tự động |
| CFG-02 | Kiosk tự tải lại khi `configVersion` đổi. Cấu hình mới chỉ áp dụng cho lượt sau; lượt đang chạy giữ quy trình đã chụp lúc tạo lượt | Đổi cấu hình giữa lúc đang rửa thì lượt đó vẫn chạy số giây cũ | tự động |
| CFG-03 | Máy chủ đời cũ chưa trả `workflows` thì kiosk vẫn bán rửa tự động như trước, tên bước lấy từ danh sách `steps` của gói | Cấu hình không có `workflows`: trả tiền xong máy vẫn rửa và lượt hoàn tất | tự động |
| CFG-04 | Kiosk chỉ bán gói mà thiết bị tại trạm làm được: gói có công đoạn cần một chức năng (ví dụ `WATER`) chưa khai báo trên kiosk thì không hiện | Quy trình cần chức năng lạ: gói đó không có trong danh sách bán | tự động |

## Chọn hình thức rửa

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| MODE-01 | Khi cấu hình có gói của cả Tự rửa và Rửa tự động, kiosk hỏi khách chọn hình thức trước khi chọn gói. Chỉ có một hình thức thì bỏ qua bước này | Trạng thái gửi cho giao diện liệt kê đúng các hình thức, mỗi gói mang hình thức và quy trình của nó | tự động |
| MODE-02 | Gói thuộc quy trình nào thì lượt chạy đúng quy trình đó. Kiosk gửi `workflowCode` khi tạo lượt và dùng danh sách công đoạn máy chủ trả về làm bản chụp của lượt | Chọn gói tự rửa: yêu cầu tạo lượt có `workflowCode` của gói | tự động |

## Nhận diện biển số (ANPR)

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| ANPR-01 | Khi rảnh và đang mở bán, kiosk hỏi máy chủ biển số mới nhất của làn mình, không quá 3 giây một lần, và hiện lời chào kèm biển số | Có biển số mới thì trong 6 giây màn hình chờ hiện biển số và tên khách đã che | tự động |
| ANPR-02 | Kiosk gửi `anprEventId` và `plateSource` = `anpr`, `anpr_corrected` hoặc `manual`. Khách chỉ sửa biển số khi camera đọc sai | Giữ nguyên thì gửi `anpr`; sửa thì gửi `anpr_corrected` kèm biển số khách xác nhận | tự động |
| ANPR-06 | Camera đọc được biển số thì kiosk tự chuyển sang bước xác nhận biển số; khách xác nhận xong thì điền thông tin chủ xe nếu chưa đăng ký, nếu không thì chọn dịch vụ, và không hỏi nhập biển số nữa. Không đọc được thì khách nhập biển số ngay ở bước nhận diện xe (ANPR-08) | Có biển số mới: giao diện rời màn hình chờ sang bước xác nhận (FLOW-02), không có bước nhập biển số, lượt tạo ra mang biển camera đọc với `plateSource` = `anpr` | tự động |
| ANPR-07 | Camera đọc không chắc chắn (`needsConfirmation`): màn hình xác nhận nhắc thêm khách so lại với biển số trên xe, sai thì cho sửa | Biển cần xác nhận: trạng thái gửi cho giao diện có `needsConfirmation`; sửa thì lượt gửi `anpr_corrected` | tự động |
| ANPR-08 | Nhận diện xe là bước đầu tiên. Thanh bước theo FLOW-01. Màn hình chờ mời khách chạy xe vào và nói camera tự đọc biển số. Khách chạm màn hình khi camera chưa đọc: màn hình "Đang nhận diện biển số xe", camera đọc được thì tự đi tiếp. Có nút "Nhập biển số" để gõ tay khi camera không đọc được; máy chủ báo chưa có camera thì mời gõ biển số luôn. Chỉ được bỏ qua biển số khi trạm không bắt buộc thông tin chủ xe. Đã có biển số thì không hỏi lại ở bước thanh toán | Chạm bắt đầu khi chưa có biển số: chưa vào chọn dịch vụ mà ở màn hình nhận diện; camera đọc thì sang bước sau; gõ tay thì sang chọn dịch vụ và lượt gửi `manual`; bắt buộc thì không có nút bỏ qua; trạng thái gửi cho giao diện có `anpr` = false khi máy chủ chưa có camera | tự động |
| ANPR-09 | Khách quen (biển camera đọc đã đăng ký): màn hình chọn dịch vụ mở đầu bằng "Xin kính chào quý khách" kèm tên đã che và biển số. Khách mới đăng ký xong: chào bằng họ tên vừa điền, che như tên khách quen (TRAN THI BINH thành TRAN T. B.). Biển khách tự gõ (chưa biết đã đăng ký chưa): chào kèm biển số, không có tên | Khách quen: có "Xin kính chào quý khách", tên đã che và biển số trước câu hỏi tự rửa hay rửa tự động. Đăng ký xong: có họ tên vừa điền đã che | tự động |
| ANPR-10 | Chế độ thử (máy chủ `demo` trên thiết bị, hoặc bản thử trên web) không có camera thật, nên giả định camera đọc được biển số (chủ trạm yêu cầu ngày 06/12/2026). Ở màn hình "Đang nhận diện biển số xe", camera giả lập tự đọc một biển số sau 2 giây, lần lượt khách quen 51K-123.45 rồi xe chưa đăng ký 30A-999.99. Màn hình ghi rõ đây là chế độ thử và có nút đỏ "THỬ" để chọn ngay biển nào. Máy chủ thật không bao giờ nhận biển số giả | Chế độ thử: chạm bắt đầu, chưa tới 2 giây thì vẫn chờ, đủ 2 giây thì sang lời chào khách quen; lần sau sang màn hình đăng ký xe 30A-999.99. Agent nối máy chủ thật từ chối lệnh giả lập | tự động |
| ANPR-03 | Không có ANPR (máy chủ chưa hỗ trợ, camera hỏng, mất mạng) không được chặn bán hàng | Máy chủ trả 404 thì kiosk vẫn bán, khách nhập tay, gửi `manual` | tự động |
| ANPR-04 | Một lần nhận diện chỉ dùng cho một lượt và hết hiệu lực sau 180 giây (xe đang chờ tới lượt: ANPR-14) | Sau khi đã dùng, biển số đó không hiện lại cho xe sau | tự động |
| ANPR-05 | Kiosk không hiển thị tên đầy đủ hay số điện thoại đầy đủ của khách | Kiosk chỉ hiện trường `displayName` máy chủ đã che | tay |
| ANPR-11 | Xe đang được phục vụ hoặc vừa rửa xong đang chạy ra thì không được chào như khách mới, dù camera đọc lại biển số | Trong 2 phút sau lượt đã trả tiền, biển số đó không hiện lại; xe khác vẫn được chào | tự động |
| ANPR-12 | Lượt gắn với đúng lần đọc mà khách đang dùng, không phải lần đọc mới nhất. Khách mua ở khoang khác khoang có camera thì lần đọc được ghi cho khoang đã chọn trước khi tạo lượt. Khách tự gõ thì gửi `manual`, không lấy lần đọc của xe khác | Xe sau vào khi khách trước đang chọn gói: lượt vẫn mang `anprEventId` của khách trước | tự động |
| ANPR-13 | Xe vào làn, camera đọc biển số là màn hình tự sang bước xác nhận, khách không phải chạm bắt đầu (chủ trạm yêu cầu ngày 25/12/2026). Mô hình 2: xe đứng ở làn nào thì chỉ thấy gói và giá của khoang đó, bỏ bước chọn khoang, có nút Đổi khoang. Khoang đó hỏng thì mời sang khoang khác. Nhiều xe cùng chờ thì mời lần lượt, xe tới trước mời trước | Xe vào làn 2: màn hình tự mời xác nhận, bấm xong là tới bảng dịch vụ của khoang 2, trả tiền xong khoang 2 chạy; xe ở làn 3 được mời sau đó mà không ai phải chạm | tự động |
| ANPR-14 | Xe vào làn khi khoang hoặc màn hình còn bận với khách trước thì được nhớ và tự mời khi tới lượt. Nhớ tối đa 15 phút khi khoang đang rửa, 10 phút khi chờ màn hình dùng chung | Khách trước rửa lâu hơn 180 giây: khoang vừa trống là mời xe đang chờ | tự động |

## Hai file cài đặt và cấu hình trạm từ WashConnect

Chủ trạm yêu cầu ngày 25/12/2026. Hai file APK đóng gói từ cùng một mã nguồn nên lỗi sửa một lần là cả hai mô hình đều được sửa. Người lắp chỉ gõ địa chỉ máy chủ, khóa thiết bị của từng khoang và mã PIN; tủ điều khiển và camera do quản trị đặt trên WashConnect.

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| APK-01 | Mỗi mô hình một file APK, mô hình cố định theo file, không đổi được trong Cài đặt. Hai file cài được cùng lúc trên một máy để thử | `localwashconnect-mohinh1.apk` luôn là màn hình riêng, `localwashconnect-mohinh2.apk` luôn là màn hình dùng chung | tay |
| APK-02 | Mỗi lần đóng gói phải chạy thử đúng hai file đó trên máy Android giả lập: cài, nhận cấu hình trạm, camera đọc biển số, trả tiền, tủ giả chạy hết chu trình | Bước "Chạy thử hai file APK" trong GitHub Actions xanh, có ảnh chụp màn hình từng bước | tay |
| STC-01 | Kiosk lấy cấu hình trạm ở `device.configuration.kiosk.station` trong `GET /device/config`. Mục WashConnect có đặt thì dùng, mục không đặt thì theo Cài đặt tại máy. Mô hình 2: mỗi khoang lấy từ thiết bị của khoang đó | Đặt tủ và camera cho 2 khoang trên WashConnect: kiosk nối đúng tủ của từng khoang | tự động |
| STC-02 | Quản trị đổi cấu hình trạm thì kiosk tự nhận, không cần tới máy. Đang có khách thì đợi xong lượt mới đổi | Đổi địa chỉ tủ lúc khách đang trả tiền: chỉ đổi sau khi lượt kết thúc | tự động |
| STC-03 | Cấu hình sai (trùng tủ, trùng camera, sai dạng địa chỉ, thiếu tủ) thì từ chối cả gói, giữ cấu hình đang chạy, báo rõ ở bảng Liên kết thiết bị. WashConnect không bật được máy giả lập | Hai khoang trùng tủ: không áp dụng mục nào | tự động |
| STC-04 | Mục WashConnect đang đặt thì ô đó trong Cài đặt bị khóa và ghi "WashConnect đặt" | Mở Cài đặt sau khi nhận cấu hình: ô IP của tủ không sửa được | tay |
| STC-05 | WashConnect ghi mô hình khác với file đang cài thì báo và không áp dụng | Đặt `shared` cho máy cài bản Mô hình 1: báo rõ | tự động |
| STC-06 | Chọn "Lấy theo cấu hình trạm trên WashConnect" mà WashConnect chưa đặt thì khoang không bán, không bao giờ chạy bằng máy giả lập | Chưa có cấu hình tủ: `salesOpen` = false, không tạo được lượt | tự động |

## Trang quét biển số (bản thử)

Chủ trạm yêu cầu ngày 25/12/2026. Trang này đọc biển số thật bằng camera hoặc ảnh ngay trong trình duyệt, rồi cho màn hình kiosk của từng mô hình chạy tiếp. Máy chủ, tiền và máy rửa vẫn giả lập. Trên trạm thật, biển số do camera ANPR đọc (CAM-01..06); mã đọc biển của trang này không nằm trong APK.

| Mã | Yêu cầu | Tiêu chí chấp nhận | Kiểm tra |
|---|---|---|---|
| SCAN-01 | Chỉ nhận chữ đúng kiểu biển số Việt Nam. Biển xe máy hai dòng được ghép lại | 59-X1 ở trên và 123.45 ở dưới thành 59X112345; chữ khác trong hình bị bỏ qua | tự động |
| SCAN-02 | Đọc chưa chắc thì khách phải xác nhận: mạng đọc dưới 90 điểm, phải sửa chữ theo vị trí, thiếu số sau dấu chấm | "3OA-612.35" ra 30A61235 với tối đa 70 điểm; "43LD-551.2" không được coi là chắc chắn | tự động |
| SCAN-03 | Nhiều xe trong hình thì lấy xe gần nhất (biển to nhất) | Hai biển trong một hình: biển to đứng đầu | tự động |
| SCAN-04 | Biển quét được đi vào đúng làn đã chọn và quy trình của mô hình đó tự chạy tiếp (như ANPR-13) | Mô hình 2, làn 2: xe hiện ở khoang 2, khoang khác không có; dưới 90 điểm thì có `needsConfirmation` | tự động |
| SCAN-05 | Camera trực tiếp: hai khung hình liền nhau đọc giống nhau mới nhận; xe đứng yên không bị gửi lại, xe đi 5 giây rồi quay lại thì được nhận | Đọc một lần chưa gửi, lần hai gửi, các lần sau không gửi cho tới khi mất biển đủ 5 giây | tự động |
| SCAN-06 | Trang quét biển số cho thấy từng xe đang ở phần nào: đọc biển số, tiếp khách, rửa xe | Lượt đang chờ trả tiền là phần tiếp khách; đang rửa là phần rửa xe; hết hạn hoặc máy lỗi thì báo lượt không thành | tự động |
| SCAN-07 | "Chạy trọn quy trình" đưa xe mẫu vào làn, camera đọc thật, rồi tự bấm đúng các nút khách sẽ bấm, không đi tắt bước nào. Mô hình 2 cho xe thứ hai vào khi xe thứ nhất đang rửa | Luôn bấm Xác nhận trước khi chọn dịch vụ; không bao giờ bấm nút hủy hoặc dừng máy | tự động |
| WEB-01 | Bản web: mỗi mô hình một trang riêng, dùng đúng các file giao diện trong APK | Trang nào cũng nạp đủ file của ứng dụng, thêm bộ đọc biển số; không có nút sang mô hình kia | tự động |
| WEB-02 | Bản web: ô hình lúc chờ xe là hình trực tiếp từ camera, lúc xác nhận là ảnh xe vừa chụp có khung quanh biển số | Các bước sau trở lại hình của ứng dụng; phần cắt luôn chứa trọn biển số | tự động |
| WEB-03 | Bản web Mô hình 1: chọn màn hình đặt ở khoang nào, lần sau mở lại vẫn nhớ | Chọn khoang 5 thì đầu trang ghi KHOANG 5 | tự động |
| WEB-04 | Bản web Mô hình 2: camera đặt ở lối vào chung hoặc ở từng làn | Lối vào chung: khách chọn khoang sau khi chọn gói; xe đang được phục vụ thì không mời lại | tự động |
| WEB-10 | Khung "App của khách" trên bản web: xe có trong app thì hiện từng bước từ lúc vào trạm tới lúc rửa xong; ghi rõ là xem trước, app thật chưa báo theo thời gian thực | Xe chưa có trong app thì khung không hiện gì; một lượt chỉ thành một dòng lịch sử | tự động |

## Loại xe

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| VEH-01 | Trạm bán gói cho nhiều loại xe (xe máy, ô tô, xe tải và xe khách): kiosk hỏi "Xe của quý khách là loại nào?" trước khi chọn hình thức, chỉ hiện hình thức và gói bán cho loại xe đó với giá của loại xe đó, và luôn gửi `vehicleType` khi tạo lượt. Trạm chỉ bán một loại xe thì không hỏi | Xe máy chỉ thấy gói tự rửa giá xe máy; lượt tạo với đúng `vehicleType`, máy chủ không báo lệch giá; trạm chỉ rửa ô tô không có bước hỏi loại xe | tự động |
| VEH-02 | Camera đọc biển xe đã đăng ký thì loại xe lấy từ máy chủ, kiosk không hỏi lại. Xe chưa đăng ký: khách chọn loại xe, máy chủ ghi xe mới đúng loại đó | Biển xe máy đã đăng ký vào thẳng gói tự rửa của xe máy; xe mới được ghi đúng loại khách chọn | tự động |

## Thông tin chủ xe

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| OWNER-01 | Biển số camera đọc chưa đăng ký (máy chủ trả `customer` rỗng) và trạm để `required`, hoặc khách tự bấm "Lưu xe vào app": kiosk mời điền họ tên chủ xe và số điện thoại, rồi gửi `owner` kèm yêu cầu tạo lượt để máy chủ tạo khách và xe. Khách quen thì không hỏi | Biển chưa đăng ký: yêu cầu tạo lượt có `owner` với họ tên, số điện thoại, `consent` = true. Biển đã đăng ký: không có `owner` | tự động |
| OWNER-02 | Hỏi hay không, bắt buộc hay được bỏ qua theo `ownerInfo` trong cấu hình (`off`, `optional`, `required`). Thiếu trường này (máy chủ chưa hỗ trợ) thì coi là `off`: không hỏi và không gửi. `optional` không chặn khách: chỉ hỏi khi khách tự bấm. Khuyên dùng `optional`, vì các trạm tự phục vụ ở Việt Nam không hỏi họ tên trước khi rửa | `required`: chọn gói khi chưa điền bị từ chối. `off`: có điền cũng không gửi `owner` | tự động |
| OWNER-03 | Họ tên 2 đến 60 ký tự chữ in hoa không dấu và dấu cách, số điện thoại di động 10 số bắt đầu bằng 0. Sai thì báo ngay trên màn hình, không gửi | Số điện thoại sai hoặc họ tên quá ngắn: chọn gói bị từ chối kèm lý do | tự động |
| OWNER-05 | Bắt buộc mà khách nhập tay biển số chưa đăng ký (kiosk không biết trước): máy chủ trả `OWNER_REQUIRED`, kiosk tự chuyển sang màn hình điền thông tin chủ xe rồi tạo lại lượt, giữ nguyên gói và số điện thoại đã nhập. Máy chủ không nhận thông tin đã điền (`OWNER_INVALID`) thì cũng mời sửa, không bỏ qua. Chưa thu tiền | Lượt dừng ở `ERROR` với `failReason` = `OWNER_REQUIRED` hoặc `OWNER_INVALID`, chưa có mã thanh toán; giao diện sang màn hình điền mà khách không phải bấm gì; điền xong thì tạo được lượt có `owner`. Lượt không có biển số không bị hỏi | tự động |
| OWNER-04 | Màn hình ghi rõ trạm lưu họ tên, số điện thoại, biển số để làm gì. Khách bấm "Đăng ký và tiếp tục" mới gửi. Kiosk không hiện lại họ tên, số điện thoại đầy đủ | Xem màn hình trên thiết bị | tay |

## Khách quen và khách vãng lai

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| RET-01 | Xe từng rửa xong tại màn hình này: màn hình xác nhận biển số có nút "Xác nhận, rửa như lần trước" kèm tên gói và giá hôm nay, bấm một lần là sang trả tiền. Gói không còn bán thì không mời | Rửa xong gói A, lần sau camera đọc lại biển đó thì mời gói A; lượt hủy không tính; vẫn có nút chọn gói khác | tự động |
| RET-02 | Rửa xong, xe có trong app thì màn hình báo lượt rửa đã có trong app; xe chưa có thì chỉ mời thêm biển số vào app | `session.registered` đúng cho cả hai loại xe | tự động |
| RET-03 | Khách chưa có app: xác nhận biển số rồi chọn gói, trả tiền, rửa như bình thường, không bắt đăng ký (khi trạm để `optional` hoặc `off`) | Từ lúc camera đọc tới lúc trả tiền không có màn hình điền họ tên | tự động |

## Bán hàng

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| SALE-01 | Khách chọn 1 gói và tùy chọn. Tổng tiền = giá gói + giá tùy chọn, gửi lên máy chủ để đối chiếu | Gói 70.000 + rửa gầm 20.000 thì lượt có số tiền 90.000 | tự động |
| SALE-02 | Chỉ bán khi: có cấu hình, máy rửa sẵn sàng, còn kết nối máy chủ, không bị tạm ngưng | Máy lỗi hoặc bị tạm ngưng thì chọn gói bị từ chối kèm lý do | tự động |

## Thanh toán

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| PAY-01 | Chỉ máy chủ xác nhận tiền. Kiosk không tự chuyển sang "đã trả" | Chưa có xác nhận thì phiên đứng ở chờ trả tiền dù chờ bao lâu | tự động |
| PAY-02 | Hết hạn mã QR mà chưa trả thì kiosk hủy lượt trên máy chủ | Phiên chuyển EXPIRED | tự động |
| PAY-03 | Khách đổi được phương thức trả trong lúc chờ | Đổi sang ví khác thì hiện mã QR của ví đó | tự động |
| PAY-04 | Hủy mà máy chủ báo đã trả (409) thì tiếp tục luồng rửa | Khách vẫn được rửa | tự động |
| PAY-05 | Khách bấm Hủy khi chưa trả thì lượt bị hủy, không trừ tiền | Phiên chuyển CANCELLED | tự động |
| PAY-06 | Mã VietQR đúng chuẩn, có số tiền và nội dung cố định | Mã kiểm tra CRC đúng; chứa số tiền và nội dung | tự động |
| PAY-07 | Chỉ ở chế độ thử mới có nút giả lập tiền về; nối máy rửa thật thì nút này đòi PIN | Máy chủ thật: không có nút | tay |
| PAY-08 | Ở chế độ thử, mã QR trên màn hình không được là mã chuyển khoản thật, để không ai quét nhầm mà mất tiền | Mã QR thử chỉ là chữ mẫu mang dòng "CHE DO THU", không theo chuẩn VietQR | tự động |

## Rửa xe (chung và rửa tự động)

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| WASH-01 | Rửa tự động: chỉ ra lệnh chạy khi phiên đã trả và máy sẵn sàng. Ghi SQLite trước khi gửi | Sau xác nhận tiền, máy nhận đúng chương trình và tùy chọn | tự động |
| WASH-02 | Gửi `wash.started` khi máy bắt đầu, `wash.completed` khi máy báo xong. Lượt đóng ngay, không kiểm tra | Hai sự kiện có trong hàng đợi và được máy chủ nhận | tự động |
| WASH-03 | Máy lỗi hoặc dừng khẩn cấp sau khi khách đã trả: phiên FAULTED, gửi `wash.faulted` | Tạo lỗi giữa lúc rửa thì có `wash.faulted` và `machine.error` | tự động |
| WASH-04 | Đã trả mà quá hạn xe không vào vị trí: phiên ABANDONED, gửi `wash.abandoned` | Xe không vào thì có `wash.abandoned` | tự động |
| WASH-05 | Chỉ bán lượt mới khi máy báo sẵn sàng (xe trước đã ra) | Sau khi rửa xong, kiosk mở bán lại khi máy về sẵn sàng | tự động |
| REC-01 | Mất điện giữa lúc rửa: bật lại đọc phiên dở, đối chiếu với máy, hoàn tất lượt | Dừng agent giữa lúc rửa, khởi động lại thì phiên về COMPLETED | tự động |
| EVT-01 | Sự kiện nằm trong hàng đợi trên thiết bị tới khi máy chủ nhận | Sau một lượt, hàng đợi về 0 | tự động |
| EVT-02 | Máy chủ từ chối cả lô sự kiện (400, ví dụ máy chủ chưa biết một loại sự kiện): kiosk gửi lại từng sự kiện một, bỏ sự kiện vẫn bị từ chối và ghi nhật ký, để hàng đợi không bị chặn | Máy chủ giả chưa biết `vehicle.exited`: hàng đợi vẫn về 0, sự kiện gửi sau đó vẫn tới máy chủ | tự động |
| API-01 | Mọi yêu cầu kiosk gửi WashConnect đúng hợp đồng API thiết bị: đúng tên trường, kiểu dữ liệu và giá trị cho phép. Mã lượt (`visitId` của sự kiện, `currentVisitId` của heartbeat) là số nguyên | Kiểm thử ghi lại mọi yêu cầu trong các luồng chính rồi kiểm từng trường theo luật của máy chủ. Kiểm thêm bằng chính bộ kiểm zod của máy chủ: `tools/check-contract.mjs` | tự động |
| RATE-01 | Màn hình rửa xong cho đánh giá 1 đến 5 sao, gửi `visit.rated` | Bấm 5 sao thì có sự kiện `visit.rated` | tự động |
| EXIT-01 | Rửa tự động xong mà xe chưa ra (máy còn giữ HOÀN TẤT): màn hình cảm ơn mời khách lái xe ra, xe ra lúc màn hình còn hiện thì báo "Xe đã ra khỏi khu rửa". Hết màn hình cảm ơn mà xe vẫn trong khoang thì không bán lượt mới, màn hình chính báo "Xe phía trước đang ra khỏi khu rửa". Tự rửa không chờ bước này (máy tự rửa không báo xe ra, giờ xe ra lấy từ camera cổng ra nếu có) | Máy giả lập giữ HOÀN TẤT: phiên COMPLETED có `exitPending`, sau đó `blockReason` là `exit_pending` và chọn gói bị từ chối. Xe ra thì mở bán lại | tự động |
| EXIT-02 | Khi chính kiosk thấy máy chuyển từ HOÀN TẤT sang SẴN SÀNG, kiosk gửi `vehicle.exited` (mã lượt, giờ xe ra, số giây chờ) sau `wash.completed`. Kiosk tắt đúng lúc xe ra thì không đoán giờ, chỉ ghi nhật ký | Máy chủ giả nhận `vehicle.exited` đúng lượt, sau `wash.completed`, và cập nhật giờ xe ra. Kiosk bật lại khi xe đã ra thì không có sự kiện này | tự động |
| EXIT-03 | Máy chỉ nối qua module nút bấm (Cách 2 của bảng thanh ghi) thì máy không tự giữ HOÀN TẤT. Có nối ngõ vào "xe đúng vị trí": kiosk giữ HOÀN TẤT tới khi ngõ này báo không còn xe liền 2 giây, rồi mới về SẴN SÀNG, mở bán và gửi giờ xe ra như EXIT-02. Không nối ngõ này: kiosk về SẴN SÀNG sau vài giây như trước nhưng không coi đó là giờ xe ra, không gửi `vehicle.exited`, màn hình không báo "xe đã ra" | Module giả: không có cảm biến thì rửa xong không có `vehicle.exited` và mở bán lại sau vài giây. Có cảm biến: xe còn ở vị trí thì vẫn chặn bán dù đã quá thời gian giữ cũ, xe rời vị trí thì có đúng một `vehicle.exited` | tự động |

## Tự rửa

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| SELF-01 | Sau khi máy chủ xác nhận tiền, kiosk chờ khách bấm Bắt đầu rồi mới chạy đồng hồ. Quá hạn không bấm: phiên ABANDONED, gửi `wash.abandoned` để máy chủ ghi credit | Trả tiền xong không bấm: hết hạn thì có `wash.abandoned`, không chức năng nào được bật | tự động |
| SELF-02 | Mỗi công đoạn chạy đúng số giây cấu hình, có đếm ngược. Công đoạn theo giờ hết giờ thì tự kết thúc và tự sang công đoạn sau | Quy trình mẫu chạy hết các công đoạn theo đúng thứ tự | tự động |
| SELF-03 | Công đoạn có thiết bị: kiosk bật đúng chức năng (`deviceFunction`) khi công đoạn chạy và tắt ngay khi công đoạn kết thúc, tạm dừng, hoặc lượt đóng. Không bao giờ bật hai chức năng cùng lúc. Lệnh bật kèm số giây tối đa để bộ điều khiển tự tắt nếu kiosk treo | Máy giả lập ghi nhận: nước bật ở công đoạn nước, xà phòng ở công đoạn xà phòng, tắt hết ở công đoạn thủ công và khi lượt xong | tự động |
| SELF-04 | Công đoạn thủ công chỉ kết thúc khi khách bấm, đồng hồ chỉ để nhắc. Quá giờ quá giới hạn (`overtimeLimitSeconds`) thì làm theo `timeoutAction` của cấu hình: sang công đoạn sau, kết thúc lượt, báo lỗi, hoặc chờ tiếp | Không bấm ở công đoạn chà cọ: hết giới hạn thì tự sang công đoạn sau | tự động |
| SELF-05 | Khách bấm "Sang bước tiếp" được khi đã qua thời gian tối thiểu của công đoạn (`minSeconds`). Khách không bấm xong được công đoạn loại `DEVICE` | Bấm sớm hơn thời gian tối thiểu thì bị từ chối, sau đó thì được | tự động |
| SELF-06 | Công đoạn cho phép tạm dừng: bấm Tạm dừng thì tắt chức năng và đứng đồng hồ, bấm Tiếp tục thì chạy tiếp phần còn lại. Tạm dừng quá 2 phút thì tự chạy tiếp | Tạm dừng rồi tiếp tục: thời gian còn lại không bị trừ phần đã dừng | tự động |
| SELF-07 | Mỗi lần bắt đầu, kết thúc, tạm dừng, tiếp tục một công đoạn, kiosk gửi `stage.started`, `stage.completed`, `stage.paused`, `stage.resumed` kèm đúng thời điểm và nguồn (`device` hoặc `customer`). Hết quy trình thì gửi `wash.completed` và đóng lượt | Sau một lượt tự rửa, hàng đợi có đủ các sự kiện theo đúng thứ tự | tự động |
| SELF-08 | Kiosk tự đếm giờ và tự tắt thiết bị kể cả khi mất mạng. Sự kiện nằm trong hàng đợi và được gửi bù khi có mạng lại | Ngắt máy chủ sau khi trả tiền: lượt tự rửa vẫn chạy hết, có mạng lại thì hàng đợi về 0 | tự động |
| SELF-09 | Bộ điều khiển báo lỗi, dừng khẩn, hoặc mất kết nối quá 20 giây khi đang tự rửa: tắt chức năng, phiên FAULTED, gửi `wash.faulted` | Tạo lỗi giữa lúc tự rửa thì có `wash.faulted` | tự động |
| SELF-10 | Mất điện giữa lúc tự rửa: khi bật lại kiosk tắt hết chức năng trước. Gián đoạn dưới 30 giây thì chạy tiếp theo mốc đã lưu, lâu hơn thì FAULTED để máy chủ ghi credit | Dừng agent giữa lúc tự rửa rồi bật lại ngay: lượt chạy tiếp và hoàn tất | tự động |
| SELF-11 | Nhân viên hoàn thành hoặc bỏ qua một công đoạn trên WashConnect thì kiosk làm theo trong vài giây | Máy chủ đánh dấu công đoạn thủ công đã xong bởi nhân viên: kiosk sang công đoạn sau | tự động |
| SELF-12 | Nhân viên kết thúc một lượt tự rửa đang kẹt ngay tại kiosk bằng menu nhân viên (cần PIN) | Thử trên thiết bị | tay |

## Rửa tự động theo quy trình

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| AUTO-01 | Trước lệnh chạy, kiosk gửi cho máy danh sách công đoạn và số giây của từng công đoạn lấy từ quy trình của lượt (bảng KẾ HOẠCH trong bảng thanh ghi) | Máy giả lập nhận đúng số công đoạn, mã chức năng và số giây | tự động |
| AUTO-02 | Màn hình hiện tên công đoạn theo quy trình. Kiosk gửi `stage.started` khi máy nhận lệnh (công đoạn đưa xe vào vị trí) và mỗi khi máy sang công đoạn mới | Sau một lượt, hàng đợi có `stage.started` của các công đoạn theo thứ tự | tự động |
| AUTO-03 | Máy báo xong là lượt đóng, không có bước nhân viên xác nhận xe ra. Khách không bấm xong được công đoạn nào của máy | Máy báo hoàn tất thì phiên COMPLETED và có `wash.completed` | tự động |
| AUTO-04 | Trạng thái công đoạn chỉ lấy từ máy. Máy không báo công đoạn đang chạy (ví dụ máy chỉ có nút bấm): màn hình ước tính công đoạn theo thời gian, ghi rõ là ước tính, không đánh dấu công đoạn nào đã xong, và kiosk không báo máy chủ là máy đã sang công đoạn mới. Máy báo xong cả chu trình thì mọi công đoạn mới tính là xong | Máy giả lập không báo công đoạn: trạng thái có `stepEstimated`, lúc đang rửa không công đoạn nào `done`, máy chủ chỉ nhận `stage.started` của công đoạn đưa xe vào và công đoạn đầu | tự động |

## Tiền mặt

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| CASH-01 | Chỉ hiện "Tiền mặt" khi cấu hình có `cash` và có ít nhất một cách nhận: nhân viên xác nhận, hoặc máy nhận tiền giấy đã khai báo trên kiosk | Cấu hình không có `cash` thì chọn tiền mặt bị từ chối | tự động |
| CASH-02 | Trả cho nhân viên: kiosk tạo yêu cầu trả `cash` rồi chờ máy chủ báo đã trả (nhân viên bấm Đã thu trên WashConnect). Kiosk không tự coi là đã trả | Chưa có xác nhận thì phiên đứng ở chờ trả tiền; có xác nhận thì sang bước rửa | tự động |
| CASH-03 | Máy nhận tiền giấy: mỗi lần tiền vào kiosk gửi `cash.inserted` kèm số tiền (lưu bền, không gửi trùng) và hiện tổng đã nhận. Chỉ sang bước rửa khi máy chủ báo đã trả | Đút 20.000 rồi 50.000 cho đơn 60.000: hai sự kiện, máy chủ báo đã trả, phiên sang bước rửa | tự động |
| CASH-04 | Máy nhận tiền chỉ được mở khi phiên đang chờ trả tiền. Tiền vào ngoài lúc đó vẫn được báo về máy chủ để đối soát. Đã có tiền giấy trong máy thì không đổi sang cách trả khác được | Tiền vào khi không có lượt: vẫn có `cash.inserted` không kèm lượt | tự động |
| CASH-05 | Hủy hoặc hết hạn khi đã đút một phần tiền: màn hình báo rõ số tiền máy đã nhận và mã lượt để khách được ghi có | Đút 20.000 rồi hủy: phiên CANCELLED, trạng thái gửi cho giao diện có số tiền đã nhận | tự động |

## Máy rửa

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| PLC-01 | Lệnh chỉ coi là đã nhận khi máy chép lại số thứ tự lệnh. Không gửi lại mù | Lệnh hợp lệ được xác nhận qua Modbus TCP | tự động |
| PLC-02 | Máy từ chối lệnh (đang lỗi) thì kiosk báo lỗi, không coi là đang rửa | Gửi lệnh khi máy lỗi thì nhận lỗi | tự động |
| PLC-04 | Bảng thanh ghi có thêm: bảng KẾ HOẠCH công đoạn, lệnh bật chức năng tự rửa kèm số giây tối đa, chức năng đang bật, bộ đếm xung của máy nhận tiền giấy | Ghi kế hoạch rồi lệnh chạy: máy giả lập chạy đúng kế hoạch và báo số thứ tự công đoạn | tự động |
| PLC-03 | Mất kết nối máy rửa quá 6 giây thì ngừng bán | Rút dây mạng PLC: màn hình báo tạm ngưng | tay |

## Nút bấm tại khoang (không bắt buộc)

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| BTN-01 | Khoang tự rửa có nút Bắt đầu và nút Tạm dừng nối vào PLC (30012, 30013 là bộ đếm số lần bấm). Bắt đầu: chạy lượt đã trả tiền, chạy tiếp khi đang tạm dừng, hoặc sang bước tiếp. Nút theo đúng luật của nút trên màn hình | Chưa trả tiền thì bấm không có tác dụng và không được nhớ lại; PLC khởi động lại làm bộ đếm về 0 thì không coi là khách bấm; cài đặt ghi không có nút thì bỏ qua hai thanh ghi | tự động |
| BTN-02 | Cài đặt ghi khoang có nút bấm thì màn hình chỉ khách bấm nút tại khoang, không hiện nút Bắt đầu trên màn hình | Màn hình sẵn sàng tự rửa không có nút, có chữ "bấm nút BẮT ĐẦU tại khoang" | tự động |

## Hai mô hình màn hình

Cùng một phần mềm, chọn mô hình lúc cài đặt. **Mô hình 1**: mỗi khoang một màn hình. **Mô hình 2**: một màn hình dùng chung cho
2 đến 8 khoang. Ở cả hai mô hình, một khoang là một thiết bị trên WashConnect, một Agent, một bộ điều khiển và một lượt rửa.

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| STA-01 | Mô hình 2: màn hình chờ hiện sơ đồ các khoang, tình trạng bằng chữ và thời gian còn lại, gọi xe đã trả tiền vào đúng khoang. Còn một khoang trống là còn bán. Mọi khoang đều có xe thì chưa mời khách, báo khoang nào trống sớm nhất | Khoang 1 hỏng thì khoang 2 vẫn bán; hết khoang trống thì không có nút bắt đầu | tự động |
| STA-02 | Gói của các khoang gộp thành một danh sách. Gói chỉ gắn với khoang bán đúng giá đó | Khoang để giá khác không được mời vào với giá của khoang kia | tự động |
| STA-03 | Khách chọn khoang trước khi trả tiền. Kiosk gợi ý sẵn một khoang trống, khách đổi được. Không còn khoang trống cho gói đã chọn thì không trả tiền được | Lượt tạo ở đúng khoang đã chọn; khoang vừa bận thì giữ gói và mời chọn khoang khác | tự động |
| STA-04 | Khách đang trả tiền nhường được màn hình cho người sau. Lượt và tiền của mỗi khoang tách riêng. Biển số đã dùng cho một khoang thì không chào lại | Tiền của khách trước về khi khách sau đang chọn gói: đúng khoang của khách trước được mở | tự động |
| STA-05 | Mở lại lượt từ sơ đồ phải nhập 3 số cuối biển số hoặc 3 số cuối mã lượt. Sai 5 lần khóa 1 phút | Nhập sai thì không thấy lượt của khách khác | tự động |
| STA-06 | Khách đã vào khoang mà không chạm màn hình 20 giây thì màn hình về sơ đồ. Đang trả tiền thì không tự về | Lượt vẫn chạy sau khi màn hình về sơ đồ | tự động |
| STA-07 | Nhân viên nhập PIN thấy mọi khoang, vào từng khoang, tạm ngưng một khoang hoặc cả trạm | Việc của nhân viên ở khoang này không đổi màn hình hay lượt của khách ở khoang khác | tự động |
| STA-08 | Mô hình 2 chưa nhận tiền giấy bằng máy. Tiền mặt trả cho nhân viên vẫn dùng được | Màn hình tiền mặt chỉ mời đọc mã lượt cho nhân viên | tự động |
| STA-09 | Mô hình 1 ghi được số khoang ở đầu màn hình, để khách ở trạm nhiều khoang không nhầm | Cài số khoang là 3 thì mọi màn hình có "KHOANG 3" | tự động |
| STA-10 | Mỗi khoang có Agent và bộ nhớ riêng: khoang này lỗi, mất kết nối thì khoang khác vẫn rửa | Rút dây khoang 1 khi khoang 2 đang rửa: khoang 2 rửa xong bình thường | tự động |
| STA-11 | Không cho lưu cài đặt có hai khoang trùng khóa thiết bị hoặc trùng bộ điều khiển | Báo rõ khoang nào trùng | tự động |
| STA-12 | Lệnh khởi động lại từ xa chỉ khởi động lại khoang nhận lệnh, không thoát ứng dụng | Khoang khác đang có khách không bị cắt ngang | tự động |
| STA-13 | Không cho đổi mô hình hoặc bớt khoang khi còn khách đang rửa hoặc còn sự kiện chưa gửi về máy chủ | Rút mạng, bán một lượt, đổi mô hình: báo còn sự kiện chưa gửi | tay |

## Camera biển số và liên kết thiết bị

Camera tự đọc biển số từ hình (loại ANPR). Phần mềm này nhận kết quả, đưa về đúng khoang và gửi máy chủ. Chủ trạm yêu cầu ngày 24/12/2026.

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| CAM-01 | Màn hình mở một cổng trong mạng nội bộ (mặc định 8099) nhận bản tin của camera Hikvision (XML hoặc tham số trên địa chỉ), Dahua (ITSAPI) và phần mềm gửi JSON. Chữ không phải biển số thì bỏ. Không đúng kiểu biển Việt Nam thì để khách xác nhận | Bản tin mẫu từng hãng, có kèm ảnh, ra đúng biển số; bản tin quá lớn không làm hỏng cổng | tự động |
| CAM-02 | Mỗi camera khai báo cho một khoang theo IP (hoặc IP/kênh). Biển số chỉ về khoang đó. Thiết bị chưa khai báo thì bỏ qua | Camera khoang 2 đọc thì khoang 1 không thấy | tự động |
| CAM-03 | Camera gửi lặp hoặc xe đứng yên chỉ tính một lần trong 1 phút, trừ khi lần sau đọc chắc chắn hơn. Mất mạng thì giữ lại và gửi lại trong 180 giây. Dùng giờ nhận được, không dùng giờ của camera | Đồng hồ camera sai vẫn nhận diện được | tự động |
| CAM-04 | Camera không liên lạc được thì màn hình mời gõ biển số ngay và vẫn bán | `anpr` = false khi camera hỏng, true khi sống lại | tự động |
| CAM-05 | Mô hình 2 dùng được một camera ở lối vào chung cho mọi khoang | Khách chọn khoang 2 thì lần đọc được ghi cho khoang 2 | tự động |
| CAM-06 | Chạy với camera thật tại trạm: ban ngày, ban đêm, trời mưa, biển ô tô và xe máy | Theo bước thử trong hướng dẫn cài đặt, ít nhất 50 xe, ghi lại số xe đọc đúng | tay |
| LNK-01 | Không cho lưu khi một camera gắn cho hai khoang, hoặc trùng địa chỉ bộ điều khiển | Báo rõ khoang nào trùng | tự động |
| LNK-02 | Menu nhân viên có bảng Liên kết thiết bị: mỗi khoang đang nối với khoang nào trên WashConnect, tủ nào, camera nào, chỗ nào sai | Khóa của khoang 2 đặt vào khoang 1 thì bảng báo đỏ | tự động |
| LNK-03 | Tủ điều khiển báo số khoang của mình (30014). Khác với khoang đã khai báo thì khóa bán khoang đó. Tủ không báo thì không khóa | Tủ báo khoang 2 nối vào khoang 1: không bán được | tự động |

## Vận hành

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| OPS-01 | Menu nhân viên và cài đặt cần PIN; sai 5 lần khóa 1 phút | Thử trên thiết bị | tay |
| OPS-02 | Lệnh từ xa `pause_sales`, `resume_sales` có hiệu lực và được báo lại máy chủ | Gửi lệnh tạm ngưng thì kiosk ngừng bán và báo `verified` | tự động |
| OPS-03 | Nhân viên xóa lỗi máy từ menu để mở bán lại | Sau khi xóa lỗi, kiosk mở bán | tự động |
| OPS-04 | Bật thiết bị là vào kiosk; khách không thoát ra Android được | Thử trên thiết bị theo Bước 6 của hướng dẫn | tay |

## Giao diện và bản thử trên web

| Mã | Yêu cầu | Tiêu chí nghiệm thu | Kiểm |
| --- | --- | --- | --- |
| FLOW-01 | Màn hình đi đúng 6 bước, thanh bước luôn hiện: Nhận diện xe, Xác nhận, Chọn dịch vụ, Thanh toán, Rửa xe, Xong và xe ra (chủ trạm yêu cầu ngày 25/12/2026). Cả hai mô hình dùng chung một bộ màn hình | Đi hết một lượt rửa tự động: mỗi bước sáng đúng số của mình | tự động |
| FLOW-02 | Camera đọc được biển số thì khách luôn bấm **Xác nhận** rồi mới chọn dịch vụ, kể cả khi camera đọc chắc chắn. Màn hình hiện biển số thật lớn, nút Sửa biển số, và biển số các xe khác đang chờ để chọn lại. Không tự xác nhận thay khách; để yên 60 giây thì về màn hình chờ | Chưa bấm thì chưa thấy gói và chưa tạo lượt; camera đọc thêm xe khác thì biển số đang hỏi không tự đổi | tự động |
| FLOW-03 | Bảng dịch vụ là một màn hình: hình thức rửa ở trên, các gói kèm giá, thời gian và công đoạn ở dưới, tổng tiền và nút Thanh toán ở cuối | Chạm thẻ hình thức thì đổi danh sách gói và bỏ gói đang chọn | tự động |
| FLOW-04 | Đồng hồ nhảy mỗi giây chỉ sửa đúng con số, không vẽ lại cả màn hình, để hình động không giật và cú chạm không bị mất | Mở trên trình duyệt: nút và hình xe vẫn là phần tử cũ sau khi đồng hồ đổi số | tay |
| ADM-01 | Bảng quản trị trên màn hình cùng khung, màu và thẻ với màn hình khách và bản trình duyệt (chủ trạm yêu cầu ngày 25/12/2026). Có sáu trang: Tổng quan, Khoang rửa, Lượt rửa, Liên kết, Cài đặt, Nhật ký. Mở bằng nút Quản trị ở chân trang hoặc giữ góc trên trái 3 giây, luôn hỏi mã PIN | Mở từng trang ở cả hai mô hình | tự động |
| ADM-02 | Tổng quan nêu việc cần làm, việc gấp đứng trước, mỗi việc một nút; kèm số lượt và tiền khách trả trong ngày. Tất cả suy ra từ trạng thái máy và sổ lượt rửa trên máy này. Khách đã trả mà chưa rửa xong phải hiện ra | Máy lỗi thì có việc, xóa lỗi thì việc tự mất; lượt đã trả mà máy dừng hiện ở Tổng quan | tự động |
| ADM-03 | Cài đặt chia thành từng mục, lần đầu thì đi từng bước. Chỉ hiện ô cần cho cách nối máy đang chọn, nhưng lưu ở mục nào cũng gửi đủ mọi ô | Lưu ở mục Máy rửa: các mục khác giữ nguyên | tay |
| ADM-04 | Chạy thử máy, kết thúc lượt, khởi động lại và thoát ra Android thì hỏi lại trước khi làm | Bấm Không thì máy đứng yên | tự động |
| ADM-05 | Bảng quản trị để yên 5 phút thì tự đóng, mở lại phải nhập PIN | Chờ hơn 5 phút: về màn hình khách | tự động |
| UI-01 | Giao diện vừa màn hình ngang lẫn dọc, từ điện thoại tới màn hình kiosk, không nút nào bị cắt | Xem ảnh chụp ở 1280×800, 1920×1080, 800×1280, 1080×1920 và 390×844 | tay |
| UI-02 | Ứng dụng chạy được từ Android 8: không gọi lệnh chỉ có ở Android mới hơn khi chưa kiểm tra phiên bản; giao diện không dùng tính năng mà WebView đời cũ chưa có (flex gap, inset, min/max/clamp) | Biên dịch được với thư viện Android 8 (API 26), trừ các chỗ đã kiểm tra phiên bản; thử trên thiết bị Android 8 đến 10 | tay |
| WEB-01 | Bản thử trên web dùng đúng các file giao diện của ứng dụng Android, chỉ thay cầu nối sang phần Java bằng bộ giả lập. Bộ giả lập không nằm trong APK | Trang thử nạp `sim.js` trước `app.js`; các file giao diện máy chủ trả về giống hệt file trong APK | tự động |
| WEB-02 | Bản thử trên web ghi rõ trên màn hình là giả lập, không gọi máy chủ WashConnect và không bao giờ hiện mã chuyển khoản thật | Trạng thái có `webPreview`; mã QR của cả 4 cách trả tiền chỉ là chữ mẫu "CHE DO THU" | tự động |
| WEB-03 | Bộ giả lập trên web đi đúng các nhánh của quy trình: trả tiền rồi rửa xong, QR hết hạn, hủy, máy lỗi, dừng khẩn, xe không vào vị trí, camera đọc biển số, tạm ngưng bán | Mỗi nhánh có một kiểm thử chạy bằng Node | tự động |
| WEB-05 | Bản thử trên web có đủ hai hình thức rửa và tiền mặt: chọn Tự rửa hoặc Rửa tự động, chạy từng công đoạn tự rửa có đếm ngược, tạm dừng, nhân viên xác nhận đã thu tiền, đút tiền giấy vào máy nhận tiền | Mỗi tình huống có một kiểm thử chạy bằng Node | tự động |
| WEB-06 | Bản thử trên web có đủ các tình huống camera: khách quen, xe chưa đăng ký (điền thông tin chủ xe), camera đọc không chắc chắn, không có camera | Mỗi tình huống có một kiểm thử chạy bằng Node | tự động |
| WEB-07 | Bản thử trên web có tình huống rửa tự động xong mà xe chưa ra: kiosk không bán lượt mới tới khi bấm "Xe đã ra khỏi khu rửa", rồi ghi giờ xe ra | Có kiểm thử chạy bằng Node | tự động |
| WEB-08 | Bản thử trên web có tình huống trạm rửa nhiều loại xe: chỉ ô tô; xe máy và ô tô (xe máy chỉ tự rửa, giá thấp hơn); thêm xe tải và xe khách | Có kiểm thử chạy bằng Node | tự động |
| WEB-09 | Bản thử trên web xem được cả hai mô hình: mở `/` là Mô hình 1, mở `/?mohinh=2` là Mô hình 2 với 4 khoang giả lập (`&khoang=2` đến `8` để đổi số khoang) | Có kiểm thử chạy bằng Node | tự động |
| WEB-04 | Máy chủ web của bản thử không cần cài thêm gói nào, nghe ở cổng lấy từ biến `PORT` (mặc định 3000), có `/healthz`, và không phục vụ file nào ngoài giao diện | `/healthz` trả 200; đường dẫn lạ hoặc cố leo ra ngoài thư mục trả 404 | tự động |
