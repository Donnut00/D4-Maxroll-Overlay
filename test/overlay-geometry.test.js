'use strict';
// Caratterizzazione di src/main.js @ f15982e (clampBounds, fitBounds, defaultBounds,
// setSizePreset, snapToGame, moveResizeGrip). Valori attesi = letterali calcolati a mano.
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const g = require('../src/domain/overlay-geometry');

/** @typedef {import('../src/domain/types').Bounds} Bounds */
/** @type {Bounds} */
const WA = { x: 0, y: 0, width: 1920, height: 1040 };
/** @param {number} x @param {number} y @param {number} width @param {number} height @returns {Bounds} */
const R = (x, y, width, height) => ({ x, y, width, height });

test('costanti minime', () => {
  assert.equal(g.MIN_WIDTH, 480);
  assert.equal(g.MIN_HEIGHT, 400);
});

test('clampBounds: caratterizzazione', () => {
  const c = g.clampBounds;
  assert.deepEqual(c(R(100, 100, 800, 600), WA), R(100, 100, 800, 600));
  assert.deepEqual(c(R(10, 10, 100, 100), WA), R(10, 10, 480, 400), 'sotto i minimi');
  assert.deepEqual(c(R(-50, -50, 5000, 5000), WA), R(0, 0, 1920, 1040), 'più grande dell\'area');
  assert.deepEqual(c(R(1800, 1000, 800, 600), WA), R(1120, 440, 800, 600), 'sporge a destra/sotto');
  assert.deepEqual(c(R(10.5, 20.25, 500.5, 420.75), WA), R(10.5, 20.25, 500.5, 420.75), 'non interi conservati');
  assert.deepEqual(c(R(900, 600, 600.5, 500.25), R(0.5, 0.5, 1000.5, 700.5)), R(400.5, 200.75, 600.5, 500.25), 'area non intera');
  assert.deepEqual(c(R(1e6, 1e6, 1e6, 1e6), WA), R(0, 0, 1920, 1040), '+1.000.000');
  assert.deepEqual(c(R(-1e6, -1e6, 600, 500), WA), R(0, 0, 600, 500), '-1.000.000');
  assert.deepEqual(c(R(-1e6, -1e6, -1e6, -1e6), WA), R(0, 0, 480, 400), 'dimensioni negative -> minimi');
  assert.deepEqual(c(R(0, 0, Infinity, -Infinity), WA), R(0, 0, 1920, 400), 'Infinity clampato');
  assert.deepEqual(c(R(Infinity, -Infinity, 600, 500), WA), R(1320, 0, 600, 500), 'x/y infiniti ancorati al bordo');
});

test('clampBounds: area più piccola dei minimi -> overflow ancorato a origine area', () => {
  const small = R(100, 50, 300, 200);
  assert.deepEqual(g.clampBounds(R(0, 0, 100, 100), small), R(100, 50, 480, 400));
  assert.deepEqual(g.clampBounds(R(900, 900, 100, 100), small), R(100, 50, 480, 400));
  // solo una dimensione insufficiente
  assert.deepEqual(g.clampBounds(R(1800, 900, 600, 500), R(0, 0, 1920, 300)), R(1320, 0, 600, 400));
});

test('clampBounds: coordinate negative / multi-monitor', () => {
  assert.deepEqual(g.clampBounds(R(-100, 900, 800, 600), R(-1920, 0, 1920, 1040)), R(-800, 440, 800, 600));
  assert.deepEqual(g.clampBounds(R(50, 50, 800, 600), R(0, -1080, 1920, 1080)), R(50, -600, 800, 600));
});

test('clampBounds: NaN si propaga (comportamento attuale, sospetto)', () => {
  const r = g.clampBounds(R(10, 10, NaN, 500), WA);
  assert.ok(Number.isNaN(r.width));
  assert.ok(Number.isNaN(r.x));
  assert.equal(r.y, 10);
  assert.equal(r.height, 500);
});

test('fitBounds: input non validi -> default (metà sinistra dell\'area di default)', () => {
  const expected = R(0, 0, 960, 1040);
  /** @param {unknown} b */
  const fit = b => g.fitBounds(b, () => { throw new Error('non deve interrogare il display'); }, () => WA);
  for (const b of [null, undefined, 0, 'x', {}, R(10.5, 0, 600, 500), R(0, 0.5, 600, 500), R(0, 0, 600.5, 500),
    R(NaN, 0, 600, 500), R(0, 0, Infinity, 500), R(0, 0, 600, -Infinity), R(1000001, 0, 600, 500),
    R(-1000001, 0, 600, 500), R(0, 0, 0, 500), R(0, 0, 600, 0), R(0, 0, -5, 500), R(0, 0, 600, -5),
    R(2 ** 53, 0, 600, 500), { x: '100', y: 0, width: 600, height: 500 }, { x: 0, y: 0, width: 600 }]) {
    assert.deepEqual(fit(b), expected, JSON.stringify(b));
  }
});

