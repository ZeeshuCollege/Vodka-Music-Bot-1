# Vodka Music 1 — Product & Technical Requirements

> **Document status:** Initial implementation specification  
> **Project:** Vodka Music 1  
> **Product type:** Discord music bot  
> **Primary development environment:** Google Antigravity IDE with the user's Neon coding agent  
> **Primary language:** JavaScript (Node.js, ES modules)  
> **Discord library:** discord.js v14  
> **Audio client:** Moonlink.js  
> **Audio server:** NodeLink (preferred; compatibility must be verified against the selected versions)  
> **Database:** Local SQLite  
> **Hosting constraint:** ₹0 ongoing cost, no credit/debit-card verification, no paid trial, and no mandatory upgrade

---

## 1. Project vision

Build **Vodka Music 1**, a polished, reliable, Hade-style Discord music bot for the owner's Discord server. The bot should feel like a complete music product rather than a collection of basic commands. It should provide fast music search and playback, dependable queue management, a clean interactive Now Playing message, playlists, server configuration, and advanced playback features.

The architecture should be modular and portable so it can run locally during development and later be deployed to a genuinely free hosting option that does not require a payment card.

### 1.1 Product goals

1. Provide reliable music playback in Discord voice channels.
2. Make common music controls available through slash commands and interactive message buttons.
3. Support search, direct track links, supported playlist links, and multiple compatible music sources.
4. Provide a polished Now Playing embed with track information, requester, progress, and controls.
5. Support saved playlists, favourites, history, and per-server preferences.
6. Include useful administrative controls such as DJ roles, queue limits, default volume, and 24/7 mode.
7. Recover gracefully from Discord disconnects, audio-node reconnects, source failures, and process restarts.
8. Keep the full implementation free and open-source where possible, without requiring paid APIs or subscriptions.
9. Keep the code understandable and maintainable so the owner can extend it using Antigravity and the Neon agent.

### 1.2 Non-goals

- Do not copy Hade's source code, private assets, branding, or exact proprietary UI. Use Hade only as a feature and quality reference.
- Do not bypass DRM, paid subscriptions, access controls, or platform restrictions.
- Do not download or permanently store copyrighted audio files.
- Do not promise that every music service, playlist, or track will always work. Availability depends on the source module, provider rules, credentials, and third-party changes.
- Do not add a web dashboard in the initial release. Keep the architecture ready for one later, but prioritize the Discord bot.
- Do not require a paid database, paid API, paid monitoring service, or paid hosting service.

---

## 2. Hard constraints and decision rules

These requirements are mandatory. Do not weaken them without asking the owner.

### 2.1 Cost and hosting

- The total required operating cost must be **₹0**.
- Hosting must not require credit-card or debit-card verification.
- Do not use a free trial that becomes paid automatically.
- Do not use a provider that requires adding a payment method to activate its free tier.
- Do not enable billing, paid add-ons, paid overages, or automatic upgrades.
- Do not rely on temporary promotional credits as the long-term hosting plan.
- Prefer a service that allows persistent Node.js processes, outbound Discord Gateway connections, a long-running audio service, and persistent storage.
- The host must permit both the Discord bot and the audio server to run continuously, either as separate services or as supported processes in one deployment.
- Verify current provider terms, resource limits, sleep/idle policy, renewal requirements, storage persistence, and acceptable-use policy before selecting a host. Do not infer that a plan is permanently free from a marketing banner alone.
- If no cloud provider currently satisfies every requirement, keep the application fully portable and support self-hosting on the owner's always-on computer or hardware. Explain that local hosting has no hosting-provider fee but still uses electricity and an internet connection.
- Never claim that a third-party provider is guaranteed to remain free forever. Provider terms can change.

### 2.2 Resource limits

- Target efficient operation on a small free instance.
- Avoid memory-heavy frameworks, unnecessary services, frequent polling, and excessive Discord message edits.
- Make queue length, concurrent players, autoplay, filters, and 24/7 behavior configurable.
- The bot must detect resource or host limitations and log a clear warning rather than silently crashing.
- Do not assume a provider's advertised RAM is sufficient. Measure memory and CPU with the bot and NodeLink running together before production deployment.

### 2.3 Music-source compliance

- Prefer source modules that are supported by the selected NodeLink release and can be used in accordance with the relevant provider's terms.
- Treat a provider integration as one of three distinct capabilities: direct playable source, metadata/search resolver, or mirror/resolver that hands playback to another source. The UI and documentation must not misrepresent which service supplies the audio stream.
- Spotify, Apple Music, Deezer, Tidal, Qobuz, and similar service links must not be described as direct audio streaming unless the current supported integration genuinely provides lawful playback under that service's terms.
- Where permitted, a link may be read for metadata and matched to an independently playable, permitted source. Do not extract, decrypt, record, or bypass protected streams.
- Do not add unofficial source plugins until their compatibility, maintenance status, security, and provider terms have been reviewed.
- A source failure must produce a useful message and must not crash the bot.

### 2.4 Development workflow

- Use Antigravity IDE and the user's selected Neon agent to develop the project.
- Treat this `requirements.md` as the product's source of truth.
- Before making large changes, inspect the existing repository and preserve working behavior.
- Work in small phases. After each phase, run the relevant tests and report what was actually verified.
- Do not invent package APIs. Read the current official documentation and inspect installed package typings/source when uncertain.
- Do not claim a feature is complete merely because files were generated. It must be implemented, tested, and documented.

