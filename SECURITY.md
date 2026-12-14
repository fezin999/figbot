# Security Policy

## Supported Versions

Security fixes are provided on a best-effort basis for the latest released `1.x` version of FigBot.

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Once the repository is published with GitHub Private Vulnerability Reporting enabled, report vulnerabilities through the repository's **Security -> Advisories -> Report a vulnerability** page:

- `https://github.com/fezin999/figbot/security/advisories/new`

If Private Vulnerability Reporting is not yet enabled, open a minimal issue asking the maintainer for a private contact channel **without** disclosing exploit details, credentials, or reproduction payloads.

Please include in a private report:

- A clear description of the vulnerability and potential impact.
- Steps to reproduce using synthetic data (never real account data).
- Affected FigBot version, OS, and Node.js version.

FigBot is maintained as an independent open source project. There is no formal response SLA, though reports are reviewed as promptly as possible.

## Protecting Your WhatsApp Session and Credentials

FigBot stores WhatsApp linked-device credentials locally outside the repository:

- Default path: `~/.local/share/figbot/session.json` (or `$XDG_DATA_HOME/figbot/session.json`)
- File permissions: `0600` inside `0700` private directories

Follow these precautions:

1. **Treat `session.json` as an account credential.** It contains unencrypted Signal/Noise authentication keys serialized with Baileys `BufferJSON`. Anyone with read access to this file can control the linked device session.
2. **Never include credentials in issues or PRs.** Never attach `session.json`, `creds.json`, backups, dumps, or raw Baileys objects to any public forum.
3. **Never share pairing QR codes.** A terminal pairing QR code authorizes a linked device on your WhatsApp account. Keep screenshots and recordings free of real QR codes.
4. **Always sanitize logs.** Before sharing output from `figbot logs`, `figbot doctor`, or terminal traces, verify that no personal paths, account identifiers, or private metadata are included.
5. **Revoke compromised sessions immediately.** If `session.json` is exposed or a device is lost:
   - Open WhatsApp on your phone -> **Linked Devices** and unlink the FigBot device.
   - Delete the local `session.json` file.
   - Re-pair only from a trusted machine.

## Scope Boundaries

FigBot is designed exclusively for personal sticker creation inside your own WhatsApp self-chat. Issues or requests seeking to bypass `SelfChatGuard`, target third-party chats or groups, automate bulk messaging, or evade platform restrictions will not be accepted.
