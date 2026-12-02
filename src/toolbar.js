'use strict';
const $ = (id) => document.getElementById(id);
const nav = (a, b) => window.overlay.nav(a, b);

for (const [id, act] of [['back', 'back'], ['forward', 'forward'], ['home', 'home'], ['reload', 'reload'],
  ['zout', 'zoom-out'], ['zin', 'zoom-in'], ['zval', 'zoom-reset'], ['ct', 'click-through'], ['hide', 'hide']])
  $(id).addEventListener('click', () => nav(act));

let armed = false, armTimer = null;
$('quit').addEventListener('click', () => {
  if (armed) return nav('quit');
  armed = true; $('quit').classList.add('arm'); $('quit').textContent = '?';
  armTimer = setTimeout(() => { armed = false; $('quit').classList.remove('arm'); $('quit').textContent = '✕'; }, 2500);
});

$('url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { nav('go', $('url').value); e.target.blur(); } });
$('url').addEventListener('focus', (e) => e.target.select());
$('opacity').addEventListener('input', (e) => nav('opacity', e.target.value));

window.overlay.onInit(({ tierlists }) => {
  const q = $('quick'); q.textContent = '';
  for (const t of tierlists) {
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
  if (document.activeElement !== $('opacity')) $('opacity').value = s.opacity;
  $('ct').classList.toggle('on', s.clickThrough);
  document.body.classList.toggle('ct', s.clickThrough);
  $('reload').textContent = s.loading ? '…' : '⟳';
});
