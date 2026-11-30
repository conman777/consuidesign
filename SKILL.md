---
name: consuidesign
description: "Use when creating a new website from scratch or recreating/redesigning a page inside an existing website folder. A first-principles web and product design skill focused on unmistakable aesthetic craft, seamless visual direction, real usability, and real Chromium verification."
---

# Consuidesign — First-Principles Web & Product Design Skill

Create websites and redesign existing pages so they feel **authored by a sharp, contemporary design studio**—genuinely striking on first sight, alive to use, and completely free of safe AI-average templates.

Folder layout:
- `SKILL.md` — aesthetic craft principles, dual workflow, and verification bar
- `scripts/verify.mjs` — zero-dependency Node 22+ Chromium audit and screenshot tool

---

## 1. Understand the Job, the Folder & Your Direction Before Coding
- **Match the workflow to what the user asked for:**
  - *Creating from scratch:* match layout density, visual register, and era to the subject and visitor job (stores = high product density & picture-led browsing; media = sharp contemporary scannability matching the topic's era; SaaS/apps = real usable product UI in the hero; brands/hospitality = unmistakable 50ms atmosphere & vivid photography).
  - *Recreating a page in an existing website folder:* inspect the repo first—understand the actual framework/styling stack (Next.js, React, Tailwind, Vite, Astro, static HTML), existing routes, real copy, brand assets, and shared header/footer contracts. Capture the current page visually first with `verify.mjs`, preserve real content, links, and project conventions, and dramatically elevate its aesthetics without breaking the rest of the site.
- **Direction before code (mandatory):** Before writing HTML or CSS, sketch **2–3 genuinely different aesthetic directions**, explicitly **reject the #1 AI default cliché for this category** (cream paper + italic serif + red accent for tech/media, purple-glow or neon-lime-on-black SaaS, bland white-card soup for stores, or repetitive brutalist slabs), and commit to a **5-line brief**:
  1. *The 5-second hook* — what ONE visual or interactive thing will someone remember after closing the tab?
  2. *Visual era & references*
  3. *Typography & 1-accent colour system*
  4. *How the whole page works end-to-end*
  5. *The exact safe cliché you are rejecting*
- **Honesty:** Never fabricate customer reviews, awards, articles, or pass stock people off as real staff. State image/font sources honestly when none are supplied, and label unofficial brand redesigns discreetly in the footer without implying affiliation.

## 2. Aesthetic Craft & Visual Architecture
- **Unmistakable First Screen:** Never open with a flat stacked box (`heading → paragraph → boxed image`) or a timid wireframe. Give the fold real presence and tension—put real product, vivid photography, or live UI above the fold on desktop, tablet, and mobile.
- **Architectural Scale & Whitespace Tension:** Pair bold display scale (hero + 1–2 focal anchors) with quiet, crisp reading copy (`15–17px`, `45–70ch`, tight display tracking, tabular numerals for prices/specs/dates). Contrast high-density browsing areas with generous breathing room around focal visuals; size fluid display type safely to its container (`cqi` / bounded `clamp()`) so `nowrap` headlines never collide with adjacent columns at laptop widths.
- **High-Conviction Colour & Surface Harmony:** Draw colour from the brand's own world—commit to a cohesive ground, sharp ink, and **one signature accent** (never rainbow badge soup, washed-out beige, or repeated neon-lime/purple-glow defaults). Verify WCAG AA (`≥ 4.5:1` body, `≥ 3:1` large text & controls), use crisp low-opacity hairlines or intentional surface elevation, and keep border radii consistent.
- **Seamless Visuals & Zero Cheap Stand-Ins:** Match image backdrops to surrounding section grounds (and if an image tool is available, art-direct a cohesive set with unified lighting, explicit aspect ratios, and matching studio background hexes so visuals melt seamlessly into the canvas). Never mix crude cartoon SVG clip-art with real photography—without photos or an image tool, lead with live interactive UI, real diagrams, or strong typography.

## 3. Make the Whole Page Feel Real & Alive
- **End-to-End Working Flows (Not One Widget + Dead Links):** Make core flows people actually try work cleanly—live search/filtering, category/tab switching, working cart/bookmarks/drawers/modals, or a domain-native interactive tool where it naturally belongs (never crowding out core browsing on stores).
- **Tactile Micro-Craft:** Crisp hover, focus, and active physics with natural easing (`cubic-bezier`), smooth `opacity`/transform transitions (no abrupt `img.src` snaps, never `transition: all`), sharp custom SVG icons (no emoji UI), keyboard navigation/shortcuts, `:focus-visible` rings, `≥ 44×44px` mobile tap targets, and `prefers-reduced-motion` support.
- **Technical Hygiene:** No tool credits ("Built with…"), no hollow AI buzzwords (`seamless`, `revolutionary`, `unleash`, `elevate your`, `next-generation`, `cutting-edge`, `game-changing`, `supercharge`, `reimagine`), `img { display: block; max-width: 100%; height: auto; }` with `width`/`height`, `min-width: 0` on flex text children, styled `::selection` & `caret-color`.

## 4. Verify Visually & Run the Mandatory Final 10% Aesthetic Pass
Run the Chromium verifier (audits desktop `1440×900`, tablet `834×1112`, mobile `390×844`; add `--wait <ms>` or `--selector <css>` for client-rendered dev servers):
```bash
node <skill-dir>/scripts/verify.mjs <path-or-url> --out .consuidesign-verify
```
1. Fix every `FAIL` and review every `WARN` (never edit `verify.mjs` during a build).
2. Open every rendered PNG (`desktop-fold.png`, `desktop-mid.png`, `tablet-fold.png`, `mobile-fold.png`, and all `desktop-01.png`… / `mobile-01.png`… slices) and judge them like a skeptical creative director—never confuse `PASS (0 fails)` with great design.
3. **Final 10% Aesthetic Pass (mandatory):** Even after `PASS (0 fails, 0 warnings)`, ask brutally: *"Would a sharp creative director actually admire this, or does anything look pasted-on, cramped, generic, or dead?"* Read hero copy out loud for reading order, inspect `tablet-fold.png` and `mobile-fold.png` for wrapping or buried content, name the **top 3 aesthetic or tactile flaws**, fix all three in one focused pass, re-verify, and inspect the updated PNGs before delivering.
