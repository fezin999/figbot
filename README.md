<p align="center">
  <img src="assets/logo.svg" alt="FigBot logo" width="84" height="84" />
</p>

<h1 align="center">FigBot</h1>

<p align="center">
  <strong>Turn your WhatsApp self-chat into a sticker studio.</strong>
</p>

<p align="center">
  A local-first WhatsApp sticker bot with a terminal UI. Create stickers directly from your self-chat, without external media processing services.
</p>

<p align="center">
  English · <a href="docs/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <a href="https://github.com/fezin999/figbot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/fezin999/figbot/ci.yml?branch=main&style=flat-square&label=CI" alt="CI" /></a>
  <a href="https://github.com/fezin999/figbot/releases/latest"><img src="https://img.shields.io/github/v/release/fezin999/figbot?style=flat-square&color=111111" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D24-111111?style=flat-square" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/platform-Linux-111111?style=flat-square" alt="Platform: Linux" />
</p>

---

## Overview

FigBot runs locally in your terminal and connects to your personal WhatsApp account as a linked device. Whenever you send a photo, GIF, or short video to your own **Message yourself** chat with `!fig`, FigBot converts it locally into a native 512 × 512 WebP sticker and replies in the same self-chat.

No browser automation, no third-party sticker APIs, no cloud backend, and no access to other people's chats.

> **Visual demo:** Sanitized terminal captures and recording guidelines are tracked in [assets/screenshots/README.md](assets/screenshots/README.md).

## Features

- **Strict self-chat isolation:** `SelfChatGuard` authorizes only messages from your own account (`fromMe === true`) sent to your own verified PN/LID self-chat. Groups, contacts, channels, communities, broadcasts, status updates, edits, and view-once media are discarded before reading content or downloading media.
- **Interactive Terminal UI (TUI):** Built with Ink and React — view connection status, pause/resume processing, inspect live metrics and recent activity, edit settings, run diagnostics, and pair via terminal QR code.
- **Persistent local sessions:** Authenticates once via terminal QR code (standard or compact half-block rendering) and restores your session on subsequent runs. Closing the app does not unlink your device.
- **Static stickers (`sharp`):** Supports JPEG, PNG, and static WebP (including images sent as documents). Applies EXIF orientation, normalizes to sRGB, preserves alpha transparency, pads transparently to 512 × 512 (or center-crops with `crop`), and uses adaptive lossless/lossy WebP compression within WhatsApp's 100 kB limit.
- **Animated stickers (`ffmpeg` / `ffprobe`):** Converts GIF, MP4, and animated WebP into looping 512 × 512 WebP stickers (up to 10 seconds and 500 kB) with progressive FPS/quality adjustment and trim notification.
- **Optional local background removal (`!fig rm`):** Runs `U²-NetP` locally on CPU inside an isolated Python virtual environment (`figbot setup background-removal`), with SHA-256 model verification.
- **Configurable sticker metadata:** Injects standard WebP EXIF sticker pack name and publisher (`pack` and `author`) without drawing text on the image.
- **Resilient operation:** Bounded job queue, pause cancellation, SHA-256 message deduplication (24-hour window), jittered exponential-backoff reconnection, cross-process `flock` locking, and XDG-compliant private storage (`0700`/`0600`).

## How It Works

1. You launch `figbot` in your terminal and link your WhatsApp account by scanning the terminal QR code.
2. FigBot listens for new `notify` events arriving after initial sync and drops everything outside your authenticated self-chat.
3. Valid `!fig` commands (via media caption, reply to an earlier self-chat image/video, or followed by media within the pending window) enter a bounded local queue.
4. Media is downloaded directly from WhatsApp CDN with strict size limits, processed locally via `sharp` or `ffmpeg` (and optionally `U²-NetP`), validated against WhatsApp sticker constraints, and sent back as a native sticker reply to your self-chat.

## Installation

### Requirements

- **Node.js `>= 24`** and **npm**
- **`flock`** (`util-linux`, pre-installed on most Linux distributions)
- **FFmpeg** (with `libwebp_anim`) and **FFprobe** — optional, required for animated stickers (`!fig gif`)
- **Python 3** (with `venv`) and **`curl`** — optional, required only for `figbot setup background-removal`

### Option 1: Install from npm (once published)

```bash
npm install -g figbot
figbot doctor
figbot
```

> If global `npm install -g` fails with `EACCES`, avoid `sudo`. Configure a user-owned prefix instead — see [docs/troubleshooting.md](docs/troubleshooting.md).

### Option 2: Install from GitHub source

```bash
git clone https://github.com/fezin999/figbot.git
cd figbot
npm ci --ignore-scripts
npm run build
npm link
figbot doctor
figbot
```

### Option 3: Linux user installer (Arch Linux and compatible distros)

Installs an isolated runtime in `~/.local/lib/figbot/` and a launcher in `~/.local/bin/figbot` without modifying shell profiles or requiring `sudo`:

