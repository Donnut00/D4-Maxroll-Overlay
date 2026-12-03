'use strict';
const { app, BaseWindow, WebContentsView, session, globalShortcut, Tray, Menu, ipcMain, screen, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { PREMIUM_SELECTOR, loadBlocker, findAdLabels, dismissMaxrollModal } = require('./adblock');
const { canReuseEngine } = require('./domain/adblock-cache-policy');
const TabSet = require('./domain/tab-set');
const { isHttpUrl } = require('./domain/web-url');
const { HOME_URL, bounded, parseConfigText, normalizeConfig, chooseStartUrl } = require('./domain/overlay-config');
const { MIN_WIDTH, MIN_HEIGHT, leftPreset, defaultBoundsFor, fitBounds: geometryFitBounds, snapRect, resizeGripBounds } = require('./domain/overlay-geometry');
const { decodeNavCommand, decodePanelCommand, decodeResizeCommand } = require('./domain/ipc-command');
const { shouldRetryFocus } = require('./domain/game-window-match');
const {
  recoveryHotkeyAvailable, clickThroughAvailable, effectiveOpacity, toggleAction,
  decideSetClickThrough, decideHide, decideShow, decideClickThroughToggle, panelOpenAllowed, decideWheelZoom,
} = require('./domain/overlay-lifecycle');
const { initWin32 } = require('./win32-game-window');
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

const TIERLISTS = [
  { id: 'endgame', label: 'Endgame', url: 'https://maxroll.gg/d4/tierlists/endgame-tier-list' },
  { id: 'bossing', label: 'Bossing', url: 'https://maxroll.gg/d4/tierlists/bossing-builds-tier-list' },
  { id: 'leveling', label: 'Leveling', url: 'https://maxroll.gg/d4/tierlists/leveling-tier-list' },
  { id: 'push', label: 'Push', url: 'https://maxroll.gg/d4/tierlists/push-tier-list' },
  { id: 'speedfarm', label: 'Speedfarm', url: 'https://maxroll.gg/d4/tierlists/speedfarming-tier-list' },
];
const TOOLBAR_H = 44;
const STRIP_H = 36;
const GRIP_SIZE = 20;
const ARGV = process.argv.slice(1);
const SMOKE = ARGV.includes('--smoke-test');
const DEVTOOLS = ARGV.includes('--devtools');
const PARTITION = SMOKE ? 'maxroll-smoke' : 'persist:maxroll';

let cfgPath, cfg;
let win, toolbar, content, grip, tray;
let resizeDrag, pendingStartUrl, startupView;
let tabSet, tabSession, tabUa;
const views = new Map();
let clickThrough = false, saveTimer = null, quitting = false;
let adblockStatus = 'off', adblockSource = null, blocker, blockerLoadedAt = 0, blockedCount = 0, stateTimer = null;
let recoveryHotkey = false, panelH = 0;
const failedHotkeys = [];

// ---------- config ----------
function loadConfig() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  let text;
  try { text = fs.readFileSync(cfgPath, 'utf8'); } catch (_) {}
  cfg = normalizeConfig(parseConfigText(text), { smoke: SMOKE });
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    Object.assign(cfg, TabSet.toConfig(tabSet));
    fs.writeFileSync(cfgPath + '.tmp', JSON.stringify(cfg, null, 2));
    fs.renameSync(cfgPath + '.tmp', cfgPath);
  } catch (e) { console.error('save config', e.message); }
}
function save() { if (!SMOKE && !quitting) { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); } }

// ---------- Diablo IV focus ----------
let gameWindow = null;
function focusGame() {
  gameWindow?.focusGame(cfg.gameWindowTitle, () => {
    const open = windowOpen();
    return shouldRetryFocus({ windowOpen: open, visible: open && isVisible(), clickThrough });
  });
}
function gameBounds() {
  const rect = gameWindow?.gameScreenRect(cfg.gameWindowTitle);
  if (!rect) return null;
  try { return screen.screenToDipRect(null, rect); } catch { return null; }
}
function snapToGame() {
  const game = cfg.snapToGame && gameBounds();
  if (!game) return;
  win.setBounds(fitBounds(snapRect(game)));
}

