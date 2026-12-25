# QShift · Thiết kế lại giao diện

## Kết quả triển khai trên máy

Đã áp dụng cho 13 màn hình, dùng chung bảng màu và kiểu tiêu đề. Dự án giữ nguyên các API và quy tắc phân quyền. Các mục phía dưới ghi lại hiện trạng trước khi sửa và mục tiêu ban đầu.

| Chỉ số | Trước | Sau |
|---|---:|---:|
| JavaScript dùng khi đăng nhập, gzip | khoảng 369 kB | khoảng 136 kB |
| CSS chưa nén | 216,5 kB | 165,3 kB |
| Hai ảnh đăng nhập trong thư mục build | 4.391,5 kB | 121,8 kB |
| Tệp JS lớn nhất chưa nén | 1.514,2 kB | 361,5 kB |

Đo tổng dung lượng JS bằng gzip của Node trên các tệp mà Chrome yêu cầu. Ảnh thay thế chỉ tải sau tương tác. File PNG gốc được giữ trong mã nguồn. Đã bỏ 9 tệp không có trong đồ thị import, hai khối biểu mẫu ẩn ở hồ sơ và 7 phụ thuộc trực tiếp. Thanh thời gian thông báo dùng Web Animations API để tạm dừng và tiếp tục theo cùng một đồng hồ.

Kiểm tra bằng Chrome headless với API mô phỏng cho quản trị viên và nhân viên, ở 360, 390, 412, 768, 960, 1024, 1280 và 1440 px. Đã thử thông báo liên tiếp, chế độ giảm chuyển động, hộp thoại thêm nhân sự, đổi mật khẩu và trạng thái chưa mở đăng ký. Chưa kiểm tra thiết bị Android thật, toàn bộ thao tác ghi dữ liệu hoặc các chỉ số tốc độ thực tế của người dùng.

[Yêu cầu trên desktop](./previews/shiftSwaps1280.png) · [Yêu cầu trên điện thoại](./previews/shiftSwaps360.png) · [Nhân sự](./previews/employeePage360.png) · [Xếp lịch](./previews/createSchedule360.png) · [Hồ sơ](./previews/profile360.png) · [Đăng nhập](./previews/login360.png)

## Kế hoạch ban đầu

Bản rà soát trên commit `d176677`. [Mở bản mẫu quản lý yêu cầu](./qshift-ui-preview.html) bằng trình duyệt. Chọn **Xem ở 390 px**, thử duyệt hoặc từ chối, xem tab đã xử lý và chọn **Đặt lại**. Dữ liệu minh họa nằm trong trang, không kết nối API.

Phạm vi gồm 13 màn hình trong `frontend/src/App.jsx`, cả hai vai trò, điều hướng, hộp thoại và thông báo. Giữ React 18, Vite 8, Tailwind 3 và hành vi nghiệp vụ. Tận dụng `navigation.js`, các biến `--qs-*` và Motion hiện có. Tài liệu cũ mô tả giai đoạn trước. Hiện menu đã dùng cấu hình chung và backend dùng PostgreSQL.

## 1. Sửa màu trước khi đổi kiểu nút

`frontend/tailwind.config.js` dùng `withMT`. Material Tailwind đặt bảng màu ở `theme.colors`. Safelist có tên lớp nhưng thiếu giá trị màu thì Tailwind vẫn không sinh CSS. Kiểm tra bản build cho thấy thiếu `bg-emerald-600` (đổi mật khẩu, duyệt yêu cầu), `bg-rose-600` (lương), `bg-slate-50`, `text-slate-950` và `text-gray-950` (nền và tiêu đề). Nút có thể giữ chữ trắng trên nền trong suốt. Ngoài ra `bg-indigo-600` ra #3949AB, khác màu chính #4F46E5 trong index.css.

| Màu nền trong CSS đã build | Tương phản với chữ trắng | Đề xuất |
|---|---:|---|
| blue-600 · #1E88E5 | 3,68∶1 | Lưu, tạo, duyệt dùng màu chính #4F46E5 với tỷ lệ 6,29∶1 |
| green-600 · #43A047 | 3,30∶1 | Trạng thái thành công dùng chữ #047857 trên trắng, 5,48∶1 |
| red-600 · #E53935 | 4,23∶1 | Xóa hoặc xác nhận từ chối dùng #B91C1C với chữ trắng, 6,47∶1 |

