'use strict';
const { app, BaseWindow, WebContentsView, session, globalShortcut, Tray, Menu, ipcMain, screen, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const HOME_URL = 'https://maxroll.gg/d4/tierlists';
const TIERLISTS = [
  { id: 'endgame', label: 'Endgame', url: 'https://maxroll.gg/d4/tierlists/endgame-tier-list' },
  { id: 'bossing', label: 'Bossing', url: 'https://maxroll.gg/d4/tierlists/bossing-builds-tier-list' },
  { id: 'leveling', label: 'Leveling', url: 'https://maxroll.gg/d4/tierlists/leveling-tier-list' },
  { id: 'push', label: 'Push', url: 'https://maxroll.gg/d4/tierlists/push-tier-list' },
  { id: 'speedfarm', label: 'Speedfarm', url: 'https://maxroll.gg/d4/tierlists/speedfarming-tier-list' },
];
const TOOLBAR_H = 44;
const PARTITION = 'persist:maxroll';
const ARGV = process.argv.slice(1);
const SMOKE = ARGV.includes('--smoke-test');
const DEVTOOLS = ARGV.includes('--devtools');

const DEFAULTS = {
  bounds: null, opacity: 1.0, zoomFactor: 1.0, lastUrl: HOME_URL, restoreLastUrl: true,
  adblock: true, snapToGame: false,
  hotkey: {
    toggle: 'CommandOrControl+Shift+M', clickThrough: 'CommandOrControl+Shift+N',
    back: 'CommandOrControl+Shift+B', forward: 'CommandOrControl+Shift+F', home: 'CommandOrControl+Shift+H',
    scrollUp: 'CommandOrControl+Shift+PageUp', scrollDown: 'CommandOrControl+Shift+PageDown',
    opacityUp: 'CommandOrControl+Shift+Up', opacityDown: 'CommandOrControl+Shift+Down',
  },
};

let cfgPath, cfg;
let win, toolbar, content, tray;
let clickThrough = false, visible = false, saveTimer = null;
let adblockStatus = 'off';
const failedHotkeys = [];

// ---------- config ----------
function loadConfig() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  let c = {};
  try { c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (_) {}
  cfg = { ...DEFAULTS, ...c, hotkey: { ...DEFAULTS.hotkey, ...(c.hotkey || {}) } };
  if (!fs.existsSync(cfgPath)) saveNow();
}
function saveNow() {
  try { fs.mkdirSync(path.dirname(cfgPath), { recursive: true }); fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)); }
  catch (e) { console.error('save config', e.message); }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }

