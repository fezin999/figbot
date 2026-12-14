# FigBot Architecture

This document describes the actual runtime architecture implemented in `src/`.

## High-Level Flow

```mermaid
flowchart TD
    WA["WhatsApp Self-Chat"] --> SM["WhatsAppSessionManager (Baileys)"]
    SM -->|"messages.upsert (notify)"| SCG["SelfChatGuard"]
    SCG -->|"Authorized self-chat only"| MH["MessageHandler"]
    MH --> MI["media.inspect & Command Parser"]
    MI -->|"!fig / pending media"| DL["media.download"]
    DL -->|"Static (JPEG/PNG/WebP)"| SE["StickerEngine (Sharp)"]
    DL -->|"Animated (GIF/MP4/WebP)"| ASE["AnimatedStickerEngine (FFmpeg/FFprobe)"]
    SE -->|"Optional !fig rm"| BG["Background Removal (Python venv + U²-NetP)"]
    BG --> SE
    SE --> WV["WebP EXIF & validateSticker"]
    ASE --> WV
    WV -->|"Pre-send revalidation"| SM
    SM -->|"stickerMessage / text reply"| WA

    CLI["CLI (src/main.ts)"] --> APP["App Lifecycle (src/app.ts)"]
    TUI["Ink/React Dashboard (src/tui/)"] <-->|"useSyncExternalStore"| APP
    APP <--> SM
    APP <--> MH
    APP <--> OPS["Operations & RecentMessages (XDG State)"]
    SM <--> AUTH["AuthStore (XDG Data)"]
    APP --> CFG["Config (Zod / XDG Config)"]
```

## Module Layout

| Path | Responsibility |
| --- | --- |
| `src/main.ts` | CLI entry point, `umask(0o077)`, signal handling, subcommand dispatch, TTY detection, Ink TUI mount. |
| `src/app.ts` | Shared lifecycle coordinator for CLI (`run`) and TUI (`dashboard`), locks, cache cleanup, state pub/sub, graceful shutdown. |
| `src/config.ts` | Zod strict schema, defaults, `loadConfig`, and validated atomic `setConfig`. |
| `src/storage.ts` | XDG path resolution, private directory/file enforcement (`0700`/`0600`), atomic `fsync` + `rename` writes, and `flock` cross-process locks. |
| `src/operations.ts` | Operational event history (`Operations`, up to 120 events, Pino structured logging) and message deduplication (`RecentMessages`, SHA-256 hashes, 24h TTL, max 2,048 entries). |
| `src/errors.ts` | Controlled `FigError` codes and user-safe error messages (`classify`). |
| `src/subprocess.ts` | Controlled `spawn` wrapper with explicit argument lists, `AbortSignal` termination (`SIGKILL`), and `maxOutput` byte caps. |
| `src/diagnostics.ts` | `figbot doctor` environment, permissions, storage, FFmpeg, `flock`, optional model, and HTTPS checks. |
| `src/commands/parser.ts` | WhatsApp-independent command parser (`!fig`, `crop`, `hd`, `rm`, `gif`, `!ping`, `!help`, `!cancel`). |
| `src/stickers/sticker-engine.ts` | Static image decoding, EXIF orientation, sRGB/alpha normalization, resize/crop, and adaptive WebP compression via `sharp`. |
| `src/stickers/animated-sticker-engine.ts` | Animated GIF/MP4/WebP probing and transcoding via `ffprobe`/`ffmpeg` (`libwebp_anim`). |
| `src/stickers/webp.ts` | WebP `VP8X` + `EXIF` sticker pack metadata writer (`attachPack`) and final `validateSticker` decoder checks. |
| `src/stickers/background-removal.ts` | Optional isolated Python `venv` installer and CPU `U²-NetP` ONNX Runtime runner. |
| `src/whatsapp/auth-store.ts` | Single-file `BufferJSON` Baileys credential/key persistence with serialized atomic saves. |
| `src/whatsapp/self-chat-guard.ts` | Authoritative self-chat identity resolver and message/key authorization guard. |
| `src/whatsapp/session-manager.ts` | Baileys socket lifecycle, event filtering, reconnection backoff, logout, and pre-send revalidated replies. |
| `src/whatsapp/media.ts` | Safe protobuf unwrapping, quote ownership verification, and size-capped media streaming downloads. |
| `src/whatsapp/message-handler.ts` | Command routing, bounded serial job queue, pending-media intent timer, cancellation on pause, and reply orchestration. |
| `src/tui/dashboard.tsx` | Interactive Ink/React terminal UI (dashboard, connection/QR, settings, activity, diagnostics, logout confirm). |
| `src/tui/qr.ts` | Standard and compact half-block ANSI terminal QR renderer with 4-module quiet zone. |

