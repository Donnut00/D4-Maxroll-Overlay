'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const {
  HOME_URL, DEFAULTS, parseConfigText, normalizeConfig, loadConfigFromText, chooseStartUrl,
} = require('../src/domain/overlay-config.js');

const HK = DEFAULTS.hotkey;
/** @param {string} t */
const load = (t, smoke = false) => loadConfigFromText(t, { smoke });
/** @param {unknown} v */
const fakeIsHttpUrl = (v) => typeof v === 'string' && /^https?:\/\//.test(v);

// ---------- decodifica del testo ----------
test('testo assente, vuoto o JSON rotto => default completi', () => {
  for (const t of [undefined, '', '{', 'not json', '{"opacity":']) {
    assert.deepEqual(loadConfigFromText(t), DEFAULTS, String(t));
  }
});

test('radici non oggetto (array, null, numero, stringa, bool) => default', () => {
  for (const t of ['[]', '[1,2]', 'null', '42', '"x"', 'true']) {
    assert.deepEqual(load(t), DEFAULTS, t);
  }
  assert.deepEqual(parseConfigText('[1]'), {});
  assert.deepEqual(parseConfigText('{"a":1}'), { a: 1 });
});

test('normalizeConfig accetta direttamente valori non oggetto', () => {
  for (const v of [undefined, null, 5, 'x', [], [1]]) assert.deepEqual(normalizeConfig(v), DEFAULTS);
});

test('il risultato non condivide hotkey con DEFAULTS (fuori da smoke)', () => {
  const cfg = /** @type {{hotkey: object}} */ (load('{}'));
  assert.notEqual(cfg.hotkey, HK);
  assert.deepEqual(cfg.hotkey, HK);
});

test('config conserva URL e indice delle schede, anche nelle vecchie config con hotkey parziali', () => {
  const tabs = [HOME_URL, 'https://example.org/a', 'https://example.org/a'];
  const cfg = normalizeConfig({ tabs, activeTab: 2, hotkey: { toggle: 'Alt+X' } });
  assert.deepEqual(cfg.tabs, tabs);
  assert.equal(cfg.activeTab, 2);
  const hotkey = /** @type {Record<string, unknown>} */ (cfg.hotkey);
  for (const [name, accelerator] of Object.entries({
    tabNext: 'CommandOrControl+Shift+.', tabPrev: 'CommandOrControl+Shift+,',
    tabNew: 'CommandOrControl+Shift+T', tabDuplicate: 'CommandOrControl+Shift+D',
  })) {
    assert.equal(hotkey[name], accelerator);
  }
  assert.equal(hotkey.toggle, 'Alt+X');
  assert.equal(new Set(Object.values(HK)).size, Object.keys(HK).length);
});

// ---------- hotkey ----------
test('hotkey parziali: unite ai default', () => {
  const cfg = /** @type {{hotkey: Record<string, unknown>}} */ (load('{"hotkey":{"toggle":"Alt+X"}}'));
  assert.deepEqual(cfg.hotkey, { ...HK, toggle: 'Alt+X' });
});

test('hotkey malformate: falsy/bool/numero => default; valori non stringa NON validati', () => {
  for (const h of ['null', '0', '""', 'false', '5', 'true']) {
    assert.deepEqual(/** @type {any} */ (load(`{"hotkey":${h}}`)).hotkey, HK, h);
  }
  // sospetto congelato: nessuna validazione dei valori
  assert.deepEqual(/** @type {any} */ (load('{"hotkey":{"toggle":5,"back":null,"home":{"a":1}}}')).hotkey,
    { ...HK, toggle: 5, back: null, home: { a: 1 } });
  // chiavi hotkey sconosciute conservate
  assert.equal(/** @type {any} */ (load('{"hotkey":{"extra":"Z"}}')).hotkey.extra, 'Z');
});

test('SOSPETTO congelato: hotkey stringa/array viene spalmata per indici', () => {
  assert.deepEqual(/** @type {any} */ (load('{"hotkey":"ab"}')).hotkey, { ...HK, 0: 'a', 1: 'b' });
  assert.deepEqual(/** @type {any} */ (load('{"hotkey":["q"]}')).hotkey, { ...HK, 0: 'q' });
});

