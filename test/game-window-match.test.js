'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const {
  isGameWindowCandidate, selectGameWindow, shouldRetryFocus, gameRectToScreenRect,
} = require('../src/domain/game-window-match');

const T = 'Diablo IV';
/** @param {string} title @param {unknown} [handle] @param {unknown} [visible] */
const C = (title, handle = title, visible = true) => ({ handle, title, visible });

test('exact FindWindowW handle wins, even with an earlier matching candidate', () => {
  assert.equal(selectGameWindow(T, 'EXACT', [C(T, 'enum')]), 'EXACT');
  assert.equal(selectGameWindow(T, 'EXACT', []), 'EXACT');
});

test('exact handle is taken by truthiness only; falsy falls through to enumeration', () => {
  for (const falsy of [null, undefined, 0, '']) {
    assert.equal(selectGameWindow(T, falsy, [C(T, 'enum')]), 'enum');
  }
  assert.equal(selectGameWindow(T, 1, []), 1);
});

test('no candidates and no exact match gives null', () => {
  assert.equal(selectGameWindow(T, null, []), null);
});

test('invisible candidates are skipped; visibility is truthiness', () => {
  assert.equal(selectGameWindow(T, null, [C(T, 'a', false)]), null);
  assert.equal(selectGameWindow(T, null, [C(T, 'a', 0), C(T, 'b', 1)]), 'b');
  assert.equal(selectGameWindow(T, null, [C(T, 'a', null)]), null);
});

test('a title that merely starts with the configured one matches (prefix, not equality)', () => {
  assert.equal(selectGameWindow(T, null, [C('Diablo IV - Season 9', 'p')]), 'p');
  assert.equal(selectGameWindow(T, null, [C('Diablo IV', 'e')]), 'e');
  assert.equal(selectGameWindow(T, null, [C('The Diablo IV', 'x')]), null);
  assert.equal(selectGameWindow(T, null, [C('Diablo I', 'x')]), null);
});

test('matching is case-sensitive', () => {
  assert.equal(selectGameWindow(T, null, [C('diablo iv', 'x'), C('DIABLO IV', 'y')]), null);
  assert.equal(selectGameWindow('diablo iv', null, [C('Diablo IV', 'x')]), null);
});

test('empty title (frozen quirk): every visible window is a prefix match, first wins', () => {
  assert.equal(selectGameWindow('', null, [C('', 'a', false), C('anything', 'b'), C('other', 'c')]), 'b');
  assert.equal(selectGameWindow('', null, [C('x', 'a', false)]), null);
});

test('several valid candidates: first in enumeration order wins', () => {
  assert.equal(selectGameWindow(T, null, [C('Other'), C('Diablo IV A', 'A'), C('Diablo IV B', 'B')]), 'A');
});

test('first match is returned as-is even if its handle is falsy (frozen)', () => {
  assert.equal(selectGameWindow(T, null, [C(T, null), C(T, 'later')]), null);
});

test('enumeration stops at the first match (lazy iterable not consumed further)', () => {
  let pulled = 0;
  function* gen() { pulled++; yield C(T, 'a'); pulled++; yield C(T, 'b'); }
  assert.equal(selectGameWindow(T, null, gen()), 'a');
  assert.equal(pulled, 1);
});

test('exact handle short-circuits enumeration', () => {
  const boom = { [Symbol.iterator]() { throw new Error('must not enumerate'); } };
  assert.equal(selectGameWindow(T, 'E', boom), 'E');
});

test('isGameWindowCandidate mirrors the visible+prefix rule', () => {
  assert.equal(isGameWindowCandidate(T, C(T)), true);
  assert.equal(isGameWindowCandidate(T, C(T, 'h', false)), false);
  assert.equal(isGameWindowCandidate(T, C('x')), false);
});

test('focus retry only when window open and (hidden or click-through)', () => {
  /** @param {boolean} windowOpen @param {boolean} visible @param {boolean} clickThrough */
  const r = (windowOpen, visible, clickThrough) => shouldRetryFocus({ windowOpen, visible, clickThrough });
  assert.equal(r(true, true, false), false);
  assert.equal(r(true, true, true), true);
  assert.equal(r(true, false, false), true);
  assert.equal(r(true, false, true), true);
  for (const [v, c] of [[true, false], [true, true], [false, false], [false, true]]) {
    assert.equal(r(false, v, c), false, `closed window ${v}/${c}`);
  }
});

test('rect: valid rect becomes x/y/width/height', () => {
  assert.deepEqual(gameRectToScreenRect({ left: 10, top: 20, right: 110, bottom: 220 }), { x: 10, y: 20, width: 100, height: 200 });
  assert.deepEqual(gameRectToScreenRect({ left: -1920, top: -5, right: 0, bottom: 1075 }), { x: -1920, y: -5, width: 1920, height: 1080 });
});

test('rect: degenerate, inverted, missing or NaN rects are rejected', () => {
  for (const r of [
    { left: 0, top: 0, right: 0, bottom: 10 },
    { left: 0, top: 0, right: 10, bottom: 0 },
    { left: 10, top: 0, right: 0, bottom: 10 },
    { left: 0, top: 10, right: 10, bottom: 0 },
    { left: 0, top: 0, right: -5, bottom: -5 },
    {},
    { left: NaN, top: 0, right: 10, bottom: 10 },
  ]) {
    assert.equal(gameRectToScreenRect(/** @type {any} */ (r)), null, JSON.stringify(r));
  }
});

// ---- properties (fixed seed) ----
const params = { seed: 424242, numRuns: 500 };
const titleArb = fc.constantFrom('Diablo IV', 'D', 'diablo iv', '');
const candArb = fc.record({
  handle: fc.integer({ min: 1, max: 1e6 }),
  title: fc.oneof(fc.string(), titleArb.map(t => t + 'x'), titleArb),
  visible: fc.boolean(),
});
const listArb = fc.array(candArb, { maxLength: 12 });

test('property: appending candidates never changes an already-found match', () => {
  fc.assert(fc.property(titleArb, listArb, listArb, (title, base, extra) => {
    const found = selectGameWindow(title, null, base);
    fc.pre(found !== null);
    assert.equal(selectGameWindow(title, null, [...base, ...extra]), found);
  }), params);
});

test('property: prepending invisible candidates does not replace the match', () => {
  fc.assert(fc.property(titleArb, listArb, listArb, (title, base, junk) => {
    const hidden = junk.map(c => ({ ...c, visible: false }));
    assert.equal(selectGameWindow(title, null, [...hidden, ...base]), selectGameWindow(title, null, base));
  }), params);
});

test('property: a truthy exact handle always wins', () => {
  fc.assert(fc.property(titleArb, listArb, fc.integer({ min: 1 }), (title, list, exact) => {
    assert.equal(selectGameWindow(title, exact, list), exact);
  }), params);
});

test('property: result is the first visible prefix match, else null', () => {
  fc.assert(fc.property(titleArb, listArb, (title, list) => {
    const first = list.find(c => c.visible && c.title.startsWith(title));
    assert.equal(selectGameWindow(title, null, list), first ? first.handle : null);
  }), params);
});

test('property: rect accepted iff strictly positive size, and size is right-left/bottom-top', () => {
  const n = fc.integer({ min: -5000, max: 5000 });
  fc.assert(fc.property(n, n, n, n, (left, top, right, bottom) => {
    const out = gameRectToScreenRect({ left, top, right, bottom });
    if (right > left && bottom > top) assert.deepEqual(out, { x: left, y: top, width: right - left, height: bottom - top });
    else assert.equal(out, null);
  }), params);
});