---

## 3. Technology stack

### 3.1 Required stack

| Area | Preferred technology | Requirements |
|---|---|---|
| Runtime | Node.js | Use a version supported by both discord.js and NodeLink. NodeLink currently documents Node.js `>=22.22.2`; confirm the current minimum before installation. |
| Language | JavaScript | ES modules (`type: module`). Use JSDoc types for important interfaces. |
| Discord integration | discord.js v14 | Slash commands, buttons, select menus, modals, guild and voice state events. |
| Audio client | Moonlink.js | Connects the bot to the audio server and manages player/queue state. |
| Audio server | NodeLink | Run as a separate service/process. Confirm Moonlink.js and NodeLink version compatibility before locking dependencies. |
| Database | SQLite | Local persistent database for settings, playlists, favourites, and history. |
| Validation | Zod or an equivalent maintained validator | Validate environment variables, configuration, and user-provided values. |
| Logging | Pino or a small structured logger | Redact secrets and avoid high-volume logs. |
| Tests | Node.js test runner or Vitest | Unit, integration, and command behavior tests. Choose one and use it consistently. |
| Version control | Git + GitHub | Keep source and documentation backed up. Never commit secrets or runtime database files. |
| IDE / agent | Antigravity IDE + Neon agent | Follow this file and the repository instructions. |

### 3.2 Dependency policy

- Use stable, maintained releases unless a feature explicitly requires a prerelease.
- Pin compatible versions in `package-lock.json`.
- Do not install several libraries that solve the same problem.
- Do not add an extra Lavalink client, voice library, or audio framework alongside Moonlink.js unless there is a documented technical reason.
- Verify NodeLink compatibility before choosing a Moonlink.js version.
- Keep NodeLink as a separately configured service rather than copying its source code into the bot project.
- Review package maintenance, license, release history, and security advisories before adding important dependencies.
- The NodeLink repository currently identifies itself as GPL-3.0. Preserve its license notices and review applicable obligations before redistributing a bundled deployment. Do not copy NodeLink source into this project without understanding those obligations.

### 3.3 External services

External services must be optional. The bot's core playback and basic server configuration must not depend on a paid API.

- Do not require a hosted PostgreSQL database. SQLite is the default.
- Do not require a paid lyrics API.
- Do not require a paid Spotify, Apple Music, or other streaming subscription for the bot to function.
- If an optional provider requires its own API key, make that integration disabled by default and document how to configure it without exposing the key.

---

## 4. Architecture

### 4.1 High-level architecture

```text
Discord Server
    |
    | Slash commands / buttons / select menus
    v
Vodka Music 1 Bot (Node.js + discord.js)
    |
    | Application services and playback rules
    v
Moonlink.js Manager
    |
    | Lavalink-compatible protocol
    v
NodeLink Audio Server
    |
    | Supported source modules / permitted resolvers
    v
Music Providers and playable sources

Bot services ---> SQLite database
Bot + NodeLink ---> structured logs / health checks
Git repository ---> GitHub backup
```

### 4.2 Process layout

- The Discord bot and NodeLink must be treated as separate services, even if a host eventually runs them on the same machine.
- The bot should connect to NodeLink through a private/local address where possible.
- NodeLink's REST and WebSocket endpoints must not be exposed publicly without authentication and a clear need.
- If the provider supports multiple services, deploy the bot and NodeLink separately on the same private network.
- If the provider supports only one application, use a documented process supervisor or container arrangement only if its terms permit multiple long-running processes. Do not use fragile background-shell tricks.
- Provide a local development setup for both processes.

### 4.3 Application layers

1. **Discord layer:** command registration, interaction routing, buttons, select menus, embeds, permission checks.
2. **Application services:** play requests, queue operations, player lifecycle, server preferences, playlists, history.
3. **Audio adapter:** isolates Moonlink.js from business logic so an audio client can be replaced later.
4. **Persistence layer:** repositories and SQLite migrations.
5. **Source integration layer:** source capabilities, provider-specific metadata, source availability and error translation.
6. **Operations layer:** configuration, logging, health checks, graceful shutdown, backups and deployment scripts.

### 4.4 Suggested project structure

The agent may adjust names when needed, but keep responsibilities separated. Do not place the entire bot in one large file.