// ---------- Diablo IV focus (koffi) ----------
let u32 = null;
function initWin32() {
  try {
    const koffi = require('koffi');
    const lib = koffi.load('user32.dll');
    u32 = {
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
  } catch (e) { console.warn('koffi non disponibile:', e.message); u32 = null; }
}
function focusGame() {
  if (!u32) return;
  try {
    const h = u32.FindWindowW(null, 'Diablo IV');
    if (!h) return;
    if (u32.IsIconic(h)) u32.ShowWindow(h, 9);
    u32.SetForegroundWindow(h);
  } catch (e) { console.warn('focusGame', e.message); }
}
function snapToGame() {
  if (!cfg.snapToGame || !u32 || !u32.GetWindowRect) return;
  try {
    const h = u32.FindWindowW(null, 'Diablo IV');
    if (!h) return;
    const r = {};
    if (u32.GetWindowRect(h, r)) {
      const w = Math.round((r.right - r.left) / 2);
      win.setBounds({ x: r.left + w, y: r.top, width: w, height: r.bottom - r.top });
    }
  } catch (_) {}
}

// ---------- helpers ----------
function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + Math.floor(wa.width / 2), y: wa.y, width: Math.floor(wa.width / 2), height: wa.height };
}
function boundsVisible(b) {
  if (!b) return false;
  return screen.getAllDisplays().some(d => {
    const w = d.workArea;
    return b.x < w.x + w.width - 50 && b.x + b.width > w.x + 50 && b.y < w.y + w.height - 50 && b.y + b.height > w.y + 20;
  });
}
function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H });
  content.setBounds({ x: 0, y: TOOLBAR_H, width, height: Math.max(0, height - TOOLBAR_H) });
}
function nav() { return content.webContents.navigationHistory; }
function sendState() {
  if (!toolbar || toolbar.webContents.isDestroyed()) return;
  const wc = content.webContents;
  toolbar.webContents.send('state', {
    canGoBack: nav().canGoBack(), canGoForward: nav().canGoForward(),
    url: wc.getURL(), title: wc.getTitle(), zoom: cfg.zoomFactor, opacity: cfg.opacity,
    clickThrough, loading: wc.isLoading(),
  });
}
function loadUrl(u) { content.webContents.loadURL(u).catch(e => { if (e.code !== 'ERR_ABORTED') console.warn('loadURL', u, e.message); }); }
function goBack() { if (nav().canGoBack()) nav().goBack(); }
function goForward() { if (nav().canGoForward()) nav().goForward(); }
function goHome() { loadUrl(HOME_URL); }
function applyZoom(z) {
  cfg.zoomFactor = Math.min(3, Math.max(0.3, Math.round(z * 100) / 100));
  content.webContents.setZoomFactor(cfg.zoomFactor);
  save(); sendState();
}
function effectiveOpacity() { return clickThrough ? Math.min(cfg.opacity, 0.6) : cfg.opacity; }
function applyOpacity() { if (win && !win.isDestroyed()) win.setOpacity(effectiveOpacity()); }
function setOpacity(o) { cfg.opacity = Math.min(1, Math.max(0.35, Math.round(o * 100) / 100)); applyOpacity(); save(); sendState(); }
function normalizeInput(txt) {
  txt = (txt || '').trim();
  if (!txt) return null;
  if (/^https?:\/\//i.test(txt)) return txt;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(txt) && !/\s/.test(txt)) return 'https://' + txt;
  return 'https://maxroll.gg/d4/search?q=' + encodeURIComponent(txt);
}

function showOverlay() {
  if (!win) return;
  win.setAlwaysOnTop(true, 'screen-saver');
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.focus();
  content.webContents.focus();
  visible = true;
  content.webContents.setBackgroundThrottling(false);
  snapToGame();
  refreshTray(); sendState();
}
function hideOverlay() {
  if (!win) return;
  if (clickThrough) setClickThrough(false);
  content.webContents.setBackgroundThrottling(true);
  win.hide();
  visible = false;
  focusGame();
  refreshTray();
}
function toggleOverlay() { (visible && win.isVisible()) ? hideOverlay() : showOverlay(); }
function setClickThrough(on) {
  clickThrough = !!on;
  if (clickThrough) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
  applyOpacity();
  refreshTray(); sendState();
}
function scrollPage(dir) {
  content.webContents.executeJavaScript(
    `window.scrollBy({top:${dir}*Math.round(window.innerHeight*0.8),behavior:'smooth'})`).catch(() => {});
}
function resetPosition() { win.setBounds(defaultBounds()); cfg.bounds = win.getBounds(); save(); }

// ---------- hotkeys ----------
function registerHotkeys() {
  const actions = {
    toggle: toggleOverlay, clickThrough: () => { if (!visible) showOverlay(); setClickThrough(!clickThrough); },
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
    { label: visible ? 'Nascondi' : 'Mostra', click: toggleOverlay },
    { label: 'Click-through', type: 'checkbox', checked: clickThrough, click: () => setClickThrough(!clickThrough) },
    { type: 'separator' },
    { label: 'Tier list', submenu: tl },
    { type: 'separator' },
    { label: 'Reset posizione', click: resetPosition },
    { label: 'Apri config', click: () => { saveNow(); shell.openPath(cfgPath); } },
    { type: 'separator' },
    { label: 'Esci', click: () => app.quit() },
  ]));
  tray.setToolTip('D4 Maxroll Overlay' + (failedHotkeys.length ? ` — hotkey non registrate: ${failedHotkeys.join(', ')}` : ''));
}

// ---------- adblock ----------
async function setupAdblock(ses) {
  if (!cfg.adblock) { adblockStatus = 'disabled'; return; }
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    blocker.enableBlockingInSession(ses);
    adblockStatus = 'on';
  } catch (e) { adblockStatus = 'failed'; console.warn('Adblock non disponibile:', e.message); }
}

