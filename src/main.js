'use strict';
const { app, BaseWindow, WebContentsView, session, globalShortcut, Tray, Menu, ipcMain, screen, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { MAX_AGE, PREMIUM_SELECTOR, loadBlocker, findAdLabels, dismissMaxrollModal } = require('./adblock');
const TOOLBAR_FILE = path.join(__dirname, 'toolbar.html');
const TOOLBAR_URL = pathToFileURL(TOOLBAR_FILE).href;
const GRIP_FILE = path.join(__dirname, 'resize-grip.html');
const GRIP_URL = pathToFileURL(GRIP_FILE).href;
const ISOLATED_WORLD = 1001;
const WHEEL_SIGNAL = `D4OverlayZoom:${randomUUID()}`;
function installWheelZoom(signal) {
  let queued = 0;
  window.__d4TakeWheel = () => { const steps = queued; queued = 0; return steps; };
  window.addEventListener('wheel', (event) => {
    if (!event.isTrusted || !event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    queued += event.deltaY < 0 ? 1 : -1;
    console.info(signal);
  }, { capture: true, passive: false });
}

const HOME_URL = 'https://maxroll.gg/d4/tierlists';
const TIERLISTS = [
  { id: 'endgame', label: 'Endgame', url: 'https://maxroll.gg/d4/tierlists/endgame-tier-list' },
  { id: 'bossing', label: 'Bossing', url: 'https://maxroll.gg/d4/tierlists/bossing-builds-tier-list' },
  { id: 'leveling', label: 'Leveling', url: 'https://maxroll.gg/d4/tierlists/leveling-tier-list' },
  { id: 'push', label: 'Push', url: 'https://maxroll.gg/d4/tierlists/push-tier-list' },
  { id: 'speedfarm', label: 'Speedfarm', url: 'https://maxroll.gg/d4/tierlists/speedfarming-tier-list' },
];
const TOOLBAR_H = 44;
const GRIP_SIZE = 20, MIN_WIDTH = 480, MIN_HEIGHT = 400;
const ARGV = process.argv.slice(1);
const SMOKE = ARGV.includes('--smoke-test');
const DEVTOOLS = ARGV.includes('--devtools');
const PARTITION = SMOKE ? 'maxroll-smoke' : 'persist:maxroll';

const DEFAULTS = {
  bounds: null, opacity: 1.0, zoomFactor: 1.0, lastUrl: HOME_URL, restoreLastUrl: true,
  adblock: true, snapToGame: false, gameWindowTitle: 'Diablo IV', muteAudio: true,
  hotkey: {
    toggle: 'CommandOrControl+Shift+M', clickThrough: 'CommandOrControl+Shift+N',
    back: 'CommandOrControl+Shift+B', forward: 'CommandOrControl+Shift+F', home: 'CommandOrControl+Shift+H',
    scrollUp: 'CommandOrControl+Shift+PageUp', scrollDown: 'CommandOrControl+Shift+PageDown',
    opacityUp: 'CommandOrControl+Shift+Up', opacityDown: 'CommandOrControl+Shift+Down',
  },
};

let cfgPath, cfg;
let win, toolbar, content, grip, tray;
let resizeDrag, pendingStartUrl, focusRetry;
let clickThrough = false, saveTimer = null, quitting = false;
let adblockStatus = 'off', adblockSource = null, blocker, blockerLoadedAt = 0, blockedCount = 0, stateTimer = null;
let recoveryHotkey = false, panelH = 0;
const failedHotkeys = [];

// ---------- config ----------
function loadConfig() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  let c = {};
  try { c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (_) {}
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  cfg = { ...DEFAULTS, ...c, hotkey: { ...DEFAULTS.hotkey, ...(c.hotkey || {}) } };
  cfg.opacity = bounded(cfg.opacity, 0.35, 1, DEFAULTS.opacity);
  cfg.zoomFactor = bounded(cfg.zoomFactor, 0.3, 3, DEFAULTS.zoomFactor);
  cfg.adblock = cfg.adblock !== false;
  cfg.muteAudio = cfg.muteAudio !== false;
  cfg.gameWindowTitle = typeof cfg.gameWindowTitle === 'string' && cfg.gameWindowTitle.trim() && !cfg.gameWindowTitle.includes('\0')
    ? cfg.gameWindowTitle.trim() : DEFAULTS.gameWindowTitle;
  if (SMOKE) cfg = { ...cfg, adblock: true, bounds: null, opacity: 1, zoomFactor: 1, snapToGame: false, hotkey: DEFAULTS.hotkey };
  if (!SMOKE && !fs.existsSync(cfgPath)) saveNow();
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    fs.writeFileSync(cfgPath + '.tmp', JSON.stringify(cfg, null, 2));
    fs.renameSync(cfgPath + '.tmp', cfgPath);
  } catch (e) { console.error('save config', e.message); }
}
function save() { if (!SMOKE && !quitting) { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); } }

