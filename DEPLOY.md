# CẨM NANG TRIỂN KHAI PRODUCTION TRÊN VPS VIỆT NAM (`VN-4` — ~200K/THÁNG)

> **Kiến trúc chốt:** 1 VPS SSD Việt Nam `VN-4` (`2 vCPU`, `4 GB RAM`, `30 GB SSD`, Ubuntu 24.04 LTS) chạy trọn bộ Docker Compose (`caddy` + `frontend` + `backend-api` + `backend-worker` + `redis` + `mongodb` Replica Set `rs0` + `db-backup`) + **Cloudflare** (Free DNS/WAF/SSL + R2 Object Storage `0đ` băng thông) + **Resend SMTP** + **GitHub Actions CI/CD Zero-Build**  
> **Tổng chi phí vận hành thực tế:** `~200.000đ – 235.000đ / tháng` (tính cả tên miền chia theo tháng) — Ping nội địa `5–15ms`, truy vấn API <-> MongoDB `< 0.3ms`, miễn nhiễm đứt cáp quang biển, tự động sao lưu Database lên Cloudflare R2 lúc `03:00` sáng hằng ngày.

---

## I. SƠ ĐỒ KIẾN TRÚC TỔNG THỂ & DỰ TOÁN NGÂN SÁCH

```text
[Học viên / Giáo viên / Admin tại Việt Nam (Ping ~5-15ms)]
                 │
                 ▼ (HTTPS - Tên miền riêng, VD: riseielts.com)
┌─────────────────────────────────────────────────────────────────────────┐
│  CLOUDFLARE EDGE (0đ DNS + WAF + Anti-DDoS + SSL Full Strict)           │
└────────────────┬───────────────────────────────────────┬────────────────┘
                 │ (Port 80/443 duy nhất mở ra ngoài)     │ (Presigned PUT / GET trực tiếp)
                 ▼                                       ▼
┌───────────────────────────────────────────┐  ┌─────────────────────────────────────────┐
│  VPS VIỆT NAM VN-4 (2 vCPU | 4GB | 30GB)  │  │  CLOUDFLARE R2 (APAC - Free 10GB đầu)   │
│  Mạng kín nội bộ Docker: ielts-prod-net   │  │  - Bucket: rise-ielts-prod-media        │
│                                           │  │  - Audio Listening (~300 bộ Full Test)  │
│  1. caddy (Reverse Proxy + Nén zstd/gzip) │  │  - Ảnh đề Reading/Listening             │
│     ├── /api/v1/* ──► backend-api:3000    │  │  - backups/mongodb/*.archive.gz (14d)   │
│     └── /*        ──► frontend:3000       │  └────────────────────▲────────────────────┘
│  2. frontend (Next.js 16 Standalone)      │                       │
│  3. backend-api (NestJS, APP_ROLE=api)    │                       │ (03:00 sáng hằng ngày:
│  4. backend-worker (APP_ROLE=worker)      │                       │  mongodump --gzip -> R2)
│  5. redis (Redis 7.4 AOF, max 256MB)      │                       │
│  6. mongodb (Mongo 7 rs0, cache 0.75GB)   │◄── 7. db-backup (APP_ROLE=backup)
└───────────────────┬───────────────────────┘
                    │ (SMTP TLS 465)
                    ▼
┌───────────────────────────────────────────┐
│  RESEND.COM (0đ cho 3.000 email/tháng)    │
└───────────────────────────────────────────┘
```

### Phân bổ tài nguyên thực tế trên gói `VN-4` (`4 GB RAM` / `30 GB SSD`):
- **RAM (`~2.2 – 2.4 GB / 4 GB` + `2 GB Swap` dự phòng):** Ubuntu + Docker + Caddy (`~450 MB`), MongoDB 7 khóa trần WiredTiger `0.75 GB` (`~900 MB`), Backend API + Worker + Backup (`~550 MB`), Frontend Next.js (`~250 MB`), Redis (`~80–256 MB`).
- **Ổ cứng (`~10 GB / 30 GB`):** Toàn bộ Docker images được build trên GitHub Actions (không để lại rác build trên VPS), toàn bộ Docker logs bị khóa trần `10MB × 3 file`, và toàn bộ MP3/Ảnh đề thi nằm trên Cloudflare R2 nên `20 GB` trống còn lại đủ lưu dữ liệu chữ MongoDB trong nhiều năm.

