# Vodka Music 1 — Delivery Phases & Implementation Roadmap

> **Source of truth:** [requirements.md](./requirements.md)  
> **Primary runtime & stack:** Node.js `>=22.22.2` (verified local: `v24.16.0`), JavaScript ES modules (`"type": "module"`), `discord.js` v14 (`14.28.1`), `Moonlink.js` (`5.2.0`), `NodeLink` (`PerformanC/NodeLink`, Node.js `v22+`, `GPL-3.0`), local `SQLite`  
> **Mandatory constraints:** ₹0 ongoing cost, no credit/debit-card verification, no paid trials, no automatic upgrades, no Message Content Intent or prefix commands, and no direct-playback claims for metadata-only integrations.

---

## Verified Baseline & Compatibility Notes

Before executing any phase, keep these verified technical constraints in view:

1. **Workspace state:** Greenfield repository containing only `requirements.md` (and this `phases.md`). No starter source code, `package.json`, or `.git` history exists yet.
2. **Discord.js (`14.28.1`):**
   - Use `Events.ClientReady` with `client.once(...)` (not the deprecated `'ready'` string).
   - Use `flags: MessageFlags.Ephemeral` on interaction replies/defers instead of the deprecated `{ ephemeral: true }` option.
   - Register slash commands via a standalone `REST` + `Routes` script (`scripts/deploy-commands.js`), not inside `ClientReady`.
   - Restrict Gateway intents to `GatewayIntentBits.Guilds` and `GatewayIntentBits.GuildVoiceStates`.
3. **NodeLink & Moonlink.js (`5.2.0`):**
   - Both require Node.js `>=22` (Moonlink.js `5.2.0` declares `node >=22.x.x`; `requirements.md` notes NodeLink `>=22.22.2`).
   - NodeLink is licensed under **GPL-3.0** and must run as a separate external service/process rather than copying its source code into this project.
   - Moonlink.js v5 uses `new Manager({ nodes: [...] })` with `manager.use(new Connectors.DiscordJs(), client)`.
   - **Config alignment note:** NodeLink's `config.default.ts` defaults `server.port` to `2333`, whereas `requirements.md` Section 13.1 shows `NODELINK_PORT=3000`. Keep `.env` and NodeLink's `config.ts` aligned (defaulting `.env.example` to `2333` or documenting the chosen port explicitly). Also normalize `# SOUNDCLOUD_CLIENT_ID=` casing when optional sources are added later.
4. **Zod (`4.6.7`) & Pino (`10.4.0`):**
   - Zod v4 uses `error.issues` (instead of `error.errors`), top-level `z.flattenError()` / `z.treeifyError()`, and strict `z.coerce` handling (always pair with `.default()` when keys may be omitted).
   - Pino v10 handles redaction via `redact: { paths: [...], censor: '[REDACTED]' }` on the core logger before any transport (`pino-pretty` in development only).
5. **SQLite portability (`Phase 8`):**
   - Node.js 24 ships built-in `node:sqlite` (`DatabaseSync`) with zero native C++ compilation requirements, while `better-sqlite3` (`13.2.0`, `node >=22`) requires native addon prebuilds or `node-gyp`. Both will be evaluated behind repository interfaces in Phase 8 to ensure ₹0 free-host portability.

---

## Phase Overview

