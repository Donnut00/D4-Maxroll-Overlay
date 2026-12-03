'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fc = require('fast-check');
const T = require('../src/domain/tab-set');

const A = 'https://example.org/a', B = 'http://example.org/b', C = 'https://example.org/c';
const PBT = { seed: 44564, numRuns: 300 };
const rawName = fc.oneof(fc.anything(), fc.string({ unit: 'binary', maxLength: 100 }));

test('normalizeName removes controls, trims and limits Unicode code points', () => {
  assert.equal(T.normalizeName(' \u0000\n x\u0085y \t'), 'xy');
  assert.equal(T.normalizeName(` ${'😀'.repeat(39)} z `), '😀'.repeat(39));
  assert.equal(T.normalizeName('😀'.repeat(41)), '😀'.repeat(40));
  assert.equal(T.normalizeName(null), '');
});

test('normalizeName rejects a name made only of zero-width format characters', () => {
  assert.equal(T.normalizeName('\u200B\u200B'), '');
});

test('normalizeName removes bidi format characters from visible text', () => {
  assert.equal(T.normalizeName('a\u202Eb'), 'ab');
});

test('property: normalized names remain canonical', () => {
  fc.assert(fc.property(rawName, raw => {
    const name = T.normalizeName(raw);
    assert.equal(T.normalizeName(name), name);
    assert.equal(name.trim(), name);
    assert.ok([...name].length <= 40);
    assert.doesNotMatch(name, /[\p{Cc}\p{Cf}]/u);
  }), PBT);
});

test('create returns an immutable single active tab; meaningless actions retain identity', () => {
  const s = T.create(A);
  assert.deepEqual(s, { tabs: [{ id: 1, url: A, title: '', name: '' }], activeId: 1, nextId: 2 });
  assert.equal(T.activeTab(s), s.tabs[0]);
  assert.ok([s, s.tabs, s.tabs[0]].every(Object.isFrozen));
  for (const result of [T.next(s), T.prev(s), T.close(s, 1), T.close(s, 99), T.activate(s, 1),
    T.activate(s, 99), T.open(s, 'file:///a'), T.updateUrl(s, 1, A), T.updateUrl(s, 99, B),
    T.updateUrl(s, 1, 'data:text/plain,x'), T.updateTitle(s, 99, 'new'), T.updateTitle(s, 1, null)]) {
    assert.equal(result, s);
  }
});

test('open appends, duplicate inserts on the right, and ids are never recycled', () => {
  const original = T.open(T.open(T.create(A), B), C);
  assert.equal(original.activeId, 3);
  const source = T.activate(T.updateTitle(original, 2, '  A title  '), 2);
  const dup = T.duplicate(source);
  assert.deepEqual(dup.tabs.map(t => t.id), [1, 2, 4, 3]);
  assert.deepEqual(T.activeTab(dup), { id: 4, url: B, title: 'A title', name: '' });
  assert.equal(T.activeTab(T.open(T.close(dup, 4), A)).id, 5);
  assert.equal(original.tabs[1].title, '');
  assert.equal(T.open(source, A, 3), source);
  assert.equal(T.duplicate(source, 3), source);
  let full = dup;
  while (full.tabs.length < T.MAX_TABS) full = T.open(full, B);
  assert.equal(full.tabs.length, 6);
  assert.equal(T.open(full, B), full);
  assert.equal(T.duplicate(full), full);
});

test('closing selects the right neighbor when possible; next and prev wrap', () => {
  const s = T.open(T.open(T.create(A), B), C);
  assert.equal(T.close(s, 1).activeId, 3);
  assert.equal(T.close(s, 99), s);
  assert.equal(T.close(s, 3).activeId, 2);
  assert.equal(T.close(T.activate(s, 2), 2).activeId, 3);
  assert.equal(T.next(s).activeId, 1);
  assert.equal(T.prev(T.activate(s, 1)).activeId, 3);
});

test('updates replace only the requested tab and normalize titles', () => {
  const s = T.open(T.create(A), B);
  const url = T.updateUrl(s, 1, C);
  const title = T.updateTitle(url, 1, '  ' + 'x'.repeat(210));
  assert.equal(title.tabs[0].url, C);
  assert.equal(title.tabs[0].title, 'x'.repeat(200));
  assert.equal(T.updateTitle(title, 1, 'x'.repeat(200)), title);
  assert.equal(T.updateTitle(title, 1, {}).tabs[0].title, '');
  assert.equal(title.tabs[1], s.tabs[1]);
  assert.equal(s.tabs[0].url, A);
});