// ---------- Diablo IV focus (koffi) ----------
let u32 = null;
function initWin32() {
  try {
    const koffi = require('koffi');
    const lib = koffi.load('user32.dll');
    const WNDENUMPROC = koffi.proto('int __stdcall WNDENUMPROC(void* h, intptr_t param)');
    u32 = {
      EnumWindows: lib.func('EnumWindows', 'int', [koffi.pointer(WNDENUMPROC), 'intptr_t']),
      IsWindowVisible: lib.func('int __stdcall IsWindowVisible(void* h)'),
      GetWindowTextW: lib.func('int __stdcall GetWindowTextW(void* h, void* text, int length)'),
      keybd_event: lib.func('void __stdcall keybd_event(uint8_t key, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      FindWindowW: lib.func('void* __stdcall FindWindowW(const char16_t* cls, const char16_t* name)'),
      SetForegroundWindow: lib.func('bool __stdcall SetForegroundWindow(void* h)'),
      ShowWindow: lib.func('bool __stdcall ShowWindow(void* h, int cmd)'),
      IsIconic: lib.func('bool __stdcall IsIconic(void* h)'),
      GetWindowRect: null,
    };
    try {
      const RECT = koffi.struct('RECT', { left: 'int', top: 'int', right: 'int', bottom: 'int' });
      u32.GetWindowRect = lib.func('bool __stdcall GetWindowRect(void* h, _Out_ RECT* r)');
    } catch (_) {}
  } catch { u32 = null; }
}
function findGameWindow() {
  if (!u32) return null;
  try {
    const title = cfg.gameWindowTitle;
    const exact = u32.FindWindowW(null, title);
    if (exact) return exact;
    const text = Buffer.alloc((title.length + 1) * 2);
    let match = null;
    u32.EnumWindows(h => {
      if (!u32.IsWindowVisible(h)) return 1;
      const length = u32.GetWindowTextW(h, text, title.length + 1);
      if (text.toString('utf16le', 0, length * 2).startsWith(title)) { match = h; return 0; }
      return 1;
    }, 0);
    return match;
  } catch { return null; }
}
function focusGame() {
  clearTimeout(focusRetry);
  const h = findGameWindow();
  if (!h) return;
  try {
    if (u32.IsIconic(h)) u32.ShowWindow(h, 9);
    if (u32.SetForegroundWindow(h)) return;
    const VK_MENU = 0x12, KEYEVENTF_KEYUP = 0x0002;
    u32.keybd_event(VK_MENU, 0, 0, 0);
    u32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
    focusRetry = setTimeout(() => {
      if (windowOpen() && (!isVisible() || clickThrough)) {
        try { const target = findGameWindow(); if (target) u32.SetForegroundWindow(target); } catch {}
      }
    }, 50);
  } catch {}
}
function gameBounds() {
  const h = findGameWindow();
  if (!h || !u32.GetWindowRect || u32.IsIconic(h)) return null;
  try {
    const r = {};
    if (u32.GetWindowRect(h, r) && r.right > r.left && r.bottom > r.top) {
      return screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top });
    }
  } catch {}
  return null;
}
function snapToGame() {
  const game = cfg.snapToGame && gameBounds();
  if (!game) return;
  const half = Math.floor(game.width / 2);
  win.setBounds(fitBounds({ ...game, x: game.x + half, width: game.width - half }));
}