```bash
git clone https://github.com/fezin999/figbot.git
cd figbot
./scripts/install.sh
figbot doctor
figbot
```

To uninstall later (preserving your XDG session and config by default):

```bash
./scripts/uninstall.sh
```

Use `./scripts/uninstall.sh --purge` to also remove XDG data after explicit confirmation (`apagar`). Unlink the device first with `figbot logout` if you want to revoke the WhatsApp link.

### Optional `systemd` user service (Linux)

Pair interactively first (`figbot login`), close the TUI, keep `autoStart` enabled, and install the included unit:

```bash
install -Dm644 scripts/figbot.service ~/.config/systemd/user/figbot.service
systemctl --user daemon-reload
systemctl --user start figbot
systemctl --user status figbot
```

The service runs `figbot run` and shares the session lock with the TUI. Stop the service (`systemctl --user stop figbot`) before opening the interactive TUI.

## Quick Start

1. Install FigBot using one of the methods above.
2. Run `figbot` in an interactive terminal (or `figbot login` to jump straight to pairing).
3. Select **Conexão WhatsApp** to display the QR code.
4. On your phone, open **WhatsApp -> Linked Devices -> Link a Device**.
5. Scan the QR code shown in your terminal.
6. Wait until the dashboard status shows **CONNECTED · ATIVO**.
7. Open your own **Message yourself** chat on WhatsApp and send an image with the caption `!fig`.
8. Receive the generated sticker as a reply in your self-chat.

To close FigBot without unlinking your device, press `Q` or `Ctrl+C`. To unlink your device explicitly, use **Conexão WhatsApp -> Desvincular sessão** or run `figbot logout`.

## Available Commands

### WhatsApp Self-Chat Commands

| Command | Behavior |
| --- | --- |
| `!fig` | Convert image to a 512 × 512 sticker preserving aspect ratio and transparency |
| `!fig crop` | Fill the 512 × 512 square with a centered proportional crop |
| `!fig hd` | Prioritize higher WebP quality within the size budget |
| `!fig rm` | Remove background locally on CPU (requires `figbot setup background-removal`) |
| `!fig rm hd` | Combine local background removal with higher quality target |
| `!fig gif` | Convert GIF, MP4, or animated WebP (up to 10s, looping); accepts `crop` and `hd` |
| `!ping` | Reply with bot uptime and current queue depth |
| `!help` | Show a concise command summary |
| `!cancel` | Cancel an active pending-media wait |

Notes:
- Commands work as a **media caption**, a **reply to a previous self-chat image/video**, or a **text message followed by media** (within `pendingSeconds`, default 60s).
- Commands are case-insensitive and must occupy the entire message or caption. Modifiers can appear in any order; `gif` and `rm` cannot be combined.
- Plain photos sent without a command or active pending wait are ignored.

### Terminal CLI Commands

| Command | Description |
| --- | --- |
| `figbot` | Launch the interactive TUI dashboard (falls back to `run` without a TTY or when `TERM=dumb`) |
| `figbot run` | Run in foreground with structured Pino JSON logs using an existing session |
| `figbot login` | Open interactive QR pairing directly |
| `figbot logout` | Unlink the WhatsApp device after interactive confirmation |
| `figbot doctor` | Check runtime dependencies, permissions, local storage, session status, and HTTPS reachability |
| `figbot config` | Open settings in the TUI (or print JSON when stdout is redirected) |
| `figbot config list` | Print effective configuration as JSON |
| `figbot config set KEY VALUE` | Update a single setting (when the bot is not running) |
| `figbot stats` | Print cumulative sticker statistics as JSON |
| `figbot logs` | Print recent operational events (up to 120) as JSON lines |
| `figbot setup background-removal` | Install the optional CPU `U²-NetP` virtual environment |
| `figbot --help` / `-h` | Show CLI usage |
| `figbot --version` / `-v` | Show FigBot version |

### TUI Keyboard Shortcuts

- `↑` / `↓` — Navigate menu items or lists
- `Enter` — Select item or save edited field
- `Esc` — Go back or cancel field edit
- `P` — Pause or resume sticker processing (on Dashboard)
- `R` — Trigger reconnect (on Connection screen)
- `Q` / `Ctrl+C` — Quit safely without logging out

## Configuration

FigBot works out of the box with sensible defaults and requires no `.env` file. Configuration is persisted to `$XDG_CONFIG_HOME/figbot/config.json` (fallback: `~/.config/figbot/config.json`) on the first change and strictly validated with Zod (unknown keys are rejected).

Example:

```bash
figbot config set author "Your Name"
figbot config set pendingSeconds 90
figbot config set prefix "#"
```

