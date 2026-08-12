# Nimikh FOS — Production Deployment Runbook

Target: one Oracle Cloud **Always Free** VM — Ampere A1 (ARM64/aarch64)
shape, Ubuntu, at zero ongoing cost. Domain: `app.nimikh.com` (you
already own `nimikh.com`, no domain purchase needed). Docker Compose for
PostgreSQL only, the Fastify backend run directly via systemd, the Vite
frontend served as static files by Caddy, which also terminates HTTPS.

Nothing in this file has been run against a real server yet. Everything
here is prepared so the actual deployment (once the VM/DNS/GitHub repo
exist) is a short, mechanical sequence of copy-pasted commands, not a
design exercise done live.

**Why Oracle instead of Hetzner:** you asked to spend nothing right now.
Oracle's Always Free Ampere A1 allowance (up to 4 OCPU / 24 GB RAM,
shared across up to 4 instances, per Oracle's own docs) is genuinely
free indefinitely, not a time-limited trial — comfortably more than this
app needs. Two real trade-offs versus a paid Hetzner box, both worth
knowing going in:

- **Capacity:** Always Free Ampere A1 capacity in a given region can be
  temporarily unavailable ("Out of host capacity") when creating the
  instance. If that happens: retry, or try a different Availability
  Domain in the same region. This is a one-time provisioning annoyance,
  not an ongoing reliability issue once the instance exists.
- **Signup:** Oracle requires a card on file for identity verification
  even for Always Free resources. Oracle's own documentation states the
  card is for verification only and is not charged unless you
  deliberately upgrade the account — but it's worth knowing before you
  start the signup flow.
- **Architecture:** Ampere A1 is ARM64, not x86_64. Checked already —
  the one native npm dependency in this codebase, `argon2` (password
  hashing), ships a prebuilt `linux-arm64` binary and installs with no
  compiler toolchain needed. `postgres:16-alpine` and `caddy` are both
  official multi-arch Docker images. No code or dependency changes
  needed for ARM.

---

## 1. Directory layout on the VM

```
/opt/nfos/
└── app/                              # git clone of the private repo, `main` branch
    ├── .env                          # root env — docker-compose (Postgres) only
    ├── docker-compose.yml            # already in the repo, unmodified
    ├── apps/
    │   ├── api/
    │   │   ├── .env                  # backend production env (real secrets)
    │   │   ├── dist/                 # `npm run build` output — recreated on every deploy
    │   │   └── storage/
    │   │       ├── documents/        # Documents Vault — persists, gitignored
    │   │       └── backups/          # Backup Engine — persists, gitignored
    │   └── web/
    │       ├── .env                  # frontend build-time env (no secrets)
    │       └── dist/                 # `vite build` output — served by Caddy
    └── node_modules/                 # workspace install (npm ci at repo root)
```

`storage/documents` and `storage/backups` are already gitignored
(`apps/api/storage/` in `.gitignore`), so a redeploy — `git pull` +
rebuild — never touches them. The named Docker volume
(`nfos_postgres_data`) is likewise untouched by any redeploy: only
`docker compose up -d postgres` recreates the _container_, never the
volume, unless someone explicitly runs `docker compose down -v`
(never do this).

Config files that live outside the repo checkout:

| File on VM                             | Source in repo            |
| -------------------------------------- | ------------------------- |
| `/etc/systemd/system/nfos-api.service` | `deploy/nfos-api.service` |
| `/etc/caddy/Caddyfile`                 | `deploy/Caddyfile`        |

---

## 2. Create the instance (Oracle Cloud Console — manual, GUI)

Done in the browser at cloud.oracle.com, not from the command line:

1. Compute → Instances → Create Instance.
2. Image: **Ubuntu** (latest LTS). Shape: **VM.Standard.A1.Flex** (this
   is the Always Free ARM shape) — allocate up to 4 OCPU / 24 GB, or a
   smaller slice (e.g. 2 OCPU / 12 GB) if you'd rather keep headroom for
   a second free instance later. Either is far more than this app needs.