// ---------- helpers ----------
function bounded(n, min, max, fallback) { return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback; }
function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}
function clampBounds(b, w) {
  const width = Math.min(Math.max(MIN_WIDTH, b.width), Math.max(MIN_WIDTH, w.width));
  const height = Math.min(Math.max(MIN_HEIGHT, b.height), Math.max(MIN_HEIGHT, w.height));
  return { x: Math.max(w.x, Math.min(b.x, w.x + w.width - width)),
    y: Math.max(w.y, Math.min(b.y, w.y + w.height - height)), width, height };
}
function rightPreset(wa, fraction) {
  const width = Math.max(MIN_WIDTH, Math.ceil(wa.width * fraction));
  return clampBounds({ x: wa.x + wa.width - width, y: wa.y, width, height: wa.height }, wa);
}
function defaultBounds() {
  const game = gameBounds();
  const display = game ? screen.getDisplayMatching(game) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return rightPreset(display.workArea, 1 / 2);
}
function fitBounds(b) {
  if (!b || !['x', 'y', 'width', 'height'].every(k => Number.isSafeInteger(b[k]) && Math.abs(b[k]) <= 1000000) || b.width <= 0 || b.height <= 0) return defaultBounds();
  const display = screen.getDisplayMatching(b);
  const w = display.workArea;
  if (b.x >= w.x + w.width || b.x + b.width <= w.x || b.y >= w.y + w.height || b.y + b.height <= w.y) return defaultBounds();
  return clampBounds(b, w);
}
function windowOpen() { return !quitting && win && !win.isDestroyed(); }
function isVisible() { return windowOpen() && win.isVisible() && !win.isMinimized(); }
function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  const extra = Math.max(0, Math.min(panelH, height - TOOLBAR_H));
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H + extra });
  content.setBounds({ x: 0, y: TOOLBAR_H, width, height: Math.max(0, height - TOOLBAR_H) });
  grip.setBounds({ x: width - GRIP_SIZE, y: height - GRIP_SIZE, width: GRIP_SIZE, height: GRIP_SIZE });
}
function closePanel() {
  if (!panelH) return;
  panelH = 0; layout();
  if (windowOpen() && !toolbar.webContents.isDestroyed()) toolbar.webContents.send('panel-close');
}
function nav() { return content.webContents.navigationHistory; }
function sendState() {
  if (!windowOpen() || toolbar.webContents.isDestroyed() || content.webContents.isDestroyed()) return;
  const wc = content.webContents;
  toolbar.webContents.send('state', {
    canGoBack: nav().canGoBack(), canGoForward: nav().canGoForward(),
    url: wc.getURL(), title: wc.getTitle(), zoom: cfg.zoomFactor, opacity: cfg.opacity,
    clickThrough, clickThroughAvailable: !!tray || recoveryHotkey, loading: wc.isLoading(),
    adblock: cfg.adblock, adblockStatus, blockedCount,
  });
}
function loadUrl(u) {
  if (!isHttpUrl(u) || !windowOpen()) return;
  if (pendingStartUrl) { pendingStartUrl = u; return; }
  return content.webContents.loadURL(u).catch(e => { if (e.code !== 'ERR_ABORTED') console.warn('loadURL', u, e.message); });
}
function goBack() { if (nav().canGoBack()) nav().goBack(); }
function goForward() { if (nav().canGoForward()) nav().goForward(); }
function goHome() { loadUrl(HOME_URL); }
function applyZoom(z) {
  cfg.zoomFactor = bounded(z, 0.3, 3, cfg.zoomFactor);
  content.webContents.setZoomFactor(cfg.zoomFactor);
  save(); sendState();
}
function effectiveOpacity() { return clickThrough ? Math.min(cfg.opacity, 0.6) : cfg.opacity; }
function applyOpacity() { if (win && !win.isDestroyed()) win.setOpacity(effectiveOpacity()); }
function setOpacity(o) { cfg.opacity = bounded(o, 0.35, 1, cfg.opacity); applyOpacity(); save(); sendState(); }
function normalizeInput(txt) {
  txt = txt.trim();
  if (!txt) return null;
  if (/^https?:\/\//i.test(txt)) return isHttpUrl(txt) ? txt : null;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(txt) && !/\s/.test(txt)) return 'https://' + txt;
  return null;
}

function showOverlay() {
  if (!windowOpen()) return;
  if (win.isMinimized()) win.restore();
  if (clickThrough) win.showInactive(); else win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  content.webContents.setBackgroundThrottling(false);
  snapToGame();
  if (!clickThrough) { win.focus(); content.webContents.focus(); }
  refreshTray(); sendState();
}
function hideOverlay() {
  if (!windowOpen() || (!tray && !recoveryHotkey)) return;
  if (clickThrough) setClickThrough(false, false);
  closePanel();
  win.hide();
  content.webContents.setBackgroundThrottling(true);
  focusGame();
  refreshTray();
}
function toggleOverlay() { if (isVisible()) hideOverlay(); else showOverlay(); }
function setClickThrough(on, refocus = true) {
  if (!windowOpen() || (on && !tray && !recoveryHotkey)) return;
  clickThrough = !!on;
  resizeDrag = null;
  if (clickThrough) closePanel();
  if (clickThrough) {
    win.setIgnoreMouseEvents(true, { forward: true });
    win.blur();
    focusGame();
  } else {
    win.setIgnoreMouseEvents(false);
    if (refocus && isVisible()) { win.focus(); content.webContents.focus(); }
  }
  applyOpacity();
  refreshTray(); sendState();
}
function scrollPage(dir) {
  content.webContents.executeJavaScript(
    `window.scrollBy({top:${dir}*Math.round(window.innerHeight*0.8),behavior:'smooth'})`).catch(() => {});
}
function applyBounds(bounds) { win.setBounds(bounds); cfg.bounds = win.getBounds(); save(); }
function resetPosition() { applyBounds(defaultBounds()); }
function setSizePreset(fraction) {
  applyBounds(rightPreset(screen.getDisplayMatching(win.getBounds()).workArea, fraction));
}
function moveResizeGrip() {
  const { bounds, cursor, area } = resizeDrag;
  const now = screen.getCursorScreenPoint();
  const width = Math.max(MIN_WIDTH, Math.min(bounds.width + now.x - cursor.x, area.x + area.width - bounds.x));
  const height = Math.max(MIN_HEIGHT, Math.min(bounds.height + now.y - cursor.y, area.y + area.height - bounds.y));
  const next = clampBounds({ ...bounds, width, height }, area);
  const current = win.getBounds();
  if (Object.keys(next).some(key => next[key] !== current[key])) applyBounds(next);
}

// ---------- hotkeys ----------
function registerHotkeys() {
  const actions = {
    toggle: toggleOverlay, clickThrough: () => { if (!isVisible()) showOverlay(); setClickThrough(!clickThrough); },
    back: goBack, forward: goForward, home: goHome,
    scrollUp: () => scrollPage(-1), scrollDown: () => scrollPage(1),
    opacityUp: () => setOpacity(cfg.opacity + 0.1), opacityDown: () => setOpacity(cfg.opacity - 0.1),
  };
  const result = {};
  for (const [name, fn] of Object.entries(actions)) {
    const acc = cfg.hotkey[name];
    let ok = false;
    try { ok = globalShortcut.register(acc, fn); } catch (e) { console.warn('hotkey', name, e.message); }
    if (!ok) { failedHotkeys.push(`${name} (${acc})`); console.warn('Hotkey NON registrata:', name, acc); }
    result[name] = { accelerator: acc, registered: ok && globalShortcut.isRegistered(acc) };
  }
  return result;
}

// ---------- tray ----------
function makeIcon() { return nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')); }
function refreshTray() {
  if (!tray) return;
  const tl = TIERLISTS.map(t => ({ label: t.label, click: () => { showOverlay(); loadUrl(t.url); } }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: isVisible() ? 'Nascondi' : 'Mostra', click: toggleOverlay },
    { label: 'Click-through', type: 'checkbox', checked: clickThrough, click: () => { if (!isVisible()) showOverlay(); setClickThrough(!clickThrough); } },
    { label: 'AdBlock' + (adblockStatus === 'failed' ? ' (non disponibile)' : ''), type: 'checkbox',
      checked: cfg.adblock, enabled: adblockStatus !== 'loading', click: toggleAdblock },
    { type: 'separator' },
    { label: 'Tier list', submenu: tl },
    { type: 'separator' },
    { label: 'Dimensione', submenu: [['1/3', 1 / 3], ['1/2', 1 / 2], ['2/3', 2 / 3]]
      .map(([label, fraction]) => ({ label, click: () => setSizePreset(fraction) })) },
    { label: 'Disattiva audio', type: 'checkbox', checked: cfg.muteAudio, click: item => {
      cfg.muteAudio = item.checked;
      content.webContents.setAudioMuted(cfg.muteAudio);
      save();
    } },
    { label: 'Reset posizione', click: resetPosition },
    { label: 'Apri config', enabled: !SMOKE, click: () => { if (saveTimer) saveNow(); shell.openPath(cfgPath).catch(console.error); } },
    { type: 'separator' },
    { label: 'Esci', click: () => app.quit() },
  ]));
  tray.setToolTip('D4 Maxroll Overlay' + (failedHotkeys.length ? `: hotkey non registrate: ${failedHotkeys.join(', ')}` : ''));
}