## Core Runtime Mechanisms

### 1. Application Lifecycle (`src/main.ts`, `src/app.ts`)

1. `src/main.ts` sets `process.umask(0o077)` and registers one-shot `SIGINT`/`SIGTERM` handlers bound to an `AbortController`.
2. Direct commands (`--version`, `--help`, `doctor`, `logs`, `stats`, `config list`, `setup background-removal`) execute without opening a WhatsApp session. `config set` acquires the session lock so it cannot race with a running bot instance.
3. Interactive (`figbot`, `figbot login`, `figbot config`) and headless (`figbot run`, or non-TTY / `TERM=dumb`) modes open `App.open()`:
   - Acquires cross-process `flock` locks (`$XDG_DATA_HOME/figbot/session.lock` and `$XDG_RUNTIME_DIR/figbot/instance.lock`).
   - Ensures `0700` XDG directories exist and purges leftover `animation-*` temporary directories in cache.
   - Loads `config.json`, `recent.json`, and `operations.json`.
   - Instantiates `StickerEngine`, `AnimatedStickerEngine`, `MessageHandler`, and `WhatsAppSessionManager`.
4. On shutdown (`App.close()`), `MessageHandler.close()` aborts active work and clears the queue while `WhatsAppSessionManager.close()` detaches listeners, closes the socket without logging out, and flushes pending `AuthStore`, `RecentMessages`, and `Operations` writes before releasing locks.

### 2. Authentication and Storage (`src/whatsapp/auth-store.ts`, `src/storage.ts`)

- All user data lives outside the source tree in XDG directories (`$XDG_CONFIG_HOME`, `$XDG_DATA_HOME`, `$XDG_STATE_HOME`, `$XDG_CACHE_HOME`, `$XDG_RUNTIME_DIR`).
- `AuthStore` stores Baileys `creds` and Signal `records` in a single `session.json` file (`0600`) serialized via `BufferJSON`, capped at 16 MB.
- `message-secret` keys are intentionally excluded on load and write.
- Every state write uses `writeSnapshot`: writes to a random temp file (`O_EXCL`, `0600`), calls `fsync()` on the file, atomically `rename()`s into place, and calls `fsync()` on the parent directory.
- Concurrent `creds.update` and `keys.set` events are serialized through an internal promise queue so older snapshots never overwrite newer state.
- Corrupted or unreadable JSON files fail closed (`FigError('storage')`) rather than silently wiping valid credentials.

### 3. Self-Chat Authorization (`src/whatsapp/self-chat-guard.ts`)

`SelfChatGuard` is the sole authority for deciding whether a message belongs to the authenticated user's self-chat:

- **Identity resolution:** Builds an immutable set of normalized PN (`@s.whatsapp.net`) and LID (`@lid`) JIDs from authenticated `creds.me` and `socket.user`. If only one of PN or LID is present, it queries local `signalRepository.lidMapping` with `useUSync: false` and adds the counterpart only when the mapping is **reciprocally confirmed** (`PN -> LID -> PN` or `LID -> PN -> LID`). Conflicting or missing identities fail closed (empty set).
- **Message & key checks:** `destination(message)` and `authorize(key)` require:
  - `key.fromMe === true`
  - Not `isViewOnce`, `broadcast`, `isGroupStatus`, or `statusKind`
  - Normalized `key.remoteJid` owned by the guard
  - Any present non-empty `participant`, `key.participant`, `key.remoteJidAlt`, and `key.participantAlt` also owned by the guard
- **Before content access:** Non-self-chat events are discarded in `session-manager.ts` and again at the entry of `MessageHandler.receive()` before `inspect()` reads message content or triggers any download.
- **Pre-send revalidation:** `WhatsAppSessionManager.send()` re-checks `active.guard?.destination(source)`, socket generation (`this.current === active`), readiness, and shutdown state immediately before calling `socket.sendMessage`.

### 4. Event Filtering, Loop Prevention, and Queueing