| Phase | Title | Core Goal | Status |
|---|---|---|---|
| 1 | Foundation | Project structure, env validation, logging, `,ping`, `,help`, prefix router, graceful shutdown, unit tests | Implemented (awaiting live Discord login test with rotated token) |
| 2 | Audio Infrastructure | Separate NodeLink service, Moonlink.js `Manager` + `DiscordJs` connector, reconnects, `,audio` diagnostics | Implemented & smoke-tested (awaiting live Discord + NodeLink run) |
| 3 | Basic Music Playback | `,play`, `,search`, YouTube/YTMusic source, voice/permission checks, `,pause`, `,resume`, `,skip`, `,stop`, `,leave`, `,volume`, `,seek` | Implemented & unit-tested (awaiting live Discord voice playback test) |
| 4 | Queue Management | `,queue` pagination, `,shuffle`, `,loop`, `,remove`, `,move`, `,clear`, `,back`/`,previous`, `,jump`, queue limits, cooldowns | Implemented & unit-tested |
| 5 | Now Playing UI | Components v2 Now Playing + Track Enqueued cards, PNG banner, real buttons/filters, `,nowplaying`, card rotation | Implemented & unit-tested |
| 6 | More Sources | SoundCloud, Bandcamp, Spotify mirror resolver, capability model, `,sources`, `docs/music-sources.md` | Implemented & tested |
| 7 | Advanced Playback | `,autoplay`, `,247` + idle disconnect rules, validated `,filter` + reset, permitted `,lyrics` | Implemented & unit-tested |
| 8 | Persistence & Personal Features | SQLite migrations & repositories, `,playlist`, `,favourites`, `,history`, DB backup/restore, restart queue metadata recovery | Implemented & tested |
| 9 | Server Administration | `,settings` (DJ roles, defaults, limits, request channel, permissions), `,stats` owner diagnostics | Implemented & tested |
| 10 | Free Hosting Qualification & Deployment | Verify ₹0 no-card/no-trial hosts against Section 18.1, resource measurement, finalized self-hosting guide, health check CLI | Implemented & documented (live multi-guild VC playback remains owner manual test) |

---

## Phase 1 — Foundation

**Objective:** Build the modular ES module skeleton, validated configuration, secret-safe structured logging, basic Discord Gateway connection, prefix command routing (`,` prefix per owner request; slash commands deferred), and unit tests.

**Deliverables & Files:**
- Repository hygiene: `.gitignore`, `.env.example`, `.env` (gitignored), `README.md`, `data/.gitkeep`, `package.json` (`"type": "module"`, `"engines": { "node": ">=22.22.2" }`)
- Config & validation: `config/defaults.js`, `src/config/env.js` (Zod v4 `parseEnv` + `loadEnv` with safe error formatting and no secret output)
- Utilities: `src/utils/logger.js` (Pino v10 with secret redaction), `src/utils/errors.js` (`AppError` + `safeReplyMessage` + `safeRespondInteraction`)
- Discord layer: `src/bot/createClient.js` (`Guilds`, `GuildVoiceStates`, `GuildMessages`, `MessageContent` intents for prefix commands), `src/bot/registerEvents.js` (`Events.ClientReady` via `once`, `Events.MessageCreate`, error/warn listeners), `src/bot/commandRouter.js`
- Initial prefix commands: `src/commands/index.js`, `src/commands/general/ping.js` (`,ping`), `src/commands/general/help.js` (`,help`)
- Entrypoint: `src/index.js` (startup + `SIGINT`/`SIGTERM` graceful shutdown + safe fatal error exit)
- Unit tests (`node:test`): `tests/unit/env.test.js`, `tests/unit/logger.test.js`, `tests/unit/commands.test.js`

**Exit Criteria:**
- Bot logs into Discord using the configured intents (enable **Message Content Intent** in Discord Developer Portal).
- `,ping` and `,help` respond reliably without duplicate or unhandled errors.
- Secrets (`DISCORD_TOKEN`, `NODELINK_PASSWORD`, etc.) are never logged or printed on validation failure.
- `npm test` (12/12 passing) and syntax checks pass.

---

## Phase 2 — Audio Infrastructure

**Objective:** Stand up NodeLink as a separate local service and connect it to the bot through Moonlink.js behind an isolated audio adapter layer.