---

## II. BƯỚC 1 — CẤU HÌNH CLOUDFLARE (DNS, SSL & R2 OBJECT STORAGE)

> **Lưu ý nếu bạn đã từng cấu hình Cloudflare & R2 trước đó:**
> - **GIỮ NGUYÊN 100%:** Bucket R2 (`rise-ielts-prod-media`), CORS Policy, Rule dọn `staging/` sau 1 ngày, và bộ khóa R2 S3 API (`S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`).
> - **CHỈ CẦN LÀM 2 VIỆC MỚI:** (1) Đổi bản ghi DNS trỏ về IP của VPS `VN-4` ở mục `1.1`, và (2) Thêm 1 Lifecycle Rule tự xóa bản backup DB cũ sau 14 ngày ở mục `1.2` (bước 3).

### 1.1. Trỏ tên miền về IP VPS `VN-4`
1. Đăng nhập [dash.cloudflare.com](https://dash.cloudflare.com) -> Chọn tên miền của bạn (ví dụ `riseielts.com`).
2. Vào **DNS -> Records** (xóa các bản ghi `CNAME` cũ trỏ đi nơi khác nếu có) và tạo 2 bản ghi `A` trỏ vào **địa chỉ IPv4 của VPS**:
   - Bản ghi 1: Type **`A`** | Name: **`@`** | IPv4 address: **`<IP_VPS_VN4>`** | Proxy status: **DNS only (Đám mây xám)** *(tạm tắt 30 giây ở lần bật đầu tiên để Caddy lấy chứng chỉ SSL nhanh gọn, xong bật sang Đám mây cam ngay ở Bước 5)*.
   - Bản ghi 2: Type **`A`** | Name: **`www`** | IPv4 address: **`<IP_VPS_VN4>`** | Proxy status: **DNS only (Đám mây xám)**.
3. Vào **SSL/TLS -> Overview**: Chọn chế độ **`Full (Strict)`**.
   > **Lưu ý về gia hạn chứng chỉ SSL khi bật Đám mây cam (Orange Cloud):** Caddy tự động gia hạn chứng chỉ qua giao thức ACME `HTTP-01` (`/.well-known/acme-challenge/*` trên cổng `80`). Ở chế độ `Full (Strict)`, Cloudflare cho phép luồng xác thực ACME `HTTP-01` đi qua bình thường miễn là bạn không tạo Custom WAF Rule chặn đường dẫn `/.well-known/acme-challenge/*`. Nếu muốn khóa chặt cả cổng `80` chỉ cho Cloudflare trong nhiều năm, bạn cũng có thể dùng chứng chỉ **Cloudflare Origin CA (15 năm)** gắn vào Caddy.

### 1.2. Cấu hình Bucket Cloudflare R2 (Bao gồm Rule xoay vòng Backup DB)
1. Nếu chưa tạo bucket: Vào **R2 Object Storage -> Create bucket** -> đặt tên `rise-ielts-prod-media`, Location: **Asia-Pacific (APAC)**.
2. Trong tab **Settings -> CORS Policy** của bucket, đảm bảo có đoạn JSON sau (thay `https://riseielts.com` bằng tên miền thật của bạn, không có dấu `/` ở cuối):
   ```json
   [
     {
       "AllowedOrigins": [
         "https://riseielts.com",
         "https://www.riseielts.com"
       ],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["Content-Type", "Range"],
       "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. Trong tab **Settings -> Object lifecycle rules**, đảm bảo có đủ **2 quy tắc tự dọn rác**:
   - **Rule 1 (`cleanup-abandoned-staging-uploads`):** Prefix `staging/` -> Delete objects after **`1` day**.
   - **Rule 2 (`rotate-mongodb-nightly-backups`):** Prefix `backups/mongodb/` -> Delete objects after **`14` days** *(giữ 14 bản sao lưu Database gần nhất trên R2, tổng chỉ chiếm ~200–400MB)*.
4. Nếu chưa có khóa API: Vào **R2 -> Manage R2 API Tokens -> Create API token** (`Object Read & Write`, chỉ định bucket `rise-ielts-prod-media`) và lưu lại `S3_ENDPOINT` (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

---

## III. BƯỚC 2 — CẤU HÌNH EMAIL GIAO DỊCH TRÊN RESEND (`0Đ / 3.000 MAIL`)

1. Đăng nhập [resend.com](https://resend.com) -> **Domains -> Add Domain** -> nhập `notify.riseielts.com` (Region: `Singapore / ap-northeast-1`).
2. Xác thực các bản ghi DNS (`DKIM`, `SPF`, `DMARC`) với Cloudflare cho tới khi báo **`Verified`**.
3. Vào **API Keys -> Create API Key** -> Lưu chuỗi `re_xxxxxxxxx` làm `SMTP_PASS`.

---

## IV. BƯỚC 3 — KHỞI TẠO VPS `VN-4` (UBUNTU 24.04 LTS) CHỈ VỚI 1 SCRIPT

Khi đặt mua VPS `VN-4` (`2 vCPU / 4GB RAM / 30GB SSD`), chọn hệ điều hành **Ubuntu 24.04 LTS (64-bit)**.

### 3.1. Chạy script tự động cài đặt VPS (Swap 2GB + Docker + Tường lửa UFW + Sinh khóa bảo mật)
Mở Terminal (PowerShell trên Windows) và SSH vào VPS:

```bash
ssh root@<IP_VPS_VN4>
```

Trên VPS, tải và chạy script `bootstrap-vps.sh` (hoặc copy nội dung `docker/scripts/bootstrap-vps.sh` trong dự án lên chạy):

```bash
mkdir -p /opt/web-ielts/docker/scripts
nano /opt/web-ielts/docker/scripts/bootstrap-vps.sh
# Dán nội dung file docker/scripts/bootstrap-vps.sh vào, bấm Ctrl+O -> Enter -> Ctrl+X
bash /opt/web-ielts/docker/scripts/bootstrap-vps.sh
```

Script này sẽ tự động làm trọn gói 5 việc:
1. Chuyển múi giờ VPS về `Asia/Ho_Chi_Minh` & cập nhật bản vá bảo mật Ubuntu không gián đoạn (`--force-confdef` / `--force-confold`).
2. Tạo **`2 GB` Swapfile** (`vm.swappiness=10`) làm đệm chống tràn RAM.
3. Cài đặt **Docker Engine & Docker Compose v2** chính chủ.
4. Bật tường lửa **UFW** (chỉ mở cổng SSH, `80`, `443` — khóa chết mọi cổng nội bộ) và cấu hình **Fail2ban** (`jail.d/sshd.local`) theo đúng cổng `SSH_PORT`.
5. **In sẵn ra màn hình 6 chuỗi mật khẩu/khóa ngẫu nhiên chuẩn bảo mật** (`MONGO_ROOT_PASSWORD`, `MONGO_APP_PASSWORD`, `MONGO_REPLICA_SET_KEY`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`).

