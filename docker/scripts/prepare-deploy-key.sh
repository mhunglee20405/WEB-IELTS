#!/usr/bin/env bash
set -euo pipefail

sed -i 's/\r$//' /opt/web-ielts/.env.production
chmod 600 /opt/web-ielts/.env.production

mkdir -p /root/.ssh
chmod 700 /root/.ssh
rm -f /root/.ssh/github_deploy /root/.ssh/github_deploy.pub
ssh-keygen -t ed25519 -C "github-actions-deploy" -f /root/.ssh/github_deploy -N "" -q

touch /root/.ssh/authorized_keys
chmod 600 /root/.ssh/authorized_keys
PUB_KEY="$(cat /root/.ssh/github_deploy.pub)"
if ! grep -qxF "$PUB_KEY" /root/.ssh/authorized_keys; then
  echo "$PUB_KEY" >> /root/.ssh/authorized_keys
fi

echo ""
echo "================ COPY TU DONG BEGIN DEN HET DONG END ================"
cat /root/.ssh/github_deploy
echo "====================================================================="