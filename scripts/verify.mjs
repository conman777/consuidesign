#!/usr/bin/env node
/**
 * Consuidesign Browser Verifier — Zero-dependency Node 22+ CDP audit & screenshot tool.
 *
 * Usage:
 *   node verify.mjs <file.html | http(s)://url> [--out .consuidesign-verify] [--selector css] [--wait ms] [--json]
 *
 * Audits desktop (1440x900), tablet (834x1112), and mobile (390x844) in real headless Chromium:
 *   - Horizontal overflow & offscreen elements
 *   - Broken images, missing alt text, and stretched aspect-ratio distortion
 *   - Web font loading status
 *   - Computed WCAG 2.1 text contrast (with alpha-composited ancestor & painted backdrop layers);
 *     text over a photo, video, canvas, or CSS image/gradient is a WARN to check by eye
 *   - Elements permanently stuck at opacity: 0 after full scroll walk
 *   - Clipped text (non-scrollable overflow:hidden where content exceeds box)
 *   - Accessibility (unlabeled buttons/links/inputs, clickable non-semantic divs)
 *   - Mobile tap target sizing (<34px FAIL, 34-39px WARN; ignores offscreen skip-links & non-interactive tabindex)
 *   - Anti-patterns (transition: all with duration > 0, AI slop buzzwords)
 *   - Design lints: hero stat strips (warn) and tool credits printed on the page (fail)
 *   - Console & uncaught runtime errors (strictly isolated per viewport)
 *   - Captures fold/mid PNGs plus clean <=3600px full-page slices (avoids Chromium 8192px wrap bug)
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ico': 'image/x-icon',
};

function parseArgs(argv) {
  const args = { target: null, outDir: '.consuidesign-verify', jsonOnly: false, waitMs: 0, waitSelector: null };
  const requireVal = (flag, idx) => {
    const val = argv[idx + 1];
    if (!val || val.startsWith('-')) throw new Error(`Missing value for ${flag}`);
    return val;
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      args.outDir = requireVal('--out', i++);
    } else if (a === '--wait') {
      const raw = requireVal('--wait', i++);
      args.waitMs = Math.max(0, Math.min(15000, parseInt(raw, 10) || 0));
    } else if (a === '--selector') {
      args.waitSelector = requireVal('--selector', i++);
    } else if (a === '--json') {
      args.jsonOnly = true;
    } else if (!a.startsWith('-')) {
      args.target = a;
    }
  }
  return args;
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    path.join(programFiles, 'Google/Chrome/Application/chrome.exe'),
    path.join(programFilesX86, 'Google/Chrome/Application/chrome.exe'),
    localAppData ? path.join(localAppData, 'Google/Chrome/Application/chrome.exe') : '',
    path.join(programFiles, 'Microsoft/Edge/Application/msedge.exe'),
    path.join(programFilesX86, 'Microsoft/Edge/Application/msedge.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const pwRoots = [
    path.join(os.homedir(), 'Library/Caches/ms-playwright'),
    path.join(os.homedir(), '.cache/ms-playwright'),
    localAppData ? path.join(localAppData, 'ms-playwright') : '',
  ].filter(Boolean);
  for (const root of pwRoots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const macArmBin = path.join(root, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      const macBin = path.join(root, d, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium');
      const linuxBin = path.join(root, d, 'chrome-linux/chrome');
      const winBin = path.join(root, d, 'chrome-win/chrome.exe');
      for (const bin of [macArmBin, macBin, linuxBin, winBin]) {
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  throw new Error('Could not find Chrome, Chromium, or Edge. Set CHROME_PATH to a Chromium-based binary.');
}

function startStaticServer(htmlPath) {
  const absFile = path.resolve(htmlPath);
  if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
    throw new Error(`Target file not found: ${htmlPath}`);
  }
  const rootDir = path.dirname(absFile);
  const fileName = path.basename(absFile);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let reqPath;
      try {
        reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      } catch {
        res.writeHead(400);
        res.end('Bad request');
        return;
      }
      const rel = reqPath === '/' ? fileName : reqPath.replace(/^\/+/, '');
      const full = path.resolve(rootDir, rel);
      const relCheck = path.relative(rootDir, full);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      const stream = fs.createReadStream(full);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end('Read error');
      });
      stream.pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function launchChrome(chromeBin) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'consuidesign-chrome-'));
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout. stderr: ${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}). stderr: ${stderr}`));
    });
  });

  return { proc, wsUrl, userDataDir };
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    const rejectAllPending = (reason) => {
      for (const { reject } of this.pending.values()) reject(new Error(reason));
      this.pending.clear();
    };
    this.ws.addEventListener('close', () => rejectAllPending('CDP WebSocket closed unexpectedly'));
    this.ws.addEventListener('error', () => rejectAllPending('CDP WebSocket error'));
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = (this.listeners.get(msg.method) || []).slice();
        for (const fn of handlers) fn(msg.params, msg.sessionId);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  off(method, fn) {
    const handlers = this.listeners.get(method);
    if (!handlers) return;
    const idx = handlers.indexOf(fn);
    if (idx !== -1) handlers.splice(idx, 1);
    if (handlers.length === 0) this.listeners.delete(method);
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  close() {
    try { this.ws?.close(); } catch {}
  }
}

const SCROLL_WALK_EXPRESSION = `(async () => {
  const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const stepPx = Math.max(window.innerHeight * 0.75, 400);
  const steps = Math.min(24, Math.max(2, Math.ceil(maxY / stepPx)));
  for (let i = 1; i <= steps; i++) {
    window.scrollTo({ top: Math.round((maxY * i) / steps), behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 90));
  }
  await new Promise((r) => setTimeout(r, 180));
  window.scrollTo({ top: 0, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 200));
  const imgs = Array.from(document.querySelectorAll('img'));
  await Promise.all(imgs.map((img) => {
    const finish = () => (typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve());
    if (img.complete) return finish();
    return new Promise((res) => {
      const done = () => finish().finally(res);
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', () => res(), { once: true });
      setTimeout(() => res(), 2500);
    });
  }));
})()`;

const AUDIT_EXPRESSION = `(() => {
  const isVisible = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0.5 && rect.height > 0.5;
  };

  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const cls = typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.')
      : '';
    const txt = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 42);
    return tag + id + cls + (txt ? ' "' + txt + '"' : '');
  };

  let colorCtx = null;
  const parseColor = (str) => {
    if (!str || str === 'transparent') return [0, 0, 0, 0];
    const m = str.match(/rgba?\\(([^)]+)\\)/);
    if (m) {
      const parts = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number);
      return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length >= 4 ? parts[3] : 1];
    }
    // CSS Color 4 fallback (oklch, oklab, color(srgb ...), lab, lch, etc.) via 1x1 canvas
    try {
      if (!colorCtx) {
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        colorCtx = c.getContext('2d', { willReadFrequently: true });
      }
      if (!colorCtx) return null;
      colorCtx.clearRect(0, 0, 1, 1);
      colorCtx.fillStyle = str;
      colorCtx.fillRect(0, 0, 1, 1);
      const d = colorCtx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    } catch {
      return null;
    }
  };

  const blend = (fg, bg) => {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  };

  const hasPseudoBackdrop = (el) => {
    const er = el.getBoundingClientRect();
    if (er.width < 20 || er.height < 12) return null;
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps || ps.content === 'none') continue;
      if (ps.position !== 'absolute' && ps.position !== 'fixed') continue;
      const pw = parseFloat(ps.width) || 0;
      const ph = parseFloat(ps.height) || 0;
      if (pw < er.width * 0.7 || ph < er.height * 0.7) continue;
      if (ps.backgroundImage && (ps.backgroundImage.includes('url(') || ps.backgroundImage.includes('gradient('))) {
        return { isImage: true, color: null };
      }
      const c = parseColor(ps.backgroundColor);
      if (c && c[3] > 0.15) return { isImage: false, color: c };
    }
    return null;
  };

  const getEffectiveBg = (el) => {
    const layers = [];
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;

    // If element is strictly inside the viewport, check painted stack behind it (catches sibling overlays/scrims)
    const stack = (cx >= 1 && cx < window.innerWidth - 1 && cy >= 1 && cy < window.innerHeight - 1)
      ? document.elementsFromPoint(cx, cy)
      : [];
    if (stack.length > 0) {
      const startIdx = stack.indexOf(el);
      const behind = startIdx >= 0 ? stack.slice(startIdx) : stack;
      for (const node of behind) {
        const cs = getComputedStyle(node);
        const c = parseColor(cs.backgroundColor);
        if (c && c[3] > 0) layers.push(c);
        const pb = hasPseudoBackdrop(node);
        if (pb && pb.color) layers.push(pb.color);
        if (c && c[3] >= 0.999) break;
      }
    } else {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const c = parseColor(getComputedStyle(cur).backgroundColor);
        if (c && c[3] > 0) layers.push(c);
        const pb = hasPseudoBackdrop(cur);
        if (pb && pb.color) layers.push(pb.color);
        if (c && c[3] >= 0.999) break;
        cur = cur.parentElement;
      }
    }

    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      bg = blend(layers[i], bg);
    }
    return bg;
  };

  const relLum = ([r, g, b]) => {
    const conv = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b);
  };

  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const docScrollW = document.documentElement.scrollWidth;
  const docScrollH = document.documentElement.scrollHeight;

  // 1. Overflow
  const overflowEls = [];
  if (docScrollW > vw + 1) {
    for (const el of document.querySelectorAll('body *')) {
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 2) {
        overflowEls.push({ el: describe(el), right: Math.round(r.right), vw });
        if (overflowEls.length >= 8) break;
      }
    }
  }

  // 2. Images (broken, missing alt, distorted aspect ratio)
  const brokenImages = [];
  const missingAlt = [];
  const distortedImages = [];
  for (const img of document.querySelectorAll('img')) {
    if (!isVisible(img)) continue;
    if (!img.complete || img.naturalWidth === 0) {
      brokenImages.push(img.src || describe(img));
    } else if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const style = getComputedStyle(img);
      const rect = img.getBoundingClientRect();
      if (style.objectFit !== 'cover' && style.objectFit !== 'contain' && rect.width > 40 && rect.height > 40) {
        const natRatio = img.naturalWidth / img.naturalHeight;
        const renRatio = rect.width / rect.height;
        const drift = Math.max(natRatio / renRatio, renRatio / natRatio);
        if (drift > 1.22) {
          distortedImages.push({
            el: describe(img),
            natural: img.naturalWidth + 'x' + img.naturalHeight,
            rendered: Math.round(rect.width) + 'x' + Math.round(rect.height),
            drift: Number(drift.toFixed(2)),
          });
        }
      }
    }
    if (!img.hasAttribute('alt')) missingAlt.push(describe(img));
  }

  // 3. Fonts
  const loadedFonts = new Set();
  const failedFonts = [];
  for (const f of document.fonts) {
    if (f.status === 'loaded') loadedFonts.add(f.family.replace(/['"]/g, ''));
    else if (f.status === 'error') failedFonts.push(f.family);
  }

  // 4. Stuck-invisible sections after scroll walk
  const stuckHidden = [];
  for (const el of document.querySelectorAll('section, article, main > div')) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.height >= 120 && rect.width >= 200 && parseFloat(style.opacity) < 0.05) {
      stuckHidden.push(describe(el));
    }
  }

  // 5. Contrast & Clipped text
  const lowContrast = [];
  const overImageContrast = [];
  const clippedText = [];

  const mediaBoxes = [];
  for (const m of document.querySelectorAll('img, video, canvas, picture')) {
    if (!isVisible(m)) continue;
    const r = m.getBoundingClientRect();
    if (r.width >= 160 && r.height >= 120) {
      mediaBoxes.push({ el: m, left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY });
    }
  }
  const hasBgImageOrGrad = (cs) => Boolean(cs.backgroundImage && (cs.backgroundImage.includes('url(') || cs.backgroundImage.includes('gradient(')));
  const isOverImage = (el) => {
    let stop = null;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (hasBgImageOrGrad(cs)) return true;
      const pb = hasPseudoBackdrop(cur);
      if (pb && pb.isImage) return true;
      const c = parseColor(cs.backgroundColor);
      if (c && c[3] >= 0.999) { stop = cur; break; }
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect();
    const cxVp = r.left + r.width / 2;
    const cyVp = r.top + r.height / 2;
    if (cxVp >= 1 && cxVp < vw - 1 && cyVp >= 1 && cyVp < vh - 1) {
      const stack = document.elementsFromPoint(cxVp, cyVp);
      const startIdx = stack.indexOf(el);
      const behind = startIdx >= 0 ? stack.slice(startIdx + 1) : [];
      for (const node of behind) {
        const cs = getComputedStyle(node);
        if (hasBgImageOrGrad(cs)) return true;
        const pb = hasPseudoBackdrop(node);
        if (pb && pb.isImage) return true;
        const c = parseColor(cs.backgroundColor);
        if (c && c[3] >= 0.999) break;
      }
    }
    const cx = cxVp + scrollX;
    const cy = cyVp + scrollY;
    for (const b of mediaBoxes) {
      if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) continue;
      if (el.contains(b.el)) continue;
      if (!stop || stop.contains(b.el)) return true;
    }
    return false;
  };
  const checkedContrast = new Set();

  for (const el of document.querySelectorAll('body *')) {
    if (!isVisible(el)) continue;
    const hasDirectText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!hasDirectText) continue;

    const style = getComputedStyle(el);
    const fg = parseColor(style.color);
    const bg = getEffectiveBg(el);
    if (fg && bg) {
      const effectiveFg = fg[3] < 1 ? blend(fg, bg) : fg;
      const ratio = contrastRatio(effectiveFg, bg);
      const size = parseFloat(style.fontSize) || 16;
      const weight = parseInt(style.fontWeight, 10) || 400;
      const isLarge = size >= 24 || (size >= 18.66 && weight >= 700);
      const minRatio = isLarge ? 3.0 : 4.5;
      if (ratio < minRatio - 0.05) {
        const key = describe(el) + ':' + ratio.toFixed(1);
        const bucket = isOverImage(el) ? overImageContrast : lowContrast;
        if (!checkedContrast.has(key) && bucket.length < 12) {
          checkedContrast.add(key);
          bucket.push({
            el: describe(el),
            ratio: Number(ratio.toFixed(2)),
            required: minRatio,
            fontSize: Math.round(size),
            fg: style.color,
          });
        }
      }
    }

    if (style.overflowY === 'hidden' && style.webkitLineClamp === 'none' && el.scrollHeight > el.clientHeight + 4) {
      if (clippedText.length < 8) {
        clippedText.push({ el: describe(el), scrollH: el.scrollHeight, clientH: el.clientHeight });
      }
    }
    if (style.overflowX === 'hidden' && style.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 4) {
      if (clippedText.length < 8) {
        clippedText.push({ el: describe(el), scrollW: el.scrollWidth, clientW: el.clientWidth });
      }
    }
  }

  // 6. Accessibility, Tap Targets & Anti-patterns
  const a11yIssues = [];
  const smallTapTargets = [];
  const transitionAll = [];
  const interactiveSelector = 'a, button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]';

  for (const el of document.querySelectorAll(interactiveSelector)) {
    if (!isVisible(el)) continue;
    const tag = el.tagName.toLowerCase();
    const style = getComputedStyle(el);

    if (tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button') {
      const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
      if (!label) a11yIssues.push({ issue: 'unlabeled-control', el: describe(el) });
    }
    if ((tag === 'input' || tag === 'select' || tag === 'textarea') && el.type !== 'hidden') {
      const hasLabel = Boolean(
        el.getAttribute('aria-label') ||
        el.getAttribute('aria-labelledby') ||
        el.closest('label') ||
        (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]'))
      );
      if (!hasLabel) a11yIssues.push({ issue: 'input-missing-label', el: describe(el) });
    }

    const hasNonZeroDuration = style.transitionDuration
      .split(',')
      .some((d) => parseFloat(d) > 0);
    if (hasNonZeroDuration && style.transitionProperty.split(',').some((p) => p.trim() === 'all')) {
      if (transitionAll.length < 8) transitionAll.push(describe(el));
    }

    if (vw <= 480) {
      const rect = el.getBoundingClientRect();
      const isOffscreenOrSrOnly =
        rect.bottom <= 0 ||
        rect.right <= 0 ||
        rect.width <= 2 ||
        rect.height <= 2 ||
        (style.clipPath && style.clipPath.includes('inset(50%'));
      const isInlineLink = tag === 'a' && style.display === 'inline';
      if (!isOffscreenOrSrOnly && !isInlineLink && (rect.height < 40 || rect.width < 40)) {
        smallTapTargets.push({
          el: describe(el),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          severity: rect.height < 34 || rect.width < 34 ? 'fail' : 'warn',
        });
      }
    }
  }

  for (const el of document.querySelectorAll('div[onclick], span[onclick]')) {
    if (isVisible(el)) a11yIssues.push({ issue: 'clickable-non-semantic', el: describe(el) });
  }

  // 7. Slop copy linter (synced 1:1 with SKILL.md)
  const slopRegex = /\\b(seamless(?:ly)?|revolutionary|unleash(?:ing|ed)?|elevat(?:e|ing)\\s+your|next-generation|cutting-edge|game-changing|supercharg(?:e|ing|ed)|reimagin(?:e|ing|ed))\\b/gi;
  const bodyText = (document.body.innerText || '').slice(0, 40000);
  const slopWords = Array.from(new Set((bodyText.match(slopRegex) || []).map((w) => w.toLowerCase())));

  // 8. Design lints: hero stat strips (warn) and tool credits printed on the page (fail)
  const textOf = (el) => (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
  const statStrips = [];
  if (vw >= 1024) {
    for (const box of document.querySelectorAll('body div, body ul, body dl, body section > *')) {
      if (statStrips.length >= 3) break;
      if (!isVisible(box) || box.closest('nav, table, form')) continue;
      const cells = Array.from(box.children).filter(isVisible);
      if (cells.length < 3 || cells.length > 6 || cells.length !== box.children.length) continue;
      const br = box.getBoundingClientRect();
      if (br.top + window.scrollY > vh * 1.25) continue;
      const tops = cells.map((c) => c.getBoundingClientRect().top);
      if (Math.max(...tops) - Math.min(...tops) > 8) continue;
      const shaped = cells.every((c) => {
        if (c.querySelector('button, a, input, img, svg, canvas')) return false;
        const t = textOf(c);
        return t.length >= 3 && t.length <= 70 && (c.children.length >= 2 || c.querySelector('br'));
      });
      const withDigits = cells.filter((c) => /\\d/.test(textOf(c))).length;
      if (shaped && withDigits >= Math.ceil(cells.length / 2)) statStrips.push(cells.map((c) => textOf(c).slice(0, 28)).join(' | '));
    }
  }

  const creditMatch = bodyText.match(/(designed|built|made|verified|art-directed|generated|crafted)[^.\\n]{0,36}\\b(with|by|using)\\s+(consuidesign|atelier|claude\\s+(?:code|opus|sonnet|haiku|ai)|chatgpt|gpt-?\\d|openai|anthropic|gemini|an?\\s+ai|ai)\\b[^.\\n]{0,12}/i);
  const toolCredit = creditMatch ? creditMatch[0].trim() : null;

  // 10. WebGL availability telemetry
  let webglAvailable = false;
  try {
    const c = document.createElement('canvas');
    webglAvailable = Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {}

  return {
    viewport: { width: vw, height: vh },
    documentSize: { scrollWidth: docScrollW, scrollHeight: docScrollH },
    webglAvailable,
    overflow: { hasOverflow: docScrollW > vw + 1, elements: overflowEls },
    images: { broken: brokenImages, missingAlt, distorted: distortedImages },
    fonts: { loaded: Array.from(loadedFonts), failed: failedFonts },
    stuckHidden,
    contrast: { failures: lowContrast, overImage: overImageContrast },
    clippedText,
    a11y: a11yIssues,
    tapTargets: smallTapTargets,
    antiPatterns: { transitionAll, slopWords },
    designLints: { statStrips, toolCredit },
  };
})()`;

async function auditViewport(client, sessionId, url, name, width, height, opts, outDir) {
  const { isMobile = false, captureMid = false, captureSlices = false, waitMs = 0, waitSelector = null } = opts;
  const consoleErrors = [];
  const pageErrors = [];
  const failedResources = [];
  const criticalTypes = new Set(['Document', 'Stylesheet', 'Script', 'Font']);

  const onConsole = (params, sid) => {
    if (sid !== sessionId) return;
    if (params.type === 'error') {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleErrors.push(text);
    }
  };
  const onException = (params, sid) => {
    if (sid !== sessionId) return;
    pageErrors.push(params.exceptionDetails?.text || 'Uncaught exception');
  };
  const onResponse = (params, sid) => {
    if (sid !== sessionId) return;
    const status = params.response?.status || 0;
    const type = params.type || '';
    const resUrl = params.response?.url || '';
    if (status >= 400 && criticalTypes.has(type) && !resUrl.endsWith('/favicon.ico')) {
      failedResources.push(`${type} HTTP ${status}: ${resUrl}`);
    }
  };
  const onLoadFailed = (params, sid) => {
    if (sid !== sessionId || params.canceled) return;
    const type = params.type || '';
    if (criticalTypes.has(type)) {
      failedResources.push(`${type} failed: ${params.errorText || 'load error'}`);
    }
  };

  let onLoad = null;
  client.on('Runtime.consoleAPICalled', onConsole);
  client.on('Runtime.exceptionThrown', onException);
  client.on('Network.responseReceived', onResponse);
  client.on('Network.loadingFailed', onLoadFailed);

  try {
    await client.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: isMobile,
    }, sessionId);
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: isMobile }, sessionId);

    const loaded = new Promise((resolve) => {
      onLoad = (_p, sid) => {
        if (sid === sessionId) resolve();
      };
      client.on('Page.loadEventFired', onLoad);
    });

    const navRes = await client.send('Page.navigate', { url }, sessionId);
    if (navRes?.errorText) {
      throw new Error(`Navigation failed (${navRes.errorText}): ${url}`);
    }
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 8000))]);

    const hrefCheck = await client.send('Runtime.evaluate', {
      expression: 'location.href',
      returnByValue: true,
    }, sessionId);
    if (typeof hrefCheck?.result?.value === 'string' && hrefCheck.result.value.startsWith('chrome-error://')) {
      throw new Error(`Page failed to load (Chromium error page): ${url}`);
    }

    await client.send('Runtime.evaluate', {
      expression: `(async () => {
        const sel = ${JSON.stringify(waitSelector)};
        if (sel) {
          const deadline = Date.now() + 8000;
          while (!document.querySelector(sel) && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 100));
          }
        }
        await document.fonts.ready;
        await new Promise(r => setTimeout(r, ${450 + waitMs}));
      })()`,
      awaitPromise: true,
    }, sessionId);

    // Capture above-the-fold screenshot at y=0
    const foldShot = await client.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const foldPath = path.join(outDir, `${name}-fold.png`);
    fs.writeFileSync(foldPath, Buffer.from(foldShot.data, 'base64'));

    // Scroll through page to trigger lazy media and scroll-linked reveals, then reset
    await client.send('Runtime.evaluate', {
      expression: SCROLL_WALK_EXPRESSION,
      awaitPromise: true,
    }, sessionId);

    // Capture a mid-page desktop view to inspect scroll choreography & sticky elements
    let midPath = null;
    if (captureMid) {
      await client.send('Runtime.evaluate', {
        expression: `(async () => {
          const midY = Math.round(Math.max(0, (document.documentElement.scrollHeight - window.innerHeight) * 0.45));
          window.scrollTo({ top: midY, behavior: 'instant' });
          await new Promise(r => setTimeout(r, 220));
        })()`,
        awaitPromise: true,
      }, sessionId);
      const midShot = await client.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      midPath = path.join(outDir, `${name}-mid.png`);
      fs.writeFileSync(midPath, Buffer.from(midShot.data, 'base64'));
      await client.send('Runtime.evaluate', {
        expression: `(async () => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          await new Promise(r => setTimeout(r, 220));
        })()`,
        awaitPromise: true,
      }, sessionId);
    }

    // Run DOM/CSS audit after scroll walk
    const evalRes = await client.send('Runtime.evaluate', {
      expression: AUDIT_EXPRESSION,
      returnByValue: true,
    }, sessionId);
    if (evalRes.exceptionDetails) {
      throw new Error(`Audit script failed: ${evalRes.exceptionDetails.text || 'unknown error'}`);
    }
    const audit = evalRes.result.value;

    // Capture full-page in clean <=3600px slices (avoids Chromium 8192px texture wrap bug)
    const slices = [];
    if (captureSlices) {
      const totalH = Math.min(Math.max(audit.documentSize.scrollHeight, height), 21600);
      const maxSliceH = 3600;
      const count = Math.ceil(totalH / maxSliceH);
      for (let i = 0; i < count; i++) {
        const y = i * maxSliceH;
        const h = Math.min(maxSliceH, totalH - y);
        const shot = await client.send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y, width, height: h, scale: 1 },
        }, sessionId);
        const slicePath = path.join(outDir, `${name}-${String(i + 1).padStart(2, '0')}.png`);
        fs.writeFileSync(slicePath, Buffer.from(shot.data, 'base64'));
        slices.push(path.resolve(slicePath));
      }
    }

    const screenshots = { fold: path.resolve(foldPath) };
    if (midPath) screenshots.mid = path.resolve(midPath);
    if (slices.length) screenshots.slices = slices;

    return {
      ...audit,
      consoleErrors,
      pageErrors,
      failedResources,
      screenshots,
    };
  } finally {
    client.off('Runtime.consoleAPICalled', onConsole);
    client.off('Runtime.exceptionThrown', onException);
    client.off('Network.responseReceived', onResponse);
    client.off('Network.loadingFailed', onLoadFailed);
    if (onLoad) client.off('Page.loadEventFired', onLoad);
  }
}

function summarize(results) {
  const fails = [];
  const warns = [];

  for (const [vp, r] of Object.entries(results)) {
    if (r.overflow.hasOverflow) fails.push(`[${vp}] Horizontal overflow: scrollWidth=${r.documentSize.scrollWidth} > viewport=${r.viewport.width}`);
    if (r.images.broken.length) fails.push(`[${vp}] ${r.images.broken.length} broken image(s)`);
    if (r.images.missingAlt.length) fails.push(`[${vp}] ${r.images.missingAlt.length} image(s) missing alt`);
    if (r.images.distorted.length) fails.push(`[${vp}] ${r.images.distorted.length} stretched/distorted image(s)`);
    if (r.fonts.failed.length) warns.push(`[${vp}] Failed font loads: ${r.fonts.failed.join(', ')}`);
    if (r.stuckHidden.length) fails.push(`[${vp}] ${r.stuckHidden.length} section(s) stuck at opacity: 0 after scroll`);
    if (r.contrast.failures.length) fails.push(`[${vp}] ${r.contrast.failures.length} low-contrast text element(s)`);
    if (r.contrast.overImage && r.contrast.overImage.length) warns.push(`[${vp}] ${r.contrast.overImage.length} text element(s) over an image/gradient: contrast cannot be measured, check them in the screenshot`);
    if (r.clippedText.length) warns.push(`[${vp}] ${r.clippedText.length} clipped text box(es)`);
    if (r.a11y.length) fails.push(`[${vp}] ${r.a11y.length} accessibility issue(s)`);
    if (r.antiPatterns.transitionAll.length) fails.push(`[${vp}] ${r.antiPatterns.transitionAll.length} control(s) using transition: all`);
    if (vp === 'desktop' && r.antiPatterns.slopWords.length) {
      warns.push(`[copy] AI-slop buzzword(s) found: ${r.antiPatterns.slopWords.join(', ')}`);
    }
    if (vp === 'desktop' && r.designLints) {
      const d = r.designLints;
      const eg = (list) => list.slice(0, 3).join('; ');
      if (d.toolCredit) fails.push(`[design] Tool credit printed on the page: "${d.toolCredit}"`);
      if (d.statStrips.length) warns.push(`[design] Hero stat strip (row of number + label cells in the first screen): ${eg(d.statStrips)}`);
    }
    if (r.consoleErrors.length || r.pageErrors.length) {
      fails.push(`[${vp}] ${r.consoleErrors.length + r.pageErrors.length} runtime/console error(s)`);
    }
    if (r.failedResources && r.failedResources.length) {
      fails.push(`[${vp}] ${r.failedResources.length} failed critical resource(s): ${r.failedResources.slice(0, 2).join('; ')}`);
    }
    const failTaps = r.tapTargets.filter((t) => t.severity === 'fail');
    const warnTaps = r.tapTargets.filter((t) => t.severity === 'warn');
    if (failTaps.length) fails.push(`[${vp}] ${failTaps.length} tap target(s) under 34px`);
    if (warnTaps.length) warns.push(`[${vp}] ${warnTaps.length} tap target(s) between 34-39px (aim for 44px)`);
  }
  return { fails, warns };
}

async function main() {
  if (typeof WebSocket === 'undefined') {
    console.error('Consuidesign verify.mjs requires Node 22+ (built-in WebSocket). Current version:', process.version);
    process.exit(2);
  }
  let chromeProc = null;
  let tempUserDataDir = null;
  const watchdog = setTimeout(() => {
    try { if (chromeProc) chromeProc.kill('SIGKILL'); } catch {}
    try { if (tempUserDataDir) fs.rmSync(tempUserDataDir, { recursive: true, force: true }); } catch {}
    console.error('CONSUIDESIGN VERIFY: TIMEOUT after 180s. The page never finished loading; no usable result. Try another URL.');
    process.exit(2);
  }, 180000);
  watchdog.unref();

  const args = parseArgs(process.argv);
  if (!args.target) {
    console.error('Usage: node verify.mjs <file.html | http(s)://url> [--out .consuidesign-verify] [--selector css] [--wait ms] [--json]');
    process.exit(2);
  }

  let staticSrv = null;
  let targetUrl = args.target;
  if (!/^https?:\/\//i.test(args.target)) {
    staticSrv = await startStaticServer(args.target);
    targetUrl = staticSrv.url;
  }
  fs.mkdirSync(args.outDir, { recursive: true });

  const chromeBin = findChrome();
  const { proc, wsUrl, userDataDir } = await launchChrome(chromeBin);
  chromeProc = proc;
  tempUserDataDir = userDataDir;
  const client = new CDPClient(wsUrl);

  try {
    await client.connect();
    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    await client.send('Page.enable', {}, sessionId);
    await client.send('Runtime.enable', {}, sessionId);
    await client.send('Network.enable', {}, sessionId);

    const sharedWait = { waitMs: args.waitMs, waitSelector: args.waitSelector };
    const desktop = await auditViewport(client, sessionId, targetUrl, 'desktop', 1440, 900, { isMobile: false, captureMid: true, captureSlices: true, ...sharedWait }, args.outDir);
    const tablet = await auditViewport(client, sessionId, targetUrl, 'tablet', 834, 1112, { isMobile: true, captureMid: false, captureSlices: false, ...sharedWait }, args.outDir);
    const mobile = await auditViewport(client, sessionId, targetUrl, 'mobile', 390, 844, { isMobile: true, captureMid: false, captureSlices: true, ...sharedWait }, args.outDir);

    const results = { desktop, tablet, mobile };
    const { fails, warns } = summarize(results);
    const report = {
      target: args.target,
      verifiedAt: new Date().toISOString(),
      status: fails.length === 0 ? 'PASS' : 'FAIL',
      fails,
      warns,
      results,
    };

    const reportPath = path.join(args.outDir, 'report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    if (args.jsonOnly) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`CONSUIDESIGN VERIFY: ${report.status} (${fails.length} fails, ${warns.length} warnings)`);
      console.log(`Target: ${args.target}`);
      console.log(`Fonts loaded: ${desktop.fonts.loaded.join(', ') || '(system)'} | WebGL: ${desktop.webglAvailable ? 'yes' : 'no'}`);
      for (const f of fails) console.log(`  FAIL: ${f}`);
      for (const w of warns) console.log(`  WARN: ${w}`);
      console.log(`Screenshots:`);
      console.log(`  desktop-fold: ${desktop.screenshots.fold}`);
      console.log(`  desktop-mid:  ${desktop.screenshots.mid}`);
      for (const s of desktop.screenshots.slices || []) console.log(`  desktop-slice: ${s}`);
      console.log(`  tablet-fold:  ${tablet.screenshots.fold}`);
      console.log(`  mobile-fold:  ${mobile.screenshots.fold}`);
      for (const s of mobile.screenshots.slices || []) console.log(`  mobile-slice:  ${s}`);
      console.log(`Report: ${path.resolve(reportPath)}`);
    }

    process.exitCode = fails.length === 0 ? 0 : 1;
  } finally {
    client.close();
    proc.kill('SIGKILL');
    if (staticSrv) {
      staticSrv.server.closeAllConnections?.();
      staticSrv.server.close();
    }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('verify.mjs error:', err.message);
  process.exit(2);
});