test('fitBounds: ±1.000.000 sono ammessi', () => {
  const unused = () => { throw new Error('no default'); };
  assert.deepEqual(g.fitBounds(R(1e6, 0, 600, 500), () => R(999000, 0, 2000, 1000), unused), R(1e6, 0, 600, 500));
  assert.deepEqual(g.fitBounds(R(-1e6, 0, 600, 500), () => R(-1001000, 0, 2000, 1000), unused), R(-1e6, 0, 600, 500));
});

test('fitBounds: schermo scollegato -> default sul display di default', () => {
  const other = R(0, 0, 1280, 720);
  assert.deepEqual(g.fitBounds(R(3000, 100, 800, 600), () => WA, () => other), R(0, 0, 640, 720));
});

test('fitBounds: contatto solo sul bordo = fuori; 1px dentro = clamp', () => {
  const fit = (/** @type {Bounds} */ b) => g.fitBounds(b, () => WA, () => WA);
  const dflt = R(0, 0, 960, 1040);
  assert.deepEqual(fit(R(1920, 0, 600, 500)), dflt, 'a destra');
  assert.deepEqual(fit(R(-600, 0, 600, 500)), dflt, 'a sinistra');
  assert.deepEqual(fit(R(0, 1040, 600, 500)), dflt, 'sotto');
  assert.deepEqual(fit(R(0, -500, 600, 500)), dflt, 'sopra');
  assert.deepEqual(fit(R(1919, 0, 600, 500)), R(1320, 0, 600, 500));
  assert.deepEqual(fit(R(-599, 0, 600, 500)), R(0, 0, 600, 500));
  assert.deepEqual(fit(R(0, 1039, 600, 500)), R(0, 540, 600, 500));
  assert.deepEqual(fit(R(0, -499, 600, 500)), R(0, 0, 600, 500));
});

test('fitBounds: valido -> clamp sull\'area del display corrispondente (negativa, minimi)', () => {
  /** @type {Bounds[]} */
  const seen = [];
  const left = R(-1920, 0, 1920, 1040);
  const r = g.fitBounds(R(-100, 900, 800, 600), b => { seen.push(b); return left; }, () => WA);
  assert.deepEqual(r, R(-800, 440, 800, 600));
  assert.deepEqual(seen, [R(-100, 900, 800, 600)]);
  assert.deepEqual(g.fitBounds(R(10, 10, 100, 100), () => WA, () => WA), R(10, 10, 480, 400));
});

test('fitBounds: default non interrogato se il salvato è valido', () => {
  g.fitBounds(R(10, 10, 600, 500), () => WA, () => { throw new Error('no'); });
});

test('defaultBoundsFor: metà sinistra, ceil, altezza piena', () => {
  assert.deepEqual(g.defaultBoundsFor(WA), R(0, 0, 960, 1040));
  assert.deepEqual(g.defaultBoundsFor(R(-1921, -200, 1921, 1040)), R(-1921, -200, 961, 1040), 'larghezza dispari: ceil');
  assert.deepEqual(g.defaultBoundsFor(R(0, 0, 800, 600)), R(0, 0, 480, 600), 'minimo 480');
  assert.deepEqual(g.defaultBoundsFor(R(0, 0, 800, 300)), R(0, 0, 480, 400), 'altezza sotto minimo: overflow');
});