```text
vodka-music-1/
├── requirements.md
├── README.md
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
├── config/
│   └── defaults.js
├── src/
│   ├── index.js
│   ├── bot/
│   │   ├── createClient.js
│   │   ├── registerEvents.js
│   │   └── interactionRouter.js
│   ├── commands/
│   │   ├── music/
│   │   ├── queue/
│   │   ├── playlist/
│   │   ├── personal/
│   │   └── admin/
│   ├── interactions/
│   │   ├── buttons/
│   │   ├── selects/
│   │   └── modals/
│   ├── audio/
│   │   ├── createManager.js
│   │   ├── nodeEvents.js
│   │   ├── playerEvents.js
│   │   ├── sourceResolver.js
│   │   └── audioAdapter.js
│   ├── services/
│   │   ├── playbackService.js
│   │   ├── queueService.js
│   │   ├── playerService.js
│   │   ├── playlistService.js
│   │   ├── lyricsService.js
│   │   └── settingsService.js
│   ├── database/
│   │   ├── connection.js
│   │   ├── migrate.js
│   │   ├── migrations/
│   │   └── repositories/
│   ├── permissions/
│   │   ├── requireVoiceChannel.js
│   │   ├── requireDj.js
│   │   └── requireManageGuild.js
│   ├── ui/
│   │   ├── embeds/
│   │   ├── components/
│   │   └── formatters/
│   ├── config/
│   │   └── env.js
│   ├── utils/
│   │   ├── logger.js
│   │   ├── errors.js
│   │   ├── duration.js
│   │   └── cooldowns.js
│   └── health/
│       └── health.js
├── data/
│   └── .gitkeep
├── scripts/
│   ├── deploy-commands.js
│   ├── backup-db.js
│   └── restore-db.js
└── tests/
    ├── unit/
    ├── integration/
    └── fixtures/
```

---

## 5. Discord application and bot behavior

### 5.1 Application setup

- Use a Discord application named `Vodka Music 1`.
- Use a bot account attached to that application.
- Use application commands (slash commands) as the primary command interface.
- Do not require Message Content Intent or prefix commands for the core product.
- Required Gateway intents should be limited to those actually needed, including `Guilds` and `GuildVoiceStates` for music playback.
- Register commands in a test guild during development and globally only when ready.
- Do not request Administrator permission for the bot.

### 5.2 Required Discord permissions

Request only the permissions needed for the features being enabled:

- View Channels
- Send Messages
- Embed Links
- Read Message History
- Connect
- Speak
- Use Application Commands
- Add Reactions only if a later feature explicitly needs them

The bot must check its permissions before attempting playback and explain which permission is missing.

### 5.3 Core interaction rules

- Defer interactions that may take longer than Discord's initial response window.
- Respond with a clear success, progress, or error message.
- Avoid duplicate responses to an interaction.
- Use ephemeral replies for private validation errors and administrative feedback where appropriate.
- Handle expired, deleted, or inaccessible interaction messages without crashing.
- Commands must be safe to run repeatedly where practical.
- Use buttons/select menus for common actions, with a clear fallback to slash commands.

---

## 6. Functional requirements — music playback

### 6.1 `/play`

The `/play` command is the primary entry point.

Inputs:
- `query` — required text input; accepts a song name, supported track URL, supported playlist URL, or supported source search syntax.
- Optional `source` — only show this option when there are multiple supported source choices and the user can make a meaningful selection.

Expected behavior:
1. Confirm the user is in a voice channel.
2. Confirm the bot can connect and speak in that channel.
3. Create or retrieve the guild's player.
4. Search or load the requested track using the audio node.
5. If multiple results are returned for a text search, present a select menu with a small number of clear results, including title, artist/uploader, and duration where available.
6. Add the selected track or playlist to the queue.
7. Start playback if nothing is currently playing.
8. Acknowledge whether one track or a playlist was added.
9. Record requester and source metadata for display and history.
10. Handle empty results, unsupported URLs, private/unavailable tracks, source throttling, and node errors with understandable messages.

### 6.2 Required playback commands

| Command | Behavior |
|---|---|
| `/play <query>` | Search/load and queue a track or supported playlist. |
| `/search <query>` | Show search results without automatically starting playback. Selecting a result queues it. |
| `/pause` | Pause current playback. |
| `/resume` | Resume paused playback. |
| `/skip` | Skip current track. |
| `/previous` | Return to the previous track when history allows. |
| `/stop` | Stop playback and clear the active queue. |
| `/leave` | Disconnect the player and release voice resources. |
| `/seek <time>` | Seek to a valid position on a seekable track. |
| `/volume <0-100>` | Change the guild player's volume within the configured safe range. |
| `/nowplaying` | Show or refresh the current Now Playing message. |
| `/lyrics` | Request lyrics when an authorized and working provider is available. |

### 6.3 Playback behavior and edge cases

- A guild may have no more than one active music player unless a later design explicitly requires otherwise.
- A user must be in the same voice channel as the bot to control playback, except for permitted administrators/DJ roles.
- If a user joins another voice channel, do not move the bot automatically unless the user is authorized and the policy is explicitly configured.
- If the bot is disconnected, destroy stale player state and release resources.
- If a track fails, record the failure, notify users briefly, and continue to the next queue item where appropriate.
- If a source returns a playlist, preserve its track order unless the user chooses shuffle.
- Reject malformed or unsupported seek times.
- Clamp volume to configured bounds; never accept a negative or unbounded value.
- Do not create multiple simultaneous players for the same guild through race conditions.
- Protect play and search from spam with per-user and per-guild cooldowns.

---

## 7. Functional requirements — queue management

### 7.1 Required queue commands

| Command | Behavior |
|---|---|
| `/queue` | Display the current track, upcoming tracks, requester, and page controls. |
| `/shuffle` | Shuffle upcoming tracks without changing the current track. |
| `/loop` | Choose off, current-track, or queue loop mode. |
| `/remove <position>` | Remove one upcoming track. |
| `/move <from> <to>` | Move a queued track to another position. |
| `/clear` | Clear upcoming tracks; confirm if destructive or if more than a configured threshold is queued. |
| `/back` | Return to the previous track if available. |
| `/jump <position>` | Skip to a selected queue position if enabled. |