**Deliverables & Files:**
- Separate NodeLink service in `../NodeLink` (`PerformanC/NodeLink`, `GPL-3.0`), `config.ts` copied from `config.default.ts`, bound to `127.0.0.1:3000`
- Env & health validation: `src/config/env.js` (requires `NODELINK_PASSWORD`, validates port/host/TLS, warns on placeholder password or non-loopback `NODELINK_SECURE=false`), `src/health/health.js`
- Audio adapter layer: `src/audio/createManager.js` (`Moonlink.js` `5.2.0` + `Connectors.DiscordJs`), `src/audio/nodeEvents.js` (lifecycle logging + bounded exponential backoff with jitter), `src/audio/audioAdapter.js` (clean isolation + graceful shutdown)
- Diagnostic command: `src/commands/general/audio.js` (`,audio` / `,node` / `,nodestatus`)
- Unit tests: `tests/unit/audio.test.js` and updated `tests/unit/env.test.js`, `tests/unit/commands.test.js`

**Exit Criteria:**
- NodeLink starts independently on `127.0.0.1:3000` (verified via `/v4/info` and Moonlink `nodeReady` + `ping`).
- Bot connects to NodeLink via Moonlink.js `Connectors.DiscordJs`, reports ready state via `,audio`, and shuts down cleanly on `SIGINT`/`SIGTERM`.

---

## Phase 3 — Basic Music Playback

**Objective:** Deliver reliable end-to-end voice playback for YouTube and YouTube Music via NodeLink + Moonlink.js.

**Deliverables & Files:**
- Permissions & utilities: `src/permissions/requireVoiceChannel.js` (user VC check, `ViewChannel`/`Connect`/`Speak` checks, same-VC guard), `src/utils/duration.js` (`formatDuration`, `parseSeekTimeToMs`)
- Audio & events: `src/audio/sourceResolver.js` (YouTube / YouTube Music capabilities, URL scheme/host validation, safe error translation), `src/audio/playerEvents.js` (track start/end/exception/stuck, queue end, disconnect logging), `src/audio/createManager.js` (idle auto-destroy + bounded track error handling), `src/audio/audioAdapter.js`
- Services & interactions: `src/services/playerService.js` (per-guild operation lock), `src/services/playbackService.js` (play/search/queue/controls/bounds), `src/interactions/selects/searchSelect.js` (`StringSelectMenuBuilder` + TTL session store), `src/bot/interactionRouter.js`, `src/bot/registerEvents.js` (`Events.VoiceStateUpdate` cleanup)
- Prefix commands (`src/commands/music/`): `,play` (`,p`), `,search` (`,find`), `,pause`, `,resume`, `,skip` (`,s`, `,next`), `,stop`, `,leave` (`,dc`), `,volume` (`,vol`, `,v`), `,seek`
- Unit tests: `tests/unit/duration.test.js`, `tests/unit/sourceResolver.test.js`, `tests/unit/playback.test.js`

**Exit Criteria:**
- A user in a voice channel can search, select or load a YouTube/YouTube Music track or playlist, play audio, pause/resume, seek, adjust volume (0–100), skip, stop, and disconnect cleanly.
- Missing permissions, empty results, unsupported URLs, unavailable tracks, and NodeLink outages return clear, non-crashing user messages.

---

## Phase 4 — Queue Management

**Objective:** Build deterministic, atomic, bounded queue operations with pagination and anti-spam protections.

**Deliverables & Files:**
- `src/services/queueService.js` (1-based user indexing, current track protection, bounded `MAX_QUEUE_SIZE`, atomic per-guild locks, `back` history support, `jump`)
- `src/utils/cooldowns.js` (`CooldownManager` with bounded per-user and per-guild cooldowns on `,play` and `,search`)
- Prefix commands (`src/commands/queue/`): `,queue` (`,q`), `,shuffle`, `,loop` (`,repeat`), `,remove` (`,rm`, `,del`), `,move` (`,mv`), `,clear`, `,back` (`,previous`, `,prev`), `,jump` (`,skipto`)
- Interactive handlers: `src/interactions/buttons/queueControls.js` (pagination Prev/Next + `clear` confirmation buttons for queues > 5)
- Unit tests: `tests/unit/queue.test.js` covering queue ordering, pagination, shuffle, move, removal, clear confirmation, loop modes, jump, back, bounds/limits, and cooldowns

