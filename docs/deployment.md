# Vodka Music 1 — Deployment, Hosting Qualification & Operations Guide

> **Constraint policy:** Strictly ₹0 ongoing cost, zero credit/debit cards, zero paid trials, zero paid add-ons, and zero billing risk.
> Never claim 24/7 uptime for a provider that sleeps or has unverified limits.

---

## 1. Free Hosting Qualification (Section 18.1 Evaluation)

Each candidate host was evaluated against the mandatory Section 18.1 criteria: no credit/debit card signup, non-trial free plan, no billing account or automatic upgrade risk, long-running Node.js processes (`Vodka Music 1` + external `NodeLink`), Discord Gateway WebSocket support, persistent disk storage for SQLite, and acceptable-use fit.

| Candidate | No Card Signup | Not a Time Trial | Always-On (No Sleep) | Persistent SQLite Storage | Verdict |
|---|---|---|---|---|---|
| **Self-Hosted (Windows / Linux / Mini-PC / Pi)** | Pass | Pass | Pass (user-controlled) | Pass (local disk) | **Selected (Verified ₹0 Path)** |
| **Oracle Cloud Always Free** | **Fail** (card verification + ~$1 temp hold; virtual/prepaid cards rejected) | Pass | Pass | Pass | **Disqualified** (card required) |
| **Render (Free Web Service)** | Pass | Pass | **Fail** (sleeps after 15m without inbound HTTP) | **Fail** (ephemeral disk; wipes SQLite) | **Disqualified** (sleeps + ephemeral FS) |
| **Koyeb** | **Fail** (card mandatory + $29 pre-auth hold) | Pass | **Fail** (free instance scales to zero after 1h idle) | **Fail** (ephemeral storage on free tier) | **Disqualified** (card + sleeps + ephemeral) |
| **Railway** | Pass (trial only) | **Fail** ($5/30-day trial, then $1/mo Free sleeping tier; Hobby is $5/mo + card) | **Fail** without card/Hobby | Partial | **Disqualified** |
| **Fly.io** | Pass (7d/$1 starter only) | **Fail** (7-day trial; monthly $5 Free plan requires card + full-month PAYG bill if exceeded) | Pass (with card) | Pass (volumes) | **Disqualified** (card + billing risk) |
| **Hugging Face Spaces (`cpu-basic`)** | Pass | Pass | **Fail** (sleeps without inbound HTTP traffic) | **Fail** (ephemeral disk unless paid storage) | **Disqualified** (sleeps + ephemeral FS) |
| **Glitch / Replit Starter** | N/A | N/A | **Fail** (Glitch ended free hosting; Replit Starter does not keep bots 24/7) | Mixed | **Disqualified** |
| **Community Pterodactyl Bot Hosts** *(e.g. Daki, NexCloud, FreeGameHost)* | Usually | Renewal-based | Conditional (periodic manual renewal/ads) | Limited | **Unverified** (128–256 MB RAM caps are too tight for Bot + NodeLink + Canvas; AUP/retention unverified) |

### Conclusion

- **No public zero-cost cloud provider currently satisfies all Section 18.1 requirements** without either requiring a credit/debit card, sleeping idle containers, wiping local SQLite storage, or operating under unverified/tight RAM quotas.
- **Self-Hosting** on your own Windows PC, spare laptop, home Linux box, or Raspberry Pi is the **only verified ₹0 path** that satisfies every requirement—and also uses a **residential IP**, which avoids datacenter IP blocks frequently enforced by YouTube/music platforms.

---

## 2. Measured Resource Footprint (Phase 10 Benchmark)

Measured locally on Node.js `v24.16.0` (Windows x64) with real processes:

| Process | Idle / Baseline Memory (RSS) | Notes |
|---|---|---|
| **NodeLink** (`3.10.0-dev.2026-11-30.8`) | **58.8 MB** (`node.exe`; 77.6 MB process tree via `cmd.exe`/`conhost.exe`) | Verified via `npm run health` (`/v4/info` HTTP 200, 50 source managers loaded) |
| **Vodka Music 1** (`31` commands, Discord.js client, Moonlink manager, `node:sqlite`, `@napi-rs/canvas` banner render) | **114.2 MB** RSS (`24.9 MB` V8 heap used) | Measured prior to active multi-guild voice streaming |
| **Combined Baseline Total** | **~173 MB RSS** | **Recommended minimum host RAM:** **512 MB** (1 GB+ comfortable for multi-guild voice, FFmpeg/DSP, and artwork rendering) |

