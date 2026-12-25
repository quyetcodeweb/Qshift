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

## Kiểm thử

- Chạy `npm test` trong `backend`. Bộ kiểm thử cần quyền tạo schema trên PostgreSQL.
  Nó chạy các API trong một giao dịch cô lập, hoàn tác dữ liệu thử, giả lập gửi
  email và dùng phân tích AI nội bộ.
- Chạy `npm run lint` và `npm run build` trong `frontend`.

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
