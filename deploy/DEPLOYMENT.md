# JPS Cloud ERP — CloudPanel VPS & CI/CD Deployment Guide

- **Frontend Domain:** `https://cloudyai.in` (CloudPanel Site User: `cloudyai`, App: `NODEJS`)
- **Backend Domain:** `https://api.cloudyai.in` (CloudPanel Site User: `cloudyai-api`, App: `NODEJS`)
- **VPS IP:** `31.97.239.217`

---

## Step 1: CloudPanel Par Ports & SSL Check Karein

1. CloudPanel me `cloudyai.in` → **Manage → Site Settings** me jaakar assigned **App Port** note karein (example: `3001`, hotel project ke port se alag hona chahiye).
2. CloudPanel me `api.cloudyai.in` → **Manage → Site Settings** me jaakar assigned **App Port** note karein (example: `4001`).
3. Dono domains (`cloudyai.in`, `api.cloudyai.in`) ka DNS A-record `31.97.239.217` par point hona chahiye aur CloudPanel **SSL/TLS → Actions → New Let's Encrypt Certificate** issue kar lein.
4. Note: CloudPanel UI ke internal "App Start/PM2" ke bajay hum `.github/workflows/deploy.yml` se directly `pm2` manage karenge (ya CloudPanel Vhost nginx sirf assigned port par `proxy_pass` karega).

---

## Step 2: VPS Par One-Time PostgreSQL & `.env` Setup (`vps-setup.sh`)

Server par `root` se SSH karein aur repo me diya setup script run karein:

```bash
ssh root@31.97.239.217
curl -O https://raw.githubusercontent.com/deepak-rajput15/jpserp/main/deploy/vps-setup.sh
bash vps-setup.sh
```

Script aapse CloudPanel wale dono **Ports (`WEB_PORT` aur `API_PORT`)** puchega, aur khud:
- **PostgreSQL** install karke `jps_erp` database aur strong user password bana dega
- **Node.js 22** aur **PM2** verify/install karega
- `/home/cloudyai/htdocs/cloudyai.in/.env` aur `/home/cloudyai-api/htdocs/api.cloudyai.in/apps/api/.env` secure `.env` files create kar dega
- Reboot par PM2 auto-start enable kar dega

---

## Step 3: GitHub Repository Secrets Add Karein

GitHub Repo → **Settings → Secrets and variables → Actions** me ye **Repository Secrets** add karein:

| Secret Name | Value |
|---|---|
| `VPS_HOST` | `31.97.239.217` |
| `VPS_USER` | `root` |
| `VPS_PORT` | `22` *(optional, agar custom SSH port ho to wo daalein)* |
| `VPS_SSH_KEY` | SSH private key jiski public key VPS `/root/.ssh/authorized_keys` me added ho |

Optional **Repository Variable** (`Settings → Secrets and variables → Actions → Variables`):
- `VITE_API_BASE_URL` = `https://api.cloudyai.in` *(default already `https://api.cloudyai.in` hai)*

*(Tip: Agar server par dedicated deploy key banani ho: `ssh-keygen -t ed25519 -C "github-actions-jps"` karke `.pub` VPS ke `/root/.ssh/authorized_keys` me paste karein aur private key `VPS_SSH_KEY` me daalein.)*

---

## Step 4: First Deploy & Initial Seed

1. `main` branch par push karte hi `.github/workflows/deploy.yml` chalega:
   - `npm ci` → `prisma generate` → `npm run build` (`@jps/shared`, `@jps/api`, `@jps/web`) → `npm test`
   - Frontend build `cloudyai.in` par deploy & `pm2 restart jps-erp-web`
   - Backend build `api.cloudyai.in` par deploy, `prisma db push`, aur `pm2 restart jps-erp-api`
   - Dono `/health` endpoints verify honge
2. Pehli baar deploy success hone ke baad VPS par ek baar initial master data & roles seed karein:

```bash
su -s /bin/bash cloudyai-api -c 'cd /home/cloudyai-api/htdocs/api.cloudyai.in && npm run db:seed'
```

*(Sirf first time chalana hai — har CI/CD deploy par seed nahi chalega taaki aapka live data aur passwords safe rahein.)*
