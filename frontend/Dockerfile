# ==========================================
# STAGE 1: Dependencies & Next.js Standalone Build
# ==========================================
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY scripts ./scripts
RUN npm ci

COPY . .

# Nhận biến môi trường build-time từ GitHub Actions CI cho Next.js NEXT_PUBLIC_* và rewrites()
ARG NEXT_PUBLIC_SITE_URL=https://riseielts.com
ARG NEXT_PUBLIC_API_MODE=live
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID=
ARG NEXT_PUBLIC_API_BASE_URL=/api/v1
ARG NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN=
ARG NEXT_PUBLIC_DEFAULT_TIMEZONE=Asia/Ho_Chi_Minh
ARG BACKEND_INTERNAL_URL=http://backend-api:3000

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_API_MODE=${NEXT_PUBLIC_API_MODE}
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID}
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
ENV NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN=${NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN}
ENV NEXT_PUBLIC_DEFAULT_TIMEZONE=${NEXT_PUBLIC_DEFAULT_TIMEZONE}
ENV BACKEND_INTERNAL_URL=${BACKEND_INTERNAL_URL}

RUN npm run build

# ==========================================
# STAGE 2: Production Standalone Runner (VPS Docker Compose)
# ==========================================
FROM node:22-alpine AS runner

RUN apk add --no-cache tini

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD sh -c 'wget -qO- "http://127.0.0.1:${PORT:-3000}/login" >/dev/null || exit 1'

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "HOSTNAME=${HOSTNAME:-0.0.0.0} PORT=${PORT:-3000} node server.js"]
