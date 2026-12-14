# GitHub Repository Configuration Guide

Use these settings when configuring the public repository at `https://github.com/fezin999/figbot`.

## General Metadata

- **Repository name:** `figbot`
- **Description:** `A local-first WhatsApp sticker bot with a terminal UI.`
- **Website / Homepage:** `https://github.com/fezin999/figbot#readme` (or npm package URL after publishing: `https://www.npmjs.com/package/figbot`)
- **License:** `MIT` (detected automatically from `LICENSE`)

## Topics

```text
whatsapp
whatsapp-bot
stickers
sticker-maker
cli
tui
typescript
nodejs
baileys
open-source
local-first
linux
webp
```

## Social Preview

Upload the pre-rendered 1280 × 640 social preview image in **Settings -> General -> Social preview**:

- Raster image (ready for GitHub upload): `assets/social-preview.png`
- Editable vector source: `assets/social-preview.svg`

## Recommended Repository Settings

- [ ] **Issues:** Enable Issues (templates in `.github/ISSUE_TEMPLATE/` will activate automatically).
- [ ] **Dependabot alerts:** Enable in **Settings -> Code security -> Dependabot alerts** (`.github/dependabot.yml` handles weekly update PRs for npm and GitHub Actions).
- [ ] **Secret scanning & Push protection:** Enable in **Settings -> Code security -> Secret protection** (when available for public repositories).
- [ ] **Private vulnerability reporting:** Enable in **Settings -> Code security -> Private vulnerability reporting** so the advisory link in `SECURITY.md` works directly.
- [ ] **Branch protection / Ruleset for `main`:** Require pull requests and the `CI / Verify (Node 24)` status check before merging, and block force pushes / branch deletion.

## Optional Badges to Add After First Push / Release / npm Publish

These badges were intentionally omitted from `README.md` before publication so there are no broken badges on day 0. Once the repository, first release, and npm package are live, you can add any of them to the badge bar in `README.md` and `docs/README.pt-BR.md`:

```html
<a href="https://github.com/fezin999/figbot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/fezin999/figbot/ci.yml?branch=main&style=flat-square&label=CI" alt="CI" /></a>
<a href="https://github.com/fezin999/figbot/releases/latest"><img src="https://img.shields.io/github/v/release/fezin999/figbot?style=flat-square" alt="Latest Release" /></a>
<a href="https://www.npmjs.com/package/figbot"><img src="https://img.shields.io/npm/v/figbot?style=flat-square" alt="npm version" /></a>
```
