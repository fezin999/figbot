# Changelog

All notable changes to FigBot will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-14

### FigBot v1.0.0 — Initial Open Source Release

First public open source release of FigBot, a local-first WhatsApp self-chat sticker bot with an interactive terminal UI.

#### Added

- **Interactive Terminal UI (`Ink` / `React`):** Dashboard with connection status, active/paused toggle, operational metrics, recent activity feed, interactive configuration editor, connection/QR pairing screen, and environment diagnostics screen.
- **CLI Commands:** `figbot`, `figbot run`, `figbot login`, `figbot logout`, `figbot doctor`, `figbot config` (`list`, `set`), `figbot stats`, `figbot logs`, `figbot setup background-removal`, `--help`, and `--version`.
- **Self-Chat WhatsApp Integration (`@whiskeysockets/baileys`):**
  - Terminal QR code pairing (standard and compact half-block rendering) with persistent multi-device session storage (`BufferJSON`).
  - `SelfChatGuard` enforcing strict self-chat-only isolation (`fromMe === true`, verified own PN/LID destination, reciprocal local PN/LID mapping, fail-closed identity resolution, pre-send destination revalidation).
  - Incoming and outgoing message deduplication (`RecentMessages`, SHA-256 hashes, 24h TTL, up to 2,048 entries) and loop prevention.
  - Bounded work queue (up to 10 jobs, single active conversion), pause cancellation, and bounded exponential-backoff reconnection (up to 7 attempts).
- **WhatsApp Commands:** `!fig` (with `crop`, `hd`, `rm`, `gif` modifiers), `!ping`, `!help`, and `!cancel`, supporting media captions, replies to existing self-chat media, and timed pending-media follow-ups.
- **Local Sticker Engines:**
  - Static stickers (`sharp`): JPEG, PNG, and static WebP decoding with EXIF orientation, sRGB normalization, alpha preservation, 512 × 512 transparent padding or center crop, adaptive lossless/lossy WebP compression within WhatsApp's 100,000-byte budget, and WebP EXIF sticker pack metadata (`pack` and `author`).
  - Animated stickers (`ffmpeg` + `ffprobe`): GIF, MP4, and animated WebP conversion to looping 512 × 512 WebP within 10 seconds and 500,000 bytes, with progressive FPS/quality reduction and trim notification.
  - Optional local CPU background removal (`figbot setup background-removal`): isolated Python `venv` with `onnxruntime`, `numpy`, `Pillow`, and SHA-256-verified `U²-NetP` (`Apache-2.0`).
- **XDG Storage & Security Hardening:** Strict separation of user data under XDG directories (`0700` dirs, `0600` files, `umask 0077`), atomic `fsync` + `rename` writes, serialized session updates, cross-process `flock` locking, and optional `systemd` user unit (`scripts/figbot.service`).
- **Distribution & Open Source Packaging:** npm package configuration (`figbot`), Linux source installer/uninstaller (`scripts/install.sh`, `scripts/uninstall.sh`), MIT license, GitHub Actions CI, Dependabot, issue/PR templates, and bilingual documentation (English and Brazilian Portuguese).

#### Tested Platforms

- **Tested:** Arch Linux (`x86_64`) with Node.js 24 LTS / Node.js 26, `util-linux` (`flock`), and FFmpeg (`libwebp_anim`).
- **Supported (Linux):** Other modern Linux distributions providing Node.js `>= 24`, `util-linux` (`flock`), and optional FFmpeg/FFprobe.
- **Experimental / Untested:** macOS (requires installing `flock` separately; not validated on real hardware).
- **Unsupported:** Windows (relies on POSIX `umask`, file modes, and `flock`).

#### Known Limitations & Notices

- **Unofficial WhatsApp Integration:** FigBot uses `@whiskeysockets/baileys`, an unofficial WhatsApp Web client. Platform changes may break functionality, and using unofficial clients carries account-restriction risk. Use only on your own personal account.
- **Linked-Device Protocol Visibility:** Because Baileys operates as a linked device, WhatsApp servers may deliver events for other chats to the socket; FigBot discards non-self-chat events before reading message content or downloading media.
- **Animated Compression Ceiling:** High-motion or long videos may still exceed WhatsApp's 500,000-byte sticker limit after progressive FPS/quality reduction.
- **Background Removal Quality:** Optional `U²-NetP` CPU segmentation is lightweight (4.57 MB) and may struggle with fine hair or complex backgrounds.
