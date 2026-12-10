#!/usr/bin/env bash
# One-time setup script for CloudPanel Ubuntu/Debian VPS (31.97.239.217)
# Run as root: bash vps-setup.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root (sudo bash vps-setup.sh)"
  exit 1
fi

WEB_DIR="/home/cloudyai/htdocs/cloudyai.in"
API_DIR="/home/cloudyai-api/htdocs/api.cloudyai.in"

read -rp "CloudPanel assigned PORT for cloudyai.in (Frontend) [e.g. 3001]: " WEB_PORT
read -rp "CloudPanel assigned PORT for api.cloudyai.in (Backend) [e.g. 4001]: " API_PORT
WEB_PORT="${WEB_PORT:-3001}"
API_PORT="${API_PORT:-4001}"

if [ "$WEB_PORT" = "$API_PORT" ]; then
  echo "ERROR: Frontend PORT and Backend PORT must be different."
  exit 1
fi

echo "==> 1. Checking rsync, curl & PostgreSQL..."
apt-get update -y
apt-get install -y rsync curl postgresql postgresql-contrib
systemctl enable postgresql
systemctl start postgresql

echo "==> 2. Checking Node.js & PM2..."
NODE_MAJOR=$(node -v 2>/dev/null | sed 's/v//' | cut -d. -f1 || echo "0")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi

echo "==> 3. Configuring PostgreSQL database (jps_erp)..."
DB_USER="jps_erp_user"
DB_NAME="jps_erp"
DB_PASS=$(openssl rand -hex 18)
JWT_SECRET=$(openssl rand -hex 32)

su - postgres -c "psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'\"" | grep -q 1 \
  && su - postgres -c "psql -c \"ALTER USER ${DB_USER} WITH PASSWORD '${DB_PASS}';\"" \
  || su - postgres -c "psql -c \"CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';\""

su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'\"" | grep -q 1 \
  || su - postgres -c "psql -c \"CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};\""

echo "==> 4. Creating production .env files..."
mkdir -p "$WEB_DIR" "$API_DIR/apps/api"

cat > "$WEB_DIR/.env" <<EOF
PORT=${WEB_PORT}
HOST=127.0.0.1
EOF

cat > "$API_DIR/apps/api/.env" <<EOF
NODE_ENV="production"
DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}?schema=public"
JWT_SECRET="${JWT_SECRET}"
CORS_ORIGIN="https://cloudyai.in,https://www.cloudyai.in"
PORT=${API_PORT}
HOST="127.0.0.1"
EOF

chown cloudyai:cloudyai "$WEB_DIR/.env"
chmod 600 "$WEB_DIR/.env"
chown -R cloudyai-api:cloudyai-api "$API_DIR/apps"
chmod 600 "$API_DIR/apps/api/.env"

echo "==> 5. Enabling PM2 auto-start on boot for both CloudPanel users..."
env PATH=$PATH:/usr/local/bin pm2 startup systemd -u cloudyai --hp /home/cloudyai || true
env PATH=$PATH:/usr/local/bin pm2 startup systemd -u cloudyai-api --hp /home/cloudyai-api || true

echo ""
echo "Setup complete!"
echo "  Frontend (.env): $WEB_DIR/.env (PORT=$WEB_PORT)"
echo "  Backend  (.env): $API_DIR/apps/api/.env (PORT=$API_PORT)"
echo "Next steps:"
echo "  1) CloudPanel -> Manage cloudyai.in & api.cloudyai.in -> verify Node.js App Port matches $WEB_PORT and $API_PORT & issue SSL certificates."
echo "  2) Add GitHub Repo Secrets: VPS_HOST=31.97.239.217, VPS_USER=root, VPS_SSH_KEY=<private key>."
echo "  3) Push to main (CI/CD auto deploys)."
echo "  4) First deploy ke baad 1 baar seed data load karein:"
echo "     su -s /bin/bash cloudyai-api -c 'cd $API_DIR && npm run db:seed'"
