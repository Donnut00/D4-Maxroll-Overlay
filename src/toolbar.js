'use strict';
const $ = (id) => document.getElementById(id);
const nav = (a, b) => window.overlay.nav(a, b);
const setIcon = (svgId, name) => $(svgId).querySelector('use').setAttribute('href', '#i-' + name);

let tiers = [], homeUrl = '', state = {}, mode = null, tabsMax;
const SHORT = { endgame: 'End', bossing: 'Boss', leveling: 'Lvl', push: 'Push', speedfarm: 'Farm' };

// ---------- azioni semplici ----------
for (const [id, act] of [['back', 'back'], ['forward', 'forward'], ['home', 'home'],
  ['zout', 'zoom-out'], ['zin', 'zoom-in'], ['zval', 'zoom-reset'], ['ct', 'click-through'], ['hide', 'hide'],
  ['adblock', 'adblock'], ['adsw', 'adblock'], ['tab-new', 'tab-new'], ['tab-dup', 'tab-duplicate']])
  $(id).addEventListener('click', () => nav(act));
$('reload').addEventListener('click', () => nav(state.loading ? 'stop' : 'reload'));

let armed = false, armTimer = null;
function disarm() {
  armed = false; clearTimeout(armTimer);
  const q = $('quit');
  q.classList.remove('arm');
  q.title = 'Chiudi l\'overlay (clicca due volte)'; q.setAttribute('aria-label', 'Chiudi l\'overlay');
}
$('quit').addEventListener('click', () => {
  if (armed) return nav('quit');
  armed = true;
  const q = $('quit');
  q.classList.add('arm'); q.title = 'Clicca di nuovo per chiudere'; q.setAttribute('aria-label', 'Clicca di nuovo per chiudere');
  armTimer = setTimeout(disarm, 2500);
});

// ---------- pannello / menu (la view si estende in altezza tramite IPC) ----------
function showMode(next) {
  mode = next;
  const panel = $('panel'), menu = $('menu'), scrim = $('scrim');
  scrim.hidden = !next;
  panel.hidden = next !== 'opts';
  menu.hidden = next !== 'menu';
  $('opts').setAttribute('aria-expanded', String(next === 'opts'));
  $('quick-menu').setAttribute('aria-expanded', String(next === 'menu'));
}
function openMode(next) {
  showMode(next);
  const el = next === 'opts' ? $('panel') : $('menu');
  // altezza naturale + bordo + margini sopra (6) e sotto (8)
  window.overlay.panel(true, el.scrollHeight + 2 + 48);
  if (next === 'opts') $('panel').focus({ preventScroll: true });
  else (document.querySelector('#menu [aria-current=page]') || document.querySelector('#menu .item'))?.focus();
}
function closeMode(restoreFocus) {
  if (!mode) return;
  const was = mode;
  showMode(null);
  window.overlay.panel(false, 0);
  $('url-err').hidden = true; $('url').removeAttribute('aria-invalid');
  if (restoreFocus) (was === 'opts' ? $('opts') : $('quick-menu')).focus();
}
$('opts').addEventListener('click', () => (mode === 'opts' ? closeMode(false) : openMode('opts')));
$('quick-menu').addEventListener('click', () => (mode === 'menu' ? closeMode(false) : openMode('menu')));
$('scrim').addEventListener('pointerdown', (e) => { if (e.target === $('scrim')) closeMode(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mode) { e.preventDefault(); closeMode(true); } });
window.addEventListener('resize', () => { if (mode === 'menu' && innerWidth >= 640) closeMode(false); });
window.overlay.onPanelClose(() => { showMode(null); $('url-err').hidden = true; });

// ---------- indirizzo ----------
function normalizeInput(txt) {
  txt = txt.trim();
  if (!txt) return null;
  if (/^https?:\/\//i.test(txt)) { try { return ['http:', 'https:'].includes(new URL(txt).protocol) ? txt : null; } catch { return null; } }
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(txt)) return 'https://' + txt;
  return null;
}
$('url').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const ok = normalizeInput($('url').value);
  $('url-err').hidden = !!ok;
  if (ok) { $('url').removeAttribute('aria-invalid'); nav('go', $('url').value); closeMode(false); }
  else $('url').setAttribute('aria-invalid', 'true');
});
$('url').addEventListener('input', () => { $('url-err').hidden = true; $('url').removeAttribute('aria-invalid'); });
$('url').addEventListener('focus', (e) => e.target.select());
function fillSlider() {
  const o = $('opacity'), p = (o.valueAsNumber - o.min) / (o.max - o.min) * 100;
  o.style.setProperty('--p', p + '%');
}
$('opacity').addEventListener('input', (e) => {
  $('opacity-val').textContent = Math.round(e.target.valueAsNumber * 100) + '%';
  fillSlider();
  nav('opacity', e.target.valueAsNumber);
});

