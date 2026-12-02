'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const fc = require('fast-check');
const { isHub, currentTier, selectTier } = require('../src/domain/tier-selection');

const HOME = 'https://maxroll.gg/d4/tierlists';
const TIERS = [
  { id: 'endgame', label: 'Endgame', url: 'https://maxroll.gg/d4/tierlists/endgame-tier-list' },
  { id: 'bossing', label: 'Bossing', url: 'https://maxroll.gg/d4/tierlists/bossing-builds-tier-list' },
  { id: 'leveling', label: 'Leveling', url: 'https://maxroll.gg/d4/tierlists/leveling-tier-list' },
];
const kind = (/** @type {string | undefined} */ u) => selectTier(u, TIERS, HOME).kind;

test('hub: con e senza slash finale, anche multipli', () => {
  for (const u of [HOME, HOME + '/', HOME + '///']) assert.equal(kind(u), 'hub');
});

test('hub: query e hash ignorati', () => {
  for (const u of [HOME + '?a=1', HOME + '/?a=1', HOME + '#x', HOME + '/?a=1#x']) assert.equal(kind(u), 'hub');
});

test('hub: homeUrl con slash finale equivale', () => {
  assert.equal(selectTier(HOME, TIERS, HOME + '/').kind, 'hub');
});

test('hub: sottopath, host, schema e porta diversi non sono hub', () => {
  for (const u of [HOME + '/x', 'http://maxroll.gg/d4/tierlists', 'https://example.com/d4/tierlists',
    'https://www.maxroll.gg/d4/tierlists', 'https://maxroll.gg:8443/d4/tierlists', 'https://maxroll.gg/d4']) {
    assert.equal(kind(u), 'none', u);
  }
});

test('hub: host normalizzato in minuscolo, path case-sensitive', () => {
  assert.equal(kind('https://MAXROLL.GG/d4/tierlists'), 'hub');
  assert.equal(kind('https://maxroll.gg/D4/tierlists'), 'none');
});

test('hub: dot-segment normalizzati da URL', () => {
  assert.equal(kind('https://maxroll.gg/d4/x/../tierlists'), 'hub');
});

test('URL malformati, vuoti, undefined', () => {
  for (const u of ['not a url', '', undefined, '/d4/tierlists', 'maxroll.gg/d4/tierlists', 'https://']) {
    assert.equal(kind(u), 'none', String(u));
  }
});

test('homeUrl vuoto/undefined: mai hub, nessun throw', () => {
  assert.equal(selectTier(HOME, TIERS, '').kind, 'none');
  assert.equal(selectTier(HOME, TIERS, undefined).kind, 'none');
  assert.equal(isHub('about:blank', ''), false);
});

test('URL con origin opaco (about:blank, data:) non e hub', () => {
  assert.equal(kind('about:blank'), 'none');
  assert.equal(kind('data:text/plain,hi'), 'none');
});

test('tier: match esatto, con query/hash e suffissi di path (prefisso grezzo)', () => {
  const t = TIERS[1];
  for (const u of [t.url, t.url + '/', t.url + '?x=1', t.url + '#h', t.url + '/sub/page', t.url + '-extra', t.url + 'zzz']) {
    const r = selectTier(u, TIERS, HOME);
    assert.equal(r.kind, 'tier', u);
    assert.equal(r.index, 1, u);
    assert.equal(r.tier, t);
    assert.equal(r.hub, false, u);
  }
});

test('tier: prefisso grezzo, case-sensitive, nessuna normalizzazione', () => {
  assert.equal(kind(TIERS[0].url.toUpperCase()), 'none');
  assert.equal(kind(TIERS[0].url.replace('https', 'http')), 'none');
  assert.equal(kind(TIERS[0].url.replace('https://maxroll.gg', 'https://other.example')), 'none');
});