### 7.2 Queue rules

- Queue positions shown to users must be 1-based.
- The current track must not be accidentally removed by an upcoming-track operation.
- Queue actions must be atomic from the user's perspective.
- Set a configurable maximum queue size to protect small hosts from abuse.
- Display requester and duration for each queued track when available.
- Paginate long queues; do not send hundreds of tracks in one embed.
- Store enough queue metadata to support graceful recovery where possible, but do not persist expiring or signed audio stream URLs.
- On restart, restore saved metadata only when it can be safely and successfully re-resolved. If a track cannot be restored, skip it and report that recovery was partial.

---

## 8. Now Playing interface and visual quality

### 8.1 Now Playing embed

Create a consistent branded embed for Vodka Music 1. It should be clean, readable, and not overloaded.

Display:
- Track title
- Artist/uploader
- Track thumbnail or album artwork, when supplied by the source
- Duration, or `LIVE` for supported live streams
- Requester mention
- Source label that accurately identifies the metadata/source integration
- Current playback position and a progress bar for seekable tracks
- Queue length or next-track summary
- Current volume and loop state where space permits

### 8.2 Interactive controls

The Now Playing message should include buttons for:

1. Pause / Resume (label and emoji change based on player state)
2. Skip
3. Previous
4. Stop
5. Queue
6. Loop mode
7. Shuffle

If buttons exceed Discord component layout limits, use a second row or a select menu. Do not cram controls into an unreadable layout.

### 8.3 Interaction behavior

- All buttons must execute real actions; no decorative/inert buttons.
- Buttons must validate guild, player, voice-channel, and DJ permissions at click time.
- Stale buttons must return a friendly message such as `This player is no longer active`.
- Use a stable custom-ID scheme that can be parsed and validated.
- Avoid creating a new Now Playing message for every track. Prefer editing/reusing the current message where possible.
- Update the progress display at a modest interval (for example, 15–30 seconds) or on track/seek changes. Do not edit the message every second.
- If the message was deleted, recreate it only when a suitable text channel is available.
- Save the configured request/announcement channel per guild, if one is configured.

---

## 9. Supported music sources

### 9.1 Initial source priority

1. **YouTube / YouTube Music:** primary search and playback source, subject to the current NodeLink source module and provider availability.
2. **SoundCloud:** add when confirmed compatible with the selected NodeLink release and its terms.
3. **Other NodeLink-supported sources:** add through the source adapter after testing. Keep them individually configurable.
4. **Spotify / Apple Music / Deezer / Tidal / Qobuz links:** treat each as a provider-specific feature. Support metadata lookup or permitted track matching only where available; never imply direct stream playback without verifying it.

### 9.2 Source capability model

Represent each source with explicit capabilities, such as:
- `search`
- `loadTrack`
- `loadPlaylist`
- `directPlayback`
- `metadataOnly`
- `requiresCredentials`
- `requiresCookies`

The bot must only expose actions supported by the source. Do not hard-code unsupported assumptions into `/play`.

### 9.3 Source errors

Translate source errors into user-friendly outcomes:
- No results found
- Unsupported URL
- Track unavailable or private
- Playlist unavailable
- Source temporarily unavailable
- Provider rate limit/throttling
- Credentials/configuration missing
- Audio node unavailable

Never display access tokens, cookies, private URLs, or raw stack traces to Discord users.

### 9.4 Source documentation

Maintain a `docs/music-sources.md` file (or equivalent README section) that records:
- Supported source name
- Direct playback versus metadata resolution
- Required credentials, if any
- Provider restrictions and setup notes
- Last tested date and software version
- Known limitations

---

## 10. Advanced music features

These are required for the full target scope but should be delivered only after core playback and queue operations are stable.

### 10.1 Autoplay

- `/autoplay on|off` or an equivalent player control.
- When the queue ends, request recommendations from a supported source or use a permitted metadata-based recommendation flow.
- Avoid repeating the same few tracks indefinitely.
- Maintain a bounded history of recent tracks to reduce repeats.
- If no recommendation is available, stop cleanly and explain that autoplay could not find another track.

### 10.2 24/7 voice mode

- `/247 on|off` or an equivalent setting, restricted to server administrators or configured DJ roles.
- When enabled, do not leave solely because the queue becomes empty.
- When disabled, disconnect after a configurable idle timeout.
- Do not repeatedly reconnect if the bot was deliberately disconnected by an administrator or removed from the voice channel.
- Explain that a hosting provider may still sleep, restart, or terminate a free instance; 24/7 mode cannot override provider policies.

### 10.3 Audio filters

Provide a controlled filter menu or `/filter` command for filters that are actually available in the chosen NodeLink configuration.

Potential filters include:
- Bass boost / equalizer presets
- Nightcore
- Slow / timescale
- Karaoke
- Tremolo
- Vibrato
- Rotation
- Low-pass
- Distortion
- Other supported NodeLink filters after validation

Requirements:
- Do not offer a filter unless it is supported and enabled.
- Provide `/filter reset`.
- Avoid stacking incompatible or excessively expensive filters.
- Apply filter changes without corrupting the current player.
- Clearly explain when a track/source cannot support a requested effect.

### 10.4 Lyrics

