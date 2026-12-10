#!/usr/bin/env bash
# ==============================================================================
# WEB-IELTS — One-Time Ubuntu 24.04 LTS VPS Bootstrap Script (VN-4: 4GB RAM)
# Usage (as root on fresh Ubuntu 24.04 VPS):
#   SSH_PORT=22 DEPLOY_USER=root bash bootstrap-vps.sh
# ==============================================================================
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run this script as root (sudo bash bootstrap-vps.sh)"
  exit 1
fi

SSH_PORT="${SSH_PORT:-22}"
DEPLOY_USER="${DEPLOY_USER:-root}"

echo "=== [1/5] Setting timezone to Asia/Ho_Chi_Minh & updating system packages ==="
timedatectl set-timezone Asia/Ho_Chi_Minh || true
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" upgrade -y
apt-get install -y ca-certificates curl gnupg ufw fail2ban openssl

echo "=== [2/5] Configuring 2GB Swapfile (safety buffer for 4GB RAM VPS) ==="
if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q '/swapfile' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi
sysctl -w vm.swappiness=10 >/dev/null
echo 'vm.swappiness=10' > /etc/sysctl.d/99-web-ielts-swap.conf

echo "=== [3/5] Installing official Docker Engine & Docker Compose v2 ==="
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" | \
    tee /etc/apt/sources.list.d/docker.list >/dev/null
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

echo "=== [4/5] Enabling UFW Firewall (SSH ${SSH_PORT}/tcp + HTTP 80 + HTTPS 443 only) & Fail2ban ==="
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

mkdir -p /etc/fail2ban/jail.d
cat > /etc/fail2ban/jail.d/sshd.local <<EOF
[sshd]
enabled = true
backend = systemd
port = ${SSH_PORT}
EOF
systemctl enable --now fail2ban

echo "=== [5/5] Creating application directory /opt/web-ielts ==="
mkdir -p /opt/web-ielts/docker/scripts
if [ "$DEPLOY_USER" != "root" ]; then
  if id "$DEPLOY_USER" >/dev/null 2>&1; then
    usermod -aG docker "$DEPLOY_USER" || true
    chown -R "${DEPLOY_USER}:${DEPLOY_USER}" /opt/web-ielts
  else
    echo "WARNING: DEPLOY_USER '${DEPLOY_USER}' does not exist yet! Create the user first, then run: usermod -aG docker '${DEPLOY_USER}' && chown -R '${DEPLOY_USER}:${DEPLOY_USER}' /opt/web-ielts" >&2
  fi
fi
chmod 750 /opt/web-ielts

echo ""
echo "=============================================================================="
echo "✅ VPS Bootstrap Complete! Freshly generated secrets you can paste into"
echo "   /opt/web-ielts/.env.production:"
echo "------------------------------------------------------------------------------"
echo "MONGO_ROOT_PASSWORD=$(openssl rand -hex 24)"
echo "MONGO_APP_PASSWORD=$(openssl rand -hex 24)"
echo "MONGO_REPLICA_SET_KEY=$(openssl rand -base64 64 | tr -d '\n')"
echo "REDIS_PASSWORD=$(openssl rand -hex 24)"
echo "JWT_ACCESS_SECRET=$(openssl rand -hex 32)"
echo "JWT_REFRESH_SECRET=$(openssl rand -hex 32)"
echo "=============================================================================="
