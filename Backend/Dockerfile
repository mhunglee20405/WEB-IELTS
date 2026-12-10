# ==========================================
# STAGE 1: Build Stage (Đóng gói & compile)
# ==========================================
FROM node:22-alpine AS builder

WORKDIR /app

# Cài đặt toàn bộ dependencies (bao gồm devDependencies cho TypeScript & Nest CLI)
COPY package*.json ./
RUN npm ci

# Copy mã nguồn và tiến hành biên dịch TypeScript sang dist/
COPY . .
RUN npm run build

# ==========================================
# STAGE 2: Production Container Runner (VPS Docker Compose: API / Worker / R2 Backup)
# ==========================================
FROM node:22-alpine AS runner

# Cài đặt tini để quản lý tiến trình PID 1 và mongodb-tools (mongodump/mongorestore) cho dịch vụ sao lưu R2
RUN apk add --no-cache tini mongodb-tools

WORKDIR /app

# Thiết lập môi trường production & ngưỡng bộ nhớ mặc định cho container runner (ghi đè qua docker-compose.prod.yml)
ENV NODE_ENV=production
ENV APP_ROLE=all
ENV PORT=3000
ENV HEALTH_HEAP_THRESHOLD_MB=850
ENV NODE_OPTIONS="--max-old-space-size=1024"

# Chỉ cài đặt production dependencies và dọn dẹp sạch npm cache để tối ưu dung lượng image
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy dist đã build từ builder stage
COPY --from=builder /app/dist ./dist

# Tạo group/user non-root và thư mục uploads với phân quyền bảo mật
RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
  && mkdir -p /app/uploads \
  && chown -R appuser:appgroup /app/uploads /app

# Chuyển sang user non-root
USER appuser

EXPOSE 3000

# Healthcheck hỗ trợ cả 3 vai trò: HTTP API (/health/live), Background Worker và R2 DB Backup Daemon
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD sh -c 'if [ "$APP_ROLE" = "worker" ]; then pgrep -f "[n]ode.*worker.main" >/dev/null || exit 1; elif [ "$APP_ROLE" = "backup" ]; then pgrep -f "[n]ode.*r2-backup" >/dev/null || exit 1; else wget -qO- "http://127.0.0.1:${PORT:-3000}/${API_PREFIX:-api/v1}/health/live" || exit 1; fi'

# Khởi chạy thông qua tini để xử lý graceful shutdown
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main"]