### 3.2. Tạo file biến môi trường `/opt/web-ielts/.env.production` trên VPS
```bash
nano /opt/web-ielts/.env.production
```
Copy mẫu từ file `.env.production.example` ở thư mục gốc dự án, điền:
- `GHCR_OWNER`: tên tài khoản GitHub của bạn **viết thường toàn bộ** (ví dụ `mhunglee20405`).
- `APP_DOMAIN` & `ACME_EMAIL`: tên miền thật của bạn (ví dụ `riseielts.com` và `admin@riseielts.com`).
- 6 khóa bảo mật vừa được script `bootstrap-vps.sh` sinh ra ở trên.
- Bộ thông số `S3_*` của Cloudflare R2 và `SMTP_PASS` của Resend.

Sau khi lưu file, khóa quyền đọc chỉ cho `root`:
```bash
chmod 600 /opt/web-ielts/.env.production
```

---

## V. BƯỚC 4 — KẾT NỐI GITHUB ACTIONS TỰ ĐỘNG BUILD & DEPLOY QUA SSH

### 4.1. Tạo cặp khóa SSH chuyên dụng cho GitHub Actions trên VPS
Chạy ngay trên VPS:
```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys

# Hiển thị Private Key để copy sang GitHub Secrets:
cat ~/.ssh/github_deploy
```
*(Copy toàn bộ từ dòng `-----BEGIN OPENSSH PRIVATE KEY-----` đến hết `-----END OPENSSH PRIVATE KEY-----`)*.

### 4.2. Khai báo 4 Secrets trên GitHub Repository
Trên trang GitHub repo của dự án, vào **Settings -> Secrets and variables -> Actions -> New repository secret**:

