# Music Sources & Compatibility

> **Last tested:** 2026-12-05  
> **Audio engine:** NodeLink `3.10.0-dev.2026-11-30.8` (Node.js `v24.16.0`)  
> **Audio client:** Moonlink.js `5.2.0`

This document records the exact capabilities, credential requirements, and limitations of every music source integration in **Vodka Music 1**, per Section 2.3 and Section 9.4 of [requirements.md](../requirements.md).

---

## 1. Enabled Sources

| Source | Integration Type | Search Prefix | Link Support | Credentials / Cookies | Notes & Known Limitations |
|---|---|---|---|---|---|
| **YouTube** | Direct playback | Default (`yt:<query>`) | `youtube.com`, `youtu.be` (tracks & playlists) | None required | Primary source via NodeLink's YouTube module (`AndroidVR`, `TV_DOWN`, `TV`, etc.). Subject to provider throttling, age/region locks, or mid-stream stalls on slow connections. |
| **YouTube Music** | Direct playback | `ytm:<query>` | `music.youtube.com` | None required | Uses NodeLink's YouTube Music search (`ytmsearch:`). Same upstream availability constraints as YouTube. |
| **SoundCloud** | Direct playback | `sc:<query>` | `soundcloud.com`, `on.soundcloud.com` | None required (`clientId` auto-resolved by NodeLink) | Verified against NodeLink `/v4/loadtracks?identifier=scsearch:...`. Go+ or private tracks cannot be played and are reported as unavailable. |
| **Bandcamp** | Direct playback | `bc:<query>` | `*.bandcamp.com` | None required | Verified against NodeLink `/v4/loadtracks?identifier=bcsearch:...`. Requires NodeLink detection (`node.isNodeLink`). |
| **Spotify** | **Metadata / Mirror resolver** (NOT direct Spotify audio) | *Links only* (no text search) | `open.spotify.com` (track / album / playlist) | Optional (`clientId`/`clientSecret` in NodeLink `config.ts`) | **Does not stream directly from Spotify.** NodeLink resolves track metadata and mirrors playback onto an independently playable source (such as YouTube/SoundCloud). Depends on mirror matching accuracy and NodeLink's Spotify resolver availability. |

---

## 2. Disabled / Unverified Sources

These providers are intentionally blocked in [src/audio/sourceResolver.js](../src/audio/sourceResolver.js) until valid credentials, compatibility, and provider terms are verified:

| Source | Status | Blocking Reason |
|---|---|---|
| **Apple Music** (`music.apple.com`) | Disabled | NodeLink `config.ts` ships a placeholder `mediaApiToken: 'token_here'`. No valid credential configured. |
| **Deezer** (`deezer.com`) | Disabled | Requires `arl` / decryption configuration; unverified against provider terms. |
| **Tidal** (`tidal.com`) | Disabled | NodeLink `config.ts` ships a placeholder `token: 'token_here'`. |
| **Qobuz** (`qobuz.com`) | Disabled | Requires a `userToken` in NodeLink `config.ts`. |
| **Local / Arbitrary HTTP** (`local:`, random URLs) | Disabled | Blocked by URL/prefix validation to protect the host filesystem and prevent arbitrary remote audio fetching. |

---

## 3. Compliance Rules Enforced in Code

1. **Accurate UI Attribution:** The Now Playing card and `,sources` command label Spotify links as `Spotify (Mirror Match)` rather than implying direct Spotify streaming.
2. **Action Gating:** Sources with `search: false` (like Spotify) cannot be used as text search prefixes; only supported actions (`loadTrack` / `loadPlaylist`) are exposed.
3. **Scheme & Host Allowlist:** `validateAndClassifyQuery` rejects `file://`, `javascript:`, `data:`, raw Lavalink/NodeLink search prefixes, and unlisted hosts before querying NodeLink.