| Key | Default | Accepted Values |
| --- | --- | --- |
| `prefix` | `!` | 1–4 characters from `!#$%&*+.?@^~` |
| `pack` | `FigBot` | 1–64 non-control characters |
| `author` | `FigBot` | 1–64 non-control characters |
| `fit` | `contain` | `contain`, `crop` |
| `quality` | `84` | Integer `50`–`95` |
| `imageMB` | `20` | Integer `1`–`20` (decimal MB) |
| `videoMB` | `30` | Integer `1`–`30` (decimal MB) |
| `megapixels` | `24` | Integer `1`–`40` (video also capped at 8.5 MP) |
| `timeoutSeconds` | `60` | Integer `5`–`180` |
| `queue` | `10` | Integer `1`–`10` (processed sequentially) |
| `pendingSeconds` | `60` | Integer `5`–`300` |
| `reconnect` | `true` | `true`, `false` |
| `autoStart` | `true` | `true`, `false` |
| `logLevel` | `info` | `debug`, `info`, `warn` |

## Supported Platforms

| Platform | Status | Notes |
| --- | --- | --- |
| **Arch Linux (`x86_64`)** | Tested | Validated with Node.js 24 LTS & 26, `util-linux` (`flock`), FFmpeg (`libwebp_anim`), and real WhatsApp self-chat. |
| **Ubuntu / Debian / Fedora / other Linux** | Supported | Compatible with Node.js `>= 24`, `util-linux` (`flock`), and optional FFmpeg/FFprobe. |
| **macOS** | Experimental / Untested | Not tested on macOS hardware; requires installing a compatible `flock` binary separately. |
| **Windows** | Unsupported | Relies on POSIX `umask`, file permission modes (`0700`/`0600`), and `flock`. |

## Architecture

`src/main.ts` handles CLI parsing and Ink/React mounting, while `src/app.ts` coordinates the shared lifecycle for both TUI and foreground `run` modes. The command parser (`src/commands/`) and sticker engines (`src/stickers/`) are decoupled from WhatsApp transport (`src/whatsapp/`), allowing full local testing with synthetic media and mock sockets.

See [docs/architecture.md](docs/architecture.md) for the complete architecture diagram, module breakdown, and internal invariants.

## Privacy and Security

- **Local-only media processing:** All image decoding, resizing, WebP compression, FFmpeg transcoding, and optional `U²-NetP` background removal run locally on your machine. FigBot does not call external media APIs and includes no telemetry.
- **Self-chat authorization (`SelfChatGuard`):** Authorization never relies solely on `fromMe`. It requires verified ownership of the destination PN/LID and agreement of all participant and alternate identifiers, failing closed when identity cannot be confirmed. Every outgoing reply re-validates destination and socket generation immediately before `sendMessage`.
- **Honest linked-device disclosure:** Because Baileys connects as a WhatsApp multi-device client, WhatsApp servers may still deliver protocol events or metadata for other chats over the linked session. FigBot silences the Baileys logger, disables history sync, filters JIDs, excludes `message-secret` keys from persistence, and discards non-self-chat events before reading message bodies or downloading media.
- **Isolated XDG storage:** User files live outside the repository with `umask 0077`, `0700` directories, `0600` files, atomic `fsync` + `rename` writes, and cross-process locks:
  - `$XDG_CONFIG_HOME/figbot/config.json` (`~/.config/figbot/`)
  - `$XDG_DATA_HOME/figbot/session.json` (`~/.local/share/figbot/`) — treat as an account credential
  - `$XDG_STATE_HOME/figbot/operations.json`, `recent.json` (`~/.local/state/figbot/`) — operational metadata only; no chat text, images, QR codes, or tokens
  - `$XDG_CACHE_HOME/figbot/` (`~/.cache/figbot/`) — transient animation temp directories cleaned up automatically

For vulnerability reporting and credential hygiene, see [SECURITY.md](SECURITY.md).

## Troubleshooting

Run `figbot doctor` to inspect dependencies, permissions, storage health, and HTTPS connectivity. See [docs/troubleshooting.md](docs/troubleshooting.md) for common fixes.

## Contributing

Contributions are welcome within FigBot's personal, local-first, self-chat scope. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening an issue or pull request.

## License

FigBot is licensed under the [MIT License](LICENSE).

FigBot's MIT license applies to this repository and does not alter the licenses of third-party dependencies (including `sharp` under Apache-2.0 with prebuilt `libvips` binaries under LGPL-3.0-or-later, `@whiskeysockets/baileys` under MIT, and the optional `U²-NetP` model under Apache-2.0).

## Disclaimer

FigBot is an independent open source project and is **not** affiliated with, endorsed by, sponsored by, or approved by WhatsApp or Meta.

It relies on [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys), an **unofficial** WhatsApp Web client implementation. Platform changes by WhatsApp may break functionality at any time, and using unofficial clients may result in account warnings, temporary limits, or bans. FigBot is intended strictly for personal sticker creation in your own self-chat; use it at your own risk and in compliance with applicable terms of service.