| Tên GitHub Secret | Giá trị cần điền |
| :--- | :--- |
| `VPS_HOST` | Địa chỉ IPv4 của VPS `VN-4` (ví dụ `103.xxx.xxx.xxx`) |
| `VPS_USER` | `root` (hoặc user sudo đã tạo trước và cấp quyền group `docker`) |
| `VPS_SSH_PORT` | `22` (hoặc cổng SSH riêng nếu nhà cung cấp VPS đổi cổng) |
| `VPS_SSH_PRIVATE_KEY` | Toàn bộ nội dung file `~/.ssh/github_deploy` vừa copy ở mục 4.1 |

> *(Tùy chọn cho Repo Private nếu bạn muốn gõ `docker compose pull` thủ công trên VPS về sau: Tạo thêm 1 GitHub Classic Personal Access Token chỉ tích quyền `read:packages` và đặt tên secret là `GHCR_READ_TOKEN`. Nếu không tạo, GitHub Actions vẫn tự dùng `GITHUB_TOKEN` sẵn có để đăng nhập, kéo image lên VPS rồi tự động `docker logout ghcr.io` ngay sau khi kéo xong để không lưu token hết hạn trên VPS).*

### 4.3. Đẩy code để kích hoạt tự động Build & Deploy lần đầu
Từ máy tính cá nhân của bạn, luôn kiểm tra `git status` trước khi stage để đảm bảo không đưa nhầm tệp nhạy cảm cục bộ lên Git:
```powershell
git status
git add .
git status -s
git commit -m "chore(deploy): switch production deployment to Vietnam VPS + R2 + GHCR"
git push origin main
```
1. GitHub Actions sẽ tự chạy **`CI Quality Gate`** (kiểm tra Typecheck, Lint, Unit Tests, 11 bộ Jest E2E, Playwright & kiểm thử `docker build` cho cả Backend và Frontend).
2. Ngay khi CI trên nhánh `main` báo xanh (hoặc bạn bấm **Run workflow** trên nhánh `main` trong tab **Actions -> Build GHCR & Deploy to Production VPS**), GitHub sẽ build cả 2 image `backend` & `frontend`, đẩy lên `ghcr.io`, đồng bộ `docker-compose.prod.yml` + `docker/Caddyfile` sang `/opt/web-ielts`, bật toàn bộ container, kiểm tra cả `/api/v1/health/ready` và `/login` (tự động rollback về `IMAGE_TAG` cũ nếu lỗi), ghi nhận `IMAGE_TAG` mới vào `.env.production` và dọn ảnh cũ quá 48h.

---

## VI. BƯỚC 5 — BẬT ĐÁM MÂY CAM CLOUDFLARE & TẠO TÀI KHOẢN ADMIN GỐC (CHẠY 1 LẦN)

1. **Kiểm tra HTTPS & Bật Đám mây cam Cloudflare:**
   - Mở trình duyệt truy cập `https://riseielts.com/api/v1/health/ready` -> Khi thấy `"status": "ok"`, `"mongodb": { "status": "up" }`, `"redis": { "status": "up" }` nghĩa là Caddy đã lấy xong chứng chỉ SSL chuẩn!
   - Quay lại **Cloudflare -> DNS -> Records**: Bật công tắc cả 2 bản ghi `A` (`@` và `www`) từ *DNS only* sang **Proxied (Đám mây cam)** để kích hoạt chống DDoS, WAF và CDN toàn diện.

2. **Khởi tạo Indexes MongoDB & Tạo tài khoản Quản trị viên đầu tiên:**
   SSH vào VPS và chạy 2 lệnh sau thông qua container `ielts-prod-backend-api` (giới hạn `NODE_OPTIONS="--max-old-space-size=256"` cho tiến trình CLI phụ để tiết kiệm RAM trên VPS 4GB):
   ```bash
   # 1. Đồng bộ toàn bộ Unique & Compound Indexes chuẩn trên 25 collections MongoDB Production
   docker exec -e NODE_OPTIONS="--max-old-space-size=256" ielts-prod-backend-api \
     node dist/database/scripts/init-indexes.js

   # 2. Tạo tài khoản Admin gốc ở chế độ tương tác ẩn mật khẩu (khuyên dùng để không lưu mật khẩu vào bash history)
   docker exec -it -e NODE_OPTIONS="--max-old-space-size=256" ielts-prod-backend-api \
     node dist/database/scripts/bootstrap-admin.js
   ```
   > *(Mẹo: Nếu muốn truyền tham số trực tiếp không tương tác, bắt buộc bọc mật khẩu trong **dấu nháy đơn** `'...'` — ví dụ `--password 'MatKhau$Manh!2026'` — để Bash không nuốt ký tự `$` hoặc `!`).*

   Sau bước này, đăng nhập ngay tại `https://riseielts.com/login`!