test('tier: piu tier con prefisso comune, vince la prima in ordine', () => {
  const tiers = [
    { id: 'a', label: 'A', url: 'https://x.test/t/a' },
    { id: 'ab', label: 'AB', url: 'https://x.test/t/a-b' },
    { id: 'abs', label: 'ABS', url: 'https://x.test/t/a' },
  ];
  assert.equal(selectTier('https://x.test/t/a-b', tiers, '').index, 0);
  assert.equal(selectTier('https://x.test/t/a-b', [tiers[1], tiers[0]], '').index, 0);
  assert.equal(selectTier('https://x.test/t/a-b', [tiers[1], tiers[0]], '').tier, tiers[1]);
  assert.equal(selectTier('https://x.test/t/a', tiers, '').tier, tiers[0]);
});

test('nessun match: lista vuota o URL non correlato', () => {
  assert.equal(selectTier('https://maxroll.gg/d4/build', [], HOME).kind, 'none');
  assert.equal(selectTier('https://maxroll.gg/d4/build', TIERS, HOME).kind, 'none');
  assert.equal(selectTier(TIERS[0].url, [], HOME).kind, 'none');
});

test('tier ha precedenza su hub quando entrambi veri (hub resta true)', () => {
  const tiers = [{ id: 'p', label: 'P', url: 'https://maxroll.gg/d4/tier' }];
  const r = selectTier(HOME, tiers, HOME);
  assert.equal(r.kind, 'tier');
  assert.equal(r.hub, true);
});

test('sospetto congelato: tier con url vuoto matcha qualsiasi URL non vuoto', () => {
  const r = selectTier('https://qualsiasi.test/', [{ url: '' }], HOME);
  assert.equal(r.kind, 'tier');
  assert.equal(selectTier('', [{ url: '' }], HOME).kind, 'none');
});

test('sospetto congelato: URL non stringa truthy fa lanciare currentTier', () => {
  assert.throws(() => currentTier(/** @type {any} */ (5), TIERS), TypeError);
});

test('browser: caricabile come script classico, espone globalThis.TierSelection', () => {
  const code = readFileSync(require.resolve('../src/domain/tier-selection'), 'utf8');
  /** @type {any} */
  const ctx = { URL };
  ctx.globalThis = ctx;
  runInNewContext(code, ctx);
  assert.deepEqual(Object.keys(ctx.TierSelection).sort(), ['currentTier', 'isHub', 'selectTier']);
  assert.equal(ctx.TierSelection.selectTier(HOME + '/?q', TIERS, HOME).kind, 'hub');
});

const FC = { seed: 20260602, numRuns: 300 };
const suffix = fc.string({ unit: 'grapheme-ascii', maxLength: 12 });

test('property: query/hash arbitrari su hub valido non cambiano la classificazione', () => {
  fc.assert(fc.property(
    fc.constantFrom('', '/', '//'), fc.option(suffix, { nil: undefined }), fc.option(suffix, { nil: undefined }),
    (slash, q, h) => {
      const u = HOME + slash + (q === undefined ? '' : '?' + q) + (h === undefined ? '' : '#' + h);
      assert.equal(selectTier(u, TIERS, HOME).kind, 'hub', u);
    },
  ), FC);
});

test('property: query/hash su URL non-hub non lo rendono hub', () => {
  fc.assert(fc.property(fc.constantFrom('/d4', '/d4/tierlists/x/y', '/other'), suffix, suffix, (p, q, h) => {
    const r = selectTier('https://maxroll.gg' + p + '?' + q + '#' + h, [], HOME);
    assert.equal(r.kind, 'none');
  }), FC);
});

test('property: qualunque suffisso grezzo su un tier resta il primo tier che e prefisso', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: TIERS.length - 1 }), suffix, (i, s) => {
    const u = TIERS[i].url + s;
    const r = selectTier(u, TIERS, HOME);
    assert.equal(r.kind, 'tier');
    assert.equal(r.index, TIERS.findIndex(t => u.startsWith(t.url)));
  }), FC);
});

test('property: nessun throw su stringhe arbitrarie, kind coerente con isHub/currentTier', () => {
  fc.assert(fc.property(fc.string({ maxLength: 40 }), (u) => {
    const r = selectTier(u, TIERS, HOME);
    const cur = currentTier(u, TIERS);
    assert.equal(r.kind === 'tier', cur !== null);
    assert.equal(r.kind === 'hub', cur === null && isHub(u, HOME));
  }), FC);
});
