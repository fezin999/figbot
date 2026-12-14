# Contributing to FigBot

Thank you for your interest in contributing to FigBot. This guide covers local development, testing, coding conventions, and the security invariants that every contribution must uphold.

## Scope and Security Boundaries

FigBot is strictly a **local-first, personal WhatsApp self-chat sticker bot**. Contributions that introduce or enable any of the following are out of scope and will be rejected:

- Responding in third-party direct chats, groups, communities, channels, or broadcasts.
- Configurable target recipients, bulk messaging, scraping, or commercial automation.
- External media processing APIs, remote servers, browser automation, or hidden telemetry.
- Mechanisms designed to bypass WhatsApp platform restrictions or security controls.

## Development Setup

### Requirements

- **Node.js** `>= 24` (tested with Node 24 LTS and Node 26 on Linux)
- **npm**
- **`flock`** (`util-linux`, standard on Linux distributions)
- **FFmpeg** (with `libwebp_anim`) and **FFprobe** — optional for static stickers, required to run animated sticker tests

### Clone and Install

```bash
git clone https://github.com/fezin999/figbot.git
cd figbot
npm ci --ignore-scripts
```

### Common Scripts

```bash
npm run dev           # Build and launch FigBot locally
npm run build         # Compile TypeScript to dist/ and set executable bit
npm run typecheck     # Strict TypeScript check (tsc --noEmit)
npm run lint          # Run ESLint across src/ and tests/
npm run format        # Format src/ and tests/ with Prettier
npm run format:check  # Verify formatting without modifying files
npm test              # Run the full Vitest suite
npm run test:watch    # Run Vitest in watch mode
```

## Testing Without a Real WhatsApp Account

You do **not** need to link a WhatsApp account to develop or test FigBot:

- The command parser (`src/commands/parser.ts`) and sticker engines (`src/stickers/`) have zero dependency on WhatsApp transport.
- Automated tests (`tests/`) use synthetic media generated via `sharp` and `ffmpeg` (`lavfi`), mock sockets, protobuf fixtures, and isolated temporary directories.
- To test the CLI or TUI locally without touching your real XDG directories, override the XDG variables to point at a temporary folder:

```bash
TMP_XDG=$(mktemp -d)
XDG_CONFIG_HOME="$TMP_XDG/config" \
XDG_DATA_HOME="$TMP_XDG/data" \
XDG_STATE_HOME="$TMP_XDG/state" \
XDG_CACHE_HOME="$TMP_XDG/cache" \
XDG_RUNTIME_DIR="$TMP_XDG/run" \
node dist/main.js doctor
```

Never commit real chat exports, personal photos, JIDs/LIDs, phone numbers, QR codes, or `session.json` files.

## Working with the WhatsApp Adapter (`src/whatsapp/`)

Any change touching `src/whatsapp/` — and especially `SelfChatGuard`, `WhatsAppSessionManager`, `MessageHandler`, `AuthStore`, or `media.ts` — must preserve these invariants:

1. **Strict self-chat authorization:** `SelfChatGuard` is the sole authority. It must require `fromMe === true`, a verified self destination (PN or LID), and agreement of all present participant and alternate identifiers (`remoteJidAlt`, `participant`, `participantAlt`).
2. **Fail-closed identity resolution:** Resolve PN/LID mappings only from authenticated credentials or reciprocal local mappings (`useUSync: false`). Never learn account identity from incoming messages.
3. **Reject before reading content:** Discard uncertain origins, groups, broadcasts, channels, status updates, edits, protocol messages, history sync batches, and view-once media before reading message bodies or downloading media.
4. **Pre-send revalidation:** Every outgoing reply (stickers, help, errors, status) must re-verify session state and self-chat destination immediately before `sendMessage`.
5. **Loop & duplicate protection:** Reserve incoming and outgoing message IDs in `RecentMessages` before work/send. Do not auto-retry ambiguous sends.
6. **Safe persistence:** Preserve `umask(0o077)`, `0700`/`0600` permissions, atomic write + `fsync` + `rename`, serialized updates, cross-process `flock` locks, and exclusion of `message-secret` from persisted keys.

All changes to `SelfChatGuard` or message routing must include unit and integration tests proving both valid handling and complete rejection (no content read, no download, no processing, no send) on invalid inputs.

## Code Conventions

- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, ESM with `.js` relative imports).
- Validate external configuration and persisted state with Zod schemas.
- Keep user-facing errors controlled through `FigError` without leaking raw internal error strings or private data.
- Avoid adding new dependencies when Node.js built-ins or existing packages already solve the problem.
- When changing sticker pipelines, preserve alpha transparency, EXIF orientation, aspect ratio, and post-EXIF validation.

## Submitting Changes

1. Fork the repository and create a descriptive feature or fix branch from `main` (e.g., `fix/animated-trim-check` or `docs/fedora-install`).
2. Keep pull requests focused on a single concern.
3. Run all local checks before opening a PR:
   ```bash
   npm run format:check
   npm run lint
   npm run typecheck
   npm test
   npm run build
   ```
4. Open a pull request using the PR template. State clearly what was tested locally and whether real device validation was performed (never claim real WhatsApp pairing validation from mocked tests).

## Reporting Bugs and Requesting Features

- Use the GitHub **Bug Report** or **Feature Request** issue templates.
- Never paste credentials, QR codes, phone numbers, or private chat content in public issues.
- For security issues, follow [SECURITY.md](SECURITY.md).
