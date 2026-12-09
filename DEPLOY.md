# CẨM NANG TRIỂN KHAI PRODUCTION (PHƯƠNG ÁN B — MANAGED CLOUD PAAS ~500K/THÁNG)

> **Kiến trúc:** Railway Singapore (`frontend` + `backend-api` + `backend-worker` + `redis`) + MongoDB Atlas `Flex` (Singapore) + Cloudflare (Free DNS/WAF/CDN + R2 Object Storage `0đ` băng thông) + Resend SMTP  
> **Tổng chi phí vận hành thực tế:** `~460.000đ – 535.000đ / tháng` (`~$18 – $21 / tháng`) — Không ngủ đông 24/7, hợp pháp 100% thương mại, tự động Zero-Downtime Deploy sau khi GitHub CI xanh.

---

## I. TỔNG QUAN SƠ ĐỒ KẾT NỐI & DỰ TOÁN CHI PHÍ

```text
[Học viên / Giáo viên / Admin tại Việt Nam]
                 │
                 ▼ (HTTPS - Tên miền riêng, VD: riseielts.com)
┌─────────────────────────────────────────────────────────────────────┐
│  CLOUDFLARE EDGE (0đ DNS + WAF + Anti-DDoS + Cache /_next/static/*) │
└────────────────┬───────────────────────────────────┬────────────────┘
                 │                                   │ (Presigned PUT / GET trực tiếp)
                 ▼                                   ▼
┌──────────────────────────────────────┐  ┌─────────────────────────────────────┐
│  RAILWAY.COM (Region: Singapore)     │  │  CLOUDFLARE R2 (APAC)               │
│  Gói Hobby $5 + Pay-per-use (~$9-$11)│  │  - Bucket: rise-ielts-prod-media    │
│  Mạng nội bộ IPv6 *.railway.internal │  │  - Audio Listening 50MB & Ảnh 10MB  │
│                                      │  │  - Miễn phí 10GB đầu, 0đ băng thông │
│  1. frontend (Next.js 16 Standalone) │  └─────────────────────────────────────┘
│     └── Rewrite /api/v1/* (<1ms)     │
│         ▼                            │  ┌─────────────────────────────────────┐
│  2. backend-api (NestJS, APP_ROLE=api)──►  MONGODB ATLAS FLEX ($8/tháng)      │
│  3. backend-worker (APP_ROLE=worker) ───►  - Region: AWS Singapore            │
│  4. redis (Managed Redis Private)    │  │  - 3-Node Replica Set + Daily Backup│
└──────────────────┬───────────────────┘  └─────────────────────────────────────┘
                   │ (SMTP TLS 465)
                   ▼
┌──────────────────────────────────────┐
│  RESEND.COM (0đ cho 3.000 mail/tháng)│
│  - DKIM / SPF / DMARC tên miền riêng │
└──────────────────────────────────────┘
```

### Bảng kiểm soát ngân sách hàng tháng:
1. **Railway (`ap-southeast-1` Singapore):** `~$9 – $11 / tháng` (`~230k – 280k VNĐ`). *Khuyến nghị đặt Hard Usage Limit = `$12` trong Railway Billing để khóa trần chi phí.*
2. **MongoDB Atlas `Flex` (`ap-southeast-1` Singapore):** `$8 / tháng` cố định (`~204k VNĐ`).
3. **Cloudflare DNS/WAF (Free) + Cloudflare R2 (Pay-as-you-go):** `0đ – 15k VNĐ / tháng` (miễn phí `10 GB` đầu + `0đ` băng thông nghe đề).
4. **Resend SMTP (`3.000 mail/tháng`) + Better Stack Uptime:** `0đ`.
5. **Tên miền riêng (`.com` / `.edu.vn` chia trung bình năm):** `~25k – 35k VNĐ / tháng`.

---

## II. BƯỚC 1 — CẤU HÌNH TÊN MIỀN & CLOUDFLARE R2 (LƯU ĐỀ NGHE / ẢNH)

