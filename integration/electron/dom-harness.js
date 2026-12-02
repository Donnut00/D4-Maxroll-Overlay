'use strict';
// Offline DOM harness for the scripts injected by src/adblock.js.
// Run: npm run test:dom  (electron integration/electron/dom-harness.js). Not part of `npm test`.
// Fixtures are served on the REAL origin https://maxroll.gg through session.protocol.handle, so
// `location.origin === 'https://maxroll.gg'` passes honestly; every other request is refused (no network).
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { PREMIUM_SELECTOR, findAdLabels, dismissMaxrollModal } = require('../../src/adblock');

const FIXTURES = path.join(__dirname, '..', '..', 'test', 'fixtures');
const ISOLATED_WORLD = 1001; // same as src/main.js
const PREFIX = '/d4/__fixture__/';

// Same injection as main.js applyMaxrollCosmetics().
const INJECT = `(${dismissMaxrollModal})(${findAdLabels}, ${JSON.stringify(PREMIUM_SELECTOR)})`;

// Runs in the isolated world: neutral facts about the page.
const PROBE = `(() => {
  const vis = el => el ? el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) : null;
  const byId = id => document.getElementById(id);
  const ids = ['adblock-modal', 'backdrop', 'ad-widget', 'ad-slot', 'ad-label', 'ad-note', 'author-card', 'content-link',
    'premium-strip', 'premium-strip-class', 'normal-section', 'cookie-dialog'];
  const v = {};
  for (const id of ids) v[id] = byId(id) ? vis(byId(id)) : null; // null = not in DOM
  const overflow = el => getComputedStyle(el).overflowY;
  return {
    observer: !!window.__d4ModalObserver,
    dismissed: window.__d4ModalObserver ? window.__d4ModalObserver.dismissed : -1,
    visible: v,
    htmlOverflow: overflow(document.documentElement), bodyOverflow: overflow(document.body),
    attentionH3Visible: [...document.querySelectorAll('h3')].some(h => /^attention ad[\\s-]*block user$/i.test(h.textContent.trim()) && vis(h)),
    hiddenInline: [...document.querySelectorAll('body *')].filter(e => e.style.display === 'none').map(e => e.id || e.tagName),
  };
})()`;

const locked = s => ['hidden', 'clip'].includes(s);
const CASES = [
  {
    name: 'modal-basic', file: 'maxroll-modal-basic.html', settleMs: 6000,
    done: f => f.visible['adblock-modal'] === null && f.dismissed === 1,
    expect: (f, pre) => [
      [locked(pre.bodyOverflow), 'precondition: page starts scroll-locked'],
      [pre.attentionH3Visible, 'precondition: modal visible before injection'],
      [f.visible['adblock-modal'] === null, 'modal removed by the click'],
      [f.dismissed === 1, `dismissed counter == 1 (got ${f.dismissed})`],
      [!locked(f.bodyOverflow) && !locked(f.htmlOverflow), 'scroll unlocked'],
      [f.visible['content-link'] === true, 'content link visible'],
    ],
  },
  {
    name: 'modal-nested', file: 'maxroll-modal-nested.html', settleMs: 6000,
    done: f => f.visible['backdrop'] === null && f.dismissed === 1,
    expect: (f, pre) => [
      [pre.attentionH3Visible, 'precondition: modal visible before injection'],
      [f.visible['backdrop'] === null, 'outer backdrop removed (not just the dialog panel)'],
      [!f.attentionH3Visible, 'no visible Attention Ad-Block User heading'],
      [f.dismissed === 1, `dismissed counter == 1 (got ${f.dismissed})`],
      [!locked(f.bodyOverflow) && !locked(f.htmlOverflow), 'scroll unlocked'],
    ],
  },
  {
    name: 'modal-stubborn-fallback', file: 'maxroll-modal-stubborn.html', settleMs: 8000, minElapsedMs: 2900,
    done: f => f.visible['adblock-modal'] === false,
    expect: (f, pre, elapsed) => [
      [locked(pre.bodyOverflow) && locked(pre.htmlOverflow), 'precondition: html and body scroll-locked'],
      [f.visible['adblock-modal'] === false, 'container hidden by the fallback (still in DOM, display none)'],
      [elapsed >= 2900, `fallback fired only after ~3 s (elapsed ${elapsed} ms)`],
      [!f.attentionH3Visible, 'heading no longer visible'],
      [!locked(f.bodyOverflow) && !locked(f.htmlOverflow), 'html and body scroll unlocked by the fallback'],
      [f.dismissed === 0, `dismissed stays 0, the modal was never removed (got ${f.dismissed})`],
    ],
  },
  {
    name: 'modal-late-mutation-observer', file: 'maxroll-modal-late.html', settleMs: 8000,
    // The modal is appended ~1.2 s after load; wait until it appeared and was dismissed.
    done: (f, st) => st.sawModal && f.visible['adblock-modal'] === null && f.dismissed === 1,
    track: (f, st) => { if (f.visible['adblock-modal'] !== null) st.sawModal = true; },
    expect: (f, pre, elapsed, st) => [
      [pre.visible['adblock-modal'] === null, 'precondition: no modal at injection time'],
      [st.sawModal, 'the modal appeared after injection'],
      [f.visible['adblock-modal'] === null, 'late modal removed via MutationObserver'],
      [f.dismissed === 1, `dismissed counter == 1 (got ${f.dismissed})`],
      [!locked(f.bodyOverflow) && !locked(f.htmlOverflow), 'scroll unlocked'],
    ],
  },
  {
    name: 'ad-slot-keeps-author-card', file: 'maxroll-ad-slot.html', settleMs: 4000,
    done: f => f.visible['ad-widget'] === false,
    expect: (f, pre) => [
      [pre.visible['ad-widget'] === true, 'precondition: ad widget visible before injection'],
      [f.visible['ad-widget'] === false, 'ad widget hidden'],
      [f.visible['ad-label'] === false && f.visible['ad-note'] === false, 'ADVERTISEMENT and "supported by ads" texts hidden'],
      [f.visible['author-card'] === true, 'AuthorCard still visible'],
      [f.visible['content-link'] === true, 'content link still visible'],
      [!f.hiddenInline.includes('author-card') && !f.hiddenInline.includes('rail'), 'neither AuthorCard nor the shared rail got display:none'],
    ],
  },
  {
    name: 'premium-strip', file: 'maxroll-premium.html', settleMs: 4000,
    done: f => f.visible['premium-strip'] === false && f.visible['premium-strip-class'] === false,
    expect: (f, pre) => [
      [pre.visible['premium-strip'] === true, 'precondition: premium strip visible before injection'],
      [f.visible['premium-strip'] === false, 'section[aria-label="Maxroll Premium"] hidden'],
      [f.visible['premium-strip-class'] === false, 'section[class*="_PremiumStrip_"] hidden'],
      [f.visible['normal-section'] === true && f.visible['content-link'] === true, 'ordinary section and its link stay visible'],
    ],
  },
  {
    name: 'clean-page-no-candidates', file: 'maxroll-clean.html', settleMs: 1800, waitFull: true,
    expect: (f) => [
      [f.observer, 'script installed (observer present)'],
      [f.hiddenInline.length === 0, `no element hidden (got ${JSON.stringify(f.hiddenInline)})`],
      [f.dismissed === 0, `dismissed == 0 (got ${f.dismissed})`],
      [f.visible['cookie-dialog'] === true, 'unrelated fixed dialog (cookie notice) untouched'],
      [f.visible['normal-section'] === true && f.visible['author-card'] === true && f.visible['content-link'] === true, 'normal content visible'],
      [!locked(f.bodyOverflow) && !locked(f.htmlOverflow), 'scroll not altered'],
    ],
  },
];

