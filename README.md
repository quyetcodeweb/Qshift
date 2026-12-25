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

[Vercel Services](https://vercel.com/docs/services) dùng `vercel.json` ở gốc
repo để định tuyến `/api/*` tới Express và các trang còn lại tới React/Vite.

1. Trong **Settings → Build and Deployment**, đặt **Root Directory** về gốc repo
   (`./`). Tắt các lệnh build, cài đặt và thư mục output ghi đè của frontend cũ.
2. Trong **Settings → Environment Variables**, đặt `DATABASE_URL` trỏ đến Neon
   đã khởi tạo và `JWT_SECRET` riêng cho Production. Bổ sung cấu hình SMTP và
   khóa AI nếu dùng. Không thêm tiền tố `VITE_` cho các bí mật này.
   Bản production gọi `/api` cùng tên miền nên có thể bỏ `VITE_API_URL`.
3. Triển khai commit có cấu hình mới. Mở `/api/health` trên tên miền của project
   để kiểm tra API trả JSON, rồi đăng nhập để kiểm tra kết nối Neon.

Vercel dùng trực tiếp `backend/src/app.js`. Khi dùng database mới hoặc có migration
mới, chạy `npm run db:init` một lần từ thư mục `backend` trên máy với đúng
`DATABASE_URL` trước khi triển khai. Không đưa `.admin.env` lên Vercel.

Trên Vercel, hệ thống kiểm tra ca thiếu chấm công khi có người xem chấm công hôm nay
hoặc quản trị viên tải thông báo. Thông báo có thể đến muộn khi không ai mở ứng dụng.
`ATTENDANCE_SCAN_MINUTES` chỉ áp dụng cho máy chủ chạy bằng `npm start`.