- `/lyrics` should display lyrics only through a source/API whose use is permitted.
- Prefer a supported NodeLink lyrics endpoint or a permitted lyrics provider, after reviewing current terms.
- Support plain or synchronized lyrics only when the source provides them and the implementation is stable.
- Do not scrape protected pages, bypass access restrictions, or expose provider credentials.
- If lyrics are unavailable, return a short explanation and a link to the track where possible.

### 10.5 Playlists

Support user-owned playlists stored in the local database:
- Create playlist
- List my playlists
- View playlist
- Add current/search result to playlist
- Remove item from playlist
- Rename playlist
- Delete playlist
- Play/load playlist
- Add an entire supported external playlist to the queue where permitted

Playlist rules:
- Validate ownership before modification/deletion.
- Limit playlist count and tracks per playlist through configuration.
- Preserve track metadata and source URI, not audio files or expiring stream URLs.
- Provide clear errors when stored tracks can no longer be resolved.

### 10.6 Favourites and history

- Users can add/remove tracks from favourites.
- Users can view their own favourites.
- Record recent playback history per guild, including who requested the track and when.
- Provide a clear or retention policy for history.
- Do not expose one user's private saved playlists/favourites to another user unless the feature is explicitly shared.

---

## 11. Server administration and permissions

### 11.1 Required server settings

Use `/settings` (with subcommands or a guided set of commands) to manage:
- DJ role(s)
- Default volume
- Maximum queue length
- Idle disconnect timeout
- 24/7 mode permission
- Autoplay default
- Request/Now Playing text channel
- Whether non-DJ users can control their own requested tracks
- Per-guild feature toggles

### 11.2 Permission model

- **Everyone in the bot's voice channel:** may use normal playback controls by default, subject to configured rules.
- **Requester:** may remove or manage their own queued track if that policy is enabled.
- **DJ role:** may control the entire player, change filters, clear queue, and use privileged playback controls.
- **Server administrator / Manage Guild:** may configure settings, assign DJ roles, and enable 24/7 mode.
- **Bot owner:** may use owner-only diagnostics and maintenance commands.

All permissions must be checked server-side for every command and component interaction. Never trust a role name, command option, or custom ID supplied by the client.

### 11.3 Suggested administrative commands

- `/settings view`
- `/settings dj-role add|remove|list`
- `/settings default-volume`
- `/settings queue-limit`
- `/settings request-channel`
- `/settings idle-timeout`
- `/settings permissions`
- `/settings reset`
- `/stats` (basic, non-sensitive diagnostics)

---

## 12. Database requirements

### 12.1 Database choice

Use SQLite stored on a persistent local disk. Keep the database behind repository classes so the storage implementation can be replaced later without changing commands or services.

Do not use an in-memory-only database for production. Confirm that the selected host provides persistent storage and that its policy permits it.

### 12.2 Initial tables

The agent may refine the schema, but it should cover at least:

- `guild_settings`: guild ID, DJ roles, default volume, queue limit, idle timeout, request channel, autoplay/24-7 settings, timestamps.
- `playlists`: playlist ID, owner user ID, optional guild ID, name, visibility, timestamps.
- `playlist_tracks`: playlist ID, position, title, artist, source name, source URI/identifier, duration, artwork URL, metadata JSON where necessary.
- `user_favourites`: user ID, track identity, title, artist, source metadata, created timestamp.
- `playback_history`: guild ID, requester ID, track metadata, played timestamp, outcome.
- `schema_migrations`: applied migration IDs and timestamps.

### 12.3 Database rules

- Use parameterized statements; never concatenate user input into SQL.
- Use transactions for operations that modify multiple related rows.
- Add indexes for frequently queried owner, guild, playlist, and timestamp columns.
- Apply versioned migrations at startup.
- Back up the database before migrations or destructive maintenance.
- Do not commit live database files to GitHub.
- Set reasonable history retention and cleanup limits.
- Store IDs as strings to avoid integer precision problems.
- Never store bot tokens, provider passwords, cookies, or signed audio stream URLs in the database.

---

## 13. Configuration and secrets

### 13.1 Environment variables

Use `.env.example` to document required and optional values. The exact list may expand, but should initially include:

```dotenv
# Discord
DISCORD_TOKEN=
CLIENT_ID=
DEV_GUILD_ID=
BOT_OWNER_ID=

# NodeLink connection
NODELINK_HOST=127.0.0.1
NODELINK_PORT=3000
NODELINK_PASSWORD=change-this-password
NODELINK_SECURE=false
NODELINK_IDENTIFIER=vodka-main

# Application
NODE_ENV=development
LOG_LEVEL=info
DATABASE_PATH=./data/vodka-music.sqlite
DEFAULT_VOLUME=50
MAX_QUEUE_SIZE=100
IDLE_DISCONNECT_MINUTES=5

# Optional source configuration (leave empty unless needed and permitted)
# SOUNDCloud_CLIENT_ID=
# OPTIONAL_PROVIDER_TOKEN=
```

The agent must check the current NodeLink configuration and the installed Moonlink.js API before finalizing variable names. Do not invent unsupported configuration keys.

### 13.2 Secret handling