// ---------- adblock ----------
async function setupAdblock(ses) {
  adblockStatus = cfg.adblock ? 'loading' : 'disabled';
  refreshTray(); sendState();
  try {
    if (!cfg.adblock) {
      if (blocker?.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses);
      blockedCount = 0;
      return;
    }
    if (!blocker || Date.now() - blockerLoadedAt >= MAX_AGE) {
      const result = await loadBlocker(path.join(app.getPath('userData'), 'adblock-full.bin'));
      if (quitting) return;
      blocker = result.engine;
      blockerLoadedAt = Date.now();
      adblockSource = result.source;
      blocker.on('request-blocked', request => {
        if (!windowOpen() || request.tabId !== content.webContents.id) return;
        blockedCount++;
        if (!stateTimer) stateTimer = setTimeout(() => { stateTimer = null; sendState(); }, 100);
      });
    }
    if (!blocker.isBlockingEnabled(ses)) blocker.enableBlockingInSession(ses);
    adblockStatus = 'on';
  } catch (e) { adblockStatus = 'failed'; console.warn('AdBlock non disponibile:', e.message); }
  finally { if (!quitting) { refreshTray(); sendState(); } }
}
async function toggleAdblock() {
  if (!windowOpen() || adblockStatus === 'loading') return;
  cfg.adblock = !cfg.adblock;
  save();
  const wc = content.webContents;
  await setupAdblock(wc.session);
  if (windowOpen() && isHttpUrl(wc.getURL())) wc.reloadIgnoringCache();
}
function applyMaxrollCosmetics(wc) {
  if (adblockStatus !== 'on' || !/^https:\/\/maxroll\.gg(?:\/|$)/.test(wc.getURL())) return;
  runIsolated(wc, `(${dismissMaxrollModal})(${findAdLabels}, ${JSON.stringify(PREMIUM_SELECTOR)})`).catch(() => {});
}
function runIsolated(wc, code) { return wc.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code }]); }

