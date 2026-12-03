'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fc = require('fast-check');
const T = require('../src/domain/tab-set');

const A = 'https://example.org/a', B = 'http://example.org/b', C = 'https://example.org/c';
const PBT = { seed: 44564, numRuns: 300 };

test('create returns an immutable single active tab; meaningless actions retain identity', () => {
  const s = T.create(A);
  assert.deepEqual(s, { tabs: [{ id: 1, url: A, title: '' }], activeId: 1, nextId: 2 });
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
  assert.deepEqual(T.activeTab(dup), { id: 4, url: B, title: 'A title' });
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
  assert.deepEqual(T.toConfig(s), { tabs: [B, B, C, A, B, C], activeTab: 2 });
  assert.deepEqual(s.tabs.map(t => t.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(s.nextId, 7);
  assert.deepEqual(T.toConfig(T.fromConfig(raw, A, 2)), { tabs: [B, B], activeTab: 0 });
  for (const activeTab of [-1, 6, 0.5, NaN, '2']) {
    assert.equal(T.fromConfig({ ...raw, activeTab }, A).activeId, 1);
  }
  for (const input of [null, 0, [], { tabs: 'wrong' }, { tabs: [null, 'about:blank'] }]) {
    assert.deepEqual(T.fromConfig(input, A), T.create(A));
  }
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
      assert.deepEqual(T.toConfig(s), { tabs: urls, activeTab: index });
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