// ---------- tier list ----------
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name); svg.appendChild(use);
  return svg;
}
window.overlay.onInit(({ tierlists, homeUrl: hub, tabsMax: max }) => {
  tiers = tierlists; homeUrl = hub || ''; tabsMax = max;
  const q = $('quick'); q.querySelectorAll('.tab:not(#home)').forEach(n => n.remove());
  const menu = $('menu'); menu.textContent = '';
  const addItem = (label, title, url, iconName) => {
    const b = document.createElement('button');
    b.className = 'btn item'; b.setAttribute('role', 'menuitem'); b.dataset.url = url;
    if (iconName) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'ic');
      const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + iconName); s.appendChild(u); b.appendChild(s); }
    b.appendChild(document.createTextNode(label));
    b.addEventListener('click', () => { nav('go', url); closeMode(false); });
    menu.appendChild(b);
  };
  addItem('Hub tier list', '', homeUrl, 'house');
  for (const t of tierlists) {
    const b = document.createElement('button');
    b.className = 'btn tab'; b.dataset.url = t.url;
    b.title = 'Tier list ' + t.label; b.setAttribute('aria-label', 'Tier list ' + t.label);
    const f = document.createElement('span'); f.className = 'full'; f.textContent = t.label;
    const s = document.createElement('span'); s.className = 'short'; s.textContent = SHORT[t.id] || t.label;
    b.append(f, s);
    b.addEventListener('click', () => nav('go', t.url));
    q.appendChild(b);
    addItem(t.label, '', t.url);
  }
  for (const [action, label, name] of [['tab-new', 'Nuova scheda', 'plus'], ['tab-duplicate', 'Duplica scheda', 'copy-simple']]) {
    const b = document.createElement('button');
    b.id = `menu-${action}`;
    b.className = 'btn item'; b.setAttribute('role', 'menuitem');
    b.append(icon(name), label);
    b.addEventListener('click', () => { nav(action); closeMode(false); });
    menu.appendChild(b);
  }
  render();
});

// ---------- stato ----------
function renderTabs({ tabs, activeId }) {
  const strip = $('tabstrip');
  strip.hidden = tabs.length < 2;
  document.body.classList.toggle('has-tabs', !strip.hidden);
  for (const id of ['tab-new', 'tab-dup', 'menu-tab-new', 'menu-tab-duplicate']) $(id).disabled = tabs.length >= tabsMax;
  const children = [...strip.children];
  if (children.length !== tabs.length || tabs.some((tab, i) => String(tab.id) !== children[i].dataset.id)) {
    strip.replaceChildren(...tabs.map(({ id }) => {
      const tab = document.createElement('div');
      tab.className = 'stab'; tab.dataset.id = id;
      tab.setAttribute('role', 'tab');
      const main = document.createElement('button'), close = document.createElement('button');
      main.className = 'btn stab-main'; close.className = 'btn stab-x';
      main.addEventListener('click', () => nav('tab-activate', id));
      close.addEventListener('click', () => nav('tab-close', id));
      close.setAttribute('aria-label', 'Chiudi scheda'); close.title = 'Chiudi scheda';
      close.appendChild(icon('x'));
      tab.append(main, close);
      return tab;
    }));
  }
  tabs.forEach(({ id, title }, i) => {
    const tab = strip.children[i], main = tab.firstElementChild;
    tab.setAttribute('aria-selected', String(id === activeId));
    main.title = main.textContent = title;
  });
}
function render() {
  const s = state;
  if (!s || s.url === undefined) return;
  const { hub, tier: cur, kind } = TierSelection.selectTier(s.url, tiers, homeUrl);
  const menuUrl = cur ? cur.url : kind === 'hub' ? homeUrl : null;
  const mark = (el, on) => { if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); };
  mark($('home'), hub);
  for (const b of $('quick').querySelectorAll('.tab:not(#home)')) mark(b, !!cur && b.dataset.url === cur.url);
  for (const b of $('menu').children) mark(b, b.dataset.url === menuUrl);
  $('quick-menu-label').textContent = cur ? cur.label : 'Tier list';
}
window.overlay.onState((s) => {
  state = s;
  renderTabs(s);
  $('back').disabled = !s.canGoBack;
  $('forward').disabled = !s.canGoForward;
  if (document.activeElement !== $('url')) $('url').value = s.url || '';
  $('zval').textContent = Math.round(s.zoom * 100) + '%';
  $('opacity').value = s.opacity; fillSlider();
  $('opacity-val').textContent = Math.round(s.opacity * 100) + '%';
  $('ct').disabled = $('hide').disabled = !s.clickThroughAvailable;
  $('ct').setAttribute('aria-checked', String(s.clickThrough));
  // AdBlock: chip nella barra + interruttore nel pannello
  const st = s.adblockStatus, chip = $('adblock');
  const kind = st === 'on' ? 'on' : st === 'failed' ? 'failed' : st === 'loading' ? 'loading' : 'off';
  chip.classList.remove('on', 'off', 'failed', 'loading'); chip.classList.add(kind);
  chip.disabled = st === 'loading';
  chip.setAttribute('aria-pressed', String(s.adblock));
  setIcon('adblock-ic', kind === 'on' ? 'shield-check' : kind === 'off' ? 'shield-slash' : kind === 'failed' ? 'warning' : 'shield');
  const n = s.blockedCount > 999 ? '999+' : String(s.blockedCount || 0);
  $('adblock-count').textContent = kind === 'loading' ? '…' : n;
  const msg = kind === 'on' ? `AdBlock attivo: ${n} richieste bloccate. Clic per disattivare`
    : kind === 'failed' ? 'AdBlock non disponibile. Clic per riprovare' : kind === 'loading' ? 'Caricamento AdBlock' : 'AdBlock disattivato. Clic per attivare';
  chip.title = msg; chip.setAttribute('aria-label', msg);
  $('adsw').setAttribute('aria-checked', String(!!s.adblock));
  $('adsw').disabled = st === 'loading';
  document.body.classList.toggle('ct', !!s.clickThrough);
  document.body.classList.toggle('loading', !!s.loading);
  const rl = $('reload');
  setIcon('reload', s.loading ? 'x' : 'arrow-clockwise');
  rl.querySelector('use'); // icona
  rl.title = rl.ariaLabel = s.loading ? 'Interrompi caricamento' : 'Ricarica';
  render();
});
