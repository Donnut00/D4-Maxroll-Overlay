'use strict';
const $ = (id) => document.getElementById(id);
const nav = (a, b) => window.overlay.nav(a, b);

for (const [id, act] of [['back', 'back'], ['forward', 'forward'], ['home', 'home'], ['reload', 'reload'],
  ['zout', 'zoom-out'], ['zin', 'zoom-in'], ['zval', 'zoom-reset'], ['ct', 'click-through'], ['hide', 'hide'], ['adblock', 'adblock']])
  $(id).addEventListener('click', () => nav(act));

let armed = false, armTimer = null;
$('quit').addEventListener('click', () => {
  if (armed) return nav('quit');
  armed = true; $('quit').classList.add('arm'); $('quit').textContent = '?';
  armTimer = setTimeout(() => { armed = false; $('quit').classList.remove('arm'); $('quit').textContent = '✕'; }, 2500);
});

$('url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { nav('go', $('url').value); e.target.blur(); } });
$('url').addEventListener('focus', (e) => e.target.select());
$('opacity').addEventListener('input', (e) => nav('opacity', e.target.valueAsNumber));
$('quick-menu').addEventListener('change', (e) => { if (e.target.value) nav('go', e.target.value); e.target.selectedIndex = 0; });

window.overlay.onInit(({ tierlists }) => {
  const q = $('quick'); q.textContent = '';
  const menu = $('quick-menu'); menu.options.length = 1;
  for (const t of tierlists) {
    menu.add(new Option(t.label, t.url));
    const b = document.createElement('button');
    b.className = 'q'; b.textContent = t.label; b.title = 'Tier list ' + t.label;
    b.addEventListener('click', () => nav('go', t.url));
    q.appendChild(b);
  }
});

window.overlay.onState((s) => {
  $('back').disabled = !s.canGoBack;
  $('forward').disabled = !s.canGoForward;
  if (document.activeElement !== $('url')) $('url').value = s.url || '';
  $('url').title = s.title || '';
  $('zval').textContent = Math.round(s.zoom * 100) + '%';
  $('opacity').value = s.opacity;
  $('ct').disabled = $('hide').disabled = !s.clickThroughAvailable;
  $('ct').classList.toggle('on', s.clickThrough);
  $('ct').setAttribute('aria-pressed', s.clickThrough);
  const ad = $('adblock');
  ad.disabled = s.adblockStatus === 'loading';
  ad.classList.toggle('on', s.adblockStatus === 'on');
  ad.setAttribute('aria-pressed', s.adblock);
  ad.textContent = s.adblockStatus === 'on' ? `AdBlock ${s.blockedCount > 999 ? '999+' : s.blockedCount}`
    : s.adblockStatus === 'failed' ? 'AdBlock !' : s.adblockStatus === 'loading' ? 'AdBlock …' : 'AdBlock';
  ad.title = s.adblockStatus === 'on' ? `AdBlock: ${s.blockedCount} richieste bloccate in questa pagina`
    : s.adblockStatus === 'failed' ? 'AdBlock non disponibile' : s.adblockStatus === 'loading' ? 'Caricamento AdBlock' : 'AdBlock disattivato';
  document.body.classList.toggle('ct', s.clickThrough);
  $('reload').textContent = s.loading ? '…' : '⟳';
});