// ---------- helpers ----------
function defaultWorkArea() {
  const game = gameBounds();
  const display = game ? screen.getDisplayMatching(game) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return display.workArea;
}
function defaultBounds() { return defaultBoundsFor(defaultWorkArea()); }
function fitBounds(b) { return geometryFitBounds(b, r => screen.getDisplayMatching(r).workArea, defaultWorkArea); }
function windowOpen() { return !quitting && win && !win.isDestroyed(); }
function isVisible() { return windowOpen() && win.isVisible() && !win.isMinimized(); }
function chromeH() { return TOOLBAR_H + (tabSet.tabs.length > 1 ? STRIP_H : 0); }
function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  const top = chromeH(), extra = Math.max(0, Math.min(panelH, height - top));
  toolbar.setBounds({ x: 0, y: 0, width, height: top + extra });
  const rect = { x: 0, y: top, width, height: Math.max(0, height - top) };
  for (const { view } of views.values()) view.setBounds(rect);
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
    clickThrough, clickThroughAvailable: clickThroughAvailable({ tray: !!tray, recoveryHotkey }), loading: wc.isLoading(),
    adblock: cfg.adblock, adblockStatus, blockedCount,
    tabs: tabSet.tabs.map(t => ({
      id: t.id, title: TabSet.displayTitle(t) || new URL(t.url).pathname.split('/').filter(Boolean).pop() || 'Nuova scheda', renamed: !!t.name,
    })),
    activeId: tabSet.activeId,
  });
}
function loadUrl(u) {
  if (!isHttpUrl(u) || !windowOpen()) return;
  if (pendingStartUrl && content === startupView) { pendingStartUrl = u; return; }
  return loadTabUrl(content, u);
}
function loadTabUrl(view, u) {
  const wc = view.webContents;
  return wc.loadURL(u).catch(e => { if (!wc.isDestroyed() && e.code !== 'ERR_ABORTED') console.warn('loadURL', u, e.message); });
}
function goBack() { if (nav().canGoBack()) nav().goBack(); }
function goForward() { if (nav().canGoForward()) nav().goForward(); }
function goHome() { loadUrl(HOME_URL); }
function applyZoom(z) {
  cfg.zoomFactor = bounded(z, 0.3, 3, cfg.zoomFactor);
  content.webContents.setZoomFactor(cfg.zoomFactor);
  save(); sendState();
}
function applyOpacity() { if (win && !win.isDestroyed()) win.setOpacity(effectiveOpacity(clickThrough, cfg.opacity)); }
function setOpacity(o) { cfg.opacity = bounded(o, 0.35, 1, cfg.opacity); applyOpacity(); save(); sendState(); }

const overlayEffects = {
  closePanel, focusGame, snapToGame, applyOpacity, refreshTray, sendState,
  restore: () => win.restore(),
  show: () => win.show(),
  showInactive: () => win.showInactive(),
  hide: () => win.hide(),
  blur: () => win.blur(),
  setAlwaysOnTop: () => win.setAlwaysOnTop(true, 'screen-saver'),
  'setBackgroundThrottling(true)': () => content.webContents.setBackgroundThrottling(true),
  'setBackgroundThrottling(false)': () => content.webContents.setBackgroundThrottling(false),
  'setIgnoreMouseEvents(true,forward)': () => win.setIgnoreMouseEvents(true, { forward: true }),
  'setIgnoreMouseEvents(false)': () => win.setIgnoreMouseEvents(false),
  focusWindowAndContent: () => { win.focus(); content.webContents.focus(); },
  'setClickThrough(false,false)': () => setClickThrough(false, false),
};
/** @param {(keyof typeof overlayEffects)[]} effects */
function runOverlayEffects(effects) {
  for (const effect of effects) overlayEffects[effect]();
}
function showOverlay() {
  const open = !!windowOpen();
  const { effects } = decideShow({ windowOpen: open, minimized: open && win.isMinimized(), clickThrough });
  runOverlayEffects(effects);
}
function hideOverlay() {
  const { effects } = decideHide({ windowOpen: !!windowOpen(), clickThrough, tray: !!tray, recoveryHotkey });
  runOverlayEffects(effects);
}
function toggleOverlay() { if (toggleAction(!!isVisible()) === 'hide') hideOverlay(); else showOverlay(); }
function setClickThrough(on, refocus = true) {
  const open = !!windowOpen();
  const decision = decideSetClickThrough({
    on, refocus, windowOpen: open, visible: open && !on && refocus && !!isVisible(), tray: !!tray, recoveryHotkey,
  });
  if (!decision.apply) return;
  clickThrough = decision.clickThrough;
  resizeDrag = null;
  runOverlayEffects(decision.effects);
}
function toggleClickThrough(reveal) {
  // IPC toggles without showing a hidden overlay; hotkey and tray may reveal it.
  const { showFirst, requestedClickThrough } = decideClickThroughToggle({ visible: !reveal || !!isVisible(), clickThrough });
  if (showFirst) showOverlay();
  setClickThrough(requestedClickThrough);
}
function scrollPage(dir) {
  content.webContents.executeJavaScript(
    `window.scrollBy({top:${dir}*Math.round(window.innerHeight*0.8),behavior:'smooth'})`).catch(() => {});
}
function applyBounds(bounds) { win.setBounds(bounds); cfg.bounds = win.getBounds(); save(); }
function resetPosition() { applyBounds(defaultBounds()); }
function setSizePreset(fraction) {
  applyBounds(leftPreset(screen.getDisplayMatching(win.getBounds()).workArea, fraction));
}
function moveResizeGrip() {
  const next = resizeGripBounds(resizeDrag, screen.getCursorScreenPoint());
  const current = win.getBounds();
  if (Object.keys(next).some(key => next[key] !== current[key])) applyBounds(next);
}

