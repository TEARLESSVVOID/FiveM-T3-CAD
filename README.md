<div align="center">

# T3 CAD

**A modular CAD ecosystem for FiveM — clean, dependency-light and built in public.**

[![FiveM](https://img.shields.io/badge/FiveM-Resource-FF6B00?style=for-the-badge&labelColor=0D1117)](https://fivem.net)
[![Lua](https://img.shields.io/badge/Lua-5.4-2C2D72?style=for-the-badge&labelColor=0D1117)](https://www.lua.org)
[![Node.js](https://img.shields.io/badge/Node.js-22-3C873A?style=for-the-badge&labelColor=0D1117)](https://nodejs.org)
[![Status](https://img.shields.io/badge/Status-In%20Development-F0A020?style=for-the-badge&labelColor=0D1117)](#roadmap)
[![License](https://img.shields.io/badge/License-Source--Available-9B7BF0?style=for-the-badge&labelColor=0D1117)](LICENSE)

</div>

---

> **Project status — work in progress.** T3 CAD is under active development. Resource names, configuration keys, events and APIs may change between versions while the ecosystem is being assembled.

## Overview

T3 CAD is a set of standalone FiveM resources that together form a community CAD suite: a real-time web portal, an in-game tablet shell, a realistic identity card system and a polished notification layer. Every resource is designed to run on its own, with no framework, no database and no build step required.

| Resource | Version | Role |
| --- | --- | --- |
| [T3-Core](#t3-core) | `0.1.0` | Core website host and integration hub, powered by Node.js 22 inside FiveM |
| [T3-idcard](#t3-idcard) | `2.1.0` | Standalone California-style ID card and driver license |
| [T3-Tablet](#t3-tablet) | `1.0.0` | In-game tablet shell with mouse focus handling for embedded web pages |
| [T3-Notice](#t3-notice) | `1.0.0` | Standalone GTA-styled notification system |

## Preview

![T3-Core community portal](docs/preview/website-portal.png)

<p align="center"><sub>T3-Core — community portal with live server state over Server-Sent Events</sub></p>

![T3-Core admin console](docs/preview/website-admin.png)

<p align="center"><sub>T3-Core — admin console at <code>/admin</code>: personnel, customization, records, integrations and system sections</sub></p>

![T3-Tablet shell](docs/preview/tablet-shell.png)

<p align="center"><sub>T3-Tablet — the tablet border and screen area, with the embedded URL left blank until integration is complete</sub></p>

## Architecture

```text
                         FiveM server
┌─────────────────────────────────────────────────────────────┐
│  T3-Core                                                    │
│  └─ website/server.js  (node_version '22')                  │
│       ├─ HTTP  : host / port from config/website.json       │
│       ├─ SSE   : GET  /api/events                           │
│       ├─ API   : GET/POST /api/state, GET /api/config       │
│       └─ Web   : pages / styles / scripts / media           │
└───────────────────────────┬─────────────────────────────────┘
                            │ real-time state
              ┌─────────────┴─────────────┐
              │                           │
        ┌─────▼─────┐             ┌───────▼───────┐
        │ T3-Tablet │             │  T3-idcard    │
        │ NUI shell │             │ identity card │
        └───────────┘             └───────┬───────┘
                                          │
                                  ┌───────▼───────┐
                                  │  T3-Notice    │
                                  │ notifications │
                                  └───────────────┘
```

T3-Core owns the website and the real-time state channel. T3-Tablet provides the in-game frame that will embed the T3-Core web portal. T3-idcard manages player identities and can hand off status messages to T3-Notice. The `T3-Core/integrations` directory is reserved for the resource-to-core glue code that will connect these pieces.

## T3-Core

T3-Core is the backbone of the suite. It starts a zero-dependency Node.js HTTP server directly inside FiveM through `node_version '22'`, reads its address from a single JSON configuration file and streams state to every connected browser over Server-Sent Events.

### Highlights

- **Runs inside FiveM** — `fxmanifest.lua` declares `node_version '22'` and loads `website/server.js` as a server script. No external process, no `package.json`, no `node_modules`.
- **Configuration-driven** — `config/website.json` defines `host`, `port`, `syncToken`, community name, theme, departments and portal copy.
- **Admin console** — `GET /admin` ships with login-protected sections for Personnel & Access, Customization, Records & Codes, Integrations and System: accounts (active / suspended / banned tabs, search, invite and Discord role sync), unit identifiers and assignments, permission keys with page permissions, agencies and departments, persistent unit groups, account rules, community information, style (menu style, call ID variables, timezone, terminology and menu labels, settings upload / export), custom login domain, dispatch call layout builder, unit status ordering, notification sounds (14 events with bundled tone / voice clips, sound mode, upload and preview), soundboard, RapidIQ (120 default questions, address answers with optional input masks), record automations, quick links, custom records, 10-codes (default list, quick add and row reorder), penal codes (charge / bond types, search, sort, column selection), addresses, search types with re-index, logs, AI usage chart, limits and plan matrix, donations, community ID change request, danger-zone tools (wipe by record type, ownership transfer with search, community reset), FiveM settings / plugins, database sync settings, Discord (invite bot, message push, role sync), Web API credentials and API key rotation, servers, Discord Rich Presence and Inferno pager. Every change hot-reloads the portal over SSE.
- **Granular admin permissions** — every account can be limited to specific admin sections (Personnel & Access, Customization, Records & Codes, Integrations, System). The sidebar, deep links, API actions and the datasets returned by `/api/admin/data` all respect the allowed sections; roles are starting presets and the owner always keeps full access.
- **Integrations section** — FiveM integration page with portal endpoint, sync token and one-click token rotation; database sync overview with a safe settings backup export (accounts, hashes and API keys excluded); Discord webhook alerts with a test message button and invite link; Web API docs with permission key management; multi-server registry.
- **Regional & terminology settings** — Style panel exposes timezone, emergency number, call ID format (`{YEAR2}{MONTH}{DAY}{ID}`), 10-Code/BOLO names, code book, charge, bail and jail time labels plus currency symbol, all persisted to `website.json` and exposed through `/api/config`.
- **Default Ember theme, built to extend** — the portal, department pages, civilian portal and admin console share one token-based theme: the default Ember palette (amber on charcoal) with an accent color and display font editable in Admin → Style with live preview before saving. Additional theme presets and visual effects are deliberately reserved for a later release; only `ember` / `standard` ship today, and the registry in `scripts/themes.js` plus `styles/themes.css` is ready for new entries (see [Themes & effects](#themes--effects)).
- **Version check through CDN mirrors** — System → Version & updates compares the local `fxmanifest.lua` version with GitHub. Because `api.github.com` and `raw.githubusercontent.com` are unreliable from mainland China, the server races GitHub API, jsDelivr (Fastly / Gcore), jsDelivr data API, GitHub Tags, ghproxy.net, gh-proxy.com, ghfast.top and GitHub Raw in parallel, keeps the first valid reply and caches it for 10 minutes. Browsers only call the local `GET /api/version`; the sidebar shows the running version and an update badge when a newer release exists.
- **Record builder tools** — record template fields support flags (Required, Read-only, Supervisor only, Limited edit, Show in lookup). Templates can be exported as JSON, duplicated, and imported from JSON for sharing between communities.
- **Bulk data migration** — 10-Codes and Penal Codes import/export JSON and CSV (quoted CSV, common aliases such as `name`, `class`, `bondAmount`, `months`), validated against list limits. The 10-Codes panel ships the default list, supports one-line Quick add (`10-4 Acknowledged` or `10-4: Acknowledged`), duplicate rejection and per-row move up / down reordering. Soundboard tones accept custom audio URLs plus button colors, and audit logs support text, user, type and date filters with CSV export.
- **Bundled sounds, 10-Codes and RapidIQ** — notification sounds use the tone and voice clips bundled under `media/audio/notifications/{tone,voice}` (14 events, each mapped to a clip) with a per-event mode of Tone, Voice or Tone then voice; uploading a file or pasting a URL replaces the tone clip only and the fallback tone plays when audio cannot. Soundboard defaults point at the same bundled clips, 10-Codes seed the 29-code default list and RapidIQ ships 120 default triage questions with `text`, `number`, `address`, `truefalse` and `multiplechoice` answer types. Existing `version 2` admin data upgrades automatically (only when still on the old defaults), so custom edits are preserved.
- **Department pages** — clicking a centered department card opens its own page at `/dept/<id>` with live on-duty roster, poster and quick links (Admin goes to `/admin`). Every department's destination is editable through the `link` field in Admin → Departments — a site path or an `https://` address.
- **Civilian portal (`/civ`)** — a login-free portal for citizens: browser-scoped citizen profiles (photo, identity, description, residence, emergency contact; create / edit / remove), a toolbar with citizen and active-server pickers, a Records tab with driver license and vehicle registration requests, admin-defined custom record templates and a lookup across the citizen's submissions and CAD records, and a 911 tab that files emergency calls to dispatch. License, vehicle and emergency submissions are mirrored into the admin record store and pushed live to connected clients over SSE.
- **Real-time sync** — browsers subscribe to `GET /api/events` (SSE); the server pushes updates within milliseconds.
- **State ingestion API** — game resources or automation can `POST /api/state` with the `x-t3-token` header (sync token or a permission key created in the admin console) to update the live player list and server status.
- **Free and open source** — no license tiers, no metered features and no external services.
- **Clean, plain folder layout** — `pages`, `styles`, `scripts`, `api`, `server` and `media/{images,videos,fonts,audio}` are self-explanatory and easy to extend. `media/audio/notifications/{tone,voice}` holds the bundled notification clips (one `.mp3` per event).
- **Graceful shutdown** — `onResourceStop` closes SSE connections and the HTTP server when the resource stops.

### Configuration

```json
{
    "host": "0.0.0.0",
    "port": 3000,
    "syncToken": "t3-local-dev-token",
    "community": { "name": "San Diego", "logo": "/media/images/server-logo.webp", "id": "t3-community" },
    "discordUrl": "#",
    "theme": { "preset": "ember", "effect": "standard", "accent": "#e2a33d", "displayFont": "Barlow Condensed" },
    "updates": { "enabled": true, "repo": "TEARLESSVVOID/FiveM-T3-CAD", "branch": "main" },
    "departments": [
        { "id": "civilian", "label": "Civilian", "role": "General public", "color": "#8f9463", "visible": true, "link": "/civ" },
        { "id": "admin", "label": "Admin", "role": "Server operations", "color": "#8b929c", "visible": true, "link": "/admin" }
    ],
    "portal": { "joinLabel": "Join Discord", "showRoster": true },
    "geo": {
        "timezone": "UTC",
        "callIdFormat": "{YEAR2}{MONTH}{DAY}{ID}",
        "emergencyNumber": "911",
        "tenCodeName": "10-Code",
        "boloName": "BOLO",
        "terms": { "penalName": "Penal Codes", "chargeName": "Charges", "bailTypeName": "Bail Type", "bailAmountName": "Bail Amount", "jailTimeName": "Jail Time", "currency": "$" }
    }
}
```

| Key | Description |
| --- | --- |
| `host` | Address the website binds to (`0.0.0.0` listens on all interfaces) |
| `port` | Port the website listens on |
| `syncToken` | Shared secret required by `POST /api/state` |
| `community.name` / `community.logo` / `community.id` | Community identity shown in the portal and admin console |
| `discordUrl` | Target of the portal join button |
| `theme` | Accent color and display font, editable in Admin → Style with live preview and instant portal sync. The default `ember` preset and `standard` effect are the only built-in options today; other values are reserved for a later theme release and rejected by the server |
| `updates` | Version check settings: `enabled` toggle, GitHub `repo` (`owner/name`) and `branch` used to read `T3-Core/fxmanifest.lua`; editable in Admin → Version & updates |
| `departments` | Carousel cards, `/dept` game values and each card's click destination (`link`); editable in the admin console |
| `portal` | Portal copy, layout toggles, background image, tint and shade |
| `geo` | Timezone, emergency number, call ID format, menu style, community menu labels, 10-Code/BOLO names and legal/financial terminology; editable in Admin → Style |
| `portal.customDomain` | Custom login screen domain (hostname only); editable in Admin → Custom login screen |
| `community` | Community ID, name, subname, logo, website / Discord links and visibility toggles, voice keyword; editable in Admin → Community information and Community ID |

Admin data (accounts with active / suspended / banned status, permission keys and page permissions, unit assignments, agencies, unit statuses, call layouts, call types, record automations, sounds, soundboard, RapidIQ, 10-codes, penal codes with charge / bond types, record templates, records, addresses, search types, quick links, Discord and role sync, servers, FiveM / database sync / Rich Presence / Inferno settings, AI usage, logs) lives in `config/admin.json` and is managed from the admin console. The first-run account is `admin` / `t3admin` — change it under Personnel & Access → Accounts.

Civilian portal data (citizen characters and their portal submissions) lives in `config/civilian.json`, created automatically on first use and isolated per browser through a locally generated client ID; it is git-ignored so personal data is never committed.

The game-side roster helper in `integrations/roster.lua` reads `departments` and `community.name` from `website.json`, collects online players (`/dept <id>` sets a player's department) and pushes them to `POST /api/state` every 10 seconds.

### API

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/events` | Server-Sent Events stream of the current state |
| `GET` | `/api/state` | Returns the latest state snapshot |
| `POST` | `/api/state` | Replaces the state; requires `x-t3-token` |
| `GET` | `/api/config` | Public community configuration (community, theme, departments, portal, geo, updates) |
| `GET` | `/api/version` | Version check result (installed version, latest version, update flag, mirror used, release notes); served from cache, `?refresh=1` forces a re-check, proxied through CDN mirrors by the server |
| `GET` | `/civ` | Civilian portal page (`/civilian` is served the same page) |
| `GET` | `/api/civilian/data` | Civilian bootstrap payload: citizens, submissions, enabled servers, DMV / report templates, limits and emergency number; requires an `X-Civ-Client` header (`civ_` + 20–40 hex characters) |
| `POST` | `/api/civilian/character/save` · `/character/remove` | Create or update a citizen profile (photo resized in-browser, stored as a data URL) or remove it together with its submissions |
| `POST` | `/api/civilian/records/lookup` | Search the citizen's submissions and admin / CAD records by name, plate or keyword |
| `POST` | `/api/civilian/report` | Submit a driver license, vehicle registration or custom record-template report; license and vehicle requests are also appended to the admin records |
| `POST` | `/api/civilian/emergency` | Submit a 911 / emergency call; also appended to the admin emergency calls and broadcast over SSE |
| `GET` | `/admin` | Admin console (session cookie after sign-in) |
| `POST` | `/api/admin/login` | Sign in with a community account; sets an HttpOnly session cookie |
| `GET` | `/api/admin/data` | Editable configuration and admin datasets filtered to the account's allowed sections |
| `POST` | `/api/admin/config` | Update community, theme, departments, portal copy, geo and update settings (broadcasts over SSE) |
| `POST` | `/api/admin/version/check` | Force a fresh GitHub / CDN mirror version check (System permission) |
| `POST` | `/api/admin/account/save` · `/account/delete` | Create, update or remove accounts |
| `POST` | `/api/admin/key/create` · `/key/delete` | Create or revoke permission keys (requires Access or Integrations) |
| `POST` | `/api/admin/collection` | Save a dataset: unit statuses, call layouts, call types, record automations, 10-codes, charge / bond types, penal codes, records, addresses, search types, record templates, quick links, RapidIQ, soundboard, sounds, unit identifiers, unit assignments, agencies, unit groups, limits, Discord settings, Discord role sync, servers, FiveM / database sync / Discord Rich Presence / Inferno settings |
| `GET` | `/api/admin/integration/info` | Portal endpoint, FiveM sync token, community ID / URL and API key (Integrations) |
| `POST` | `/api/admin/integration/regenerate` · `/regenerate-api-key` | Rotate the FiveM sync token or the community API key in `website.json` (Integrations) |
| `POST` | `/api/admin/discord/test` | Send a test message to a Discord webhook URL (Integrations) |
| `POST` | `/api/admin/records/reindex` | Rebuild the records search index (Records → Search types) |
| `POST` | `/api/admin/danger/wipe` · `/transfer` · `/delete` | Wipe datasets (including individual record types), transfer ownership, reset the community |

Push state from the game server or any script:

```bash
curl -X POST http://127.0.0.1:3000/api/state \
  -H "Content-Type: application/json" \
  -H "x-t3-token: t3-local-dev-token" \
  -d '{
    "server": { "online": true, "name": "San Diego" },
    "players": [
      { "name": "Loverain", "department": "police" },
      { "name": "M. Reyes", "department": "ems" }
    ]
  }'
```

### Themes & effects

The site currently ships a single look — the default **Ember** palette (`html[data-theme="ember"]`) with the **standard** effect. Admin → Style therefore exposes only accent color and display font; multi-theme presets and visual effects are planned as a final phase and are not selectable yet. The token architecture is already in place for them:

- All colors are CSS variables defined in `styles/themes.css` (`--bg`, `--surface`, `--surface-2`, `--hairline`, `--hairline-strong`, `--text-1`, `--text-2`, `--text-3`, `--accent`, `--accent-rgb`, `--on-accent`); every page (portal, department pages, civilian portal and admin) reads these tokens.
- `scripts/themes.js` holds the `THEMES` / `EFFECTS` registries, `DEFAULT_THEME` and `applyTheme()`, which sets `data-theme` / `data-effect` and applies the accent color and display font on `:root`.
- `website/server.js` validates theme saves against `THEME_PRESETS` (`ember`), `THEME_EFFECTS` (`standard`), `THEME_ACCENTS` and `DISPLAY_FONTS`; unknown values fall back to defaults.

Adding a preset later:

1. Append `{ id: 'ocean', label: 'Ocean', desc: '…', accent: '#38bdf8', swatch: ['#081018', '#12202e', '#38bdf8'] }` to `THEMES` in `scripts/themes.js`.
2. Add an `html[data-theme="ocean"] { … }` block in `styles/themes.css` with the new tokens.
3. Append `'ocean'` to `THEME_PRESETS` and `THEME_ACCENTS` in `website/server.js` so saves from the admin console are accepted, then expose the picker in the Style panel.

An effect follows the same pattern: register it in `EFFECTS` in `scripts/themes.js`, add `html[data-effect="…"]` rules in `styles/themes.css` (with `prefers-reduced-motion` fallbacks) and append the id to `THEME_EFFECTS` in `website/server.js`.

### Voice (offline TTS)

The portal ships an offline text-to-speech engine that runs **inside the browser** (WebAssembly) — no extra Node process and no external service. It bundles the Piper runtime, the onnxruntime / phonemize runtimes and the `en_US-libritts_r-medium` voice (speaker 0):

- `media/piper/piper-tts-web.js` — Piper engine.
- `media/piper/onnx/` and `media/piper/piper/` — onnxruntime and phonemize WASM/data files.
- `media/piper/voices/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx(.json)` — voice model.
- `media/piper/tts-worker.js` — module worker that loads the engine from local paths and synthesizes speech.
- `scripts/tts.js` — front-end API (`window.T3TTS`), loaded by `pages/index.html` and `pages/admin.html`.

Usage:

```js
T3TTS.speak('Dispatch to all units.');                             // 合成并播放
T3TTS.synthesize('…').then((blob) => { /* blob: audio/x-wav */ }); // 只合成，不播放
T3TTS.setVolume(0.8);
```

The voice provider points at the local `voices/` folder, so synthesis never reaches the network. Everything under `media/piper/**` is served by the existing `server.js` static handler (`.wasm` is sent as `application/wasm`).

### Structure

```text
T3-Core/
├── fxmanifest.lua          # node_version '22' + website/server.js
├── config/
│   ├── website.json        # Host, port, sync token, community, theme, departments, portal
│   ├── admin.json          # Accounts, keys, codes, records, logs (managed in /admin)
│   └── civilian.json       # Runtime civilian portal data (created on first use, git-ignored)
├── integrations/           # roster.lua pushes online players to /api/state
└── website/
    ├── server.js           # HTTP server, static routing, API scanning
    ├── server/             # sse.js, state.js, admin.js, civilian.js (CIV store), version.js (CDN version check)
    ├── api/                # Auto-registered route modules (config, state, admin, version, civilian)
    ├── pages/              # index.html, department.html, admin.html, civ.html
    ├── styles/             # themes.css (tokens), base.css, topbar.css, portal.css, department.css, admin.css, civ.css
    ├── scripts/            # shared portal modules (themes.js, civ.js, …) + scripts/admin/ console modules
    └── media/
        ├── images/
        ├── videos/
        ├── fonts/
        ├── audio/          # Bundled notification sounds
        └── piper/          # Offline Piper TTS: engine + onnx/wasm runtimes + voice model + worker
```

## T3-idcard

A realistic, standalone California-style identification card and driver license resource. Each player keeps a personal identity in resource KVP, edits it through a guided flow and presents it to nearby players.

### Highlights

- **Two card variants** — `DRIVER LICENSE` and `IDENTIFICATION CARD`, switchable per player.
- **Realistic layout** — 2010-style California card background, class/end/rstr fields, height, weight, hair, eyes, issue/expiry dates and a 16-character document discriminator.
- **Automatic mugshot** — the viewer's client captures a transparent headshot from the presenter's ped.
- **Address picker** — 52 San Diego-area neighborhoods with 442 real streets and ZIP codes.
- **Nearby sharing** — cards are sent only to players in range and in the same routing bucket.
- **Optional ox_inventory support** — `id_card` and `driver_license` items present the matching card.
- **Zero dependencies** — no ESX, QBCore, ox_lib or database required.

### Commands

| Command | Description |
| --- | --- |
| `/idcard show` | Show your card using your saved card type |
| `/idcard set` | Open the guided editor |
| `/idcard set <first> <last> <MM/DD/YYYY>` | Quick-set name and date of birth |
| `/idcard type dl\|id` | Switch between driver license and ID card |
| `/idcard reset` | Reset your identity to defaults |
| `/setidcard` | Open the guided editor |
| `/giveid` | Present your ID card to nearby players |
| `/givelicense` | Present your driver license to nearby players |

Full configuration, editor flow and ox_inventory setup are documented in [T3-idcard/README.md](T3-idcard/README.md).

## T3-Tablet

T3-Tablet is a clean tablet shell focused on the two things an in-game browser needs: correct mouse focus handling and a usable display frame.

### Highlights

- **Mouse focus and release** — opening the tablet calls `SetNuiFocus(true, true)`; closing it calls `SetNuiFocus(false, false)` and returns control to the game.
- **Shell only** — a 15px dark border, rounded corners and a drop shadow; no title bar or resize controls.
- **Embedded page ready** — set `EMBED_URL` at the top of `html/script.js` to load the web portal inside the tablet. It is intentionally left blank for now.
- **Reliable closing** — `Escape` closes the tablet through a NUI callback, with a backup control check and focus cleanup on resource stop.
- **Configurable** — command name, key binding and fallback close control live in `config.lua`.

| Setting | Default | Description |
| --- | --- | --- |
| `command` | `tablet` | Command to open or close the tablet |
| `keyMapping.defaultKey` | `PERIOD` | Default key binding |
| `closeControl` | `200` | Fallback close control (`INPUT_FRONTEND_PAUSE_ALTERNATE`) |

## T3-Notice

A lightweight notification UI that renders clean, GTA-native notifications on screen, triggered from any script through exports or events.

### Highlights

- **Six notification types** — `success`, `info`, `warning`, `error`, `alert`, `notification`.
- **GTA-style motion** — slide and fade animation variants, plus a countdown progress bar.
- **Queues and layouts** — independent queues with a configurable maximum and 11 screen anchors.
- **Rich content** — notification text supports HTML.
- **Zero dependencies** — no framework or library required.

```lua
-- Client-side export
exports['T3-Notice']:SendNotification({
    text = 'Vehicle parked in your garage',
    type = 'success',
    timeout = 5000
})

-- Server-side event
TriggerClientEvent('T3-Notice:SendNotification', source, {
    text = 'Server restart in 10 minutes',
    type = 'notification'
})
```

Full options and previews are documented in [T3-Notice/README.md](T3-Notice/README.md).

## Quick Start

1. Copy the `T3-CAD` folder into your server's `resources` directory.
2. Add the resources you want to `server.cfg`:

```cfg
ensure T3-Core
ensure T3-idcard
ensure T3-Tablet
ensure T3-Notice
```

3. Edit `T3-Core/config/website.json` to set your host, port and community details.
4. Restart the server and open the portal at `http://<your-host>:<port>/` — the admin console is at `http://<your-host>:<port>/admin`.

For local development without FiveM, run the website directly with Node.js 22:

```bash
node T3-Core/website/server.js
```

## Roadmap

T3 CAD is still being built. Planned work includes:

- [ ] Wire T3-Tablet to the T3-Core portal via `EMBED_URL`
- [x] Add game-server state collection and push it to `POST /api/state`
- [ ] Build `T3-Core/integrations` modules for idcard, tablet and notices
- [ ] Connect T3-idcard status messages to T3-Notice
- [x] Add department pages at `/dept/<id>` reachable from the portal carousel
- [x] Expand portal pages beyond the community landing page and department pages (civilian portal at `/civ`)
- [x] Add authentication for the web portal (`/admin` accounts, sessions and permission keys)
- [ ] Connect CAD dispatch screens to the admin-managed call types, statuses and record templates

## Tech Stack

- **Lua 5.4** for FiveM client and server logic
- **Node.js 22** embedded in FiveM for the T3-Core website
- **Vanilla ES modules and CSS** for the web front end — no bundler, no framework, no build step
- **Server-Sent Events** for real-time browser updates

## Standalone repositories

Two resources in this suite are also published as their own standalone repositories:

| Resource in this suite | Standalone repository |
| --- | --- |
| T3-idcard | [FiveM-T3-idcard](https://github.com/TEARLESSVVOID/FiveM-T3-idcard) |
| T3-Notice | [FiveM-T3-Notice](https://github.com/TEARLESSVVOID/FiveM-T3-Notice) |

If you only need one of these resources without the rest of the suite, install the standalone repo instead. Related T3 family resources, such as the [FiveM-T3-RPchat](https://github.com/TEARLESSVVOID/FiveM-T3-RPchat) roleplay chat, live in their own repositories as well.

## License

T3 CAD is **source-available** under the [T3 CAD License](LICENSE):

- Free to view, download, use and modify for personal and non-commercial servers.
- **No commercial use** — the code may not be sold, sublicensed or used in any commercial product or paid service.
- **No republishing** — original or modified files may not be redistributed, re-uploaded or published without written permission.
- Third-party components bundled with a resource keep their own licenses.

See [LICENSE](LICENSE) for the full terms.

---

<div align="center">
<sub>Built by <a href="https://github.com/TEARLESSVVOID">TEARLESSVVOID</a> · Still under construction</sub>
</div>
