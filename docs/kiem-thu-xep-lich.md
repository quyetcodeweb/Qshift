# Kiểm thử xếp lịch tự động

Ngày kiểm thử 26/12/2026. Chạy hàm tạo bản xem trước trên đăng ký tháng 1/2027
trong giao dịch chỉ đọc. Không công bố lịch. Kết quả thay đổi khi đăng ký thay đổi.

## Điều kiện thử

- Có 4 người đăng ký tổng cộng 116 lượt. Số lượt đăng ký của từng người theo thứ tự tăng dần là 1, 17, 36 và 62.
- Mỗi ngày có ca sáng 07–12h, chiều 12–17h, tối 17–23h. Thử riêng nhu cầu 1 và 2 người mỗi ca, không yêu cầu vai trò hoặc giới hạn tuần, tháng. Tháng này chưa có lịch đã xếp.
- Số người có thể xếp tối đa cho mỗi ca bằng số đăng ký hợp lệ hoặc số người cần, lấy số nhỏ hơn. Các ca tiếp giáp nên không cản nhau.
- Với 1 người mỗi ca, cả 16 tổ hợp đạt 74/93 lượt, gồm 31 sáng, 31 chiều, 12 tối. Có 19 tối không ai đăng ký.
- Với 2 người mỗi ca, cả 16 tổ hợp đạt 106/186 lượt, gồm 47 sáng, 47 chiều, 12 tối. Có 3 ngày phải xếp một người cả ba ca để đạt số lượt tối đa, vì mỗi ca trong ngày đó có tối đa 2 người đăng ký và cùng một người đăng ký cả ba.

## So sánh 16 tổ hợp

C là cân bằng số ca, L là ưu tiên liền ca, D là cân bằng theo ngày làm, N là chú ý năng suất.
Các cột trừ cột cuối dùng nhu cầu 1 người mỗi ca. Hai dãy phân bổ được sắp tăng dần độc lập.
Mỗi cặp liền là một người làm đúng hai ca liền nhau trong ngày. Ca tách là làm sáng và tối,
bỏ ca chiều. Mũi tên biểu thị kết quả trước và sau sửa. Cột cuối chỉ ghi kết quả sau sửa.

| Bật | Số ca | Số ngày | Cặp liền | Ba ca liên tục | Ca tách | Ba ca khi cần 2 người |
|---|---|---|---:|---:|---:|---:|
| Tắt hết | 0, 8, 30, 36 | 0, 5, 14, 17 | 18 | 10 → 10 | 0 → 0 | 10 |
| C | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 2 → 1 | 10 |
| L | 0, 9, 28, 37 | 0, 6, 13, 21 | 28 | 1 → 3 | 3 → 0 | 7 |
| CL | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 3 → 1 | 10 |
| D | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 2 → 1 | 10 |
| CD | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 2 → 1 | 10 |
| LD | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 2 → 1 | 10 |
| CLD | 1, 17, 26, 30 | 1, 11, 14, 17 | 24 | 1 → 3 | 2 → 1 | 10 |
| N | 1, 14, 26, 33 | 1, 11, 14, 20 | 21 | 10 → 0 | 0 → 7 | 3 |
| CN | 1, 17, 23, 33 | 1, 11, 14, 20 | 24 | 1 → 0 | 2 → 4 | 3 |
| LN | 1, 11, 25, 37 | 1, 8, 13, 21 | 31 | 1 → 0 | 3 → 0 | 3 |
| CLN | 1, 17, 23, 33 | 1, 11, 14, 20 | 27 | 1 → 0 | 3 → 1 | 3 |
| DN | 1, 17, 23, 33 | 1, 11, 14, 20 | 24 | 1 → 0 | 2 → 4 | 3 |
| CDN | 1, 17, 23, 33 | 1, 11, 14, 20 | 24 | 1 → 0 | 2 → 4 | 3 |
| LDN | 1, 17, 23, 33 | 1, 11, 14, 20 | 27 | 1 → 0 | 2 → 1 | 3 |
| CLDN | 1, 17, 23, 33 | 1, 11, 14, 20 | 27 | 1 → 0 | 2 → 1 | 3 |

## Cách chọn

- Giữ cả 4 chế độ khi muốn chia việc và tránh ca kéo dài. Với nhu cầu 1 người, chế độ này vẫn có 1 ngày tách ca nhưng phân bổ nhiều lượt hơn cho người ít ca so với chỉ bật L và N.
- Nếu chỉ quan tâm đến ca liền và hạn chế 3 ca, bật L và N. Với nhu cầu 1 người không còn ca tách, nhưng số ca mỗi người chênh lệch nhiều hơn.
- N là ưu tiên mềm. Khi số người đăng ký bằng hoặc ít hơn nhu cầu, cần thêm người thay nếu muốn tránh 3 ca liên tục mà vẫn giữ số vị trí đã lấp.
- Khi tắt tất cả, các ứng viên ngang nhau được chọn theo mã nhân viên. Không có đảm bảo công bằng ở chế độ này.

## Phạm vi kiểm thử

Chạy `node backend/test/scheduleModes.test.js` để kiểm tra các trường hợp giả lập, gồm
trùng giờ, ca đêm cuối năm, ca có khoảng nghỉ, giới hạn tuần và tháng, lịch có sẵn, vai trò và người thay.
Chạy `npm run check` để kiểm tra thêm API trong schema cô lập, giao diện ở mức kiểm thử hàm, lint và build.
Thuật toán ưu tiên ca ít người thay rồi cải thiện từng cặp trong ngày. Không bảo đảm phương án tối ưu toàn tháng cho mọi tập dữ liệu.

Nên bổ sung cảnh báo tổng giờ làm liên tục và thời gian nghỉ giữa hai ngày. Hai ca liền vẫn có thể kéo dài 11 giờ trong bộ dữ liệu thử. Hãy cho quản lý chọn ngưỡng và cách xử lý khi thiếu người trước khi áp dụng giới hạn cứng.