test('config filters before indexing, retains duplicates, caps length and uses a fallback', () => {
  const raw = { tabs: ['ftp://example.org', B, 0, B, C, A, B, C, A], activeTab: 2 };
  const s = T.fromConfig(raw, A);
  assert.deepEqual(T.toConfig(s), { tabs: [B, B, C, A, B, C], tabNames: [], activeTab: 2 });
  assert.deepEqual(s.tabs.map(t => t.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(s.nextId, 7);
  assert.deepEqual(T.toConfig(T.fromConfig(raw, A, 2)), { tabs: [B, B], tabNames: [], activeTab: 0 });
  for (const activeTab of [-1, 6, 0.5, NaN, '2']) {
    assert.equal(T.fromConfig({ ...raw, activeTab }, A).activeId, 1);
  }
  for (const input of [null, 0, [], { tabs: 'wrong' }, { tabs: [null, 'about:blank'] }]) {
    assert.deepEqual(T.fromConfig(input, A), T.create(A));
  }
});

test('rename changes only the requested name and empty input resets it', () => {
  const s = T.open(T.create(A), B);
  const named = T.rename(s, 1, '  My\u0000 Build  ');
  assert.deepEqual(named.tabs[0], { ...s.tabs[0], name: 'My Build' });
  assert.equal(named.tabs[1], s.tabs[1]);
  assert.equal(named.activeId, s.activeId);
  assert.equal(named.nextId, s.nextId);
  assert.equal(T.rename(named, 1, ' My Build '), named);
  assert.equal(T.rename(named, 99, 'Other'), named);
  assert.deepEqual(T.rename(named, 1, '  '), s);
  assert.equal(T.activeTab(T.duplicate(T.activate(named, 1))).name, '');
});

test('displayTitle prefers the custom name over subsequent page titles', () => {
  const s = T.updateTitle(T.create(A), 1, 'Page');
  const named = T.updateTitle(T.rename(s, 1, 'Build'), 1, 'New page');
  assert.equal(T.displayTitle(T.activeTab(s)), 'Page');
  assert.equal(T.displayTitle(T.activeTab(named)), 'Build');
  assert.equal(T.displayTitle(T.activeTab(T.rename(named, 1, ''))), 'New page');
  assert.equal(T.displayTitle(T.activeTab(T.create(A))), '');
});

test('property: repeating a rename retains state identity', () => {
  fc.assert(fc.property(rawName, raw => {
    const s = T.rename(T.create(A), 1, raw);
    assert.equal(T.rename(s, 1, raw), s);
  }), PBT);
});

test('move uses final indices, clamps finite fractions and ignores invalid destinations', () => {
  const s = T.open(T.open(T.create(A), B), C);
  assert.deepEqual(T.move(s, 1, 2).tabs.map(t => t.id), [2, 3, 1]);
  const moved = T.move(s, 3, -5);
  assert.deepEqual(moved.tabs.map(t => t.id), [3, 1, 2]);
  assert.equal(moved.activeId, 3);
  assert.equal(T.toConfig(moved).activeTab, 0);
  assert.deepEqual(T.move(s, 1, 99), T.move(s, 1, 2.7));
  for (const index of [0, NaN, Infinity, -Infinity]) assert.equal(T.move(s, 1, index), s);
  assert.equal(T.move(s, 99, 2), s);
});

test('property: moving permutes the same tabs and is reversible', () => {
  const positions = fc.integer({ min: 2, max: 6 }).chain(n =>
    fc.tuple(fc.constant(n), fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 1, max: n - 1 })));
  fc.assert(fc.property(positions, ([n, from, offset]) => {
    let s = T.create(A);
    for (let i = 1; i < n; i++) s = T.open(s, B);
    const id = s.tabs[from].id, to = (from + offset) % n;
    const moved = T.move(s, id, to);
    assert.equal(moved.tabs[to], s.tabs[from]);
    assert.equal(moved.tabs.length, s.tabs.length);
    assert.deepEqual(new Set(moved.tabs.map(t => t.id)), new Set(s.tabs.map(t => t.id)));
    assert.ok(moved.tabs.every(t => s.tabs.includes(t)));
    assert.equal(moved.activeId, s.activeId);
    assert.equal(moved.nextId, s.nextId);
    assert.deepEqual(T.move(moved, id, from), s);
    checkInvariants(moved);
  }), PBT);
});

test('config restores names by the original URL slot, accepting legacy and object entries', () => {
  const s = T.fromConfig({ tabs: [null, A, { name: 'discard' }, { url: B, name: ' Local ' }, C, A],
    tabNames: ['discard', ' First ', 'discard', 'Ignored', null], activeTab: 1 }, A);
  assert.deepEqual(T.toConfig(s), { tabs: [A, B, C, A], tabNames: ['First', 'Local', '', ''], activeTab: 1 });
  assert.deepEqual(T.toConfig(T.fromConfig({ tabs: [A, B], activeTab: 1 }, C)),
    { tabs: [A, B], tabNames: [], activeTab: 1 });
  assert.deepEqual(T.toConfig(T.fromConfig({ tabs: [{ url: A }, { url: B, name: '' }], tabNames: ['Sidecar', 'Ignored', 'Extra'] }, C)),
    { tabs: [A, B], tabNames: ['Sidecar', ''], activeTab: 0 });
  assert.deepEqual(T.toConfig(T.fromConfig({ tabs: [A], tabNames: 'wrong' }, C)),
    { tabs: [A], tabNames: [], activeTab: 0 });
  assert.deepEqual(T.toConfig(T.rename(T.rename(T.create(A), 1, 'Name'), 1, '')), { tabs: [A], tabNames: [], activeTab: 0 });
});