Đây là phép tính từ màu nền đặc, chưa tính độ mờ hay lớp ghi đè lúc chạy.

1. Bổ sung những dải màu bị thiếu qua `theme.extend.colors` và giữ các màu riêng của Material Tailwind. Kiểm tra CSS sau build rồi mới thu gọn safelist. Tránh thay toàn bộ bảng màu vì biểu đồ, ca làm và trạng thái đang dùng nhiều màu.
2. Dùng các biến màu gốc → biến ngữ nghĩa như `--qs-primary` → biến của nút. Tạo `Button` chung dựa trên nút HTML. Với nút thư viện còn lại, dùng một lớp bao có quy tắc nhất quán cho nền, chữ, viền và trạng thái. Bỏ dần các lớp có dấu `!` sau khi thử từng màn hình.
3. Kiểm tra `getComputedStyle` trên bản production build cho nút thường và nút thư viện. Mục tiêu chữ thường từ 4,5∶1. Thử cả bàn phím, chạm, đang lưu, vô hiệu hóa, hover và focus. Kiểm tra màu thật của nền phía sau khi nền nút trong suốt.

| Vai trò | Mặc định | Khi tương tác |
|---|---|---|
| Thao tác chính | Nền #4F46E5, chữ trắng | Hover #4338CA, nhấn #3730A3 |
| Hủy, lọc, xuất | Nền trắng, chữ #17223B, viền #CBD5E1 | Hover #F1F5F9 |
| Từ chối, xóa | Chữ đỏ #B91C1C trên trắng | Xác nhận cuối mới tô nền đỏ và nêu rõ đối tượng |
| Đang lưu, bị khóa | Giữ chiều rộng, có nhãn đang lưu hoặc lý do khóa | Chặn gửi lặp, không giảm độ mờ toàn nút |
| Focus | Viền ngoài 3 px #4F46E5 cách nút 3 px | Không che bởi khung cuộn |

## 2. Quy chuẩn hình ảnh và nội dung

- Nền #F6F8FC, bề mặt trắng, viền #DCE4EF, chữ chính #17223B, chữ phụ #50627B. Bán kính 8 px cho điều khiển, 12 px cho thẻ, 14 px cho hộp thoại. Bóng dành cho phần nổi. Dùng khoảng cách theo bước 4 px.
- `index.css` đang khai báo Inter rồi ghi đè bằng Segoe UI, còn `.font-sans` lại ưu tiên Inter. Đặt một biến font chung `system-ui, "Segoe UI", sans-serif` và cho Tailwind, Material Typography, biểu mẫu kế thừa. Chữ hệ thống có thể khác giữa Android và Windows. Nếu cần đồng nhất tuyệt đối giữa thiết bị, thử một font WOFF2 tiếng Việt tự lưu trữ và đo chi phí.
- Mỗi trang có một H1, không có dòng giới thiệu hoặc nhãn trang trí. 20/28 px trên điện thoại, 22/30 px trên máy tính bảng, 24/32 px trên desktop, cùng độ đậm 700. H2 dùng 18/26 px, nội dung 14–16 px. Số tiền và giờ dùng chữ số có độ rộng bằng nhau.
- Tiêu đề canh trái. Khi thiếu chỗ, đưa thao tác xuống hàng riêng. Không cắt tên người, thời gian hoặc cảnh báo. Vùng chạm tối thiểu 44 × 44 px. Kiểm tra bàn phím ảo, thanh điều hướng dưới và menu **Thêm**.
- Chọn Heroicons nét viền 20 px cho điều hướng, tìm kiếm, đóng, thao tác quen thuộc. Nút có nhãn rõ như **Duyệt**, **Hủy**, **Lưu** không cần hình kèm. Màu luôn đi cùng trạng thái bằng chữ. Dùng nền pastel nhẹ cho chữ cái đầu tên và phản hồi khi nhấn. Tránh emoji, biểu tượng trang trí trong H1 và hoạt ảnh lặp.

## 3. Danh sách thay đổi theo trang

Dùng `OperationalPageHeader` làm đầu mối vì 8 trang đang dùng. Bỏ prop `description` sau khi chuyển ngày và khoảng thời gian sang bộ lọc. Giữ `actions` và nội dung tương tác. Đối chiếu đường dẫn cũ trước khi bỏ `components/ui/PageHeader.jsx`.