1. **Đưa tên miền lên Cloudflare (Gói Free):**
   - Đăng ký/đăng nhập [dash.cloudflare.com](https://dash.cloudflare.com), thêm tên miền của trung tâm (ví dụ `riseielts.com`) và đổi Nameserver tại nhà đăng ký tên miền về Cloudflare.
   - Vào mục **SSL/TLS** -> Chọn chế độ **`Full (Strict)`**.

2. **Tạo Bucket Cloudflare R2:**
   - Trên thanh bên trái Cloudflare, chọn **R2 Object Storage** (kích hoạt Pay-as-you-go, không mất phí khi dưới 10GB).
   - Bấm **Create bucket**:
     - **Bucket name:** `rise-ielts-prod-media`
     - **Location:** Chọn **Asia-Pacific (APAC)**
   - Vào tab **Settings** của bucket `rise-ielts-prod-media` -> cuộn xuống mục **CORS Policy** -> bấm **Add CORS policy** và dán chính xác đoạn JSON sau (thay `https://riseielts.com` bằng tên miền thật của bạn):
     ```json
     [
       {
         "AllowedOrigins": [
           "https://riseielts.com",
           "https://www.riseielts.com"
         ],
         "AllowedMethods": [
           "GET",
           "PUT",
           "HEAD"
         ],
         "AllowedHeaders": [
           "Content-Type",
           "Range"
         ],
         "ExposeHeaders": [
           "ETag",
           "Content-Length",
           "Content-Range"
         ],
         "MaxAgeSeconds": 3600
       }
     ]
     ```
   - Cũng trong tab **Settings** của bucket `rise-ielts-prod-media` -> mục **Object lifecycle rules** -> bấm **Add rule**:
     - **Rule name:** `cleanup-abandoned-staging-uploads`
     - **Rule scope:** Apply to objects with prefix `staging/`
     - **Lifecycle action:** Delete uploaded objects after **`1` day** *(tự động dọn sạch mọi file đang tải dở mà giáo viên đóng trình duyệt giữa chừng, không tốn dung lượng R2)*.

3. **Tạo khóa truy cập R2 S3 API:**
   - Quay ra trang chính **R2** -> bấm **Manage R2 API Tokens** -> **Create API token**:
     - **Permissions:** `Object Read & Write`
     - **Specify bucket(s):** Chỉ định riêng bucket `rise-ielts-prod-media`
   - Lưu lại 3 thông số hiển thị trên màn hình:
     - `S3_ENDPOINT`: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` *(chỉ lấy tới `.com`, không kèm tên bucket ở đuôi)*
     - `S3_ACCESS_KEY_ID`: `<Access Key ID>`
     - `S3_SECRET_ACCESS_KEY`: `<Secret Access Key>`

---

## III. BƯỚC 2 — CẤU HÌNH EMAIL GIAO DỊCH TRÊN RESEND (0Đ / 3.000 MAIL)

1. Đăng nhập [resend.com](https://resend.com) -> Vào **Domains** -> **Add Domain**.
2. Nhập tên miền phụ gửi thư: `notify.riseielts.com` (Region: `Singapore / ap-northeast-1`).
3. Bấm xác thực tự động với Cloudflare (hoặc copy 3 bản ghi TXT/MX `DKIM`, `SPF`, `DMARC` dán vào DNS Cloudflare) cho tới khi trạng thái chuyển sang **`Verified`**.
4. Vào mục **API Keys** -> **Create API Key** -> Copy chuỗi khóa dạng `re_xxxxxxxxxxxxxxxxx` (dùng làm `SMTP_PASS`).

---

## IV. BƯỚC 3 — KHỞI TẠO DATABASE MONGODB ATLAS FLEX ($8/THÁNG)

1. Đăng nhập [cloud.mongodb.com](https://cloud.mongodb.com) -> **Create Deployment**:
   - Chọn gói **`Flex`** (`$8/month` cap, có sẵn 3-Node Replica Set và Daily Backup).
   - **Cloud Provider & Region:** Chọn **AWS — Singapore (`ap-southeast-1`)**.
   - **Cluster Name:** `rise-ielts-prod`.
2. Vào **Database Access** -> Tạo Database User (ví dụ `ielts_prod_app`) với mật khẩu ngẫu nhiên mạnh (chỉ gồm chữ và số để khỏi phải URL-encode ký tự đặc biệt), quyền **`Read and write to any database`**.
3. Vào **Network Access**:
   - Thêm `0.0.0.0/0` (hoặc nếu sau này nâng gói Railway Pro có Static Outbound IP thì thay bằng IP tĩnh của Railway Singapore).
4. Bấm **Connect** -> **Drivers** -> Copy chuỗi kết nối và thêm tên database `ielts_lms_prod` vào trước dấu `?`:
   ```text
   mongodb+srv://ielts_prod_app:<MAT_KHAU_DB>@rise-ielts-prod.xxxxx.mongodb.net/ielts_lms_prod?retryWrites=true&w=majority
   ```

---

## V. BƯỚC 4 — TRIỂN KHAI 4 SERVICES TRÊN RAILWAY SINGAPORE

1. Đăng nhập [railway.com](https://railway.com), nâng cấp tài khoản lên gói **Hobby (`$5/month`)**.
   - Vào **Workspace Settings -> Usage** -> Bật **Usage Limit = `$12`** để bảo vệ ngân sách luôn quanh mốc ~500k/tháng.
2. Bấm **New Project** -> **Empty Project** -> Đặt tên `rise-ielts-production`.
   - Vào **Project Settings -> Environments / Default Region** -> Chọn **`Asia-Southeast (Singapore)`**.

### 4.1. Khai báo Shared Variables (Dùng chung cho cả API & Worker, chỉ cần nhập 1 lần)
Vào **Project Settings -> Shared Variables**, thêm các biến dùng chung sau:

| Tên biến (Shared Variable) | Giá trị chuẩn |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `API_PREFIX` | `api/v1` |
| `MONGODB_URI` | `mongodb+srv://ielts_prod_app:<PASS>@<CLUSTER>/ielts_lms_prod?retryWrites=true&w=majority` |
| `MONGODB_DNS_SERVERS` | `8.8.8.8,1.1.1.1` |
| `JWT_ACCESS_SECRET` | `<Sinh chuỗi ngẫu nhiên 64 ký tự riêng cho Production>` |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_SECRET` | `<Sinh chuỗi ngẫu nhiên 64 ký tự KHÁC Access Secret>` |
| `JWT_REFRESH_EXPIRES_IN` | `7d` |
| `STORAGE_TYPE` | `s3` |
| `S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | `rise-ielts-prod-media` |
| `S3_ACCESS_KEY_ID` | `<R2_ACCESS_KEY_ID>` |
| `S3_SECRET_ACCESS_KEY` | `<R2_SECRET_ACCESS_KEY>` |
| `S3_PRESIGN_EXPIRES_SECONDS` | `3600` |
| `SMTP_HOST` | `smtp.resend.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | `resend` |
| `SMTP_PASS` | `re_xxxxxxxxxxxxxxxxx` |
| `MAIL_FROM_NAME` | `RISE IELTS Academy` |
| `MAIL_FROM_ADDRESS` | `no-reply@notify.riseielts.com` |
| `FRONTEND_URL` | `https://riseielts.com` |
| `CORS_ALLOWED_ORIGINS` | `https://riseielts.com,https://www.riseielts.com` |

---

### 4.2. Tạo Service 1 — `redis` (Managed Redis nội bộ)
1. Trong giao diện Railway Project, bấm **+ Create** -> **Database** -> **Add Redis**.
2. Vào **Settings** của service `Redis`:
   - Đảm bảo Region là **Singapore**.
   - Trong mục **Networking -> Public Networking**: Giữ trạng thái **TẮT** (chỉ dùng mạng riêng `redis.railway.internal` bảo mật tuyệt đối).

---

### 4.3. Tạo Service 2 — `backend-api` (HTTP API)
1. Bấm **+ Create** -> **GitHub Repo** -> Chọn repo `WEB-IELTS` -> Đặt tên service là **`backend-api`**.
2. Vào tab **Settings** của `backend-api`:
   - **Source -> Root Directory:** `/Backend`
   - **Source -> Wait for CI:** Bật **`ON`** *(Railway sẽ chờ GitHub Actions chạy pass toàn bộ Unit + E2E rồi mới deploy)*.
   - **Deploy -> Healthcheck Path:** `/api/v1/health/ready`
   - **Networking -> Public Networking:** Bấm **Generate Domain** (hoặc gắn custom domain `api.riseielts.com` nếu muốn giám sát trực tiếp từ Better Stack).
3. Vào tab **Variables** của `backend-api`:
   - Bấm **Add Shared Variables** -> chọn toàn bộ các biến Shared đã tạo ở mục 4.1.
   - Thêm các biến riêng của `backend-api`:
     ```env
     APP_ROLE=api
     PORT=3000
     REDIS_URL=${{Redis.REDIS_URL}}
     NODE_OPTIONS=--max-old-space-size=1024
     HEALTH_HEAP_THRESHOLD_MB=850
     ```
   *(Lưu ý: Viết đúng tên service Redis của bạn trong `${{Redis.REDIS_URL}}` — Railway sẽ tự gợi ý biến tham chiếu khi gõ `${{`)*.

---

### 4.4. Tạo Service 3 — `backend-worker` (BullMQ Worker độc lập)
1. Bấm **+ Create** -> **GitHub Repo** -> Chọn lại repo `WEB-IELTS` -> Đặt tên service là **`backend-worker`**.
2. Vào tab **Settings** của `backend-worker`:
   - **Source -> Root Directory:** `/Backend`
   - **Source -> Wait for CI:** Bật **`ON`**.
   - **Deploy -> Custom Start Command:** `node dist/workers/worker.main`
   - **Deploy -> Healthcheck Path:** **Để trống** *(Worker chạy ngầm qua Redis, không mở cổng HTTP)*.
   - **Networking -> Public Networking:** Giữ trạng thái **TẮT**.
3. Vào tab **Variables** của `backend-worker`:
   - Bấm **Add Shared Variables** -> chọn toàn bộ biến Shared ở mục 4.1.
   - Thêm các biến riêng của `backend-worker`:
     ```env
     APP_ROLE=worker
     REDIS_URL=${{Redis.REDIS_URL}}
     NODE_OPTIONS=--max-old-space-size=384
     ```

---

### 4.5. Tạo Service 4 — `frontend` (Next.js 16 Standalone)
1. Bấm **+ Create** -> **GitHub Repo** -> Chọn repo `WEB-IELTS` -> Đặt tên service là **`frontend`**.
2. Vào tab **Settings** của `frontend`:
   - **Source -> Root Directory:** `/frontend` *(tự động nhận `frontend/railway.json` và `frontend/Dockerfile` với Healthcheck `/login`)*.
   - **Source -> Wait for CI:** Bật **`ON`**.
   - **Networking -> Custom Domain:** Nhập `riseielts.com` (và `www.riseielts.com`). Copy giá trị `CNAME` mà Railway cấp sang bảng DNS trên Cloudflare (bật đám mây cam **Proxied**).
3. Vào tab **Variables** của `frontend`, thêm đúng 5 biến sau:
   ```env
   PORT=3000
   NEXT_PUBLIC_API_MODE=live
   NEXT_PUBLIC_API_BASE_URL=/api/v1
   NEXT_PUBLIC_DEFAULT_TIMEZONE=Asia/Ho_Chi_Minh
   BACKEND_INTERNAL_URL=http://${{backend-api.RAILWAY_PRIVATE_DOMAIN}}:3000
   ```
   *(Cơ chế này định tuyến toàn bộ `/api/v1/*` đi xuyên qua mạng riêng IPv6 Singapore của Railway với độ trễ `< 1ms`, miễn phí băng thông nội bộ và giữ Cookie đăng nhập là First-Party 100% trên mọi trình duyệt Safari/iOS. Lưu ý: `BACKEND_INTERNAL_URL` được Next.js nhúng vào lúc build nên hãy tạo `backend-api` ở mục 4.3 trước khi deploy `frontend`)*.

---

## VI. BƯỚC 5 — KHỞI TẠO INDEXES & TÀI KHOẢN QUẢN TRỊ VIÊN (CHẠY 1 LẦN)

Sau khi `backend-api` trên Railway báo **Active (Healthy)**, chạy 2 lệnh khởi tạo một lần từ máy local trỏ vào `MONGODB_URI` của Atlas Flex (hoặc chạy qua `railway run` bằng Railway CLI):

```powershell
Set-Location Backend

# Tạm truyền MONGODB_URI Production chỉ cho phiên PowerShell hiện tại (không lưu vào file Git)
$env:MONGODB_URI = "mongodb+srv://ielts_prod_app:<PASS>@<CLUSTER>/ielts_lms_prod?retryWrites=true&w=majority"
$env:JWT_ACCESS_SECRET = "<CHUOI_64_KY_TU_TREN_RAILWAY>"
$env:JWT_REFRESH_SECRET = "<CHUOI_64_KY_TU_KHAC_TREN_RAILWAY>"

# 1. Tạo toàn bộ Unique & Compound Indexes trên MongoDB Atlas
npm run init:indexes

# 2. Tạo tài khoản Admin gốc đầu tiên
npm run bootstrap:admin -- --email admin@riseielts.com --password "<MAT_KHAU_ADMIN_MANH>" --fullname "RISE System Admin"
```

---

## VII. GIÁM SÁT VẬN HÀNH & XỬ LÝ SỰ CỐ NHANH

1. **Kiểm tra sức khỏe toàn diện:**
   - Truy cập `https://riseielts.com/api/v1/health/ready` -> Nếu trả về `"status": "ok"` cùng `"database": { "status": "up" }` và `"redis": { "status": "up" }` nghĩa là toàn bộ Frontend -> Private Network -> API -> MongoDB Atlas -> Redis đã thông suốt 100%.
2. **Thiết lập cảnh báo tự động (0đ):**
   - Tạo tài khoản miễn phí tại [betterstack.com](https://betterstack.com/uptime), thêm monitor kiểm tra URL `https://riseielts.com/api/v1/health/ready` mỗi **3 phút** từ khu vực **Asia (Singapore)** -> bật thông báo qua Email hoặc Telegram.
3. **Lỗi tải Audio / Ảnh lên Cloudflare R2 bị chặn CORS:**
   - Mở F12 -> tab Network khi giáo viên upload file. Nếu request `PUT` tới `*.r2.cloudflarestorage.com` báo lỗi CORS, kiểm tra lại mảng `"AllowedOrigins"` trong mục II.2 trên Cloudflare R2 đã khớp chính xác domain `https://...` (không có dấu `/` ở cuối) hay chưa.
4. **Quy trình cập nhật tính năng về sau:**
   - Chỉ cần commit và `git push origin main`.
   - GitHub Actions (`.github/workflows/ci.yml`) sẽ tự động chạy toàn bộ Typecheck, Lint, Unit Tests, 11 bộ Backend Jest E2E và Playwright E2E.
   - Ngay khi CI báo xanh, Railway Singapore tự động build bản mới và chuyển lưu lượng sang container mới mượt mà (Zero-Downtime Rolling Deploy). Nếu cần quay lại bản cũ, chỉ cần bấm **Rollback** 1 cú click trong tab **Deployments** của Railway.