// ---------- main ----------
function createWindow() {
  const b = fitBounds(cfg.bounds);
  win = new BaseWindow({
    ...b, minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT, frame: false, resizable: true, thickFrame: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#0f0f10',
  });
  win.setAlwaysOnTop(true, 'screen-saver');

  toolbar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-toolbar.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const ses = session.fromPartition(PARTITION);
  const ua = ses.getUserAgent().replace(/\sElectron\/\S+|\sd4-maxroll-overlay\/\S+|\sD4MaxrollOverlay\/\S+/gi, '');
  ses.setUserAgent(ua);
  content = new WebContentsView({ webPreferences: { session: ses, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true } });
  content.webContents.setUserAgent(ua);
  content.webContents.setAudioMuted(cfg.muteAudio);
  grip = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-grip.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  grip.setBackgroundColor('#00000000');
  toolbar.setBackgroundColor('#00000000');
  win.contentView.addChildView(content);
  win.contentView.addChildView(toolbar);
  win.contentView.addChildView(grip);
  layout();
  win.on('resize', layout);
  const saveBounds = () => { if (!windowOpen() || win.isMinimized() || win.isMaximized()) return; cfg.bounds = win.getBounds(); save(); };
  win.on('resized', saveBounds);
  win.on('moved', saveBounds);
  win.on('minimize', refreshTray);
  win.on('closed', () => {
    if (!toolbar.webContents.isDestroyed()) toolbar.webContents.close();
    if (!content.webContents.isDestroyed()) content.webContents.close();
    if (!grip.webContents.isDestroyed()) grip.webContents.close();
    win = null;
    if (!quitting) app.quit();
  });
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') goBack(); else if (cmd === 'browser-forward') goForward();
  });

  const wc = content.webContents;
  const twc = toolbar.webContents;
  for (const local of [twc, grip.webContents]) {
    local.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const event of ['will-frame-navigate', 'will-redirect']) local.on(event, e => e.preventDefault());
  }
  wc.setWindowOpenHandler(({ url }) => { if (isHttpUrl(url)) loadUrl(url); return { action: 'deny' }; });
  for (const event of ['will-navigate', 'will-redirect']) wc.on(event, e => { if (e.isMainFrame && !isHttpUrl(e.url)) e.preventDefault(); });
  for (const restricted of [ses, session.defaultSession]) {
    restricted.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    restricted.setPermissionCheckHandler(() => false);
  }
  ses.on('will-download', e => e.preventDefault());
  let documentId = 0, hookedDocument = 0;
  wc.on('did-start-navigation', e => {
    if (e.isMainFrame && !e.isSameDocument) { blockedCount = 0; closePanel(); sendState(); }
  });
  const rememberPage = (url) => { if (isHttpUrl(url)) { cfg.lastUrl = url; save(); } sendState(); };
  wc.on('did-navigate', (_e, url) => rememberPage(url));
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (main) { rememberPage(url); if (!wc.isLoading()) applyMaxrollCosmetics(wc); }
  });
  for (const ev of ['page-title-updated', 'did-start-loading', 'did-stop-loading']) wc.on(ev, sendState);
  function hookDocument() {
    if (!documentId || wc.isLoading() || hookedDocument === documentId) return;
    hookedDocument = documentId;
    runIsolated(wc, `(${installWheelZoom})(${JSON.stringify(WHEEL_SIGNAL)})`).catch(() => {});
  }
  wc.on('dom-ready', () => {
    applyMaxrollCosmetics(wc);
    wc.setZoomFactor(cfg.zoomFactor);
    documentId++;
    hookDocument();
  });
  wc.on('did-stop-loading', hookDocument);
  let wheelPending = false, wheelReading = false;
  async function flushWheel() {
    if (wheelReading) { wheelPending = true; return; }
    const id = documentId;
    wheelReading = true;
    try {
      const steps = await runIsolated(wc, 'window.__d4TakeWheel?.()');
      if (windowOpen() && id === documentId && Number.isSafeInteger(steps) && steps) applyZoom(cfg.zoomFactor + steps * 0.1);
    } catch { /* Frame navigated or closed. */ }
    finally {
      wheelReading = false;
      if (wheelPending && windowOpen()) { wheelPending = false; void flushWheel(); }
    }
  }
  wc.on('console-message', e => {
    // The console is only a wake-up signal; only trusted input in the isolated world supplies deltas.
    if (e.message === WHEEL_SIGNAL && windowOpen()) void flushWheel();
  });
  const keyboardNav = (e, input) => {
    if (input.type !== 'keyDown' || !input.alt) return;
    if (input.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
    else if (input.key === 'ArrowRight') { e.preventDefault(); goForward(); }
  };
  wc.on('before-input-event', keyboardNav);
  twc.on('before-input-event', keyboardNav);

  twc.on('did-finish-load', () => { twc.send('init', { tierlists: TIERLISTS, homeUrl: HOME_URL }); sendState(); });
  twc.loadFile(TOOLBAR_FILE).catch(e => console.error('Caricamento toolbar:', e.message));
  grip.webContents.loadFile(GRIP_FILE).catch(e => console.error('Caricamento grip:', e.message));
  if (DEVTOOLS) wc.openDevTools({ mode: 'detach' });
  applyOpacity();
}