- `.env` must be listed in `.gitignore`.
- Never print the Discord token, NodeLink password, cookies, or provider secrets.
- Never paste secrets into chat, README files, source code, screenshots, or issue reports.
- Validate all required variables at startup and fail with a safe, specific message if a required value is missing.
- If a secret is exposed, instruct the owner to rotate it immediately.
- Redact secret-bearing fields from logs and error reports.

---

## 14. Reliability and recovery

### 14.1 Discord connection

- Use discord.js-managed Gateway reconnect behavior.
- Handle client errors and disconnections.
- Do not start duplicate login loops.
- Register command handlers and audio events exactly once.

### 14.2 NodeLink connection

- Detect node ready, disconnect, reconnect, error, and player events.
- Reconnect using bounded exponential backoff with jitter where the client does not already handle it.
- Do not create duplicate node connections on every reconnect attempt.
- If the node is unavailable, keep Discord commands responsive and return a clear temporary-unavailable response for playback requests.
- Validate host, port, password, TLS, and connection status at startup.

### 14.3 Track and queue recovery

- Handle track start, end, exception, stuck, and queue-end events.
- Continue to the next track when the current track fails, within a bounded retry policy.
- Prevent infinite retry loops for the same failing track.
- When the bot restarts, restore only safe metadata and re-resolve tracks.
- Do not promise perfect playback continuity across process restarts.

### 14.4 Process lifecycle

- Implement graceful shutdown for `SIGINT` and `SIGTERM`.
- Stop timers and scheduled tasks.
- Persist settings and necessary queue metadata.
- Close database connections cleanly.
- Destroy or disconnect audio players as appropriate.
- Flush logs before exit.
- Avoid `uncaughtException` handlers that log and continue in an unknown state. Log safely and exit so the process supervisor can restart the application.

---

## 15. Security and abuse prevention

- Validate every command option and component payload.
- Validate URLs and allow only supported schemes and sources.
- Apply command cooldowns and per-guild queue limits.
- Avoid unbounded search concurrency and large playlist imports.
- Limit any user-controlled text rendered into embeds; sanitize mentions and unexpected formatting.
- Use permission checks in every command and button handler.
- Use parameterized SQL.
- Do not use `eval`, dynamic execution of user input, or shell commands built from user-supplied text.
- Keep NodeLink on a private/local interface wherever possible.
- Use a strong NodeLink password and TLS if traffic leaves the private machine/network.
- Disable unused NodeLink endpoints and source modules.
- Do not enable voice recording or voice receiving. The bot is for music playback only.
- Do not collect message content or unrelated Discord data.
- Do not log private user content or unnecessary personal data.

---

## 16. Performance and user experience

- Keep startup time reasonable.
- Defer long-running interactions.
- Paginate results and queues.
- Avoid editing Discord messages more frequently than necessary.
- Cache only safe, non-sensitive metadata for a bounded time.
- Bound in-memory history, timers, and player maps.
- Clean up players, event listeners, intervals, and stale message references when a guild player is destroyed.
- Use clear, concise messages for normal success states.
- Use specific error messages that explain how a user can recover.
- Keep the visual style consistent: Vodka Music 1 name, a restrained emoji set, clear embed hierarchy, and readable button labels.

---

## 17. Logging, diagnostics, and health

- Use structured logs with timestamps and log levels.
- Log startup, shutdown, command deployment, Discord readiness, NodeLink readiness, player lifecycle, source errors, and database errors.
- Redact secrets and signed URLs.
- Avoid logging every audio frame or excessive progress event.
- Provide an owner-only `/stats` command that reports safe operational information such as bot uptime, guild count, active player count, NodeLink connection state, memory use, and database status.
- Provide a local health check or diagnostic command for deployment verification.
- Do not expose NodeLink administration or metrics endpoints publicly by default.

---

## 18. Hosting and deployment requirements

### 18.1 Provider acceptance checklist

A provider can be selected only after confirming all of the following from current official terms/documentation or a successful test:

- [ ] Signup does not require a credit/debit card.
- [ ] The free plan is not a time-limited trial.
- [ ] No billing account or payment method is required to keep the free plan active.
- [ ] No paid add-on is mandatory.
- [ ] The provider allows long-running Node.js processes.
- [ ] The provider permits Discord Gateway WebSocket connections.
- [ ] The provider permits the NodeLink process/service.
- [ ] The provider permits persistent local storage for SQLite, or an alternative free persistent storage is available without a card.
- [ ] The provider's idle/sleep policy is understood.
- [ ] Resource limits are sufficient after a real test with both processes running.
- [ ] The provider's acceptable-use policy permits this type of bot and audio service.
- [ ] There is no automatic paid upgrade or usage billing risk.

If any critical item is unknown, mark the provider as **unverified**. Do not call it a confirmed solution.

### 18.2 Deployment portability

- Provide separate start commands for the bot and NodeLink.
- Provide a local setup guide for Windows PowerShell and Linux.
- Provide a host deployment guide only after verifying that host's current capabilities.
- Support environment-based configuration. Do not hard-code hostnames, passwords, or filesystem paths.
- Keep data files under a configurable persistent directory.
- Do not require Docker if the target provider does not support it; provide a non-Docker Node.js path where practical.
- Do not use a provider's temporary filesystem for the SQLite database.
- Provide backup and restore scripts.
- Ensure the application can be moved to another host without changing application logic.