// ---------- main ----------
function createWindow() {
  const b = boundsVisible(cfg.bounds) ? cfg.bounds : defaultBounds();
  win = new BaseWindow({
    ...b, minWidth: 480, minHeight: 400, frame: false, resizable: true, thickFrame: true,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#0f0f10',
  });
  win.setAlwaysOnTop(true, 'screen-saver');

  toolbar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-toolbar.js'), contextIsolation: true, sandbox: true } });
  const ses = session.fromPartition(PARTITION);
  const ua = ses.getUserAgent().replace(/\sElectron\/\S+/, '').replace(new RegExp('\\s' + app.getName().replace(/[^\w]/g, '.') + '\\/\\S+', 'i'), '').replace(/\sd4-maxroll-overlay\/\S+/i, '');
  ses.setUserAgent(ua);
  content = new WebContentsView({ webPreferences: { session: ses, contextIsolation: true, sandbox: true, backgroundThrottling: true } });
  content.webContents.setUserAgent(ua);
  win.contentView.addChildView(content);
  win.contentView.addChildView(toolbar);
  layout();
  win.on('resize', layout);
  win.on('resized', () => { cfg.bounds = win.getBounds(); save(); });
  win.on('moved', () => { cfg.bounds = win.getBounds(); save(); });
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') goBack(); else if (cmd === 'browser-forward') goForward();
  });

  const wc = content.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) loadUrl(url); return { action: 'deny' }; });
  wc.on('will-navigate', () => {});
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'])
    wc.on(ev, () => { if (ev === 'did-navigate' || ev === 'did-navigate-in-page') { const u = wc.getURL(); if (/^https?:/.test(u)) { cfg.lastUrl = u; save(); } } sendState(); });
  wc.on('did-finish-load', () => wc.setZoomFactor(cfg.zoomFactor));
  wc.on('dom-ready', () => wc.setZoomFactor(cfg.zoomFactor));
  wc.on('zoom-changed', (_e, dir) => applyZoom(cfg.zoomFactor + (dir === 'in' ? 0.1 : -0.1)));
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.alt && input.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
    else if (input.alt && input.key === 'ArrowRight') { e.preventDefault(); goForward(); }
  });
  // Ctrl+rotella
  wc.on('did-finish-load', () => {
    wc.executeJavaScript(`if(!window.__d4wheel){window.__d4wheel=1;window.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();console.log('__D4ZOOM__'+(e.deltaY<0?'in':'out'));}},{passive:false});}`).catch(() => {});
  });
  wc.on('console-message', (e) => {
    const msg = e.message;
    if (typeof msg === 'string' && msg.startsWith('__D4ZOOM__')) applyZoom(cfg.zoomFactor + (msg.endsWith('in') ? 0.1 : -0.1));
  });
  toolbar.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.alt && input.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
  });

  toolbar.webContents.loadFile(path.join(__dirname, 'toolbar.html'));
  toolbar.webContents.on('did-finish-load', () => { toolbar.webContents.send('init', { tierlists: TIERLISTS }); sendState(); });
  const start = (cfg.restoreLastUrl && /^https?:/.test(cfg.lastUrl || '')) ? cfg.lastUrl : HOME_URL;
  loadUrl(SMOKE ? HOME_URL : start);
  if (DEVTOOLS) wc.openDevTools({ mode: 'detach' });
  applyOpacity();
}

function setupIpc() {
  ipcMain.on('nav', (_e, a, arg) => {
    switch (a) {
      case 'back': goBack(); break; case 'forward': goForward(); break; case 'home': goHome(); break;
      case 'reload': content.webContents.reload(); break;
      case 'go': { const u = normalizeInput(arg); if (u) { loadUrl(u); content.webContents.focus(); } break; }
      case 'zoom-in': applyZoom(cfg.zoomFactor + 0.1); break; case 'zoom-out': applyZoom(cfg.zoomFactor - 0.1); break;
      case 'zoom-reset': applyZoom(1); break;
      case 'opacity': setOpacity(Number(arg)); break;
      case 'click-through': setClickThrough(!clickThrough); break;
      case 'hide': hideOverlay(); break;
      case 'quit': app.quit(); break;
    }
  });
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win) showOverlay(); });
  app.whenReady().then(async () => {
    loadConfig();
    initWin32();
    setupIpc();
    const ses = session.fromPartition(PARTITION);
    await setupAdblock(ses);
    createWindow();
    const hk = registerHotkeys();
    try { tray = new Tray(makeIcon().resize({ width: 16, height: 16 })); tray.on('double-click', toggleOverlay); tray.on('click', () => {}); refreshTray(); } catch (e) { console.warn('tray', e.message); }
    if (SMOKE) runSmoke(hk).catch(e => { console.log(JSON.stringify({ ok: false, error: String(e) })); app.exit(1); });
    else showOverlay();
  });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); saveNow(); });
  app.on('window-all-closed', () => app.quit());
}

// ---------- smoke test ----------
async function runSmoke(hotkeys) {
  const wc = content.webContents;
  showOverlay();
  const waitLoad = (ms) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout did-finish-load')), ms);
    const h = () => { if (wc.isLoading()) return; clearTimeout(t); wc.removeListener('did-stop-loading', h); res(); };
    wc.on('did-stop-loading', h);
  });
  const out = { ok: false, adblock: adblockStatus, koffi: !!u32, hotkeys };
  try {
    if (wc.isLoading()) await waitLoad(40000);
    else if (!wc.getURL()) await waitLoad(40000);
    out.title1 = wc.getTitle();
    const p = waitLoad(40000);
    loadUrl(TIERLISTS[0].url);
    await new Promise(r => setTimeout(r, 300));
    await p;
    await new Promise(r => setTimeout(r, 3000));
    out.title2 = wc.getTitle(); out.url2 = wc.getURL();
    out.linkCount = await wc.executeJavaScript(`document.querySelectorAll('a[href*="/d4/build-guides/"]').length`);
    out.registeredAll = Object.values(hotkeys).every(h => h.registered);
    out.ok = out.linkCount > 0 && /endgame-tier-list/.test(out.url2);
  } catch (e) { out.error = String(e.message || e); }
  try {
    const dir = path.join(app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'smoke');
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
  console.log(JSON.stringify(out));
  app.exit(out.ok ? 0 : 1);
}