| Trang | Tiêu đề đề xuất | Cách xử lý |
|---|---|---|
| Dashboard | Tổng quan | Đưa ngày vào bộ lọc. Giữ cảnh báo ca thiếu chấm công trong vùng trạng thái |
| EmployeePage | Nhân sự | Bỏ mô tả, giữ tìm kiếm và nút thêm nhân viên |
| CreateSchedule | Xếp lịch | Giữ kỳ lịch và trạng thái nháp, tách rõ lưu nháp và công bố |
| ShiftsCalendar | Lịch làm việc | Chuẩn hóa H1 riêng, giữ điều khiển ngày và chú giải ca |
| AvailabilityPage | Thời gian rảnh | Giữ hạn đăng ký, phân biệt đã lưu và chưa lưu |
| AttendancePage | Chấm công | Đưa ngày vào thẻ ca. Giữ giờ, GPS và trạng thái vào/ra |
| AttendanceHistoryPage | Lịch sử chấm công | Chuyển khoảng ngày từ mô tả sang bộ lọc |
| PayrollPage | Tính lương / Lương của tôi | Theo vai trò. Giữ kỳ lương và nhãn tạm tính |
| ShiftSwapManagementPage | Quản lý yêu cầu | Thử bản mẫu, giữ bộ lọc, lý do và quyền xử lý hiện có |
| StatisticsPage | Thống kê | Đưa khoảng thời gian vào bộ lọc, giữ đơn vị trên biểu đồ |
| NotificationPage | Thông báo | Thêm H1, giữ số chưa đọc. Tách xóa nhiều khỏi đánh dấu đã đọc |
| ProfilePage | Hồ sơ cá nhân | Hạ tên người dùng xuống tiêu đề nhóm. Giữ OTP nhân viên |
| Login | Đăng nhập | Nâng tiêu đề biểu mẫu thành H1. Giữ thông báo lỗi và tự điền |

## 4. Chuyển động và thông báo

`AppPopupProvider.jsx` cập nhật React state và chiều rộng mỗi 24 ms, khoảng 42 lần/giây cho mỗi thông báo, tối đa 5 thông báo. Đây là số lần hẹn theo mã, chưa phải số khung hình thực đo.

- Giữ API `appPopup` và `appConfirm`. Dùng Motion cho vị trí và độ mờ. Dùng CSS `scaleX(1 → 0)` với gốc trái cho thanh thời gian. Dùng một nguồn thời gian cho đóng và thanh tiến trình. Dừng khi hover, focus hoặc tab bị ẩn. Hủy khi người dùng đóng sớm.
- Hiện trong 220–240 ms, từ trên xuống 8 px và phóng nhẹ từ 98,5%. Thoát trong 160 ms. Dịch các thẻ còn lại bằng `layout="position"`. Với React 18, chuyển tiếp ref từ `NotificationItem` tới phần tử DOM khi dùng `popLayout`.
- Tối đa 2 thẻ trên điện thoại, 3 trên desktop, xếp hàng phần còn lại. Gộp thông báo lặp. Giữ lỗi cần thao tác cho tới khi được xử lý. Đặt thông báo trên hộp thoại, không che nút chính. Trạng thái thường dùng `role="status"`, lỗi khẩn dùng `role="alert"`.
- Phản hồi nhấn nhẹ 140 ms. Tôn trọng `prefers-reduced-motion`, vẫn đóng đúng hạn. Đo bằng React Profiler khi nhiều thông báo tới cùng lúc. Tiêu chí là không render lại theo từng nhịp đếm thời gian.

## 5. Rà soát hiệu suất và phần thừa

Đo bằng `npm run build` trong frontend. Vite báo một tệp JS 1.514,18 kB (372,09 kB gzip), CSS 216,50 kB (28,52 kB gzip). Hai PNG 2.692,20 kB và 1.699,33 kB là kích thước đầu ra. Ảnh thứ hai chỉ xuất hiện sau tương tác. Đo lượng tải thật bằng Network khi tắt cache.