---

## 3. Deployment Operations Runbook (Section 18.3)

All runtime paths and hostnames are environment-configured via `.env` (never hard-coded). You can deploy either side-by-side in separate terminals or supervised by `systemd` (Linux) / Windows Task Scheduler / PM2.

### 3.1 Node.js Version Check

Requires **Node.js `>=22.22.2`**:

```powershell
node -v
npm -v
```

### 3.2 Install Dependencies (Bot + External NodeLink)

**1. External NodeLink** (kept separate in sibling directory `../NodeLink` due to `GPL-3.0`):

```powershell
cd ..\NodeLink
npm install
```

**2. Vodka Music 1:**

```powershell
cd "..\Vodka Music 1"
npm install
```

### 3.3 Configure NodeLink

Inspect `../NodeLink/config.ts` (copied from `config.default.ts`):
- Keep `server.host` bound to `127.0.0.1` (`localhost`) when running on the same machine so NodeLink is **not exposed publicly**.
- Set `server.port` (e.g. `3000` to match `.env`).
- Set a strong `server.password` matching `NODELINK_PASSWORD` in `.env` (or provide via environment variables).
- Only use `NODELINK_SECURE=true` (`wss://` / `https://`) behind a TLS-terminating reverse proxy if traffic ever leaves the local private machine/network.

### 3.4 Configure `.env`

Copy `.env.example` to `.env` (never commit `.env` or paste tokens into source/logs/chat):

```powershell
Copy-Item .env.example .env
```

Required variables:
- `DISCORD_TOKEN` — Discord Bot Token (enable **Message Content Intent** in the Discord Developer Portal while prefix commands are used).
- `CLIENT_ID` — Discord Application ID.
- `NODELINK_PASSWORD` — Must match `NodeLink` `server.password`.

Recommended variables:
- `BOT_OWNER_ID` — Your Discord user ID (required to run owner-only `,stats`).
- `DEV_GUILD_ID` — Your testing guild ID.
- `BOT_PREFIX` — Defaults to `,`.
- `DATABASE_PATH` — Persistent SQLite path (defaults to `./data/vodka-music.sqlite`). Put this on persistent disk, never `/tmp`.
- `NODELINK_HOST` / `NODELINK_PORT` / `NODELINK_SECURE` — Match your NodeLink server.

### 3.5 Database Migrations

Migrations are automatic and idempotent at bot startup (`runMigrations` in `src/database/migrate.js`). Whenever pending migrations exist against a non-empty database file, Vodka Music 1 automatically flushes WAL state (`PRAGMA wal_checkpoint(TRUNCATE)`) and creates a timestamped `.pre-migrate-*.bak` backup before applying changes inside an atomic transaction.

### 3.6 Command Interface (Prefix `,` Active)

Vodka Music 1 currently operates via prefix commands (`,play`, `,search`, `,settings`, `,stats`, etc.) per owner preference; slash command registration is deferred. Ensure **Message Content Intent** is enabled in the Discord Developer Portal.

### 3.7 Startup Commands

Start **NodeLink first**, then **Vodka Music 1**.

#### Windows PowerShell (Two Terminals)

Terminal 1 (`NodeLink`):
```powershell
cd ..\NodeLink
npm start
```

Terminal 2 (`Vodka Music 1`):
```powershell
cd "..\Vodka Music 1"
npm start
```

#### Linux (`systemd` Services — Non-Docker Native Path)

`/etc/systemd/system/nodelink.service`:
```ini
[Unit]
Description=NodeLink Audio Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/vodka/NodeLink
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/vodka-music.service`:
```ini
[Unit]
Description=Vodka Music 1 Discord Bot
After=network-online.target nodelink.service
Wants=nodelink.service

[Service]
Type=simple
WorkingDirectory=/opt/vodka/vodka-music-1
EnvironmentFile=/opt/vodka/vodka-music-1/.env
ExecStart=/usr/bin/node src/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Enable & start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nodelink vodka-music
```

#### Cross-Platform PM2 Option