test('property: named and reordered tabs round-trip as config', () => {
  fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom(A, B, C), rawName), { minLength: 2, maxLength: 6 }), fc.nat(5), (entries, slot) => {
    let s = T.rename(T.create(entries[0][0]), 1, entries[0][1]);
    for (const [url, raw] of entries.slice(1)) {
      s = T.open(s, url);
      s = T.rename(s, s.activeId, raw);
    }
    const moved = T.move(s, s.activeId, slot % entries.length);
    const back = T.fromConfig(T.toConfig(moved), A);
    assert.deepEqual(back.tabs.map(({ url, name }) => [url, name]), moved.tabs.map(({ url, name }) => [url, name]));
    assert.equal(T.activeTab(back).url, T.activeTab(moved).url);
    assert.equal(T.toConfig(back).activeTab, slot % entries.length);
  }), PBT);
});

/** @param {ReturnType<typeof T.create>} s */
function checkInvariants(s) {
  const ids = s.tabs.map(t => t.id);
  assert.ok(ids.length >= 1 && ids.length <= 6);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => Number.isSafeInteger(id) && id > 0 && id < s.nextId));
  assert.ok(ids.includes(s.activeId));
  assert.ok(s.tabs.every(t => /^https?:$/.test(new URL(t.url).protocol)));
  assert.ok([s, s.tabs, ...s.tabs].every(Object.isFrozen));
}

test('properties: random edits agree with a URL-list model and retain invariants', () => {
  const op = fc.record({ kind: fc.constantFrom('open', 'duplicate', 'close', 'activate', 'next', 'prev', 'url', 'title'),
    slot: fc.nat(8), url: fc.constantFrom(A, B, C), title: fc.string() });
  fc.assert(fc.property(fc.array(op, { maxLength: 200, size: 'large' }), ops => {
    let s = T.create(A), index = 0;
    const urls = [A];
    for (const { kind, slot, url, title } of ops) {
      const before = s, snapshot = JSON.stringify(s), id = s.tabs[slot]?.id ?? -1;
      switch (kind) {
        case 'open': s = T.open(s, url); if (urls.length < 6) index = urls.push(url) - 1; break;
        case 'duplicate':
          s = T.duplicate(s);
          if (urls.length < 6) { urls.splice(index + 1, 0, urls[index]); index++; }
          break;
        case 'close':
          s = T.close(s, id);
          if (slot < urls.length && urls.length > 1) {
            urls.splice(slot, 1);
            index = slot < index ? index - 1 : Math.min(index, urls.length - 1);
          }
          break;
        case 'activate': s = T.activate(s, id); if (slot < urls.length) index = slot; break;
        case 'next': s = T.next(s); index = index + 1 === urls.length ? 0 : index + 1; break;
        case 'prev': s = T.prev(s); index = index === 0 ? urls.length - 1 : index - 1; break;
        case 'url': s = T.updateUrl(s, id, url); if (slot < urls.length) urls[slot] = url; break;
        case 'title': s = T.updateTitle(s, id, title); break;
      }
      checkInvariants(s);
      assert.equal(JSON.stringify(before), snapshot);
      if (JSON.stringify(s) === snapshot) assert.equal(s, before);
      assert.ok(s.nextId >= before.nextId);
      for (const t of s.tabs) if (!before.tabs.some(b => b.id === t.id)) assert.ok(t.id >= before.nextId);
      assert.deepEqual(T.toConfig(s), { tabs: urls, tabNames: [], activeTab: index });
      assert.deepEqual(T.toConfig(T.fromConfig(T.toConfig(s), A)), T.toConfig(s));
      assert.equal(s.tabs.reduce(p => T.next(p), s).activeId, s.activeId);
      assert.equal(T.prev(T.next(s)).activeId, s.activeId);
    }
  }), PBT);
});

test('property: arbitrary config yields a valid tab set', () => {
  const raw = fc.oneof(fc.anything(), fc.record({ tabs: fc.array(fc.oneof(fc.anything(), fc.constantFrom(A, B, C))), activeTab: fc.anything() }));
  fc.assert(fc.property(raw, input => checkInvariants(T.fromConfig(input, A))), PBT);
});
