# Vodka Music 1

A modular, ₹0-hosted Discord music bot built with Node.js (ESM), `discord.js` v14, and planned `Moonlink.js` + `NodeLink` + local `SQLite` support.

> See [requirements.md](./requirements.md) for the full specification and [phases.md](./phases.md) for the phased delivery roadmap.

## Current Status — Phase 10 Complete (Ready for Self-Hosted Deployment)

- Prefix command interface enabled using `,` (`BOT_PREFIX=,`), with slash commands deferred for now per owner preference.
- Available commands:
  - General: `,ping` (`,latency`), `,help [command]` (`,h`, `,commands`), `,audio` (`,node`, `,nodestatus`), `,sources` (`,providers`)
  - Music playback:
    - `,play <query or URL>` (`,p`) — supports YouTube (`yt:`), YouTube Music (`ytm:`), SoundCloud (`sc:`), Bandcamp (`bc:`), and Spotify (`open.spotify.com` metadata/mirror match)
    - `,search <query>` (`,find`) — displays up to 5 tracks in a select menu before queueing
    - `,nowplaying`, `,pause`, `,resume` (`,unpause`), `,skip` (`,s`, `,next`), `,stop`, `,leave` (`,dc`, `,disconnect`)
    - `,volume [0-100]` (`,vol`, `,v`), `,seek <seconds or mm:ss>`
    - `,autoplay [on|off]` (`,ap`), `,247 [on|off]` (`,stay`, Manage Server required), `,filter [preset|reset]` (`,filters`, `,fx`)
  - Queue management:
    - `,queue [page]` (`,q`) — paginated queue with requesters, durations, and Prev/Next buttons
    - `,shuffle`, `,loop [off|track|queue]` (`,repeat`), `,remove <pos>` (`,rm`, `,del`), `,move <from> <to>` (`,mv`), `,clear` (with confirmation prompt on queues > 5), `,back` (`,previous`, `,prev`), `,jump <pos>` (`,skipto`)
  - Playlists & personal library (persisted in SQLite):
    - `,playlist <create|list|view|add|remove|rename|delete|load>` (`,pl`)
    - `,favourites [list|add|remove <pos>|play [pos]]` (`,favs`, `,fav`)
  - No Prefix (persisted in SQLite; Bot Owner has permanent global access):
    - `,np` (`,noprefix`) — view No Prefix info (`Users - 69/month`, `Guilds - 149/month`)
    - `,np add <user>` / `,np add <guild id> <guild name>` — grant user or guild No Prefix access (Bot Owner only)
    - `,np remove|rem <user | guild id>` — revoke No Prefix access (Bot Owner only)
    - `,np ulist` / `,np glist` — list all No Prefix users / guilds (Bot Owner only)
  - Server administration:
    - `,settings` (`,config`, `,set`) — Manage Server / Administrator required: `view`, `dj-role <add|remove|list> [@role]`, `default-volume <0-100>`, `queue-limit <1-1000>`, `request-channel <#channel|clear>`, `idle-timeout <1-1440>`, `autoplay <on|off>`, `permissions <requester-control|dj-only> <on|off>`, `reset`
    - `,stats` (`,botstats`, `,diagnostics`) — Bot Owner (`BOT_OWNER_ID`) only runtime, memory, SQLite, and NodeLink diagnostics
- Interactive Components v2 **Now Playing** card (with PNG banner, filter menu, 8 real control buttons, and per-song rotation) and **Track Enqueued** card (`Play Now`, `Play Next`, `Remove`).
- Local SQLite persistence (`node:sqlite`, versioned migrations with pre-migration backups, `npm run db:backup` / `npm run db:restore -- <backup> --force`, safe restart queue metadata recovery).
- Source capabilities and provider limitations are documented in [docs/music-sources.md](./docs/music-sources.md).
- Free-hosting evaluation, resource measurements (~173 MB combined baseline RSS; 512 MB+ recommended), and full Windows/Linux operations runbook are documented in [docs/deployment.md](./docs/deployment.md).
- Per-user and per-guild cooldowns on `,play` and `,search`, per-guild operation locks, and bounded `MAX_QUEUE_SIZE`.

## Prerequisites

- **Node.js** `>=22.22.2` (tested on `v24.16.0`)
- A Discord bot application in the Discord Developer Portal with **Message Content Intent** enabled (required while prefix commands are active)
- **NodeLink** installed separately in `../NodeLink` (never copy GPL-3.0 NodeLink source into this repo)

## Setup (Windows PowerShell & Linux)

1. **Install bot dependencies:**
   ```powershell
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` if `.env` does not exist yet, then fill in your local values (never commit `.env` or paste tokens into chat/code):
   - `DISCORD_TOKEN` — your Discord bot token
   - `CLIENT_ID` — your Discord application ID
   - `DEV_GUILD_ID` — your development server ID
   - `BOT_OWNER_ID` — Discord user ID allowed to run `,stats`
   - `BOT_PREFIX` — defaults to `,`
   - `NODELINK_HOST` — `127.0.0.1`
   - `NODELINK_PORT` — `3000` (must match `server.port` in `../NodeLink/config.ts`)
   - `NODELINK_PASSWORD` — choose a strong password and set the exact same value in `../NodeLink/config.ts` (`server.password`) or via `NODELINK_SERVER_PASSWORD`

3. **Run tests, syntax check & health pre-flight:**
   ```powershell
   npm test
   npm run check
   node scripts/health-check.js --skip-nodelink
   ```

4. **Start NodeLink (Terminal 1, from `../NodeLink`):**
   ```powershell
   npm start
   ```

5. **Verify live NodeLink health (Terminal 2, from this folder):**
   ```powershell
   npm run health
   ```

6. **Start Vodka Music 1 (Terminal 2, from this folder):**
   ```powershell
   npm start
   ```

> See [docs/deployment.md](./docs/deployment.md) for `systemd` / PM2 setup, SQLite backups (`npm run db:backup`), restore, rollback, and the Section 18.1 hosting qualification matrix.

## Discord Bot Invite Permissions

Required scopes: `bot`

Required permissions (no Administrator permission):
- View Channels
- Send Messages
- Embed Links
- Read Message History
- Connect
- Speak

## Cost & Hosting Policy

This project strictly enforces **₹0 ongoing cost**, no credit/debit-card verification, no paid trials, and no paid external APIs.
