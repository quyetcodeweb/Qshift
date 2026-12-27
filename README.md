# Qshift
Hệ thống quản lý nhân sự cho doanh nghiệp nhỏ và vừa

## Chạy với Neon PostgreSQL

Backend dùng Node.js 22 và kết nối PostgreSQL qua `DATABASE_URL`. Khi cài mới, sao chép
`backend/.env.example` thành `backend/.env`, điền chuỗi kết nối từ Neon và đặt
`JWT_SECRET` riêng. Có thể dùng địa chỉ có đuôi `-pooler`. Giữ các biến này ở backend.

```powershell
cd backend
npm ci
npm run db:check
npm run db:init
npm start
```

`db:init` tạo bảng và quản trị viên đầu tiên. Nếu chưa có quản trị viên, mặc định
tên đăng nhập là `admin` và mật khẩu ngẫu nhiên được ghi vào `backend/.admin.env`
trên máy chạy lệnh. Git bỏ qua tệp này. Có thể đặt `ADMIN_USERNAME` và
`ADMIN_PASSWORD` trước lần khởi tạo đầu để chọn thông tin riêng. Lệnh không đổi
mật khẩu tài khoản đã có. Khi chạy `npm start`, backend áp dụng các migration còn thiếu
trong một giao dịch. Không cần chạy lại `Qshift.sql` bằng tay.

Mở terminal khác tại thư mục dự án và chạy các lệnh sau.

```powershell
cd frontend
npm ci
npm run dev
```

