# Quy trình dịch vụ rửa xe tự động (có ANPR)

Khách ngồi trong xe suốt quá trình. Không có nhân viên bắt buộc. "Rửa xong là xong": không kiểm tra chất lượng, không bàn giao.

## Bố trí tại trạm

```
 [Camera biển số VÀO] -> [Màn hình kiosk ở lối vào, tầm với tay tài xế] -> [Khoang rửa + máy rửa] -> [Lối ra] (camera RA, nếu có)
```

## Các bước

| # | Bước | Ai làm | Hệ thống làm gì | Lượt rửa trên WashConnect |
| --- | --- | --- | --- | --- |
| 1 | Xe đến, **nhận diện biển số** | Camera | Camera đọc biển số, gửi về máy chủ. Máy chủ tìm xe và khách quen. Kiosk hỏi máy chủ 3 giây một lần và hiện "Xin chào" kèm biển số | chưa có |
| 2 | **Chọn dịch vụ** | Khách | Chọn 1 gói và tùy chọn thêm. Giá lấy từ máy chủ | chưa có |
| 3 | **Xác nhận biển số**, số điện thoại | Khách | Biển số camera đọc được điền sẵn, khách sửa được hoặc bỏ qua. Không có camera thì khách tự nhập hoặc bỏ qua | chưa có |
| 4 | **Trả tiền** | Khách | Kiosk tạo lượt, hiện mã QR (VietQR, MoMo, ZaloPay, VNPay). Chỉ đi tiếp khi **máy chủ** báo tiền đã về | `waiting`, chưa trả rồi đã trả |
| 5 | **Xe vào khu vực rửa** | Khách | Kiosk ra lệnh "chạy chương trình N". Màn hình báo Tiến, Dừng, Lùi theo cảm biến của máy | `waiting` (đã trả) |
| 6 | **Chu trình rửa** | Máy | Kiosk hiện bước đang chạy và thời gian còn lại | `washing` |
| 7 | **Xe ra** | Khách | Máy báo xong là lượt đóng. Camera ra (nếu có) ghi giờ xe rời thật. Kiosk chỉ bán lượt mới khi máy báo sẵn sàng | `exited` (completed) |
| 8 | **Không kiểm tra**, đánh giá | Khách | Màn hình mời đánh giá 1 đến 5 sao, hiện hotline. Không có khâu trả xe | giữ `exited`, thêm số sao |

## Nhánh ngoại lệ

| Tình huống | Kiosk làm gì | Tiền của khách |
| --- | --- | --- |
| Camera không đọc được, hoặc trạm chưa có camera | Bỏ qua bước 1, khách nhập tay ở bước 3 | không liên quan |
| Camera đọc sai | Khách sửa ở bước 3, máy chủ ghi nhận biển số đúng | không liên quan |
| Hết 4 phút chưa trả | Hủy lượt, về màn hình chính | Tiền về trễ: máy chủ ghi credit |
| Khách bấm Hủy đúng lúc tiền về | Máy chủ từ chối hủy, kiosk tiếp tục cho rửa | Đã trả, được rửa |
| Đã trả, máy không nhận lệnh | Xin lỗi, hiện mã lượt và hotline | Máy chủ ghi credit theo SĐT/biển số |
| Đã trả, 5 phút xe không vào vị trí | Hủy chờ, báo "lượt chưa thực hiện" | Máy chủ ghi credit |
| Máy lỗi hoặc dừng khẩn cấp khi đang rửa | Xin lỗi, ngừng bán tới khi nhân viên xóa lỗi | Máy chủ ghi credit |
| Mất Internet | Lượt đang rửa vẫn chạy tiếp. Ngừng bán lượt mới | Không thu tiền khi không xác nhận được |
| Mất điện giữa chừng | Bật lại, kiosk đọc phiên dở và hỏi máy rửa để xử lý tiếp | Không mất |

## Vòng đời một phiên trên kiosk

```
CREATING -> AWAITING_PAYMENT -> PAID -> POSITIONING -> WASHING -> COMPLETED
                 |  |             |          |            |
                 |  +-> CANCELLED |          +-> ABANDONED +-> FAULTED
                 +-> EXPIRED      +-> FAULTED
```

## Dữ liệu cá nhân

Kiosk chỉ nhận tên và số điện thoại **đã che bớt** từ máy chủ. Biển số và số điện thoại khách nhập chỉ lưu trong phiên trên thiết bị và gửi lên máy chủ.
