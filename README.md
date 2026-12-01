# Consuidesign

A lean, zero-dependency web and UI design skill for AI coding agents (Claude Code, Codex, Antigravity, Cursor, and any agent that reads `SKILL.md`).

Consuidesign is built for two core workflows—**creating a new website from scratch** or **recreating/redesigning a page inside an existing website folder**—focused on unmistakable aesthetic craft, real end-to-end usability, and real Chromium verification without locking models into a rigid house style.

## What's inside

```text
consuidesign/
├── SKILL.md            # 46-line first-principles design & craft workflow
└── scripts/
    └── verify.mjs      # Zero-dependency Node 22+ CDP Chromium auditor & screenshotter
```

## Requirements

- **Node.js 22+** (uses built-in `WebSocket`, zero `npm install` needed)
- **Chrome, Chromium, Brave, or Edge** (auto-detected on macOS, Linux, and Windows, or set `CHROME_PATH`)

## Install

### Option 1: `skills` CLI
```bash
npx skills add conman777/consuidesign
```

### Option 2: Clone directly into your agent's skills directory
```bash
# Claude Code
git clone https://github.com/conman777/consuidesign.git ~/.claude/skills/consuidesign

# Codex
git clone https://github.com/conman777/consuidesign.git ~/.codex/skills/consuidesign

# Antigravity
git clone https://github.com/conman777/consuidesign.git ~/.gemini/antigravity/skills/consuidesign
```

## Usage

Once installed, invoke it in your agent:
- **From scratch:** `@consuidesign create a website for ...`
- **Redesign an existing page:** Open your site folder and ask `@consuidesign recreate the home page` (or any specific page).

## Running the verifier directly

```bash
node scripts/verify.mjs path/to/index.html --out .consuidesign-verify
# or against a live dev server (Next.js / Vite / React):
node scripts/verify.mjs http://localhost:3000 --selector "main" --wait 500 --out .consuidesign-verify
```

`verify.mjs` audits **desktop (`1440×900`)**, **tablet (`834×1112`)**, and **mobile (`390×844`)** in real headless Chromium:

- Horizontal overflow & offscreen elements
- Broken images, missing `alt`, and aspect-ratio distortion
- Web font loading status
- WCAG 2.1 text contrast (with alpha-composited ancestor & painted backdrop checks; text over images/gradients flagged as eye-check `WARN`)
- Sections stuck at `opacity: 0` after a full scroll walk
- Clipped text, unlabeled controls, clickable non-semantic `div`s, and mobile tap target sizes
- `transition: all`, console/runtime errors, failed CSS/JS/font loads (`HTTP >= 400`), tool credits, and AI-slop copy
- Captures fold/mid PNGs plus clean `≤3600px` full-page slices (avoiding Chromium's >8,192px wrap bug)

Exit codes: `0` = PASS, `1` = audit FAIL, `2` = tool/navigation/input error.

## License

MIT