// ---------- chiavi extra ----------
test('chiavi sconosciute conservate (anche annidate)', () => {
  const cfg = /** @type {any} */ (load('{"foo":{"a":[1,2]},"bar":null,"opacity":0.5}'));
  assert.deepEqual(cfg.foo, { a: [1, 2] });
  assert.equal(cfg.bar, null);
  assert.equal(cfg.opacity, 0.5);
});

test('chiavi note non normalizzate passano invariate: bounds, lastUrl', () => {
  const cfg = /** @type {any} */ (load('{"bounds":{"x":1.5,"y":"a"},"lastUrl":7}'));
  assert.deepEqual(cfg.bounds, { x: 1.5, y: 'a' });
  assert.equal(cfg.lastUrl, 7);
});

// ---------- opacity / zoom ----------
test('opacity: clamp 0.35..1 e arrotondamento a 2 decimali', () => {
  const op = (/** @type {string} */ v) => /** @type {any} */ (load(`{"opacity":${v}}`)).opacity;
  assert.equal(op('0'), 0.35);
  assert.equal(op('-5'), 0.35);
  assert.equal(op('7'), 1);
  assert.equal(op('0.5'), 0.5);
  assert.equal(op('0.456'), 0.46);
  assert.equal(op('0.354'), 0.35);
});

test('zoomFactor: clamp 0.3..3 e arrotondamento a 2 decimali', () => {
  const z = (/** @type {string} */ v) => /** @type {any} */ (load(`{"zoomFactor":${v}}`)).zoomFactor;
  assert.equal(z('0'), 0.3);
  assert.equal(z('99'), 3);
  assert.equal(z('1.234'), 1.23);
  assert.equal(z('2.999'), 3);
});

test('stringhe numeriche per opacity/zoom RIFIUTATE => default (non coerce)', () => {
  assert.equal(/** @type {any} */ (load('{"opacity":"0.5"}')).opacity, 1);
  assert.equal(/** @type {any} */ (load('{"zoomFactor":"2"}')).zoomFactor, 1);
});

test('opacity/zoom non numerici (null, bool, array, oggetto) => default', () => {
  for (const v of ['null', 'true', 'false', '[0.5]', '{}', '"x"']) {
    const cfg = /** @type {any} */ (load(`{"opacity":${v},"zoomFactor":${v}}`));
    assert.equal(cfg.opacity, 1, v);
    assert.equal(cfg.zoomFactor, 1, v);
  }
});

test('NaN / Infinity (non esprimibili in JSON, via normalizeConfig) => default; 1e999 in JSON => Infinity => default', () => {
  const a = /** @type {any} */ (normalizeConfig({ opacity: NaN, zoomFactor: Infinity }));
  assert.equal(a.opacity, 1);
  assert.equal(a.zoomFactor, 1);
  const b = /** @type {any} */ (normalizeConfig({ opacity: -Infinity, zoomFactor: NaN }));
  assert.equal(b.opacity, 1);
  assert.equal(b.zoomFactor, 1);
  const c = /** @type {any} */ (load('{"opacity":1e999,"zoomFactor":-1e999}'));
  assert.equal(c.opacity, 1);
  assert.equal(c.zoomFactor, 1);
});

// ---------- adblock / muteAudio ----------
test('adblock e muteAudio: solo il booleano false disattiva', () => {
  for (const v of ['false']) {
    const cfg = /** @type {any} */ (load(`{"adblock":${v},"muteAudio":${v}}`));
    assert.equal(cfg.adblock, false);
    assert.equal(cfg.muteAudio, false);
  }
  for (const v of ['0', '""', 'null', '"false"', '[]', '{}', 'true', '1']) {
    const cfg = /** @type {any} */ (load(`{"adblock":${v},"muteAudio":${v}}`));
    assert.equal(cfg.adblock, true, v);
    assert.equal(cfg.muteAudio, true, v);
  }
});