const delay = ms => new Promise(r => setTimeout(r, ms));
const blocked = [];

function setupSession(ses) {
  ses.protocol.handle('https', req => {
    const u = new URL(req.url);
    if (u.hostname === 'maxroll.gg' && u.pathname.startsWith(PREFIX)) {
      const name = u.pathname.slice(PREFIX.length);
      if (/^maxroll-[a-z-]+\.html$/.test(name) && fs.existsSync(path.join(FIXTURES, name))) {
        return new Response(fs.readFileSync(path.join(FIXTURES, name)), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    }
    blocked.push(req.url);
    return new Response('blocked by offline harness', { status: 404 });
  });
  ses.protocol.handle('http', req => { blocked.push(req.url); return new Response('blocked', { status: 404 }); });
}

async function runCase(ses, c) {
  const win = new BrowserWindow({
    show: false, width: 1000, height: 700,
    webPreferences: { session: ses, backgroundThrottling: false, contextIsolation: true, sandbox: true },
  });
  const wc = win.webContents;
  const result = { name: c.name, ok: false, checks: [] };
  try {
    await wc.loadURL(`https://maxroll.gg${PREFIX}${c.file}`);
    const origin = await wc.executeJavaScript('location.origin');
    if (origin !== 'https://maxroll.gg') throw new Error(`unexpected origin ${origin}`);
    const probe = () => wc.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code: PROBE }]);
    const pre = await probe();
    const t0 = Date.now();
    await wc.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code: INJECT }]);
    const st = { sawModal: false };
    let facts = await probe();
    for (;;) {
      if (c.track) c.track(facts, st);
      const elapsed = Date.now() - t0;
      if (c.waitFull ? elapsed >= c.settleMs : (c.done(facts, st) && elapsed >= (c.minElapsedMs || 0))) break;
      if (elapsed >= c.settleMs) break;
      await delay(100);
      facts = await probe();
    }
    const elapsed = Date.now() - t0;
    if (c.name === 'clean-page-no-candidates') await delay(3400); // let a wrongly-armed 3 s fallback fire
    if (c.name === 'clean-page-no-candidates') facts = await probe();
    result.checks = c.expect(facts, pre, elapsed, st).map(([pass, label]) => ({ pass: !!pass, label }));
    result.ok = result.checks.every(x => x.pass);
    result.elapsedMs = elapsed;
    result.dismissed = facts.dismissed;
  } catch (e) {
    result.error = String(e && e.message || e);
  } finally {
    win.destroy();
  }
  return result;
}

async function main() {
  const ses = session.fromPartition('d4-dom-harness'); // in-memory, isolated from any real profile
  setupSession(ses);
  const results = [];
  for (const c of CASES) results.push(await runCase(ses, c));
  const ok = results.every(r => r.ok) && results.length === CASES.length;
  console.log(JSON.stringify({
    ok, passed: results.filter(r => r.ok).length, total: results.length, blockedRequests: blocked,
    cases: results.map(r => ({ name: r.name, ok: r.ok, error: r.error, dismissed: r.dismissed, elapsedMs: r.elapsedMs, failed: r.checks.filter(x => !x.pass).map(x => x.label), checks: r.checks.length })),
  }, null, 2));
  return ok ? 0 : 1;
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {}); // keep running between cases; main() calls app.exit()
const watchdog = setTimeout(() => { console.error('harness watchdog timeout'); app.exit(1); }, 90000);
app.whenReady().then(main).then(code => { clearTimeout(watchdog); app.exit(code); })
  .catch(e => { console.error(e); app.exit(1); });