---

## VII. SỔ TAY VẬN HÀNH, XEM DB QUA COMPASS & KHÔI PHỤC BACKUP TỪ CLOUDFLARE R2

### 7.1. Các lệnh kiểm tra nhanh trên VPS (`/opt/web-ielts`)
```bash
cd /opt/web-ielts

# Xem trạng thái sức khỏe & mức ăn RAM/CPU thực tế của từng container
docker compose -f docker-compose.prod.yml --env-file .env.production ps
docker stats --no-stream

# Xem log trực tiếp của Backend API, Worker hoặc R2 Backup Daemon
docker logs -f --tail 100 ielts-prod-backend-api
docker logs -f --tail 100 ielts-prod-backend-worker
docker logs -f --tail 100 ielts-prod-db-backup
```

### 7.2. Xem Database Production bằng MongoDB Compass an toàn qua SSH Tunnel
Vì cổng `27017` đã được khóa kín khỏi Internet để chống tấn công, hãy nối cổng nội bộ `127.0.0.1:27019` trên máy cá nhân vào container Mongo qua SSH Tunnel:
1. Mở 1 cửa sổ **PowerShell** trên máy tính cá nhân và giữ cửa sổ này chạy trong lúc xem DB:
   ```powershell
   $MONGO_IP = (ssh root@<IP_VPS_VN4> "docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' ielts-prod-mongo").Trim()
   ssh -N -L 127.0.0.1:27019:${MONGO_IP}:27017 root@<IP_VPS_VN4>
   ```
2. Mở **MongoDB Compass** -> **New Connection** và dán chuỗi kết nối trỏ vào cổng cục bộ `127.0.0.1:27019`:
   ```text
   mongodb://ielts_prod_app:<MONGO_APP_PASSWORD>@127.0.0.1:27019/ielts_lms_prod?authSource=ielts_lms_prod&directConnection=true
   ```
3. Sau khi kiểm tra xong, bấm `Ctrl+C` ở cửa sổ PowerShell để đóng SSH Tunnel.

### 7.3. Sao lưu thủ công & Khôi phục Database từ Cloudflare R2 (1 lệnh)
Hệ thống tự động sao lưu toàn bộ MongoDB lúc **`03:00` sáng hằng ngày** lên R2 (`backups/mongodb/`). Ngoài ra bạn luôn chủ động được bất cứ lúc nào trên VPS:

```bash
# 1. Chụp ngay 1 bản Backup mới đẩy lên Cloudflare R2 trước khi bảo trì lớn
docker exec ielts-prod-db-backup node dist/database/scripts/r2-backup.js backup

# 2. Xem danh sách toàn bộ các bản Backup đang lưu trên Cloudflare R2 (mới nhất xếp đầu)
docker exec ielts-prod-db-backup node dist/database/scripts/r2-backup.js list

# 3. Khôi phục toàn bộ Database từ một bản Backup trên R2 (tạm dừng API & Worker khi ghi đè DB để an toàn dữ liệu)
cd /opt/web-ielts
docker compose -f docker-compose.prod.yml --env-file .env.production stop backend-api backend-worker

docker exec ielts-prod-db-backup node dist/database/scripts/r2-backup.js restore \
  --key=backups/mongodb/ielts-lms-YYYY-MM-DDTHH-mm-ss-sssZ.archive.gz \
  --confirm-restore

docker compose -f docker-compose.prod.yml --env-file .env.production start backend-api backend-worker

# Đợi vài giây cho backend-api khởi động xong (đạt healthy), sau đó đồng bộ lại indexes với trần RAM 256MB:
until docker exec ielts-prod-backend-api wget -qO- http://127.0.0.1:3000/api/v1/health/ready 2>/dev/null | grep -q '"status":"ok"'; do sleep 2; done
docker exec -e NODE_OPTIONS="--max-old-space-size=256" ielts-prod-backend-api \
  node dist/database/scripts/init-indexes.js
```