Mở [Qshift](http://localhost:5173). Khi chạy trên máy, frontend dùng
`http://localhost:5000` nếu không có `VITE_API_URL`. Kiểm tra biến này nếu
frontend đang trỏ đến một máy chủ khác.

## Trò chuyện với QQ

Đặt `AI_PROVIDER=gemini` và `GEMINI_API_KEY`, hoặc `AI_PROVIDER=openai` và
`OPENAI_API_KEY` trong môi trường backend. Khởi động lại backend sau khi đổi
cấu hình. Với Gemini, có thể đặt `GEMINI_FALLBACK_MODEL` khác `GEMINI_MODEL`
để QQ thử mô hình thứ hai khi mô hình chính trả lỗi 404, 429 hoặc một số lỗi máy chủ.

Khi trò chuyện thông thường, QQ gửi tin nhắn, giờ Việt Nam và phần hội thoại
liên quan trong tối đa 4 lượt hỏi đáp gần nhất đến dịch vụ AI. Luồng này bỏ qua
các lượt tra cứu nghiệp vụ. Qshift giữ hội thoại trong bộ nhớ của trang.
Chọn **Tạo cuộc trò chuyện mới** để xóa ngữ cảnh trên giao diện. Khi dịch vụ AI
không khả dụng, QQ vẫn trả lời được một số câu đơn giản, trích dẫn tài liệu và tra cứu lịch cá nhân.

### Thư viện và bộ nhớ của QQ

Mở biểu tượng quyển sách trên cửa sổ QQ.

- **Tài liệu** dành cho quản trị viên. Nhập văn bản hoặc đọc PDF có chữ, Word
  `.docx`, Markdown, TXT trên thiết bị. Giới hạn 8 MB, 150 trang PDF và 60.000
  ký tự mỗi tài liệu. Kiểm tra nội dung trước khi lưu, nhất là bảng biểu. Chỉ
  văn bản được lưu vào PostgreSQL. Mặc định tài liệu chỉ dành cho quản trị viên.
  Chọn phạm vi toàn bộ nhân viên để chia sẻ. Xóa tài liệu ngừng các lượt tra cứu
  mới, không thu hồi được câu trả lời đã hiển thị.
- **Bộ nhớ** thuộc từng tài khoản. Thêm trong giao diện hoặc nhắn “Ghi nhớ: Gọi
  mình là An”. QQ gửi các mục đã lưu cho AI khi trò chuyện thông thường. Có thể
  lưu 20 mục, mỗi mục tối đa 240 ký tự. Nhấn thùng rác để xóa từng mục. Tạo cuộc
  trò chuyện mới nếu muốn bỏ cả tin nhắn cũ đang trên trang. Không lưu bí mật.

QQ tra cứu các hướng dẫn trong `backend/knowledge` và tài liệu mà tài khoản
được phép đọc. PostgreSQL lọc tài liệu theo từ khóa tiếng Việt không dấu. QQ
xếp hạng các đoạn theo tiêu đề, từ và cụm từ khớp, gửi tối đa 3 trích đoạn liên
quan cho AI. Mở nguồn dưới câu trả lời để đọc nguyên văn. Đặt tiêu đề cụ thể
và dùng `##` để tách nội dung dài thành từng chủ đề.

Các tệp Markdown đi kèm được đọc khi khởi động backend. `personality.md` và
`conversation-examples.md` định hình hội thoại. `company-policy.md` dành cho chính
sách chung đã được duyệt. Sau khi sửa tệp, khởi động lại hoặc triển khai lại.
Các thay đổi trong Thư viện có hiệu lực ngay khi lưu. Khi nâng cấp máy chủ, chạy
migration 005 bằng quy trình khởi tạo cơ sở dữ liệu của dự án trước khi dùng
API trên Vercel. Máy chủ Node tự chạy migration khi khởi động.

## Kiểm thử

Xem [kết quả kiểm thử 16 tổ hợp xếp lịch](docs/kiem-thu-xep-lich.md) để chọn chế độ phù hợp.

Sau khi cài các gói trong `backend` và `frontend`, chạy `npm run check` tại thư mục gốc
để kiểm tra mã, chạy kiểm thử và build frontend. Cũng có thể chạy riêng
`npm run lint` hoặc `npm test` tại thư mục gốc.

Bộ kiểm thử API cần `DATABASE_URL` trỏ đến PostgreSQL có quyền tạo schema.
Nên dùng cơ sở dữ liệu thử nghiệm. Mỗi lần chạy tạo một schema riêng trong giao dịch,
hoàn tác dữ liệu sau khi kiểm tra, giả lập gửi email và dùng phân tích AI nội bộ.
GitHub Actions chạy cùng lệnh kiểm tra với PostgreSQL 16 riêng cho mỗi lần đẩy mã
hoặc mở yêu cầu hợp nhất.

Khi tính lương theo chấm công, các ca đã chọn trả lương nhưng thiếu giờ hoặc có
khoảng giờ không giao với ca sẽ xuất hiện lại trong danh sách cần xử lý.
Quản trị viên cần kiểm tra và xác nhận lại giờ cho các ca này.

## Triển khai một project Vercel

Vercel phục vụ React/Vite và chuyển `/api/*` đến một
[hàm Node.js](https://vercel.com/docs/functions/runtimes/node-js) chạy Express.

1. Trong **Settings → Build and Deployment**, kiểm tra **Root Directory**.
   Tắt các thiết lập ghi đè cho Install Command, Build Command và Output Directory.
   - Khuyến nghị để trống (gốc repo). Vercel dùng `vercel.json` và `api/qshift.mjs`.
   - Nếu đang dùng `frontend`, có thể giữ nguyên và bật **Include files outside
     the root directory in the Build Step** để đọc thư mục `backend`. Khi đó
     Vercel dùng `frontend/vercel.json` và `frontend/api/qshift.js`.
2. Trong **Settings → Environment Variables**, đặt `DATABASE_URL` trỏ đến Neon
   đã khởi tạo và `JWT_SECRET` riêng cho Production. Bổ sung cấu hình SMTP và
   khóa AI nếu dùng. Không thêm tiền tố `VITE_` cho các bí mật này.
   Bản production gọi `/api` cùng tên miền nên có thể bỏ `VITE_API_URL`.
3. Triển khai commit có cấu hình mới lên Production. Mở trực tiếp `/login` để
   kiểm tra trang React và `/api/health` để kiểm tra JSON có `"status":"ok"`.
   Gửi `POST /api/auth/login` với JSON `{}` sẽ nhận HTTP 400 vì thiếu thông tin.
   Nếu Vercel trả 404, kiểm tra bản Production đã tạo hàm `/api/qshift` chưa.
   Nếu API trả 503 với mã `SERVICE_NOT_CONFIGURED`, mở Runtime Logs để xem
   tên biến còn thiếu, thêm biến cho Production rồi Redeploy. Đăng nhập với
   tài khoản thật để kiểm tra kết nối Neon.

Hàm Vercel kiểm tra cấu hình trước khi nạp `backend/src/app.js`. Khi dùng database mới hoặc có migration
mới, chạy `npm run db:init` một lần từ thư mục `backend` trên máy với đúng
`DATABASE_URL` trước khi triển khai. Không đưa `.admin.env` lên Vercel.

Trên Vercel, hệ thống kiểm tra ca thiếu chấm công khi có người xem chấm công hôm nay
hoặc quản trị viên tải thông báo. Thông báo có thể đến muộn khi không ai mở ứng dụng.
`ATTENDANCE_SCAN_MINUTES` chỉ áp dụng cho máy chủ chạy bằng `npm start`.

## Tiện ích nhân viên và PWA

**Cập nhật hệ thống.** Cài lại các gói ở cả hai thư mục bằng `npm --prefix backend ci` và
`npm --prefix frontend ci`. Trước khi triển khai trên Vercel, chạy `npm --prefix backend run db:init`
trên cơ sở dữ liệu đích để áp dụng các migration đến phiên bản 004. Máy chủ Node chạy thường trực tự áp dụng
migration lúc khởi động. Triển khai frontend và backend cùng phiên bản.

- **Hôm nay** hiển thị lịch theo giờ Việt Nam và dùng cùng kiểm tra chấm công, định vị của hệ thống.
- **Lịch rảnh** áp dụng mẫu sau khi chọn ca hoặc đánh dấu Bận cả ngày cho bảy ngày liên tiếp.
  Mẫu tuần và nháp lưu theo từng tài khoản trên thiết bị. Chỉ nút Lưu lịch rảnh gửi cho quản lý.
- **Chợ ca** mặc định cần quản lý duyệt khi nhân viên nhường ca. Quản lý có thể đổi sang chế độ
  tự động trong Chợ ca. Yêu cầu bổ sung do quản lý đăng vẫn được nhận trực tiếp.
- **Cài app và xem ngoại tuyến** cần HTTPS hoặc localhost. Mở Hôm nay khi trực tuyến để lưu
  lịch cá nhân trên thiết bị. Khi không vào mạng được, mở lại Qshift để xem bản chỉ đọc,
  gồm ca qua đêm và tối đa 60 ngày tới. Bản này có thể cũ và không thay thế lịch đã cập nhật.
  Đăng xuất xóa bản lịch. Không lưu toàn bộ phản hồi API vào bộ nhớ đệm của service worker.
  Khi chạy dev có thể đặt `VITE_ENABLE_PWA=true` trong `frontend/.env.local` để thử service worker.
- **Đồng bộ lịch cá nhân** trong Hôm nay → Tiện ích cá nhân. Chọn khoảng ngày và ứng dụng,
  nhấn Đồng bộ rồi xác nhận đăng ký. Các ca đã công bố được tính theo ngày bắt đầu, gồm cả
  hai đầu mốc. Đổi khoảng ngày giữ nguyên đăng ký cá nhân trên các máy dùng cùng liên kết.
  Ứng dụng lịch quyết định thời điểm làm mới. Apple Calendar hỗ trợ đăng ký từ liên kết.
  Google Calendar yêu cầu mở bằng trình duyệt máy tính, sau đó xem lịch trên điện thoại
  dùng cùng tài khoản Google. Có thể tải .ics để nhập bản sao một lần.
- **Chia sẻ lịch bằng URL** tạo một liên kết chỉ đọc, độc lập với lịch cá nhân. Chọn
  khoảng ngày trước khi tạo. Thay URL hoặc thu hồi sẽ dừng cập nhật từ liên kết cũ.
  Người nhận có thể giữ các ca đã tải. Giữ kín URL và tránh ghi vào log.
  Áp dụng migration 007 trước khi triển khai. Các URL mới dùng chữ ký gắn với
  `JWT_SECRET`. Nếu đổi khóa, cần đăng ký lại và gửi lại URL. Liên kết được tạo trước
  migration vẫn dùng khoảng 30 ngày trước đến 365 ngày tới cho đến khi được thu hồi riêng.

### Thông báo đẩy

Admin mở **Thông báo → Cài đặt thông báo đẩy** để bật hoặc tắt từng nhóm cho toàn bộ
thiết bị nhân viên đã đăng ký. Lựa chọn được lưu ngay. Tắt **Chấm công** sẽ dừng
nhắc quên chấm vào, chấm ra và kết quả xin đi trễ. **Nhắc trước ca** có công tắc riêng.
Email, thông báo trong ứng dụng và nút Gửi thử trên thiết bị vẫn hoạt động độc lập.

Sau khi áp dụng migration 006, các nhóm mặc định đều bật. Máy chủ gửi các sự kiện mới
ngay sau khi lưu thành công. Tác vụ định kỳ xử lý nhắc ca và thử lại các thông báo
chưa đọc trong 12 giờ gần nhất. Mỗi thiết bị dùng cùng một mã sự kiện cho cả hai
luồng để tránh gửi trùng. Bật lại một nhóm sẽ bỏ qua những tin đã phát sinh khi tắt.
Nếu yêu cầu nhập lịch rảnh vẫn đang chờ, dùng nút nhắc để tạo một thông báo mới.

1. Chạy `npx web-push generate-vapid-keys` trong thư mục `backend` sau khi cài gói.
   Cấu hình `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` và `VAPID_SUBJECT` (ví dụ `mailto:admin@example.org`)
   trong môi trường backend. Giữ ổn định cặp khóa giữa các lần triển khai. Không commit khóa riêng.
2. Trên Production của Qshift, `.github/workflows/push-reminders.yml` yêu cầu kiểm tra
   mỗi 5 phút và cho phép chạy thủ công từ GitHub Actions. GitHub có thể chạy trễ.
   Tác vụ dùng danh tính OIDC ngắn hạn để gọi `POST /api/personal/dispatch`.
   Backend xác minh kho mã, nhánh main, tên workflow và địa chỉ nhận yêu cầu.
   Khi đổi kho mã hoặc tên miền, cập nhật cả workflow và `backend/src/services/reminderAuth.js`.
   Giữ khóa VAPID riêng trong môi trường backend. Các thiết bị phải đăng ký lại nếu đổi khóa.
   Với `npm start`, máy chủ kiểm tra mỗi phút nếu có đủ cấu hình. Các triển khai riêng
   có thể dùng `GET /api/personal/dispatch` với header `Authorization: Bearer <CRON_SECRET>`.
   Trên Vercel, khi có người đang mở Qshift, bước làm mới số thông báo cũng kiểm tra
   mốc nhắc ca tối đa mỗi phút trên từng phiên máy chủ. Mỗi mốc vẫn chỉ được gửi một
   lần trên từng thiết bị. Khi không ai mở Qshift, việc nhắc ca cần tác vụ định kỳ.
3. Đăng nhập bằng tài khoản nhân viên trên HTTPS. Mở Hôm nay → Thông báo đẩy và nhắc ca,
   chọn thời gian, nhấn Bật thông báo, cho phép trên thiết bị rồi nhấn Gửi thử.
   Nếu ứng dụng chưa được cài trên iPhone, mở bằng Safari và thêm vào màn hình chính trước.
   Giữ Qshift ở phía trước khi Gửi thử để nhận xác nhận của thiết bị. Dịch vụ đẩy
   chấp nhận tin chưa đảm bảo điện thoại đã hiển thị hoặc phát âm. Để kiểm tra tác vụ định kỳ, tạo một ca sắp đến
   trong dữ liệu thử, đóng app và kiểm tra sau hai lượt chạy. Mỗi thiết bị chỉ nhận một lần
   cho cùng mốc nhắc ca. Quyền thông báo, kết nối và chế độ tiết kiệm pin có thể ảnh hưởng thời gian nhận.
4. Chọn Tắt trên thiết bị này để ngừng nhận. Hệ thống tự bỏ các đăng ký mà dịch vụ đẩy
   báo đã hết hạn (404 hoặc 410). Tránh lưu thông tin đăng ký thiết bị, khóa hoặc URL riêng vào log.
5. Nhân viên có thể bật **Chuông nhắc trước ca** riêng trên từng thiết bị và chọn
   **Nghe thử** để kiểm tra âm lượng. Khi Qshift đang hiển thị, chuông lặp tối đa
   30 giây hoặc đến khi nhấn **Tắt chuông**. Sau khi tải lại trang, hãy chạm vào
   Qshift để trình duyệt cho phép phát âm thanh. Khi đóng ứng dụng hoặc khóa màn hình,
   điện thoại quyết định âm báo dựa trên quyền thông báo và chế độ Tập trung.