```bash
pm2 start "npm start" --name nodelink --cwd ../NodeLink
pm2 start src/index.js --name vodka-music-1 --cwd "../Vodka Music 1"
pm2 save
```

### 3.8 Health Verification

1. **Syntax & Unit Tests:**
   ```powershell
   npm run check
   npm test
   ```
2. **Pre-flight Health Check (Runtime + Env + SQLite + NodeLink probe):**
   ```powershell
   npm run health
   ```
   *(Pass `--skip-nodelink` with `node scripts/health-check.js --skip-nodelink` to check runtime/env/SQLite offline without NodeLink running.)*
3. **In-Discord Verification:**
   - `,ping` — confirms Gateway response and latency.
   - `,audio` — confirms NodeLink readiness, version, and ping.
   - `,stats` *(requires `BOT_OWNER_ID` set)* — shows uptime, guild count, active players, RSS/heap memory, SQLite migration count, and NodeLink stats.

### 3.9 Logs Inspection

- Development (`NODE_ENV=development` + `pino-pretty`) formats structured logs cleanly to stdout; production (`NODE_ENV=production`) emits structured JSON logs with secret redaction (`DISCORD_TOKEN`, `NODELINK_PASSWORD`, authorization headers).
- On Linux `systemd`:
  ```bash
  journalctl -u vodka-music -n 100 -f
  journalctl -u nodelink -n 100 -f
  ```

### 3.10 Restart & Graceful Recovery

- Sending `SIGINT` or `SIGTERM` triggers `shutdown()` in `src/index.js`: clears timers, persists active queue metadata snapshots to SQLite (safe metadata only, no encoded stream blobs), destroys players cleanly, checkpoints/closes SQLite, destroys Discord client, and flushes Pino logs.
- On next startup, `RecoveryService` clears expired snapshots and posts safe recovery notices where supported.

### 3.11 Backup & Restore

- **Backup SQLite safely (with WAL truncate checkpoint):**
  ```powershell
  npm run db:backup
  ```
  Optional custom destination: `node scripts/backup-db.js ./backups/manual.sqlite`

- **Restore SQLite safely (creates a `.pre-restore-*.bak` safety copy first):**
  ```powershell
  npm run db:restore -- ./data/vodka-music.sqlite.<timestamp>.bak --force
  ```

### 3.12 Safe Update & Rollback Procedure

1. Back up the database (`npm run db:backup`).
2. Pull new code (`git pull --ff-only`) and install dependencies (`npm install`).
3. Run verification (`npm test` and `npm run health`).
4. Restart `vodka-music-1` (and `NodeLink` if updated).
5. **Rollback if needed:** checkout previous Git commit (`git checkout <previous-commit>`), re-run `npm install`, restore your pre-update DB backup (`npm run db:restore -- <backup> --force`), and restart the service.

---

## 4. Acceptance Checklist Status (Section 21 Adaptation)

> Note: Slash commands and Message Content exclusion were intentionally deferred by project owner instruction in favor of `,` prefix commands (`BOT_PREFIX=,`). Items marked `[ ]` require manual live Discord voice confirmation or final host `.env` setting.

- [x] Config/env validation & secret redaction tested (`tests/unit/env.test.js`, `tests/unit/logger.test.js`)
- [x] NodeLink connection, auth, and 50 source managers verified live via `npm run health` (`NodeLink 3.10.0-dev.2026-11-30.8`)
- [x] `,play`, `,search`, queue controls, Now Playing PNG card + Components v2 buttons, autoplay, 24/7, filters, lyrics, playlists, favourites, history, `,settings`, `,stats`, SQLite persistence & backup/restore verified in automated unit tests (`58/58` passing)
- [x] Hosting provider qualification completed honestly (Self-hosting selected as verified ₹0 no-card path; cloud hosts documented honestly in Section 1)
- [x] Baseline combined resource footprint measured (`~173 MB` idle RSS; `512 MB` min / `1 GB` recommended)
- [x] Operational runbook, README, and `docs/music-sources.md` updated
- [ ] **Owner action needed before `,stats` / live voice acceptance:**
  1. Set `BOT_OWNER_ID=<your_discord_user_id>` in `.env` so `,stats` is enabled for your account.
  2. Run a live Discord voice session (`..\NodeLink` + `npm start`) to verify full end-to-end audio playback in a Discord voice channel with your updated token & residential connection.
