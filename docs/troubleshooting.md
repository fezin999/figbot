# Troubleshooting

Start with the built-in diagnostic command:

```bash
figbot doctor
```

It checks Node.js, Baileys, Sharp/libvips, FFmpeg/FFprobe, `flock`, optional background removal, XDG directory permissions, local storage integrity, session presence, and HTTPS reachability to `web.whatsapp.com`.

---

## Installation and CLI Issues

### `figbot: command not found`

- **If installed via npm (`npm install -g figbot`):** Check your global npm bin directory (`npm prefix -g`) and add `<prefix>/bin` to your `PATH`.
- **If installed via `./scripts/install.sh`:** The launcher is placed in `~/.local/bin/figbot`. Add `~/.local/bin` to your `PATH`, or run `~/.local/bin/figbot` directly.

### Global npm install fails with `EACCES` permission error

Do **not** use `sudo npm install -g` as a default workaround. Configure a user-owned npm global prefix instead:

```bash
mkdir -p ~/.npm-global
npm config set prefix ~/.npm-global
export PATH="$HOME/.npm-global/bin:$PATH"
```

Add the `export PATH=...` line to your shell profile (`~/.bashrc`, `~/.zshrc`, etc.), then run `npm install -g figbot`.

### Node.js version mismatch

FigBot requires **Node.js >= 24**. Check `node -v`. On Arch Linux, install `nodejs-lts-krypton` (Node 24 LTS) or `nodejs`. On other distributions, use NodeSource, distro packages providing Node 24+, or a version manager (`nvm`, `fnm`, `mise`).

### `flock` unavailable

FigBot uses `flock` from `util-linux` for cross-process session locking.

- **Arch Linux:** `sudo pacman -S --needed util-linux`
- **Debian / Ubuntu:** `sudo apt install util-linux`
- **Fedora:** `sudo dnf install util-linux`
- **macOS (experimental):** `flock` is not bundled with macOS; experimental usage requires installing a compatible `flock` binary on `PATH`.

---

## WhatsApp Connection and Pairing

### Terminal QR code warning ("Amplie para X colunas × Y linhas...")

The terminal window is too small to render the QR code with its required quiet zone. Maximize the terminal window or temporarily reduce the terminal font size. FigBot automatically falls back to a compact half-block QR mode before showing the size warning.

### QR code expired

Pairing codes rotate and eventually time out. In the TUI, open **Conexão WhatsApp -> Conectar / gerar QR** (or restart `figbot login`).

### Session disconnects or shows `LOGGED_OUT`

- If you unlinked the device on your phone or WhatsApp invalidated the multi-device session, local `session.json` is cleared automatically. Re-pair with `figbot login`.
- If the network temporarily dropped and exhausted the 7 reconnection attempts, press `R` in the **Conexão** screen (or restart `figbot`).

### `Outra instância está usando a sessão` (exit code 78)

Another FigBot process (for example, the `systemd` user service or another terminal window) holds the session lock. Close the other TUI or stop the service (`systemctl --user stop figbot`) before starting a new instance.

---

## Stickers and Media Processing

### Animated stickers fail with `FFmpeg ou FFprobe indisponível`

Install FFmpeg with `libwebp_anim` support and verify both `ffmpeg -version` and `ffprobe -version` work:

- **Arch Linux:** `sudo pacman -S --needed ffmpeg`
- **Debian / Ubuntu:** `sudo apt install ffmpeg`
- **Fedora:** `sudo dnf install ffmpeg` (via RPM Fusion if needed)

### Video or GIF fails to compress within 500 kB

WhatsApp enforces a strict 500,000-byte limit for animated stickers. Very noisy, high-motion, or long clips can exceed this budget even at 8 fps and quality 30. Trim the clip to a shorter duration (3–5 seconds) or crop before sending.

### Quoted media fails with `Mídia indisponível ou expirada no WhatsApp`

WhatsApp only keeps media downloadable for a limited window, and replies to messages from outside your self-chat or with unknown participant identity are intentionally rejected. Send a fresh copy of the image or video in your self-chat.

### `!fig rm` says background removal is unavailable

Background removal is optional and not installed by default. Run:

```bash
figbot setup background-removal
```

This requires `python3` (with the `venv` module — on Debian/Ubuntu install `python3-venv`) and `curl`. It downloads the SHA-256-verified `U²-NetP` model (4.57 MB, Apache-2.0) and installs pinned CPU wheels (`numpy`, `onnxruntime`, `Pillow`) into an isolated virtual environment under `~/.local/share/figbot/background-removal/`.

---

## Storage and Recovery

### `figbot doctor` reports corrupted or invalid storage files

FigBot fails closed instead of silently deleting data when a JSON file is unreadable or fails schema validation:

1. Close FigBot completely.
2. Back up the affected file privately outside the FigBot directory.
3. Fix or move **only** the invalid file:
   - `~/.config/figbot/config.json`: fix JSON syntax or move it aside to regenerate defaults.
   - `~/.local/state/figbot/operations.json`: moving it aside resets statistics and recent activity history.
   - `~/.local/state/figbot/recent.json`: moving it aside resets the 24-hour message deduplication cache.
   - `~/.local/share/figbot/session.json`: unlink the FigBot device in WhatsApp on your phone first, then move `session.json` aside and run `figbot login`.

### `systemd` user service exits immediately with status 78

Exit code `78` indicates a non-retryable configuration/session condition (no paired session, logged-out session, or lock conflict with a running TUI). Pair interactively first with `figbot login`, close the TUI, ensure `autoStart` is `true` (`figbot config set autoStart true`), and then start the service.