**Exit Criteria:**
- All queue operations are atomic, 1-based in UI, bounded by `MAX_QUEUE_SIZE`, protected by cooldowns, and verified by unit tests (`npm test`).

---

## Phase 5 — Now Playing UI

**Objective:** Deliver a cohesive, interactive Vodka Music 1 Now Playing & Track Enqueued experience using Discord Components v2.

**Deliverables & Files:**
- Banner & Components v2 UI: `src/ui/cards/nowPlayingCard.js` (`@napi-rs/canvas` blurred-art banner + 5-entry thumbnail cache), `src/ui/components/nowPlayingView.js` (`ContainerBuilder` + filter dropdown + 8 real control buttons), `src/ui/components/enqueuedCard.js` (Track Enqueued card with `Play Now`, `Play Next`, `Remove`)
- Controller & handlers: `src/ui/nowPlayingController.js` (20s throttled progress refresh, per-song card rotation deleting the previous card, safe deleted-message recreation), `src/interactions/buttons/playerControls.js`, `src/interactions/buttons/enqueuedControls.js`, `src/database/personalStore.js` (SQLite persistence for Save & Favourite)
- Command: `src/commands/music/nowplaying.js` (`,nowplaying` / `,np`)
- Unit tests: `tests/unit/cards.test.js`

**Exit Criteria:**
- Users can control playback directly from the Now Playing and Track Enqueued cards; all buttons and filter presets execute real actions, validate permissions at click time, and handle deleted/stale messages cleanly.

---

## Phase 6 — More Sources

**Objective:** Expand source support responsibly while strictly enforcing capability and compliance rules from Section 2.3 and Section 9.

**Deliverables & Files:**
- Source capability registry (`src/audio/sourceResolver.js`): YouTube (`yt:`), YouTube Music (`ytm:`), SoundCloud (`sc:`), Bandcamp (`bc:`) for direct playback, plus Spotify (`open.spotify.com`) explicitly marked and labeled as `Spotify (Mirror Match)` (never claiming direct Spotify audio streaming)
- Disabled/unverified source enforcement (`Apple Music`, `Deezer`, `Tidal`, `Qobuz`) with clear explanations when links are submitted
- Discovery command & docs: `src/commands/general/sources.js` (`,sources` / `,providers`) and `docs/music-sources.md` (verified against NodeLink `3.10.0-dev.2026-11-30.8` on `2026-12-05`)
- Unit tests: `tests/unit/sourceResolver.test.js`

**Exit Criteria:**
- Every enabled source has verified search/load behavior against NodeLink, accurate UI attribution, capability gating, and documented limitations in `docs/music-sources.md`.

---

## Phase 7 — Advanced Playback

**Objective:** Add higher-level playback features only after core playback, queues, and UI are stable.

**Deliverables:**
- **Autoplay** (`,autoplay [on|off]`, alias `,ap`) with bounded recent-track deduplication history (`historySize: 20`) and clean stop message when no recommendation is available
- **24/7 voice mode** (`,247 [on|off]`, aliases `,24/7`, `,stay`, restricted via `src/permissions/requireManageGuild.js`) plus 24/7-aware `IDLE_DISCONNECT_MINUTES` timer in `PlayerService` and deliberate-kick detection
- **Audio filters** (`,filter [preset|reset]`, aliases `,filters`, `,fx`) exposing validated NodeLink/Moonlink presets without filter stacking
- **Lyrics** (`,lyrics [song]`, alias `,ly`) via `src/services/lyricsService.js` backed by NodeLink's `/v4/loadlyrics` endpoint with track-link fallback when unavailable
- Unit tests: `tests/unit/advancedPlayback.test.js`

**Exit Criteria:**
- Autoplay, 24/7 mode, validated filters, and permitted lyrics operate reliably within memory/CPU limits without destabilizing core playback.

---

## Phase 8 — Persistence & Personal Features

**Objective:** Add local persistent SQLite storage behind repositories for user playlists, favourites, history, 24/7 persistence, and safe queue metadata recovery.