// ---------- hotkeys ----------
function registerHotkeys() {
  const actions = {
    toggle: toggleOverlay, clickThrough: () => toggleClickThrough(true),
    back: goBack, forward: goForward, home: goHome,
    scrollUp: () => scrollPage(-1), scrollDown: () => scrollPage(1),
    opacityUp: () => setOpacity(cfg.opacity + 0.1), opacityDown: () => setOpacity(cfg.opacity - 0.1),
    tabNext: () => stepTab(1), tabPrev: () => stepTab(-1),
    tabNew: () => { if (!isVisible()) showOverlay(); newTab(); },
    tabDuplicate: () => { if (!isVisible()) showOverlay(); void duplicateTab(); },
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
    { label: 'Click-through', type: 'checkbox', checked: clickThrough, click: () => toggleClickThrough(true) },
    { label: 'AdBlock' + (adblockStatus === 'failed' ? ' (non disponibile)' : ''), type: 'checkbox',
      checked: cfg.adblock, enabled: adblockStatus !== 'loading', click: toggleAdblock },
    { type: 'separator' },
    { label: 'Tier list', submenu: tl },
    { label: 'Nuova scheda', enabled: tabSet.tabs.length < TabSet.MAX_TABS, click: () => { showOverlay(); newTab(); } },
    { label: 'Duplica scheda', enabled: tabSet.tabs.length < TabSet.MAX_TABS, click: () => { showOverlay(); void duplicateTab(); } },
    { type: 'separator' },
    { label: 'Dimensione', submenu: [['1/3', 1 / 3], ['1/2', 1 / 2], ['2/3', 2 / 3]]
      .map(([label, fraction]) => ({ label, click: () => setSizePreset(fraction) })) },
    { label: 'Disattiva audio', type: 'checkbox', checked: cfg.muteAudio, click: item => {
      cfg.muteAudio = item.checked;
      for (const { view } of views.values()) view.webContents.setAudioMuted(cfg.muteAudio);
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
    if (!canReuseEngine(!!blocker, blockerLoadedAt, Date.now(), adblockSource)) {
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
  if (windowOpen() && !wc.isDestroyed() && isHttpUrl(wc.getURL())) wc.reloadIgnoringCache();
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
  tabSession = session.fromPartition(PARTITION);
  tabUa = tabSession.getUserAgent().replace(/\sElectron\/\S+|\sd4-maxroll-overlay\/\S+|\sD4MaxrollOverlay\/\S+/gi, '');
  tabSession.setUserAgent(tabUa);
  content = createTabView(TabSet.activeTab(tabSet)).view;
  grip = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-grip.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  grip.setBackgroundColor('#00000000');
  toolbar.setBackgroundColor('#00000000');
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
    for (const { view } of views.values()) if (!view.webContents.isDestroyed()) view.webContents.close();
    views.clear();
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
  for (const restricted of [tabSession, session.defaultSession]) {
    restricted.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    restricted.setPermissionCheckHandler(() => false);
  }
  tabSession.on('will-download', e => e.preventDefault());
  twc.on('before-input-event', keyboardNav);
  twc.on('did-finish-load', () => { twc.send('init', { tierlists: TIERLISTS, homeUrl: HOME_URL, tabsMax: TabSet.MAX_TABS }); sendState(); });
  twc.loadFile(TOOLBAR_FILE).catch(e => console.error('Caricamento toolbar:', e.message));
  grip.webContents.loadFile(GRIP_FILE).catch(e => console.error('Caricamento grip:', e.message));
  if (DEVTOOLS) wc.openDevTools({ mode: 'detach' });
  applyOpacity();
}

function createTabView(tab) {
  const view = new WebContentsView({ webPreferences: { session: tabSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true } });
  view.webContents.setUserAgent(tabUa);
  view.webContents.setAudioMuted(cfg.muteAudio);
  const entry = { view, blocked: 0 };
  views.set(tab.id, entry);
  win.contentView.addChildView(view, 0);
  wireTab(tab.id, view);
  return entry;
}

function restoreDuplicateScroll(wc, url, scrollY) {
  const expectedUrl = new URL(url).href;
  let started = false;
  function cleanup() {
    wc.removeListener('did-start-navigation', onStart);
    wc.removeListener('did-fail-load', onFail);
    wc.removeListener('did-finish-load', onFinish);
  }
  function onStart(e) {
    if (!e.isMainFrame || e.isSameDocument) return;
    // The first navigation is the duplicate's own load; any later one cancels restoration.
    if (started || e.url !== expectedUrl) cleanup();
    started = true;
  }
  function onFail(_e, _code, _description, _url, isMainFrame) {
    if (isMainFrame) cleanup();
  }
  function onFinish() {
    cleanup();
    if (wc.getURL() !== expectedUrl) return;
    wc.executeJavaScript(`if (location.href === ${JSON.stringify(expectedUrl)}) window.scrollTo(0,${scrollY})`)
      .catch(() => { /* Best effort: the document may have navigated or closed. */ });
  }
  wc.on('did-start-navigation', onStart);
  wc.on('did-fail-load', onFail);
  wc.once('did-finish-load', onFinish);
}

function applyTabSet(next, { scrollY = 0, focus = false } = {}) {
  if (!windowOpen() || next === tabSet) return;
  const previous = views.get(tabSet.activeId);
  const switched = tabSet.activeId !== next.activeId;
  tabSet = next;
  const tab = TabSet.activeTab(next);
  const existing = views.get(tab.id);
  if (switched) {
    previous.blocked = blockedCount;
    previous.view.webContents.setBackgroundThrottling(true);
    previous.view.setVisible(false);
    const entry = existing ?? createTabView(tab);
    content = entry.view;
    content.setVisible(true);
    content.webContents.setBackgroundThrottling(!isVisible());
    content.webContents.setZoomFactor(cfg.zoomFactor);
    blockedCount = entry.blocked;
  }
  closePanel(); layout();
  cfg.lastUrl = tab.url;
  if (!existing) {
    const wc = content.webContents;
    if (scrollY) restoreDuplicateScroll(wc, tab.url, scrollY);
    loadTabUrl(content, tab.url);
  }
  if (focus && switched && isVisible() && !clickThrough) content.webContents.focus();
  save(); sendState(); refreshTray();
}
function newTab() { applyTabSet(TabSet.open(tabSet, HOME_URL), { focus: true }); }
async function duplicateTab() {
  if (!windowOpen() || tabSet.tabs.length >= TabSet.MAX_TABS) return;
  const source = content, url = TabSet.activeTab(tabSet).url;
  const wc = source.webContents;
  // executeJavaScript on a not-yet-navigated view can wait for its first load.
  const y = wc.getURL() ? await wc.executeJavaScript('window.scrollY').catch(() => 0) : 0;
  if (!windowOpen() || content !== source || TabSet.activeTab(tabSet).url !== url) return;
  const scrollY = Number.isFinite(y) ? Math.max(0, Math.round(y)) : 0;
  applyTabSet(TabSet.duplicate(tabSet), { scrollY, focus: true });
}
function closeTab(id) {
  if (!windowOpen()) return;
  const next = TabSet.close(tabSet, id);
  if (next === tabSet) return;
  applyTabSet(next, { focus: true });
  const entry = views.get(id);
  if (!entry) return;
  views.delete(id);
  win.contentView.removeChildView(entry.view);
  if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close();
}
function activateTab(id) {
  const previous = content;
  applyTabSet(TabSet.activate(tabSet, id));
  if (content !== previous) content.webContents.focus();
}
function stepTab(d) { applyTabSet(d > 0 ? TabSet.next(tabSet) : TabSet.prev(tabSet)); }
function commitTabs(next) {
  if (!windowOpen() || next === tabSet) return;
  tabSet = next;
  save();
  sendState();
}

function keyboardNav(e, input) {
    if (input.type !== 'keyDown' || !input.alt) return;
    if (input.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
    else if (input.key === 'ArrowRight') { e.preventDefault(); goForward(); }
}

function wireTab(id, view) {
  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (isHttpUrl(url)) loadTabUrl(view, url); return { action: 'deny' }; });
  for (const event of ['will-navigate', 'will-redirect']) wc.on(event, e => { if (e.isMainFrame && !isHttpUrl(e.url)) e.preventDefault(); });
  let documentId = 0, hookedDocument = 0;
  wc.on('did-start-navigation', e => {
    if (!e.isMainFrame || e.isSameDocument) return;
    if (view === content) { blockedCount = 0; closePanel(); sendState(); }
    else if (views.has(id)) views.get(id).blocked = 0;
  });
  const rememberPage = url => {
    if (isHttpUrl(url) && views.has(id)) {
      tabSet = TabSet.updateUrl(tabSet, id, url);
      if (view === content) cfg.lastUrl = url;
      save();
    }
    sendState();
  };
  wc.on('did-navigate', (_e, url) => rememberPage(url));
  wc.on('did-navigate-in-page', (_e, url, main) => {
    if (main) { rememberPage(url); if (view === content && !wc.isLoading()) applyMaxrollCosmetics(wc); }
  });
  wc.on('page-title-updated', (_e, title) => { tabSet = TabSet.updateTitle(tabSet, id, title); sendState(); });
  for (const ev of ['did-start-loading', 'did-stop-loading']) wc.on(ev, () => { if (view === content) sendState(); });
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
      const zoom = decideWheelZoom({
        windowOpen: !!windowOpen() && view === content, documentId: id, currentDocumentId: documentId, steps, zoomFactor: cfg.zoomFactor,
      });
      if (zoom !== null) applyZoom(zoom);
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
  wc.on('before-input-event', (e, input) => { if (view === content) keyboardNav(e, input); });
}

function isViewSender(e, view, url) {
  return windowOpen() && e.sender === view.webContents && e.senderFrame === e.sender.mainFrame && e.senderFrame?.url === url;
}
function setupIpc() {
  for (const channel of ['resize-start', 'resize-move', 'resize-end']) {
    ipcMain.on(channel, e => {
      if (!isViewSender(e, grip, GRIP_URL) || clickThrough) return;
      const command = decodeResizeCommand(channel);
      if (!command) return;
      if (command.type === 'resize-start' && isVisible() && !win.isMaximized()) {
        const bounds = win.getBounds();
        resizeDrag = { bounds, cursor: screen.getCursorScreenPoint(), area: screen.getDisplayMatching(bounds).workArea };
      } else if (command.type === 'resize-move' && resizeDrag) moveResizeGrip();
      else if (command.type === 'resize-end') resizeDrag = null;
    });
  }
  ipcMain.on('panel', (e, open, height) => {
    if (!isViewSender(e, toolbar, TOOLBAR_URL)) return;
    const command = decodePanelCommand(open, height);
    if (!command || (command.type === 'panel-open' && !panelOpenAllowed(clickThrough))) return;
    panelH = command.type === 'panel-close' ? 0 : command.height; layout();
  });
  ipcMain.on('nav', (e, a, arg) => {
    if (!isViewSender(e, toolbar, TOOLBAR_URL)) return;
    const command = decodeNavCommand(a, arg);
    if (!command) return;
    switch (command.type) {
      case 'back': goBack(); break; case 'forward': goForward(); break; case 'home': goHome(); break;
      case 'reload': content.webContents.reload(); break;
      case 'stop': content.webContents.stop(); break;
      case 'go': loadUrl(command.candidate); content.webContents.focus(); break;
      case 'zoom-in': applyZoom(cfg.zoomFactor + 0.1); break; case 'zoom-out': applyZoom(cfg.zoomFactor - 0.1); break;
      case 'zoom-reset': applyZoom(1); break;
      case 'opacity': setOpacity(command.opacity); break;
      case 'click-through': toggleClickThrough(false); break;
      case 'adblock': void toggleAdblock(); break;
      case 'tab-new': newTab(); break;
      case 'tab-duplicate': void duplicateTab(); break;
      case 'tab-close': closeTab(command.id); break;
      case 'tab-activate': activateTab(command.id); break;
      case 'tab-rename': if (!clickThrough) commitTabs(TabSet.rename(tabSet, command.id, command.name)); break;
      case 'tab-move': commitTabs(TabSet.move(tabSet, command.id, command.toIndex)); break;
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
    gameWindow = initWin32();
    setupIpc();
    tabSet = SMOKE ? TabSet.create(HOME_URL) : TabSet.fromConfig(cfg.restoreLastUrl ? cfg : {}, chooseStartUrl(cfg, isHttpUrl));
    if (!SMOKE) {
      pendingStartUrl = cfg.lastUrl = TabSet.activeTab(tabSet).url;
      if (!fs.existsSync(cfgPath)) saveNow();
    }
    createWindow();
    startupView = content;
    const hk = registerHotkeys();
    recoveryHotkey = recoveryHotkeyAvailable({ toggle: hk.toggle, clickThrough: hk.clickThrough });
    try { tray = new Tray(makeIcon().resize({ width: 16, height: 16 })); tray.on('double-click', toggleOverlay); refreshTray(); } catch (e) { console.warn('tray', e.message); }
    const adblockReady = setupAdblock(content.webContents.session);
    showOverlay();
    await adblockReady;
    if (!windowOpen()) return;
    if (SMOKE) await runSmoke(hk);
    else {
      const start = pendingStartUrl;
      pendingStartUrl = null;
      if (!startupView.webContents.isDestroyed()) loadTabUrl(startupView, start);
      startupView = null;
    }
  }).catch(e => {
    if (SMOKE) console.log(JSON.stringify({ ok: false, error: String(e) }));
    else console.error(e);
    app.exit(1);
  });
  app.on('before-quit', () => { quitting = true; if (saveTimer) saveNow(); });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); clearTimeout(stateTimer); gameWindow?.cancelFocusRetry(); });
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
  out.uiShots ??= [];
  const click = id => twc.executeJavaScript(`document.getElementById(${JSON.stringify(id)}).click()`);
  const shot = async (name, overContent) => {
    await delay(450);
    const ti = await twc.capturePage();
    const file = path.join(dir, `ui-${name}.png`);
    if (overContent) {
      const ci = await wc.capturePage();
      const ts = ti.getSize(), cs = ci.getSize();
      const scale = ts.width / win.getContentBounds().width, off = Math.round(chromeH() * scale);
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
    out.panelExpanded = toolbar.getBounds().height > chromeH();
    await click('opts'); await delay(200);
    out.panelCollapsed = toolbar.getBounds().height === chromeH();
    await click('ct'); await delay(150);
    await shot('clickthrough');
    await click('ct'); await delay(150);
  } catch (e) { out.uiShotsError = String(e.message || e); }
  win.setBounds(prev);
  await delay(250);
}
async function runTabsSmoke(delay, out) {
  const first = content, firstId = tabSet.activeId, twc = toolbar.webContents;
  const tabs = out.tabs = {};
  twc.on('console-message', e => { if (e.level === 'error') console.error('SMOKE toolbar:', e.message, e.lineNumber); });
  const bounds = win.getBounds();
  const wide = () => win.setSize(Math.max(720, bounds.width), bounds.height);
  const click = selector => twc.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).click()`);
  async function waitFor(check) {
    for (let i = 0; i < 80; i++) {
      if (await check()) return true;
      await delay(50);
    }
    return false;
  }
  const strip = (hidden, count) => twc.executeJavaScript(`document.getElementById('tabstrip').hidden === ${hidden} && document.querySelectorAll('#tabstrip .stab').length === ${count}`);
  const tabButton = (id, name) => `#tabstrip [data-id="${id}"] .stab-${name}`;
  tabs.initial = tabSet.tabs.length === 1 && views.size === 1 && first.getBounds().y === TOOLBAR_H && await strip(true, 1);
  await first.webContents.executeJavaScript('window.scrollTo(0,600)');
  wide();
  await click('#tab-dup');
  if (!await waitFor(() => content !== first)) throw new Error('Duplica scheda: nessuna nuova view');
  const dup = content, dupId = tabSet.activeId, wc = dup.webContents;
  if (wc.isLoading() || !wc.getURL()) await new Promise(resolve => wc.once('did-finish-load', resolve));
  const withoutHash = url => url.split('#')[0];
  tabs.duplicateUrl = wc.getURL();
  tabs.duplicate = dupId !== firstId && withoutHash(tabs.duplicateUrl) === withoutHash(out.url2)
    && dup.getBounds().y === TOOLBAR_H + STRIP_H && await waitFor(() => strip(false, 2));
  tabs.dupScrollY = await wc.executeJavaScript('window.scrollY');
  tabs.originalVisibility = await first.webContents.executeJavaScript('document.visibilityState');
  tabs.originalHidden = !first.getVisible() && tabs.originalVisibility === 'hidden';
  await click(tabButton(firstId, 'main'));
  const switched = await waitFor(() => content === first);
  const saved = TabSet.toConfig(tabSet);
  tabs.switched = switched && withoutHash(first.webContents.getURL()) === withoutHash(out.url2)
    && !dup.getVisible() && await wc.executeJavaScript('document.visibilityState') === 'hidden'
    && saved.tabs.length === 2 && saved.activeTab === 0;

  const firstMain = JSON.stringify(tabButton(firstId, 'main'));
  const renderedName = (title, renamed) => twc.executeJavaScript(`(() => {
    const main = document.querySelector(${firstMain});
    return main?.textContent === ${JSON.stringify(title)} && main.parentElement.classList.contains('renamed') === ${renamed};
  })()`);
  const beginRename = () => twc.executeJavaScript(`document.querySelector(${firstMain}).dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })); !!document.querySelector('.stab-edit')`);
  const finishRename = (name, key) => twc.executeJavaScript(`(() => {
    const input = document.querySelector('.stab-edit');
    if (!input) return false;
    ${name === undefined ? '' : `input.value = ${JSON.stringify(name)};`}
    ${key ? `input.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }));` : 'input.blur();'}
    return !document.querySelector('.stab-edit');
  })()`);
  const name = 'Build Barb', pageTitle = 'Titolo automatico';
  // Il campo a riga singola elimina il ritorno a capo già all'apertura dell'editor.
  const longTitle = 'Titolo automatico molto lungo per la scheda\nsenza rinomina manuale';
  first.webContents.emit('page-title-updated', {}, longTitle);
  let renames = 0;
  const countRename = (e, action) => { if (e.sender === twc && action === 'tab-rename') renames++; };
  ipcMain.on('nav', countRename);
  const confirmedUnchanged = await waitFor(() => renderedName(longTitle, false))
    && await beginRename() && await finishRename(undefined, 'Enter');
  await delay(100);
  ipcMain.off('nav', countRename);
  tabs.unchangedRename = confirmedUnchanged && renames === 0 && await renderedName(longTitle, false);
  const enteredName = await beginRename() && await finishRename(`  ${name}  `, 'Enter')
    && await waitFor(() => renderedName(name, true));
  first.webContents.emit('page-title-updated', {}, pageTitle);
  const keptName = await renderedName(name, true);
  const reset = await beginRename() && await finishRename('', 'Enter') && await waitFor(() => renderedName(pageTitle, false));
  const openedEdit = await beginRename();
  sendState();
  const cancelled = openedEdit && await finishRename('Scartato', 'Escape') && await renderedName(pageTitle, false);
  await click('#ct');
  const ctBlocked = await waitFor(() => clickThrough) && !await beginRename();
  await twc.executeJavaScript(`window.overlay.nav('tab-rename', { id: ${firstId}, name: 'Bloccato' })`);
  await click('#ct');
  const ctGuard = await waitFor(() => !clickThrough) && TabSet.activeTab(tabSet).name === '';
  twc.focus();
  const savedOnBlur = await beginRename() && await finishRename(name) && await waitFor(() => renderedName(name, true));
  tabs.renamed = enteredName && keptName && reset && cancelled && ctBlocked && ctGuard && savedOnBlur;
  if (!tabs.renamed) console.error('SMOKE rename', { enteredName, keptName, reset, cancelled, ctBlocked, ctGuard, savedOnBlur });

  const domOrder = ids => twc.executeJavaScript(`JSON.stringify([...document.querySelectorAll('#tabstrip .stab')].map(tab => +tab.dataset.id)) === '${JSON.stringify(ids)}'`);
  const pointer = (selector, type, x) => twc.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(
    new PointerEvent(${JSON.stringify(type)}, { bubbles: true, pointerId: 7, button: 0, clientX: ${x} }))`);
  const indicator = () => twc.executeJavaScript("document.getElementById('tab-drop')?.hidden === false");
  const dragSource = tabButton(dupId, 'main');
  const dragX = await twc.executeJavaScript(`document.querySelector(${JSON.stringify(dragSource)}).getBoundingClientRect().left + 20`);
  let moves = 0;
  const countMove = (e, action) => { if (e.sender === twc && action === 'tab-move') moves++; };
  ipcMain.on('nav', countMove);
  await pointer(tabButton(dupId, 'x'), 'pointerdown', dragX);
  await pointer('#tabstrip', 'pointermove', dragX - 100);
  const ignoredClose = !await indicator();
  await pointer('#tabstrip', 'pointerup', dragX - 100);
  await pointer(dragSource, 'pointerdown', dragX);
  await pointer('#tabstrip', 'pointermove', dragX - 5);
  const belowThreshold = !await indicator();
  await pointer('#tabstrip', 'pointerup', dragX - 5);
  const pointerClick = selector => twc.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(
    new MouseEvent('click', { bubbles: true, detail: 1 }))`);
  await pointerClick(dragSource);
  const clickActivated = await waitFor(() => content === dup);
  await click(tabButton(firstId, 'main'));
  const backToFirst = await waitFor(() => content === first);
  await pointer(dragSource, 'pointerdown', dragX);
  await pointer('#tabstrip', 'pointermove', dragX - 100);
  sendState();
  const duringDrag = await indicator() && await domOrder([firstId, dupId]) && tabSet.tabs[0].id === firstId;
  await pointer('#tabstrip', 'pointercancel', dragX - 100);
  const cancelledDrag = !await indicator() && await domOrder([firstId, dupId]);
  await pointer(dragSource, 'pointerdown', dragX);
  await pointer('#tabstrip', 'pointermove', dragX - 150);
  const noMoveBeforeDrop = await indicator() && moves === 0;
  await pointer('#tabstrip', 'pointerup', dragX - 150);
  await pointerClick(dragSource);
  const reordered = await waitFor(() => domOrder([dupId, firstId]));
  ipcMain.off('nav', countMove);
  tabs.moved = ignoredClose && belowThreshold && clickActivated && backToFirst && duringDrag && cancelledDrag
    && noMoveBeforeDrop && moves === 1 && reordered && tabSet.tabs[1].id === firstId
    && tabSet.activeId === firstId && content === first && views.size === 2 && views.get(dupId)?.view === dup;
  if (!tabs.moved) console.error('SMOKE drag', { ignoredClose, belowThreshold, clickActivated, duringDrag, cancelledDrag, moves, reordered });
  const ordered = TabSet.toConfig(tabSet);
  const restored = TabSet.fromConfig(ordered, HOME_URL);
  tabs.persisted = ordered.activeTab === 1 && ordered.tabNames[0] === '' && ordered.tabNames[1] === name
    && JSON.stringify(TabSet.toConfig(restored)) === JSON.stringify(ordered);

  win.setSize(480, 640);
  await delay(450);
  const dir = path.join(app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'smoke');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'ui-tabs-480.png');
  fs.writeFileSync(file, (await twc.capturePage()).toPNG());
  out.uiShots = [file];
  // Restore the original order before the existing close checks.
  await twc.executeJavaScript(`window.overlay.nav('tab-move', { id: ${firstId}, toIndex: 0 });
    window.overlay.nav('tab-rename', { id: ${firstId}, name: '' })`);
  await waitFor(() => domOrder([firstId, dupId]));
  await click('#quick-menu');
  tabs.compactMenu = await waitFor(() => twc.executeJavaScript(
    "!document.getElementById('menu').hidden && ['menu-tab-new','menu-tab-duplicate'].every(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.bottom <= innerHeight; })"));
  await click('#menu-tab-new');
  tabs.newHome = await waitFor(() => tabSet.tabs.length === 3 && content.webContents.getURL() === HOME_URL);
  wide();
  for (let n = 4; n <= TabSet.MAX_TABS; n++) {
    await click('#tab-new');
    if (!await waitFor(() => tabSet.tabs.length === n)) break;
  }
  const atMax = tabSet;
  newTab();
  tabs.cap = tabSet === atMax && tabSet.tabs.length === TabSet.MAX_TABS && await waitFor(() => twc.executeJavaScript(
    "['tab-new','tab-dup','menu-tab-new','menu-tab-duplicate'].every(id => document.getElementById(id).disabled)"));
  const closed = [...views.values()].filter(entry => entry.view !== first).map(entry => entry.view.webContents);
  for (const { id } of tabSet.tabs.slice(1).reverse()) {
    await click(tabButton(id, 'x'));
    if (!await waitFor(async () => !tabSet.tabs.some(t => t.id === id) && await strip(tabSet.tabs.length < 2, tabSet.tabs.length))) break;
  }
  tabs.closed = content === first && views.size === 1 && first.getBounds().y === TOOLBAR_H
    && await strip(true, 1) && await waitFor(() => closed.every(w => w.isDestroyed()));
  win.setBounds(bounds);
  return tabs.initial && tabs.duplicate && tabs.originalHidden && tabs.switched && tabs.compactMenu && tabs.newHome && tabs.cap && tabs.closed
    && tabs.unchangedRename && tabs.renamed && tabs.moved && tabs.persisted;
}
async function runSmoke(hotkeys) {
  const wc = content.webContents;
  showOverlay();
  const out = { ok: false, adblock: adblockStatus, adblockSource, koffi: !!gameWindow, hotkeys };
  const deadline = setTimeout(() => { console.log(JSON.stringify({ ...out, ok: false, error: 'Timeout smoke test' })); app.exit(1); }, 90000);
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
    out.tabsOk = await runTabsSmoke(delay, out);
    out.ok = out.linkCount > 0 && out.url2 === TIERLISTS[0].url && out.blockedCount > 0 && !modal.visible && modal.dismissed > 0 && out.ctrlWheelZoom && out.toolbarFitsMinimum && out.contentIsolated && out.scrollUnlocked && out.clickThroughRecovered && out.adblockToggle && !out.premiumStripVisible && !out.adSlotVisible && out.registeredAll && out.koffi && out.tabsOk;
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