| Ưu tiên | Hiện trạng | Hành động và cách đối chiếu |
|---|---|---|
| P0 | Ảnh đăng nhập tổng 4,39 MB | Xuất WebP/AVIF theo kích thước, dùng srcset và kích thước cố định. Giữ hiệu ứng thay ảnh. Mục tiêu ảnh chính điện thoại dưới 200 kB |
| P0 | App.jsx nhập tĩnh mọi trang | Chia theo route với React.lazy và Suspense. Tải sau các hộp thoại nặng. Mục tiêu JS gzip khi vào login dưới 250 kB. Đo tổng các tệp thực sự tải |
| P1 | Safelist 12 màu × 11 mức × 8 mẫu = 1.056 tên yêu cầu | Lập bảng lớp tĩnh cho màu động, thu hẹp sau khi so CSS. Không coi 1.056 tên là 1.056 luật thực sinh |
| P1 | ProfilePage có biểu mẫu mật khẩu ẩn và hộp thoại đang dùng | Bỏ khối hidden sau khi kiểm tra tự điền, OTP và trình quản lý mật khẩu |
| P1 | Không thấy import bốn gói @fullcalendar và CSS .fc còn tồn tại | Kiểm tra đường dẫn động, gỡ gói và CSS cùng lượt nếu không dùng. Thử lại lịch ngày, tuần và xếp ca |
| P1 | Không thấy import trực tiếp @emotion/react và @emotion/styled | Dùng npm explain để kiểm tra phụ thuộc gián tiếp trước khi gỡ |
| P1 | Lucide chỉ xuất hiện ở AppPopupProvider | Đối chiếu biểu tượng Heroicons trước khi chuyển. Đo bundle rồi mới quyết định |
| P2 | Layout lấy số thông báo mỗi 15 giây, quyền đăng ký mỗi 60 giây. Dashboard lấy chấm công mỗi 30 giây | Đã có kiểm tra tab ẩn. Đo gọi trùng khi focus và khi có sự kiện, hợp nhất yêu cầu đang chạy. Giữ độ mới của cảnh báo chấm công |
| P2 | Cảnh báo dữ liệu trình duyệt cũ | Cập nhật Browserslist riêng và so CSS trước/sau |

Quét import tương đối từ `main.jsx` chưa thấy 9 tệp sau trong luồng chạy. Đây là danh sách cần xác minh, chưa phải kết luận có thể xóa. Tệp không vào bundle thường không làm giảm dung lượng JS khi xóa.

- Trang cũ gồm `EmployeeRolesPage`, `ShiftManagement`, `UserPage`. Giữ các chuyển hướng hiện hành trong App.jsx.
- Thành phần lịch gồm `AddShiftModal`, `EditShiftModal`, `PreviewScheduleModal`, `ScheduleListTable`, `ScheduleSettingsModal`. Đối chiếu các luồng tạo/sửa ca, xem trước, cài đặt và bản nháp.
- `components/ui/PageHeader.jsx` và nhóm CSS `.ui-page-*`, `.ui-eyebrow`. Chỉ bỏ sau khi dùng thống nhất một thành phần tiêu đề.

## 6. Trình tự triển khai và nghiệm thu

1. Chụp giao diện trước khi sửa, ghi lại Network và thời gian tải trên cùng thiết bị. Sửa bảng màu, font, nút và tiêu đề. Thử trên Quản lý yêu cầu và Nhân sự trước.
2. Sửa thông báo, áp dụng cho các trang còn lại theo bảng trên. Kiểm tra admin và nhân viên, giao diện rỗng, đang tải, lỗi, dữ liệu dài, điều hướng bằng bàn phím và chế độ giảm chuyển động.
3. Tách bundle, tối ưu ảnh và dọn tệp theo từng commit. So sánh cùng kịch bản đăng nhập, mở lịch, chấm công, tính lương. Không xóa phụ thuộc cùng lúc với việc đổi giao diện.
4. Chạy lint và build. Kiểm tra Android Chrome ở 360, 390, 412 px, tablet 768 px, desktop 1280 và 1440 px, phóng to 200%. Không tràn ngang toàn trang. Cho phép cuộn trong bảng lịch khi cần. Kiểm tra thông báo liên tiếp, đóng thủ công và xoay thiết bị. Thử bản Preview trước khi đưa lên Production.

Các chỉ tiêu dung lượng và chuyển động ở trên là mục tiêu cho lần triển khai. Bản mẫu minh họa bố cục và hành vi cơ bản. Chưa đo hiệu năng trên điện thoại thật.
