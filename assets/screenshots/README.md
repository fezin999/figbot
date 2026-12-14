# Screenshots and Demo Assets

This directory is reserved for **real, sanitized** captures of FigBot for the README, GitHub release notes, and launch posts.

No fabricated screenshots or private media are committed here. Capture each asset manually before attaching it to public pages.

## Privacy Checklist Before Committing Any Image or GIF

- [ ] No real pairing QR code (never screenshot a live WhatsApp QR code — if demonstrating the pairing screen, use a clearly labeled non-functional example or capture the connection menu before generating a QR).
- [ ] No real phone number, JID/LID, contact name, or personal profile picture.
- [ ] No private chat messages or personal photos (use a synthetic test image or original graphic for `!fig` demonstrations).
- [ ] No private filesystem paths containing your local username.
- [ ] No credentials, tokens, or `session.json` output.

## Recommended Captures

| Filename | What to Show | Notes |
| --- | --- | --- |
| `01-dashboard.png` | Main TUI Dashboard (`CONNECTED · ATIVO`, masked account `••••XXXX`, metrics) | Use an isolated test terminal window with a clean monochrome theme. |
| `02-connection.png` | Connection screen (`Conexão WhatsApp` menu) | Do **not** capture a live functional QR code. |
| `03-self-chat-sticker.png` | Self-chat showing a synthetic/original image sent with `!fig` and the returned sticker | Mask header/contact details; use an original/synthetic image. |
| `04-settings.png` | TUI Settings screen (`Configurações`) | Ensure `author` and `pack` show generic values (`FigBot`). |
| `05-activity-diagnostics.png` | Activity log (`Atividade`) or `figbot doctor` output | Verify no personal username or shell path appears. |
| `demo.gif` | 20–30 second flow (see [docs/launch/linkedin-posts.md](../../docs/launch/linkedin-posts.md)) | Keep lightweight (< 5 MB) for fast GitHub rendering. |

## Adding Captures to the README

Once the sanitized files are saved here, link them directly in `README.md` and `docs/README.pt-BR.md`:

```markdown
![FigBot Terminal Dashboard](assets/screenshots/01-dashboard.png)
```