test('preset: ceil, ancoraggio a sinistra, altezza piena', () => {
  const offset = R(-1921, -200, 1921, 1080);
  assert.deepEqual(g.leftPreset(offset, 1 / 3), R(-1921, -200, 641, 1080));
  assert.deepEqual(g.leftPreset(offset, 1 / 2), R(-1921, -200, 961, 1080));
  assert.deepEqual(g.leftPreset(offset, 2 / 3), R(-1921, -200, 1281, 1080));
  assert.deepEqual(g.leftPreset(R(0, 0, 1921, 1040), 0.75), R(0, 0, 1441, 1040));
  assert.deepEqual(g.leftPreset(R(0, 0, 1000, 1000), 0.6), R(0, 0, 600, 1000));
  assert.deepEqual(g.leftPreset(WA, 1), R(0, 0, 1920, 1040));
  assert.deepEqual(g.leftPreset(WA, 0), R(0, 0, 480, 1040));
  assert.deepEqual(g.leftPreset(WA, 2), R(0, 0, 1920, 1040), 'frazione > 1 clampata');
  assert.deepEqual(g.leftPreset(WA, -1), R(0, 0, 480, 1040), 'frazione negativa -> minimo');
  assert.deepEqual(g.leftPreset(R(0, 0, 1366.5, 728.5), 0.5), R(0, 0, 684, 728.5), 'area non intera');
  const nan = g.leftPreset(WA, NaN);
  assert.ok(Number.isNaN(nan.width) && Number.isNaN(nan.x), 'frazione NaN si propaga (sospetto)');
});

test('snapRect: metà sinistra del gioco, larghezza dispari/frazionaria', () => {
  assert.deepEqual(g.snapRect(R(100, 50, 1921, 1080)), R(100, 50, 961, 1080));
  assert.deepEqual(g.snapRect(R(0, 0, 1000, 500)), R(0, 0, 500, 500));
  assert.deepEqual(g.snapRect(R(-1920, 0, 1001, 500)), R(-1920, 0, 501, 500));
  assert.deepEqual(g.snapRect(R(0, 0, 1000.4, 500)), R(0, 0, 500, 500), 'arrotonda prima di calcolare la metà');
  assert.deepEqual(g.snapRect(/** @type {Bounds} */ ({ ...R(0, 0, 1, 1), extra: 7 })), { ...R(0, 0, 1, 1), x: 0, width: 1, extra: 7 }, 'chiavi extra conservate');
});

test('snapToGame (snapRect + fitBounds)', () => {
  const snap = (/** @type {Bounds} */ game, /** @type {Bounds} */ wa) => g.fitBounds(g.snapRect(game), () => wa, () => WA);
  assert.deepEqual(snap(R(0, 0, 1921, 1080), WA), R(0, 0, 961, 1040), 'clamp ad area; metà dispari');
  assert.deepEqual(snap(R(1920, 0, 1280, 720), R(1920, 0, 1280, 720)), R(1920, 0, 640, 720), 'secondo monitor');
  assert.deepEqual(snap(R(0, 0, 801, 600), WA), R(0, 0, 480, 600), 'minimo 480 oltre la metà');
  assert.deepEqual(snap(R(40.6, 20.4, 1501.6, 800.6), WA), R(41, 20, 751, 801), 'DIP frazionari: metà sinistra del gioco, non default');
});

test('resizeGripBounds: delta cursore, minimi, limite area', () => {
  const drag = { bounds: R(100, 100, 800, 600), cursor: { x: 900, y: 700 }, area: WA };
  const rg = (/** @type {number} */ x, /** @type {number} */ y) => g.resizeGripBounds(drag, { x, y });
  assert.deepEqual(rg(950, 760), R(100, 100, 850, 660));
  assert.deepEqual(rg(900, 700), R(100, 100, 800, 600), 'nessun movimento');
  assert.deepEqual(rg(0, 0), R(100, 100, 480, 400), 'sotto i minimi');
  assert.deepEqual(rg(5000, 5000), R(100, 100, 1820, 940), 'limite area');
  assert.deepEqual(rg(900.5, 700.25), R(100, 100, 800.5, 600.25), 'cursore frazionario');
  assert.deepEqual(rg(Infinity, Infinity), R(100, 100, 1820, 940));
  assert.deepEqual(rg(-Infinity, -Infinity), R(100, 100, 480, 400));
  const nan = rg(NaN, 700);
  assert.ok(Number.isNaN(nan.width) && Number.isNaN(nan.x), 'NaN si propaga (sospetto)');
  assert.equal(nan.height, 600);
});

test('resizeGripBounds: finestra vicino al bordo, area piccola, multi-monitor', () => {
  const edge = { bounds: R(1800, 0, 100, 100), cursor: { x: 0, y: 0 }, area: WA };
  assert.deepEqual(g.resizeGripBounds(edge, { x: 0, y: 0 }), R(1440, 0, 480, 400), 'il minimo sposta x a sinistra');
  const tiny = { bounds: R(0, 0, 300, 200), cursor: { x: 0, y: 0 }, area: R(0, 0, 300, 200) };
  assert.deepEqual(g.resizeGripBounds(tiny, { x: 0, y: 0 }), R(0, 0, 480, 400), 'overflow oltre area piccola');
  const neg = { bounds: R(-1000, 100, 500, 500), cursor: { x: 0, y: 0 }, area: R(-1920, 0, 1920, 1040) };
  assert.deepEqual(g.resizeGripBounds(neg, { x: 2000, y: 2000 }), R(-1000, 100, 1000, 940));
});