function isViewSender(e, view, url) {
  return windowOpen() && e.sender === view.webContents && e.senderFrame === e.sender.mainFrame && e.senderFrame?.url === url;
}
function setupIpc() {
  for (const channel of ['resize-start', 'resize-move', 'resize-end']) {
    ipcMain.on(channel, e => {
      if (!isViewSender(e, grip, GRIP_URL) || clickThrough) return;
      if (channel === 'resize-start' && isVisible() && !win.isMaximized()) {
        const bounds = win.getBounds();
        resizeDrag = { bounds, cursor: screen.getCursorScreenPoint(), area: screen.getDisplayMatching(bounds).workArea };
      } else if (channel === 'resize-move' && resizeDrag) moveResizeGrip();
      else if (channel === 'resize-end') resizeDrag = null;
    });
  }
  ipcMain.on('panel', (e, open, height) => {
    if (!isViewSender(e, toolbar, TOOLBAR_URL) || typeof open !== 'boolean') return;
    if (!open || clickThrough) { if (open) return; panelH = 0; layout(); return; }
    if (!Number.isFinite(height) || height < 0 || height > 2000) return;
    panelH = Math.round(height); layout();
  });
  ipcMain.on('nav', (e, a, arg) => {
    if (!isViewSender(e, toolbar, TOOLBAR_URL) || typeof a !== 'string') return;
    switch (a) {
      case 'back': goBack(); break; case 'forward': goForward(); break; case 'home': goHome(); break;
      case 'reload': content.webContents.reload(); break;
      case 'stop': content.webContents.stop(); break;
      case 'go': {
        if (typeof arg !== 'string' || arg.length > 8192) break;
        const u = normalizeInput(arg.toWellFormed());
        if (u) { loadUrl(u); content.webContents.focus(); }
        break;
      }
      case 'zoom-in': applyZoom(cfg.zoomFactor + 0.1); break; case 'zoom-out': applyZoom(cfg.zoomFactor - 0.1); break;
      case 'zoom-reset': applyZoom(1); break;
      case 'opacity': if (Number.isFinite(arg)) setOpacity(arg); break;
      case 'click-through': setClickThrough(!clickThrough); break;
      case 'adblock': void toggleAdblock(); break;
      case 'hide': hideOverlay(); break;
      case 'quit': app.quit(); break;
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  if (SMOKE) { console.log(JSON.stringify({ ok: false, error: 'Istanza già in esecuzione' })); app.exit(1); }
  else app.quit();
}
else {
  app.on('second-instance', () => { if (!SMOKE) showOverlay(); });
  app.whenReady().then(async () => {
    loadConfig();
    initWin32();
    setupIpc();
    if (!SMOKE) pendingStartUrl = cfg.restoreLastUrl && isHttpUrl(cfg.lastUrl) ? cfg.lastUrl : HOME_URL;
    createWindow();
    const hk = registerHotkeys();
    recoveryHotkey = hk.toggle.registered || hk.clickThrough.registered;
    try { tray = new Tray(makeIcon().resize({ width: 16, height: 16 })); tray.on('double-click', toggleOverlay); refreshTray(); } catch (e) { console.warn('tray', e.message); }
    const adblockReady = setupAdblock(content.webContents.session);
    showOverlay();
    await adblockReady;
    if (!windowOpen()) return;
    if (SMOKE) await runSmoke(hk);
    else {
      const start = pendingStartUrl;
      pendingStartUrl = null;
      loadUrl(start);
    }
  }).catch(e => {
    if (SMOKE) console.log(JSON.stringify({ ok: false, error: String(e) }));
    else console.error(e);
    app.exit(1);
  });
  app.on('before-quit', () => { quitting = true; if (saveTimer) saveNow(); });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); clearTimeout(stateTimer); clearTimeout(focusRetry); });
  app.on('window-all-closed', () => { if (!quitting) app.quit(); });
}