### 18.3 Deployment operations

The deployment guide must include:
- Node.js version check
- dependency installation
- NodeLink installation/configuration
- environment variable setup
- database migration
- slash command deployment
- bot startup
- NodeLink startup
- health verification
- logs inspection
- restart procedure
- backup and restore procedure
- safe update and rollback procedure

---

## 19. Testing requirements

### 19.1 Unit tests

At minimum, test:
- Environment validation
- Permission checks
- Queue ordering, shuffle, move, removal, clear, and loop modes
- Queue limit enforcement
- Duration and seek parsing
- Volume bounds
- Playlist ownership and validation
- Database repository operations
- Source capability checks and error translation
- Interaction response helper behavior

### 19.2 Integration tests

Test with a real or controlled NodeLink instance where possible:
- NodeLink connection and authentication
- Search and load results
- Player creation and destruction
- Track start/end/exception/stuck events
- Queue progression
- Reconnect behavior
- SQLite persistence and migration
- Shutdown and restart behavior

### 19.3 Discord manual acceptance tests

- Invite the bot with only required permissions.
- Run `/play` from a voice channel.
- Try an invalid query and an unsupported URL.
- Pause, resume, skip, previous, seek, volume, and stop.
- Add multiple tracks and a supported playlist.
- Test buttons as the requester, another user in the same voice channel, a user in another voice channel, and a DJ.
- Delete the Now Playing message and verify safe recovery.
- Disconnect the bot from voice and verify player cleanup.
- Restart the bot during idle and during playback; verify graceful recovery behavior.
- Test two guilds if multi-guild support is enabled.

### 19.4 Definition of done

A feature is done only when:
1. Its implementation exists and is connected to the real command/UI path.
2. Its expected and failure paths are handled.
3. It has relevant automated tests or a documented manual test.
4. It produces no unhandled rejection or uncaught exception in normal use.
5. Its configuration and limitations are documented.
6. The agent reports what was tested and what remains unverified.

---

## 20. Delivery phases and milestones

Implement the project in this order. Do not start advanced features before core playback is stable.

### Phase 1 — Foundation

- Inspect the existing starter project.
- Confirm Node.js runtime and package compatibility.
- Organize the source into the architecture above.
- Validate `.env` at startup.
- Implement command loading and error handling.
- Implement `/ping` and `/help` or equivalent.
- Register slash commands in a development guild.
- Add structured logging and graceful shutdown.

**Exit criteria:** bot logs into Discord, commands register, `/ping` works, secrets are not logged, and tests pass.

### Phase 2 — Audio infrastructure

- Install and configure NodeLink as a separate service.
- Verify its current configuration schema.
- Add Moonlink.js using the current documented API.
- Connect the bot to NodeLink.
- Implement node lifecycle logging and reconnect handling.
- Add a minimal audio diagnostic command.

**Exit criteria:** bot connects to NodeLink, reports ready state, and shuts down cleanly.

### Phase 3 — Basic music playback

- Implement `/play` and `/search`.
- Add YouTube/YouTube Music through a currently supported NodeLink source module.
- Add voice-channel checks and permission checks.
- Implement automatic start of the first queued track.
- Implement `/pause`, `/resume`, `/skip`, `/stop`, `/leave`, `/volume`, and `/seek`.
- Handle source and player errors.

**Exit criteria:** a user can search, play, and control a track in a Discord voice channel.

### Phase 4 — Queue management

- Implement `/queue`, `/shuffle`, `/loop`, `/remove`, `/move`, `/clear`, `/back`, and `/previous`.
- Add queue pagination and requesters.
- Add queue size limits and cooldowns.

**Exit criteria:** queue operations are correct, bounded, and safe under repeated interactions.

### Phase 5 — Now Playing UI

- Build the branded Now Playing embed.
- Add real buttons for playback controls.
- Add progress display and update throttling.
- Reuse/edit the current message.
- Add stale-button and deleted-message handling.

**Exit criteria:** users can control playback from the embed, and all controls enforce permissions.

### Phase 6 — More sources

- Add SoundCloud or other sources only after current compatibility and policy checks.
- Add metadata-based link resolution for services where permitted.
- Document direct-playback versus metadata-only capabilities.

**Exit criteria:** each enabled source has tested search/load behavior and documented limitations.

### Phase 7 — Advanced playback

- Implement autoplay.
- Implement 24/7 mode and idle disconnect rules.
- Add validated audio filters and reset behavior.
- Add lyrics through a permitted, tested endpoint/provider.

**Exit criteria:** advanced features work without destabilizing basic playback or exceeding configured resource limits.

### Phase 8 — Persistence and personal features

- Add SQLite migrations and repositories.
- Add saved playlists, favourites, and playback history.
- Add database backup/restore.
- Add safe queue metadata recovery after restart.

**Exit criteria:** data survives process restarts and ownership/retention rules are enforced.

### Phase 9 — Server administration

- Add DJ-role settings and server configuration commands.
- Add per-guild defaults, queue limits, announcement channel, and permissions.
- Add owner-only diagnostics.

**Exit criteria:** server settings persist and privileged actions are protected.

### Phase 10 — Free hosting qualification and deployment

