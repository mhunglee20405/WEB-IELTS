# IELTS Academic LMS — Hệ thống Quản lý Học tập & Luyện thi IELTS Chuyên sâu

Nền tảng quản trị đào tạo, giao bài tập kỷ luật 06:00 và luyện thi IELTS CBT (Reading, Listening, Vocabulary & Grammar, Dịch thuật học thuật) dành cho Trung tâm Anh ngữ, Giảng viên và Học viên.

---

## 1. Kiến trúc tổng thể

| Thành phần | Công nghệ cốt lõi | Mô tả |
| :--- | :--- | :--- |
| **Frontend (`frontend/`)** | Next.js 16 (App Router), React 19, TypeScript 6, Tailwind CSS v4, TanStack Query v5 | Giao diện đa cổng (`Student`, `Teacher`, `Admin`), hỗ trợ Sáng/Tối (WCAG AA), phòng thi CBT chuẩn quốc tế, điều hướng nhanh `Ctrl+K` & hiệu ứng chuyển động mượt 60fps |
| **Backend (`Backend/`)** | NestJS 10, Mongoose 8 (MongoDB Replica Set), BullMQ + Redis, Passport JWT, Helmet | REST API chuẩn hóa (`/api/v1`), chấm điểm tự động idempotent, hàng đợi quét hạn nộp & điểm phạt tự động, OpenAPI/Swagger |
| **Triển khai (`docker/`, `DEPLOY.md`)** | Docker Multi-stage (`node:22-alpine`), Caddy 2, GitHub Actions + GHCR, VPS Việt Nam + Cloudflare R2 | Zero-Build trên VPS, tự động backup MongoDB lên Cloudflare R2 hằng đêm, tự động rollback khi deploy lỗi, tối ưu RAM/SSD cho VPS 4GB |

---

## 2. Tính năng nổi bật theo phân quyền

### Cổng Học viên (`/student/*`)
- **Phòng thi CBT chuẩn quốc tế:** Chế độ *Full Test* hoặc *Part Practice*, đồng hồ đếm ngược cảnh báo theo ngưỡng, lưu nháp tự động (Autosave) chống mất bài, đánh dấu câu phân vân (Flag).
- **Cơ chế mở khóa học thuật thông minh:** Đạt ngưỡng điểm yêu cầu (`>= 70%` hoặc theo cấu hình hệ thống) tự động mở khóa **Đáp án giải thích chi tiết**, **Transcript nghe** và **Không gian Dịch Passage song ngữ**.
- **Sổ tay Từ vựng Ngữ cảnh:** Bôi đen trực tiếp từ/cụm từ trong bài đọc để lưu nghĩa, phiên âm và câu ngữ cảnh gốc.
- **Kỷ luật học tập minh bạch:** Theo dõi hạn nộp khung `06:00 – 06:00`, xin gia hạn tự động duyệt theo hạn mức tháng, tra cứu lịch học Google Meet và điểm phạt.

### Cổng Giảng viên (`/teacher/*`)
- **Ngân hàng đề & Trình dựng Full Test:** Soạn thảo đề Reading (TinyMCE tích hợp), Listening (upload audio + đồng bộ section), Quiz Từ vựng/Ngữ pháp; ghép nhiều Part thành Full Test hoàn chỉnh.
- **Quản lý lớp học, Lịch dạy & Giao bài:** Xếp lịch học định kỳ kèm Google Meet, xem danh sách học viên chi tiết, giao bài theo ngày và chấm nhận xét bài dịch học viên.

### Cổng Quản trị viên (`/admin/*`)
- **Quản trị toàn diện:** Quản lý người dùng & phân quyền, phê duyệt khóa học, cấu hình quy chế học vụ động (ngưỡng đạt, hạn mức gia hạn, điểm phạt), theo dõi góp ý và Nhật ký kiểm toán (Audit Logs).

---

## 3. Hướng dẫn chạy môi trường Phát triển (Local Development)

### Yêu cầu hệ thống
- **Node.js:** `>= 22.x`
- **MongoDB:** `7.x` Replica Set (hoặc MongoDB Atlas)
- **Redis:** `>= 6.x` (phục vụ hàng đợi BullMQ)

### Bước 1: Cấu hình & Khởi chạy Backend (`http://localhost:3000`)
```powershell
cd Backend
Copy-Item .env.example .env
# Cập nhật MONGODB_URI, REDIS_HOST/REDIS_PORT và JWT_* trong Backend/.env nếu cần
npm install

# Khởi tạo index chuẩn trên 25 collections MongoDB (chạy lần đầu)
npm run init:indexes

# Chạy server chế độ phát triển trên cổng 3000
npm run start:dev
```
> Tài liệu Swagger API mở tại: `http://localhost:3000/api/v1/docs` (khi không chạy `NODE_ENV=production`).

### Bước 2: Cấu hình & Khởi chạy Frontend (`http://localhost:3001`)
```powershell
cd frontend
Copy-Item .env.example .env.local
npm install

# Chạy Next.js dev server trên cổng 3001 (proxy /api/v1 sang Backend cổng 3000)
npm run dev -- -p 3001
```
> Có thể chạy độc lập ở chế độ dữ liệu mẫu (`NEXT_PUBLIC_API_MODE=mock`) hoặc kết nối trực tiếp Backend thật (`NEXT_PUBLIC_API_MODE=live`).

---

## 4. Kiểm chuẩn chất lượng trước bàn giao (Quality Gate)

```powershell
# Kiểm tra toàn diện Frontend (TypeScript + ESLint + 254 Unit/Integration Tests + Production Build + Playwright E2E)
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e

# Kiểm tra toàn diện Backend (TypeScript + ESLint + 533 Unit Tests + Nest Build)
cd ../Backend
npx tsc --noEmit
npm run lint
npm test
npm run build
```

---

## 5. Tài liệu triển khai Production

Xem hướng dẫn chi tiết từng bước triển khai Production lên **VPS Việt Nam (`VN-4`) + Cloudflare (DNS/WAF/R2) + Resend + GitHub Actions CI/CD** tại [DEPLOY.md](./DEPLOY.md).