**Deliverables & Files:**
- Database layer: `src/database/connection.js` (`node:sqlite` with WAL + foreign keys + transactions), `src/database/migrate.js` (pre-migration backups + `schema_migrations`), `src/database/migrations/001_initial.js`
- Repositories (`src/database/repositories/`): `personalRepository.js`, `playlistRepository.js`, `historyRepository.js`, `guildSettingsRepository.js`, `queueSnapshotRepository.js`
- Services & commands: `src/services/playlistService.js`, `src/services/recoveryService.js`, `,playlist` (`src/commands/playlist/playlist.js`), `,favourites` (`src/commands/personal/favourites.js`), `,history` (`src/commands/personal/history.js`)
- Operations scripts: `scripts/backup-db.js` (`npm run db:backup`) and `scripts/restore-db.js` (`npm run db:restore`)
- Tests: `tests/unit/persistence.test.js`

**Exit Criteria:**
- Saved playlists, favourites, history, and 24/7 settings persist across restarts; ownership and retention rules are enforced; backup/restore scripts and partial restart recovery pass tests.

---

## Phase 9 — Server Administration

**Objective:** Deliver full server-level customization, role-based access control, and safe operational diagnostics.

**Deliverables:**
- Permission guards: `src/permissions/requireDj.js` (`hasDjPermission`, `requireDjPermission`, `requireBotOwner`), `src/permissions/requireManageGuild.js`, requester-own-track policy check, and bot-owner check (`BOT_OWNER_ID`)
- `src/services/settingsService.js` backed by `guild_settings` repository, wired into `PlayerService`, `PlaybackService`, `QueueService`, Now Playing controls, and Track Enqueued controls
- Admin commands:
  - `src/commands/admin/settings.js` (`,settings` / `,config` / `,set`: `view`, `dj-role add|remove|list`, `default-volume`, `queue-limit`, `request-channel`, `idle-timeout`, `autoplay`, `permissions`, `reset`)
  - `src/commands/admin/stats.js` (`,stats` / `,botstats` / `,diagnostics` owner-only diagnostic command — uptime, guild count, active players, NodeLink status, memory usage, SQLite status, zero secrets exposed)
- Tests: `tests/unit/admin.test.js` covering every permission tier (VC member, requester, DJ role ID, Manage Guild/Admin, Bot Owner), service/button enforcement, `,settings`, and `,stats`

**Exit Criteria:**
- Per-guild settings persist in SQLite, apply immediately to playback/queue behavior, and all privileged actions enforce server-side checks.

---

## Phase 10 — Free Hosting Qualification & Deployment

**Objective:** Qualify a genuinely ₹0, no-card, no-trial hosting path (or finalize the always-on self-hosted path) and verify production operations end-to-end.

**Deliverables:**
- Evaluated candidate cloud hosts strictly against **Section 18.1** via current official pricing/docs (`Render`, `Railway`, `Fly.io`, `Koyeb`, `Oracle Cloud Always Free`, `Hugging Face Spaces`, `Replit`/`Glitch`, community bot panels); documented why no public ₹0 cloud tier passes all mandatory no-card + non-sleeping + persistent SQLite rules, and selected **Self-Hosting** as the verified ₹0 path
- Measured real combined resource footprint: `NodeLink` `58.8 MB` idle RSS + `Vodka Music 1` `114.2 MB` baseline RSS (`~173 MB` combined; `512 MB` minimum / `1 GB+` recommended)
- Added deployment health-check CLI [`scripts/health-check.js`](scripts/health-check.js) (`npm run health`) and unit tests [`tests/unit/deployment.test.js`](tests/unit/deployment.test.js)
- Complete operational & Section 18.3 deployment runbook in [`docs/deployment.md`](docs/deployment.md) plus updated [`README.md`](README.md)

**Exit Criteria:**
- Either a verified ₹0 no-card provider passes every Section 18.1 check under real load testing, or the self-hosted deployment guide is verified and documented honestly without claiming unverified 24/7 cloud uptime.