// ---------- gameWindowTitle ----------
test('gameWindowTitle: trim, vuoto/spazi/NUL/non stringa => default', () => {
  const t = (/** @type {unknown} */ v) => /** @type {any} */ (normalizeConfig({ gameWindowTitle: v })).gameWindowTitle;
  assert.equal(t('  Diablo IV  '), 'Diablo IV');
  assert.equal(t('\t My Game\n'), 'My Game');
  assert.equal(t(''), 'Diablo IV');
  assert.equal(t('   '), 'Diablo IV');
  assert.equal(t('a\0b'), 'Diablo IV');
  assert.equal(t(' a\0 '), 'Diablo IV');
  assert.equal(t(5), 'Diablo IV');
  assert.equal(t(null), 'Diablo IV');
  assert.equal(t('Diablo IV'), 'Diablo IV');
});

test('gameWindowTitle: "\\0" in JSON (\\u0000) rilevato', () => {
  assert.equal(/** @type {any} */ (load('{"gameWindowTitle":"x\\u0000y"}')).gameWindowTitle, 'Diablo IV');
});

// ---------- restoreLastUrl / snapToGame: nessuna normalizzazione (truthiness a valle) ----------
test('restoreLastUrl e snapToGame passano invariati (la truthiness è a valle)', () => {
  for (const v of ['0', '""', 'null', '1', '"no"', '[]']) {
    const cfg = /** @type {any} */ (load(`{"restoreLastUrl":${v},"snapToGame":${v}}`));
    assert.deepEqual(cfg.restoreLastUrl, JSON.parse(v), v);
    assert.deepEqual(cfg.snapToGame, JSON.parse(v), v);
  }
  const d = /** @type {any} */ (load('{}'));
  assert.equal(d.restoreLastUrl, true);
  assert.equal(d.snapToGame, false);
});

// ---------- smoke ----------
test('override smoke: valori forzati, resto conservato', () => {
  const cfg = /** @type {any} */ (load(JSON.stringify({
    adblock: false, bounds: { x: 1, y: 2, width: 500, height: 500 }, opacity: 0.5, zoomFactor: 2,
    snapToGame: true, hotkey: { toggle: 'Alt+X' }, muteAudio: false, lastUrl: 'https://a.b/', foo: 1,
  }), true));
  assert.equal(cfg.adblock, true);
  assert.equal(cfg.bounds, null);
  assert.equal(cfg.opacity, 1);
  assert.equal(cfg.zoomFactor, 1);
  assert.equal(cfg.snapToGame, false);
  assert.deepEqual(cfg.hotkey, HK);
  assert.equal(cfg.muteAudio, false);
  assert.equal(cfg.lastUrl, 'https://a.b/');
  assert.equal(cfg.foo, 1);
});

test('smoke: mutare una hotkey non altera DEFAULTS', () => {
  const cfg = /** @type {{hotkey: {toggle: string}}} */ (normalizeConfig({}, { smoke: true }));
  const original = DEFAULTS.hotkey.toggle;
  try {
    cfg.hotkey.toggle = 'Alt+X';
    assert.equal(DEFAULTS.hotkey.toggle, original);
  } finally {
    cfg.hotkey.toggle = original;
  }
});

test('smoke: solo con opts.smoke truthy; default non-smoke', () => {
  const raw = { adblock: false, opacity: 0.5 };
  assert.equal(/** @type {any} */ (normalizeConfig(raw)).adblock, false);
  assert.equal(/** @type {any} */ (normalizeConfig(raw, { smoke: false })).opacity, 0.5);
  assert.equal(/** @type {any} */ (normalizeConfig(raw, { smoke: true })).opacity, 1);
});

// ---------- URL iniziale ----------
test('chooseStartUrl: restoreLastUrl truthy + URL valido => lastUrl, altrimenti HOME_URL', () => {
  const pick = (/** @type {unknown} */ restoreLastUrl, /** @type {unknown} */ lastUrl) =>
    chooseStartUrl(/** @type {any} */ ({ restoreLastUrl, lastUrl }), fakeIsHttpUrl);
  assert.equal(pick(true, 'https://x.y/z'), 'https://x.y/z');
  assert.equal(pick(1, 'http://x.y/z'), 'http://x.y/z');
  assert.equal(pick('yes', 'https://x.y/z'), 'https://x.y/z');
  assert.equal(pick(false, 'https://x.y/z'), HOME_URL);
  assert.equal(pick(0, 'https://x.y/z'), HOME_URL);
  assert.equal(pick('', 'https://x.y/z'), HOME_URL);
  assert.equal(pick(undefined, 'https://x.y/z'), HOME_URL);
  assert.equal(pick(true, 'ftp://x'), HOME_URL);
  assert.equal(pick(true, 7), HOME_URL);
  assert.equal(pick(true, undefined), HOME_URL);
});