// ---------- property (seed fisso) ----------
const FC = { seed: 20260602, numRuns: 1000 };
const int = (/** @type {number} */ lo, /** @type {number} */ hi) => fc.integer({ min: lo, max: hi });
const rect = fc.record({ x: int(-5000, 5000), y: int(-5000, 5000), width: int(-100, 6000), height: int(-100, 6000) });
const area = fc.record({ x: int(-5000, 5000), y: int(-5000, 5000), width: int(1, 5000), height: int(1, 5000) });
const frect = fc.record({
  x: fc.double({ min: -1e6, max: 1e6, noNaN: true }), y: fc.double({ min: -1e6, max: 1e6, noNaN: true }),
  width: fc.double({ min: -1e6, max: 1e6, noNaN: true }), height: fc.double({ min: -1e6, max: 1e6, noNaN: true }),
});

test('property: clampBounds idempotente (interi e double)', () => {
  fc.assert(fc.property(rect, area, (b, w) => {
    const once = g.clampBounds(b, w);
    assert.deepEqual(g.clampBounds(once, w), once);
  }), FC);
  fc.assert(fc.property(frect, area, (b, w) => {
    const once = g.clampBounds(b, w);
    assert.deepEqual(g.clampBounds(once, w), once);
  }), FC);
});

test('property: area che ospita i minimi -> risultato contenuto nell\'area', () => {
  const hosting = fc.record({ x: int(-5000, 5000), y: int(-5000, 5000), width: int(480, 5000), height: int(400, 5000) });
  fc.assert(fc.property(rect, hosting, (b, w) => {
    const r = g.clampBounds(b, w);
    assert.ok(r.x >= w.x && r.y >= w.y);
    assert.ok(r.x + r.width <= w.x + w.width);
    assert.ok(r.y + r.height <= w.y + w.height);
  }), FC);
});

test('property: sempre minimi 480x400; area troppo piccola -> overflow ancorato all\'origine area', () => {
  fc.assert(fc.property(rect, area, (b, w) => {
    const r = g.clampBounds(b, w);
    assert.ok(r.width >= g.MIN_WIDTH && r.height >= g.MIN_HEIGHT);
    assert.ok(r.x >= w.x && r.y >= w.y);
    if (w.width < g.MIN_WIDTH) { assert.equal(r.width, g.MIN_WIDTH); assert.equal(r.x, w.x); }
    if (w.height < g.MIN_HEIGHT) { assert.equal(r.height, g.MIN_HEIGHT); assert.equal(r.y, w.y); }
    if (w.width >= g.MIN_WIDTH) assert.ok(r.width <= w.width);
    if (w.height >= g.MIN_HEIGHT) assert.ok(r.height <= w.height);
  }), FC);
});

test('property: resizeGripBounds rispetta minimi e già clampato (idempotente sull\'area)', () => {
  fc.assert(fc.property(rect, area, int(-3000, 3000), int(-3000, 3000), (b, w, dx, dy) => {
    const r = g.resizeGripBounds({ bounds: b, cursor: { x: 0, y: 0 }, area: w }, { x: dx, y: dy });
    assert.ok(r.width >= g.MIN_WIDTH && r.height >= g.MIN_HEIGHT);
    assert.deepEqual(g.clampBounds(r, w), r);
  }), FC);
});

test('property: fitBounds di un salvato valido sovrapposto = clampBounds', () => {
  const valid = fc.record({ x: int(-5000, 5000), y: int(-5000, 5000), width: int(1, 6000), height: int(1, 6000) });
  fc.assert(fc.property(valid, area, (b, w) => {
    const overlaps = !(b.x >= w.x + w.width || b.x + b.width <= w.x || b.y >= w.y + w.height || b.y + b.height <= w.y);
    fc.pre(overlaps);
    assert.deepEqual(g.fitBounds(b, () => w, () => { throw new Error('no default'); }), g.clampBounds(b, w));
  }), { ...FC, numRuns: 300 });
});