- Baileys is configured with `emitOwnEvents: false`, `syncFullHistory: false`, `shouldSyncHistoryMessage: () => false`, `markOnlineOnConnect: false`, `enableRecentMessageCache: false`, `enableAutoSessionRecreation: false`, `logger: pino({ level: 'silent' })`, and `shouldIgnoreJid`.
- Only `messages.upsert` batches with `type === 'notify'` and no `requestId` arriving after initial sync (`receivedPendingNotifications`) and at or after the session/resume cutoff timestamp are accepted.
- `media.inspect()` unwraps up to 4 levels of `ephemeralMessage` / `documentWithCaptionMessage`, ignores `viewOnce*`, `protocolMessage`, `editedMessage`, `reactionMessage`, and `stickerMessage`, and verifies ownership of quoted message `participant`/`remoteJid` via `SelfChatGuard`.
- Both incoming message IDs and pre-generated outgoing message IDs (`generateMessageIDV2`) are claimed as SHA-256 digests in `RecentMessages` (24-hour TTL, 2,048 max entries) before processing or sending, preventing reply loops and duplicate processing across PN/LID aliases or restarts.
- `MessageHandler` runs one job at a time with a bounded queue (`config.queue`, max 10). Overflow emits at most one queue-full reply without enqueueing media work. Pausing clears the queue, cancels any pending-media timer, and aborts active downloads/subprocesses. Failed sends are not retried automatically.

### 5. Media Processing and Adaptive Compression

- **Static (`StickerEngine`):**
  1. Validates raw byte size (`config.imageMB`) and magic bytes (JPEG, PNG, static WebP) plus Sharp format and single-page checks (`limitInputPixels: config.megapixels * 1e6`).
  2. Normalizes via `autoOrient().toColourspace('srgb').ensureAlpha()`.
  3. If `!fig rm`, downscales inside `1536×1536` PNG and pipes into isolated `python -I` running `U²-NetP` on CPU (`CPUExecutionProvider`), multiplying predicted alpha with existing alpha.
  4. Renders a `512×512` raw RGBA canvas (`contain` with transparent background or `cover` center crop).
  5. Encodes WebP starting always from RGBA pixels: tries lossless at `512`, then lossy at preferred quality (`config.quality` or `100` for `hd`), then binary search down to quality floor (`30` or `35` for `hd`), stepping internal detail through `[512, 440, 360, 288, 224]` (restoring exact canvas alpha mask) if needed to stay within `100,000` bytes after `attachPack` EXIF injection.
  6. Validates final WebP with `validateSticker()` (size, `512×512`, 1 frame, full pixel decode).

- **Animated (`AnimatedStickerEngine`):**
  1. Validates byte size (`config.videoMB`) and container magic bytes (`GIF87a`/`GIF89a`, MP4 `ftyp`, animated `WEBPVP8X`).
  2. Writes input (`0600`) to a private temporary directory in `$XDG_CACHE_HOME/figbot/animation-*` (always removed in `finally`).
  3. Probes dimensions and duration with `ffprobe` (`-protocol_whitelist file`, `-enable_drefs 0`, `-max_pixels <= 8.5 MP`, `-max_alloc 128 MB`), falling back to `ffmpeg` `framehash` if duration metadata is omitted.
  4. Transcodes via `ffmpeg` (`libwebp_anim`, single-threaded, `-an -sn -dn`, `-loop 0`, `-t 10`) across progressive `(fps, quality)` tiers from `15 fps` down to `8 fps`.
  5. Attaches EXIF pack metadata (fixing piped RIFF length) and validates with `validateSticker()` (`<= 500,000` bytes, `512×512`, `2..151` frames, `loop === 0`, total delay `<= 10,000 ms`, full decode).

### 6. Reconnection and Error Handling

- Disconnections clear the current socket, detach all event listeners, increment `generation` so stale timers cannot act, and flush `AuthStore`.
- `loggedOut` and `multideviceMismatch` clear local `session.json` and transition to `LOGGED_OUT`. `forbidden` and `connectionReplaced` stop reconnection in `ERROR`.
- Transient disconnects (`connectionLost`, `restartRequired`, etc.) retry up to 7 times with jittered exponential backoff (1s base, 60s cap) when `config.reconnect` is enabled.
- All user-visible failures are mapped through `FigError` (`src/errors.ts`), preventing stack traces, internal tokens, or file paths from leaking to WhatsApp chats or logs.

### 7. Terminal UI (`src/tui/`)

- Built with Ink 8 and React 19 using `alternateScreen: true`, `incrementalRendering: true`, and `exitOnCtrlC: false`.
- Subscribes to `App` state revisions via `useSyncExternalStore`.
- Renders responsive layouts (full and compact modes) and switches between standard and compact half-block ANSI QR codes (`src/tui/qr.ts`) based on terminal dimensions.