test('chooseStartUrl: isHttpUrl non chiamata se restoreLastUrl falsy (corto circuito)', () => {
  let calls = 0;
  chooseStartUrl(/** @type {any} */ ({ restoreLastUrl: false, lastUrl: 'https://a/' }), () => { calls++; return true; });
  assert.equal(calls, 0);
});

test('default end-to-end: config vuota => lastUrl = HOME_URL', () => {
  assert.equal(chooseStartUrl(load(''), fakeIsHttpUrl), HOME_URL);
});

// ---------- proprietà (seed fisso) ----------
const PBT = { seed: 20260412, numRuns: 500 };
const finite = (/** @type {unknown} */ n) => typeof n === 'number' && Number.isFinite(n);
const approxObj = fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue({ maxDepth: 2 }), { maxKeys: 6 });
const configish = fc.oneof(
  fc.jsonValue({ maxDepth: 4 }),
  fc.record({
    opacity: fc.oneof(fc.double({ noNaN: false }), fc.jsonValue({ maxDepth: 1 })),
    zoomFactor: fc.oneof(fc.double({ noNaN: false }), fc.jsonValue({ maxDepth: 1 })),
    adblock: fc.jsonValue({ maxDepth: 1 }),
    muteAudio: fc.jsonValue({ maxDepth: 1 }),
    gameWindowTitle: fc.oneof(fc.string(), fc.jsonValue({ maxDepth: 1 })),
    hotkey: fc.oneof(approxObj, fc.jsonValue({ maxDepth: 1 })),
  }, { requiredKeys: [] }),
);

test('proprietà: normalizzazione idempotente (anche con smoke)', () => {
  fc.assert(fc.property(configish, fc.boolean(), (raw, smoke) => {
    const once = normalizeConfig(raw, { smoke });
    assert.deepEqual(normalizeConfig(once, { smoke }), once);
  }), PBT);
});

test('proprietà: opacity e zoomFactor sempre finiti e nei range', () => {
  fc.assert(fc.property(configish, fc.boolean(), (raw, smoke) => {
    const cfg = normalizeConfig(raw, { smoke });
    assert.ok(finite(cfg.opacity) && /** @type {number} */ (cfg.opacity) >= 0.35 && /** @type {number} */ (cfg.opacity) <= 1);
    assert.ok(finite(cfg.zoomFactor) && /** @type {number} */ (cfg.zoomFactor) >= 0.3 && /** @type {number} */ (cfg.zoomFactor) <= 3);
  }), PBT);
});

test('proprietà: round-trip JSON stringify->parse->normalize stabile', () => {
  fc.assert(fc.property(configish, fc.boolean(), (raw, smoke) => {
    const cfg = normalizeConfig(raw, { smoke });
    const back = loadConfigFromText(JSON.stringify(cfg, null, 2), { smoke });
    assert.deepEqual(back, cfg);
  }), PBT);
});

test('proprietà: solo il booleano false disattiva adblock/muteAudio; titolo mai vuoto/NUL', () => {
  fc.assert(fc.property(configish, (raw) => {
    const cfg = normalizeConfig(raw);
    const r = /** @type {Record<string, unknown>} */ (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
    assert.equal(cfg.adblock, r.adblock !== false);
    assert.equal(cfg.muteAudio, r.muteAudio !== false);
    const title = /** @type {string} */ (cfg.gameWindowTitle);
    assert.ok(title.length > 0 && !title.includes('\0') && title === title.trim());
  }), PBT);
});

test('proprietà: le chiavi sconosciute sono conservate', () => {
  fc.assert(fc.property(approxObj, (obj) => {
    const known = new Set(Object.keys(DEFAULTS));
    const cfg = normalizeConfig(obj);
    for (const [k, v] of Object.entries(obj)) {
      if (!known.has(k)) assert.deepEqual(/** @type {any} */ (cfg)[k], v);
    }
  }), PBT);
});
