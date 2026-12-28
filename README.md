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
- **Configuration-driven** — `config/website.json` defines `host`, `port`, `syncToken`, community name and connect URL.
- **Real-time sync** — browsers subscribe to `GET /api/events` (SSE); the server pushes updates within milliseconds.
- **State ingestion API** — game resources or automation can `POST /api/state` with the `x-t3-token` header to update the live player list and server status.
- **Clean, plain folder layout** — `pages`, `styles`, `scripts`, `api`, `server` and `media/{images,videos,fonts}` are self-explanatory and easy to extend.
- **Graceful shutdown** — `onResourceStop` closes SSE connections and the HTTP server when the resource stops.

### Configuration

```json
{
    "host": "0.0.0.0",
    "port": 3000,
    "syncToken": "t3-local-dev-token",
    "community": {
        "name": "San Diego",
        "tagline": "A T3 CAD Community"
    },
    "connectUrl": "#"
}
```

| Key | Description |
| --- | --- |
| `host` | Address the website binds to (`0.0.0.0` listens on all interfaces) |
| `port` | Port the website listens on |
| `syncToken` | Shared secret required by `POST /api/state` |
| `community.name` | Community name shown in the portal |
| `community.tagline` | Subtitle under the community name |
| `connectUrl` | Target of the "join server" button |

### API

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/events` | Server-Sent Events stream of the current state |
| `GET` | `/api/state` | Returns the latest state snapshot |
| `POST` | `/api/state` | Replaces the state; requires `x-t3-token` |
| `GET` | `/api/config` | Public community configuration |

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

### Structure

```text
T3-Core/
├── fxmanifest.lua          # node_version '22' + website/server.js
├── config/
│   └── website.json        # Host, port, sync token, community info
├── integrations/           # Reserved for resource-to-core integrations
└── website/
    ├── server.js           # HTTP server, static routing, API scanning
    ├── server/             # sse.js, state.js
    ├── api/                # Auto-registered route modules
    ├── pages/              # index.html
    ├── styles/             # base.css, topbar.css, portal.css
    ├── scripts/            # ES modules for the portal front end
    └── media/
        ├── images/
        ├── videos/
        └── fonts/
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
4. Restart the server and open the portal at `http://<your-host>:<port>/`.

For local development without FiveM, run the website directly with Node.js 22:

```bash
node T3-Core/website/server.js
```

## Roadmap

T3 CAD is still being built. Planned work includes:

- [ ] Wire T3-Tablet to the T3-Core portal via `EMBED_URL`
- [ ] Add game-server state collection and push it to `POST /api/state`
- [ ] Build `T3-Core/integrations` modules for idcard, tablet and notices
- [ ] Connect T3-idcard status messages to T3-Notice
- [ ] Expand portal pages beyond the community landing page
- [ ] Add authentication for the web portal

## Tech Stack

- **Lua 5.4** for FiveM client and server logic
- **Node.js 22** embedded in FiveM for the T3-Core website
- **Vanilla ES modules and CSS** for the web front end — no bundler, no framework, no build step
- **Server-Sent Events** for real-time browser updates

## More from TEARLESSVVOID

Other standalone FiveM resources live in their own repositories — see the full list at
[github.com/TEARLESSVVOID?tab=repositories](https://github.com/TEARLESSVVOID?tab=repositories).

| Repository | What it is |
| --- | --- |
| [FiveM-T3-RPchat](https://github.com/TEARLESSVVOID/FiveM-T3-RPchat) | Standalone NUI roleplay chat with six RP channels and image messages |
| [FiveM-T3-idcard](https://github.com/TEARLESSVVOID/FiveM-T3-idcard) | The ID card system as a single standalone resource |
| [FiveM-T3-Notice](https://github.com/TEARLESSVVOID/FiveM-T3-Notice) | The notification system as a single standalone resource |
| [FiveM-Better-steering](https://github.com/TEARLESSVVOID/FiveM-Better-steering) | Improved vehicle steering feel |
| [FiveM-velvet_keys](https://github.com/TEARLESSVVOID/FiveM-velvet_keys) | Vehicle key management |
| [FiveM-background_radio_chatter](https://github.com/TEARLESSVVOID/FiveM-background_radio_chatter) | Ambient radio chatter for immersion |
| [FiveM-Disable-the-idle-Afk-cam](https://github.com/TEARLESSVVOID/FiveM-Disable-the-idle-Afk-cam) | Disables the idle AFK camera |

The T3-Notice screenshots referenced in [T3-Notice/README.md](T3-Notice/README.md) and all other
project images live in [docs/preview](docs/preview).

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