3. Networking: create/select a VCN, **assign a public IPv4 address**.
4. Add your SSH public key (Oracle won't let you in without one — there
   is no password login by default).
5. Create. Note the public IP once it's running.

**The two-layer firewall — the one genuinely Oracle-specific gotcha:**
unlike a typical VPS, Oracle blocks inbound traffic at _two_ independent
layers, and both need opening or nothing outside SSH will ever reach
the box:

- **Cloud layer (VCN Security List):** Networking → Virtual Cloud
  Networks → your VCN → Security Lists → Default Security List → Add
  Ingress Rules → allow TCP 80 and TCP 443 from `0.0.0.0/0` (port 22 is
  normally already open by default — confirm it).
- **Instance layer (Ubuntu's own firewall):** Oracle's stock Ubuntu
  image sometimes pre-populates `iptables` with rules stricter than a
  bare Ubuntu cloud image. After enabling `ufw` in Section 3, explicitly
  confirm with `sudo iptables -L INPUT -n -v` that no leftover REJECT
  rule for ports 80/443 is still active ahead of the ufw rules — if one
  is, remove it (`sudo iptables -D INPUT <rule>`) or install
  `iptables-persistent` and rewrite the rules explicitly, whichever the
  live output shows is needed.

DNS: point `app.nimikh.com`'s A record at the instance's public IP.
That's the one DNS change needed — I will not touch DNS myself; do this
in whatever registrar/DNS host manages `nimikh.com`.

---

## 3. One-time VM setup (SSH in as `ubuntu`, the default Oracle user)

```bash
# --- as ubuntu, first login ---
sudo adduser deploy
sudo usermod -aG sudo deploy

# Dedicated, unprivileged service account — owns the app, nothing else
sudo adduser --system --group --home /opt/nfos nfos

# Instance-level firewall: only SSH, HTTP, HTTPS.
sudo apt update && sudo apt install -y ufw
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo iptables -L INPUT -n -v   # confirm no stale REJECT rule blocks 80/443 — see Section 2

# SSH hardening — key-only, no root login. Confirm your public key is
# already in ~deploy/.ssh/authorized_keys before disabling password
# auth, or you will lock yourself out.
#   In /etc/ssh/sshd_config: PermitRootLogin no, PasswordAuthentication no
sudo systemctl restart sshd
```

Install Docker (for Postgres only — nothing else runs in a container):

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker deploy
```

Install Node 20 (matches `.nvmrc` — NodeSource's setup script
auto-detects ARM64, same command as on x86):

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo bash -
sudo apt install -y nodejs
node --version   # confirm v20.x
uname -m          # confirm aarch64 — expected on Ampere A1
which node        # confirm this matches ExecStart in deploy/nfos-api.service
```

Install Caddy:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

---

## 4. Generate production secrets

Run these **on the VM**, not on your laptop, so the values never
transit anywhere or land in shell history you'd want to keep. Paste each
result straight into the corresponding `.env` file (Section 5) and
discard the terminal scrollback afterward.

```bash
openssl rand -hex 32     # -> JWT_ACCESS_SECRET
openssl rand -hex 32     # -> JWT_REFRESH_SECRET (must differ from the one above)
openssl rand -hex 32     # -> MFA_ENCRYPTION_KEY
openssl rand -hex 32     # -> BACKUP_ENCRYPTION_KEY (must differ from MFA_ENCRYPTION_KEY)
openssl rand -base64 24  # -> POSTGRES_PASSWORD
```

**Where to store `BACKUP_ENCRYPTION_KEY`:** copy it into your password
manager (or another offline record) the moment you generate it, before
it ever touches disk in `apps/api/.env`. There is no key-recovery
mechanism by design (see `apps/api/src/config/env.ts`) — losing this key
permanently strands every backup encrypted with it. Keeping the only
other copy on the same VM defeats the purpose of a backup (one instance
loss would take out both, and Oracle's Always Free tier has no SLA).

---

## 5. First deployment

```bash
# as the deploy user
sudo mkdir -p /opt/nfos && sudo chown deploy:deploy /opt/nfos
cd /opt/nfos
git clone <PRIVATE_GITHUB_REPO_URL> app   # needs a deploy key or PAT — set up separately
cd app
git checkout main

# --- env files: copy templates, fill in real values from Section 4 ---
cp deploy/root.env.production.template .env
cp deploy/api.env.production.template apps/api/.env
cp deploy/web.env.production.template apps/web/.env
# edit all three: real secrets, real DATABASE_URL password matching
# root .env's POSTGRES_PASSWORD (CORS_ORIGIN/VITE_WS_URL are already
# set to app.nimikh.com — confirm, don't need to change)
nano .env
nano apps/api/.env
nano apps/web/.env

# --- Postgres ---
docker compose up -d postgres
docker compose ps               # wait for "healthy"

# --- install + build (root workspace covers both apps + @nfos/shared) ---
npm ci
npm run prisma:generate --workspace=apps/api
npm run prisma:migrate:deploy --workspace=apps/api   # applies existing migrations only
npm run build                                          # builds apps/api then apps/web

# --- ownership: the systemd unit runs as the "nfos" user ---
sudo chown -R nfos:nfos /opt/nfos/app

# --- systemd service ---
sudo cp deploy/nfos-api.service /etc/systemd/system/nfos-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now nfos-api
sudo systemctl status nfos-api      # confirm "active (running)"

# --- Caddy ---
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

At this point `https://app.nimikh.com` should load the app and
provision its own HTTPS certificate automatically on first request
(Caddy talks to Let's Encrypt) — no manual certbot step. This only works
once DNS (Section 2) actually resolves to this instance and both
firewall layers (Section 2) are open.

---

## 6. Verify

```bash
sudo systemctl status nfos-api caddy docker
curl -I https://app.nimikh.com                 # expect 200
curl -s https://app.nimikh.com/api/v1/health    # expect a healthy JSON body
docker port nfos-postgres                        # must show 127.0.0.1:5432 only
sudo ss -tlnp | grep -E ':(4000|5432)'            # both must show 127.0.0.1, not 0.0.0.0
```

---

## 7. Ongoing commands (for later use)

**Redeploy after a code change:**

```bash
cd /opt/nfos/app
sudo -u nfos git pull origin main
sudo -u nfos npm ci
sudo -u nfos npm run prisma:migrate:deploy --workspace=apps/api
sudo -u nfos npm run build
sudo systemctl restart nfos-api
```

**Database migration only** (no code change):

```bash
cd /opt/nfos/app
npm run prisma:migrate:deploy --workspace=apps/api
```

**Create a backup:**

```bash
cd /opt/nfos/app
npm run backup:create --workspace=apps/api
```

**Verify a backup restores correctly:**

```bash
cd /opt/nfos/app
npm run backup:verify-drill --workspace=apps/api
```

**Restart the backend:**

```bash
sudo systemctl restart nfos-api
```

**Tail backend logs:**

```bash
sudo journalctl -u nfos-api -f
```

---

## What you still need to provide manually

- The Oracle Cloud Always Free instance itself (Section 2 — GUI signup,
  card verification, instance creation, VCN security list rules).
- `app.nimikh.com`'s DNS A record pointed at the instance's public IP.
- The private GitHub repository URL and a deploy key or personal access
  token for `git clone` on the VM (repo is not pushed yet).
- Filling in every `REPLACE_ME_*` placeholder in the three env templates
  with values generated in Section 4 — done on the VM, never committed.
- A safe, offline place to store `BACKUP_ENCRYPTION_KEY` outside the VM.