// ---------- smoke test ----------
function blendOver(top, base) {
  // top: BGRA premultiplied (toolbar con aree trasparenti), base: BGRA opaco (contenuto); stessa larghezza
  const out = Buffer.from(base);
  for (let i = 0; i < top.length && i < out.length; i += 4) {
    const inv = 255 - top[i + 3];
    for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, top[i + c] + Math.round(out[i + c] * inv / 255));
    out[i + 3] = 255;
  }
  return out;
}
async function runUiShots(delay, out) {
  const dir = path.join(app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'smoke');
  fs.mkdirSync(dir, { recursive: true });
  const twc = toolbar.webContents, wc = content.webContents;
  const prev = win.getBounds();
  out.uiShots = [];
  const click = id => twc.executeJavaScript(`document.getElementById(${JSON.stringify(id)}).click()`);
  const shot = async (name, overContent) => {
    await delay(450);
    const ti = await twc.capturePage();
    const file = path.join(dir, `ui-${name}.png`);
    if (overContent) {
      const ci = await wc.capturePage();
      const ts = ti.getSize(), cs = ci.getSize();
      const scale = ts.width / win.getContentBounds().width, off = Math.round(TOOLBAR_H * scale);
      const base = Buffer.alloc(ts.width * ts.height * 4, 0);
      const bc = ci.toBitmap();
      for (let y = off; y < ts.height; y++) {
        const sy = y - off;
        if (sy < cs.height) bc.copy(base, y * ts.width * 4, sy * cs.width * 4, sy * cs.width * 4 + Math.min(cs.width, ts.width) * 4);
      }
      const img = nativeImage.createFromBitmap(blendOver(ti.toBitmap(), base), { width: ts.width, height: ts.height });
      fs.writeFileSync(file, img.toPNG());
    } else fs.writeFileSync(file, ti.toPNG());
    out.uiShots.push(file);
  };
  try {
    for (const w of [480, 720, 960, 1280]) { win.setSize(w, 640); await shot(String(w)); }
    win.setSize(480, 640); await delay(300);
    await click('quick-menu'); await shot('menu-480', true); await click('quick-menu');
    win.setSize(960, 640); await delay(300);
    await click('opts'); await shot('opzioni', true);
    out.panelExpanded = toolbar.getBounds().height > TOOLBAR_H;
    await click('opts'); await delay(200);
    out.panelCollapsed = toolbar.getBounds().height === TOOLBAR_H;
    await click('ct'); await delay(150);
    await shot('clickthrough');
    await click('ct'); await delay(150);
  } catch (e) { out.uiShotsError = String(e.message || e); }
  win.setBounds(prev);
  await delay(250);
}
async function runSmoke(hotkeys) {
  const wc = content.webContents;
  showOverlay();
  const out = { ok: false, adblock: adblockStatus, adblockSource, koffi: !!u32, hotkeys };
  const deadline = setTimeout(() => { console.log(JSON.stringify({ ...out, ok: false, error: 'Timeout smoke test' })); app.exit(1); }, 60000);
  try {
    const twc = toolbar.webContents;
    async function clickAndLoad(selector) {
      const finished = new Promise(resolve => wc.once('did-finish-load', resolve));
      await twc.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await finished;
    }
    await wc.loadURL(HOME_URL);
    out.title1 = wc.getTitle();
    // Maxroll can already show the notice on Home and remembers a dismissal for
    // six hours. Reset only that cookie in this isolated smoke session before
    // testing the live notice on Endgame.
    await wc.session.cookies.remove(HOME_URL, 'maxroll_3226648cc7ef9dba182dab1772db6d6253b8a6c305fdfbacb0abe88a34548ac3');
    await clickAndLoad('#quick .tab:not(#home)');
    // Exercise the same Maxroll event seen in its production client bundle.
    const delay = ms => new Promise(r => setTimeout(r, ms));
    const inspect = () => runIsolated(wc, `({
      dismissed: window.__d4ModalObserver?.dismissed || 0,
      visible: [...document.querySelectorAll('h3')].some(h => /^attention ad[\\s-]*block user$/i.test(h.textContent.trim()) && h.checkVisibility({checkVisibilityCSS:true, checkOpacity:true}))
    })`);
    let modal;
    for (let i = 0; i < 6; i++) {
      await delay(800);
      await wc.executeJavaScript(`window.dispatchEvent(new Event('adBlock'))`);
      await delay(400);
      modal = await inspect();
      if (modal.dismissed > 0 && !modal.visible) break;
    }
    out.title2 = wc.getTitle(); out.url2 = wc.getURL();
    out.linkCount = await wc.executeJavaScript(`document.querySelectorAll('a[href*="/d4/build-guides/"]').length`);
    out.blockedCount = blockedCount;
    out.adblockModalVisible = modal.visible;
    out.adblockModalDismissed = modal.dismissed;
    out.registeredAll = Object.values(hotkeys).every(h => h.registered);
    wc.focus();
    wc.sendInputEvent({ type: 'mouseWheel', x: 200, y: 200, deltaY: 120, modifiers: ['control'] });
    await delay(300);
    out.ctrlWheelZoom = cfg.zoomFactor > 1;
    if (!out.ctrlWheelZoom) console.error('SMOKE zoom factor:', cfg.zoomFactor);
    applyZoom(1);
    const prevBounds = win.getBounds();
    win.setSize(480, 400);
    await delay(250);
    out.toolbarFitsMinimum = await toolbar.webContents.executeJavaScript(`['back','forward','home','reload','quick-menu','adblock','opts','hide','quit'].every(id=>{
      const r=document.getElementById(id).getBoundingClientRect();return r.width>0 && r.left>=0 && r.right<=innerWidth;
    })`);
    win.setBounds(prevBounds);
    await delay(250);
    out.contentIsolated = await wc.executeJavaScript(`typeof window.overlay === 'undefined' && typeof window.require === 'undefined' && !/Electron|D4MaxrollOverlay|d4-maxroll-overlay/i.test(navigator.userAgent) && /Chrome\\//.test(navigator.userAgent)`);
    out.scrollUnlocked = await wc.executeJavaScript(`![document.body, document.documentElement].some(el => ['hidden', 'clip'].includes(getComputedStyle(el).overflowY))`);
    await twc.executeJavaScript(`document.getElementById('ct').click()`);
    await delay(100);
    const enteredClickThrough = clickThrough && win.getOpacity() <= 0.61;
    await twc.executeJavaScript(`document.getElementById('ct').click()`);
    await delay(100);
    out.clickThroughRecovered = enteredClickThrough && !clickThrough && win.getOpacity() === cfg.opacity;
    await clickAndLoad('#adblock');
    const disabled = !cfg.adblock && adblockStatus === 'disabled' && blockedCount === 0;
    await clickAndLoad('#adblock');
    await delay(4000);
    out.blockedCountAfterToggle = blockedCount;
    Object.assign(out, await runIsolated(wc, `(() => {
      const visible = el => el.checkVisibility({checkVisibilityCSS:true, checkOpacity:true});
      const matches = (${findAdLabels})();
      return { premiumStripVisible: [...document.querySelectorAll(${JSON.stringify(PREMIUM_SELECTOR)})].some(visible), adSlotVisible: matches.some(visible), adSlotFound: matches.length > 0 };
    })()`));
    out.adblockToggle = disabled && cfg.adblock && adblockStatus === 'on' && out.blockedCountAfterToggle >= 3;
    out.ok = out.linkCount > 0 && out.url2 === TIERLISTS[0].url && out.blockedCount > 0 && !modal.visible && modal.dismissed > 0 && out.ctrlWheelZoom && out.toolbarFitsMinimum && out.contentIsolated && out.scrollUnlocked && out.clickThroughRecovered && out.adblockToggle && !out.premiumStripVisible && !out.adSlotVisible && out.registeredAll && out.koffi;
    await runUiShots(delay, out);
  } catch (e) { out.error = String(e.message || e); }
  const dir = path.join(app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'smoke');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const [ti, ci] = await Promise.all([toolbar.webContents.capturePage(), wc.capturePage()]);
    const ts = ti.getSize(), cs = ci.getSize();
    // composizione semplice via canvas nella toolbar non necessaria: salva il contenuto + toolbar affiancati verticalmente
    const bt = ti.toBitmap(), bc = ci.toBitmap();
    const w = Math.max(ts.width, cs.width), h = ts.height + cs.height;
    const buf = Buffer.alloc(w * h * 4, 0);
    for (let y = 0; y < ts.height; y++) bt.copy(buf, y * w * 4, y * ts.width * 4, (y + 1) * ts.width * 4);
    for (let y = 0; y < cs.height; y++) bc.copy(buf, (ts.height + y) * w * 4, y * cs.width * 4, (y + 1) * cs.width * 4);
    const img = nativeImage.createFromBitmap(buf, { width: w, height: h });
    fs.writeFileSync(path.join(dir, 'smoke.png'), img.toPNG());
    out.screenshot = path.join(dir, 'smoke.png');
  } catch (e) { out.screenshotError = String(e.message || e); }
  try { fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 2)); }
  catch (e) { out.ok = false; out.resultError = String(e.message || e); }
  clearTimeout(deadline);
  console.log(JSON.stringify(out));
  globalShortcut.unregisterAll();
  app.exit(out.ok ? 0 : 1);
}