- Evaluate candidate providers against Section 18.1.
- Test no-card signup without entering payment details.
- Test both the bot and NodeLink on the target host.
- Measure memory, CPU, restart behavior, and storage persistence.
- If no cloud host meets all mandatory requirements, prepare the self-hosted deployment path.
- Document the verified outcome honestly.

**Exit criteria:** deployment works on a verified no-card option or the local/self-hosting guide is ready. Do not claim 24/7 uptime on a provider that sleeps or has unverified limits.

---

## 21. Acceptance checklist for the full release

The full release is acceptable when all applicable items below are complete:

- [ ] Bot starts and logs in reliably.
- [ ] Slash commands register and respond correctly.
- [ ] NodeLink connects securely.
- [ ] `/play` searches and plays a supported source.
- [ ] Supported playlist loading works.
- [ ] Pause, resume, skip, previous, stop, leave, seek, and volume work.
- [ ] Queue, shuffle, loop, remove, move, clear, and back work.
- [ ] Now Playing embed displays accurate track metadata.
- [ ] All Now Playing buttons perform real actions.
- [ ] Voice-channel, DJ, and administrator checks work.
- [ ] Source errors and unavailable tracks are handled gracefully.
- [ ] Autoplay works or clearly reports when recommendations are unavailable.
- [ ] 24/7 mode and idle disconnect behavior work as configured.
- [ ] Enabled filters work and can be reset.
- [ ] Lyrics work through a permitted source or are clearly marked unavailable.
- [ ] Saved playlists, favourites, and history persist in SQLite.
- [ ] Database backup and restore are tested.
- [ ] Secrets are not committed, logged, or displayed.
- [ ] Restart and reconnect behavior has been tested.
- [ ] Resource usage has been measured on the deployment target.
- [ ] Hosting provider has passed the no-card/no-trial/no-paid-upgrade checklist, or self-hosting is documented as the fallback.
- [ ] README and source support documentation are current.

---

## 22. Instructions for Antigravity / Neon agent

Use this section as the working agreement for automated implementation.

1. Read this entire `requirements.md` before making changes.
2. Inspect the existing repository before editing. Do not replace working starter code without understanding it.
3. First produce a concise implementation plan and identify any requirement that conflicts with the current code or selected package versions.
4. Work on one delivery phase at a time. Do not implement all ten phases in one unreviewed change.
5. Before using a package API, consult that package's current official docs and the version actually installed in this repository.
6. For Moonlink.js and NodeLink, verify their compatibility and exact setup steps using their official documentation. Do not invent constructors, events, configuration keys, or method names.
7. Do not assume that a Lavalink plugin automatically works with NodeLink. Verify NodeLink compatibility for every plugin/source before proposing it.
8. Do not assume Spotify, Apple Music, Deezer, Tidal, or any other catalog link represents direct playable audio. Implement only permitted capabilities and describe them accurately.
9. Do not add paid services, card-required free tiers, trials, or billing dependencies.
10. Do not expose secrets or ask the owner to paste tokens into source files. Use `.env` and `.env.example`.
11. Do not add Message Content Intent or prefix commands unless the owner specifically requests them.
12. Add or update tests for each meaningful behavior.
13. Run tests, linting (if configured), and a startup check after changes. Fix failures before declaring the phase complete.
14. Keep dependencies lean and avoid unnecessary abstractions. However, keep command handlers, playback services, audio adapters, persistence, and UI responsibilities separated.
15. Do not implement fake buttons, placeholder playback, simulated tracks, or hard-coded success messages.
16. For any unsupported or unverified feature, mark it as pending and explain exactly what blocks it.
17. Update the README and this checklist as features become verified. Do not tick a box based only on generated code.
18. At the end of each phase, report: files changed, functionality implemented, commands to run, tests performed, test results, known limitations, and the next phase.
19. Preserve a clean Git history. Do not reset, force-push, or delete user work without explicit approval.
20. Never claim a cloud host is permanently free or guaranteed to remain online. Verify its current signup and operating terms before recommending it.

### Suggested first prompt to the agent

```text
Read requirements.md completely and inspect the existing repository. Do not start implementing the whole bot yet. First compare the current starter project with the requirements, identify missing files and any compatibility risks, verify the current official requirements for Node.js, discord.js, Moonlink.js and NodeLink, and produce a Phase 1 implementation plan. Do not change files until you have presented the plan. Keep the no-card, no-trial, ₹0 hosting requirement mandatory.
```

---

## 23. Official technical references

Use current official documentation as the source of truth. These links are references, not a guarantee that every provider feature is enabled or available.

- [discord.js documentation](https://discord.js.org/docs)
- [discord.js guide](https://discordjs.guide/)
- [Moonlink.js documentation](https://moonlink.js.org/)
- [Moonlink.js prerequisites](https://moonlink.js.org/getting-started/prerequisites)
- [Moonlink.js Discord.js connector](https://moonlink.js.org/getting-started/using-connectors)
- [NodeLink repository](https://github.com/PerformanC/NodeLink)
- [NodeLink documentation](https://nodelink.js.org/docs)
- [NodeLink configuration guide](https://nodelink.js.org/docs/configuration)
- [Node.js documentation](https://nodejs.org/docs/latest/api/)
- [SQLite documentation](https://sqlite.org/docs.html)
- [Antigravity rules and workspace customization](https://antigravity.google/docs/rules/)

---

**End of requirements.**
