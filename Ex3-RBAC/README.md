# Ex3 — Fullstack RBAC

Ứng dụng quản trị người dùng và vai trò theo mô hình Role-Based Access Control, gồm REST API Node.js/Express/Mongoose và giao diện React chạy trên trình duyệt.

## Công nghệ

- Node.js, Express, MongoDB, Mongoose, bcryptjs và JWT.
- React 18, Axios và Babel CDN; frontend được backend phục vụ cùng origin.
- API prefix: `/api/v1`.

## Chạy ở máy cá nhân

Yêu cầu Node.js 18+ và MongoDB đang chạy.

1. Mở terminal trong thư mục `Ex3-RBAC/backend`.
2. Sao chép `.env.example` thành `.env`; cập nhật `MONGODB_URI` và đặt `JWT_SECRET` ngẫu nhiên dài ít nhất 32 ký tự.
3. Cài package và tạo dữ liệu mẫu:

   ```powershell
   npm ci
   npm run seed
   npm run dev
   ```

4. Mở `http://localhost:3001`.

Tài khoản mẫu chỉ dành cho môi trường local: `admin@rbac.local / Admin@2026`, `manager@rbac.local / Manager@2026`, `auditor@rbac.local / Auditor@2026`, `member@rbac.local / Member@2026`. Hãy thay mật khẩu và email seed nếu dùng môi trường chia sẻ. Seed cập nhật lại các tài khoản demo cùng bốn vai trò hệ thống.

## Cấu hình

`backend/.env.example` liệt kê biến môi trường. `MONGODB_URI` và `JWT_SECRET` là bắt buộc; `PORT`, `JWT_EXPIRES_IN` và `CORS_ORIGINS` có giá trị mặc định phù hợp cho local. Trong production cần đặt các biến `SEED_*_EMAIL` và `SEED_*_PASSWORD` riêng trước khi seed; mật khẩu seed production không được để trống.

## API và kiểm tra

- API: `http://localhost:3001/api/v1`
- Health: `GET /health`
- Postman: import `postman/Ex3-RBAC.postman_collection.json`. Chạy các request trong nhóm **Setup** trước, sau đó chạy T01–T24 theo thứ tự. Nhóm test tạo dữ liệu fixture trong database; chạy lại có thể tạo thêm tài khoản test.
- Kiểm tra cú pháp Node.js: `npm run check` từ thư mục `backend`.

## Triển khai

Repository có blueprint Render tại `../render.yaml`. Khi tạo Web Service từ blueprint, cấu hình một MongoDB Atlas URI, đặt secrets trong Render, chạy lệnh seed một lần với email/mật khẩu production riêng, rồi kiểm tra `/health`. Blueprint chạy frontend và API trên cùng host. Triển khai chưa được xác nhận hoàn tất cho tới khi có URL host, kết nối database và ảnh/chứng cứ kiểm tra thực tế.

## Cấu trúc

```text
Ex3-RBAC/
├── backend/      # API, middleware, models, seed
├── frontend/     # React UI, CSS và cấu hình API
├── postman/      # Collection T01–T24
└── report/       # Báo cáo theo mẫu (thư mục đầu ra)
```
