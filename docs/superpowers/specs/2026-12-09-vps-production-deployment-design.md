# Thiết kế: Kiến trúc Triển khai Production trên VPS Việt Nam (`VN-4`) + Cloudflare R2 + GitHub Actions

- **Ngày:** 2026-12-09
- **Quy mô:** Thay đổi gọn (Hạ tầng Docker Compose Production, Reverse Proxy Caddy, Backup MongoDB -> R2, CI/CD GHCR + SSH & Cẩm nang `DEPLOY.md`)

## 1. Mục đích & Lý do (Intent & Why)
Thay thế hoàn toàn phương án triển khai Railway + MongoDB Atlas bằng **1 VPS SSD Việt Nam (`VN-4`: 2 vCPU, 4GB RAM, 30GB SSD, Ubuntu 24.04 LTS)** kết hợp **Cloudflare (DNS/WAF/SSL + R2 Object Storage `0đ` băng thông)** và **Resend SMTP**. Thiết kế này giúp đưa độ trễ học viên tại Việt Nam xuống `5–15ms`, truy vấn API <-> MongoDB nội bộ `< 0.3ms` (miễn nhiễm đứt cáp quang biển giờ cao điểm tối) và khóa cứng chi phí vận hành thực tế quanh mốc `~200.000đ/tháng`.

## 2. Mục tiêu, Ngoài phạm vi & Điều cần tránh
- **Mục tiêu (Goals):**
  1. **Cụm Docker Compose Production (`docker-compose.prod.yml` & `.env.production.example`) tối ưu riêng cho `VN-4` (4GB RAM / 30GB SSD):**
     - `caddy`: Reverse Proxy nhẹ đứng sau Cloudflare (`Full (Strict)`), tự động nén `zstd/gzip`, định tuyến `/api/v1/*` thẳng vào `backend-api:3000` và lưu lượng web còn lại vào `frontend:3000`.
     - `mongodb` (`mongo:7.0`): Chạy Replica Set 1-node `rs0` có xác thực (`keyFile` nội bộ + tài khoản quản trị), khóa trần bộ nhớ đệm `--wiredTigerCacheSizeGB 0.75` (~850MB–1GB RAM), đi kèm `mongo-init` tự động khởi tạo `rs0` an toàn lần đầu.
     - `redis` (`redis:7.4-alpine`): Bật `appendonly yes`, giới hạn `maxmemory 256mb` và xác thực `REDIS_PASSWORD`.
     - `backend-api` (`APP_ROLE=api`, heap `768MB`) và `backend-worker` (`APP_ROLE=worker`, heap `384MB`) chạy từ image `ghcr.io/<owner>/web-ielts-backend`.
     - `frontend` (Next.js 16 Standalone, heap `384MB`) chạy từ image `ghcr.io/<owner>/web-ielts-frontend` với `BACKEND_INTERNAL_URL=http://backend-api:3000`.
     - `db-backup`: Container nhẹ chạy lịch hằng đêm (`03:00 Asia/Ho_Chi_Minh`) thực thi `mongodump --archive --gzip` rồi đẩy thẳng file nén lên **Cloudflare R2** (`backups/mongodb/`), kết hợp R2 Lifecycle Rule tự xóa bản cũ sau 14 ngày.
  2. **Bảo vệ ổ cứng `30GB SSD` & Bảo mật mạng nội bộ:**
     - Khóa giới hạn Docker log (`max-size: "10m"`, `max-file: "3"`) cho toàn bộ container.
     - Chỉ mở cổng `80/443` trên `caddy`; đóng kín hoàn toàn cổng `27017` (MongoDB), `6379` (Redis) và `3000` khỏi Internet (truy cập quản trị DB qua SSH Tunnel khi cần).
  3. **Tự động hóa CI/CD Zero-Build trên VPS (`.github/workflows/deploy.yml`):**
     - Tự động kích hoạt khi `CI Quality Gate` trên nhánh `main` hoàn tất xanh (hoặc chạy thủ công `workflow_dispatch`).
     - GitHub Actions build sẵn 2 Docker image (`backend` & `frontend`) đẩy lên `ghcr.io`, sau đó SSH vào VPS chạy script cập nhật `docker compose pull && up -d`, dọn image cũ (`docker image prune -f`) và kiểm tra `/api/v1/health/ready` đạt `status: "ok"`.
  4. **Loại bỏ cấu hình Railway/Render cũ & Viết lại `DEPLOY.md`:**
     - Xóa `Backend/railway.json`, `frontend/railway.json`; cập nhật `BACKEND_INTERNAL_URL` trong `.github/workflows/ci.yml` từ `*.railway.internal` sang `http://backend-api:3000`.
     - Viết lại toàn bộ `DEPLOY.md` chi tiết từng bước cho VPS Ubuntu 24.04 (tạo Swap 2GB, UFW, Cloudflare DNS/SSL/R2, Resend, GitHub Secrets, khởi tạo Indexes & Admin gốc, và lệnh khôi phục DB từ R2).
- **Ngoài phạm vi (Non-goals):** Không thay đổi mã nguồn tính năng nghiệp vụ Backend/Frontend hay luồng chạy Local Dev (`Backend/docker-compose.yml`).
- **Điều cần tránh (Anti-goals):** Không lưu Audio Listening/Ảnh đề thi xuống đĩa cứng `30GB` của VPS (`STORAGE_TYPE=s3` bắt buộc trên Production); không chạy `docker build` trên VPS; không mở port DB/Redis ra Internet.

## 3. Phương án kỹ thuật (Approaches)
- **Phương án chọn — Docker Compose thuần + Caddy + GitHub Actions Build lên GHCR & SSH Deploy:**
  - Chiếm tổng cộng chỉ `~2.2 – 2.4 GB / 4 GB RAM` trên gói `VN-4` (kể cả MongoDB Replica Set), không tốn CPU/RAM/ổ cứng VPS cho việc build code, tự động hóa hoàn toàn sau mỗi lần `git push origin main`.
- **Các phương án loại bỏ:**
  - *Cài Dokploy / Coolify trên `VN-4`:* Tốn thêm ~600MB RAM + ~6GB SSD cho bộ quản trị panel và dễ gây nghẽn tài nguyên nếu tự build container trên VPS 30GB.
  - *Giữ MongoDB trên Atlas Singapore:* Làm tăng độ trễ mỗi giao dịch DB thêm `150–250ms` khi gọi xuyên biên giới Hà Nội <-> Singapore và tốn thêm `$8/tháng`.
