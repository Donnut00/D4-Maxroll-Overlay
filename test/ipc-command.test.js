'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fc = require('fast-check');
const { decodeNavCommand, decodePanelCommand, decodeResizeCommand } = require('../src/domain/ipc-command');
const { isHttpUrl } = require('../src/domain/web-url');

const noPayloadActions = ['back', 'forward', 'home', 'reload', 'stop', 'zoom-in', 'zoom-out',
  'zoom-reset', 'click-through', 'adblock', 'hide', 'quit'];
const tabActions = ['tab-new', 'tab-duplicate', 'tab-close', 'tab-activate'];
const navActions = new Set([...noPayloadActions, 'go', 'opacity', ...tabActions, 'tab-rename', 'tab-move']);

test('tab-rename accepts raw names up to 200 code units and ignores extra fields', () => {
  for (const name of ['', '  Build  ', 'a'.repeat(60), '😀'.repeat(100)]) {
    assert.deepEqual(decodeNavCommand('tab-rename', { id: 3, name, extra: true }), { type: 'tab-rename', id: 3, name });
  }
  for (const name of [null, 1, [], undefined, 'a'.repeat(201)]) assert.equal(decodeNavCommand('tab-rename', { id: 3, name }), null);
});

test('tab-move requires a final index within the tab limit', () => {
  for (const toIndex of [0, 5]) {
    assert.deepEqual(decodeNavCommand('tab-move', { id: 3, toIndex, extra: true }), { type: 'tab-move', id: 3, toIndex });
  }
  for (const toIndex of [-1, 1.5, NaN, '2', 6, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.equal(decodeNavCommand('tab-move', { id: 3, toIndex }), null);
  }
});

test('tab editing commands require an object with a positive safe identifier', () => {
  for (const action of ['tab-rename', 'tab-move']) {
    for (const arg of ['3', 3, null, [], undefined]) assert.equal(decodeNavCommand(action, arg), null);
    for (const id of [0, -1, 1.5, '3', null, Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal(decodeNavCommand(action, { id, name: '', toIndex: 0 }), null);
    }
  }
});

test('tab commands without payload ignore it; close and activate require positive safe integers', () => {
  for (const action of tabActions.slice(0, 2)) {
    for (const arg of [undefined, 'ignored', 0, {}]) assert.deepEqual(decodeNavCommand(action, arg), { type: action });
  }
  for (const action of tabActions.slice(2)) {
    for (const id of [1, 3, Number.MAX_SAFE_INTEGER]) assert.deepEqual(decodeNavCommand(action, id), { type: action, id });
    for (const id of [0, -1, 1.5, NaN, Infinity, '3', 3n, null, undefined, {}, Number.MAX_SAFE_INTEGER + 1, new Number(3)]) {
      assert.equal(decodeNavCommand(action, id), null);
    }
  }
});

test('nav has an exact action whitelist; actions without parameters ignore the payload', () => {
  for (const action of noPayloadActions) {
    for (const arg of [undefined, 'https://example.org', 0.5, NaN, { height: 20 }]) {
      assert.deepEqual(decodeNavCommand(action, arg), { type: action });
    }
  }
  for (const action of ['BACK', ' go', '', 'resize-start', 'panel', 'toString', '__proto__', null, 1, new String('back')]) {
    assert.equal(decodeNavCommand(action, 'https://example.org'), null);
  }
});

test('opacity accepts only finite numbers and passes them unchanged to setOpacity', () => {
  for (const opacity of [-1, -0, 0.654321, 2, Number.MAX_VALUE]) {
    assert.deepEqual(decodeNavCommand('opacity', opacity), { type: 'opacity', opacity });
  }
  for (const opacity of [NaN, Infinity, -Infinity, '0.5', true, null, undefined, {}, new Number(0.5), 1n]) {
    assert.equal(decodeNavCommand('opacity', opacity), null);
  }
});

test('go checks the original UTF-16 length before normalization', () => {
  const atLimit = 'https://example.org/'.padEnd(8192, 'x');
  assert.deepEqual(decodeNavCommand('go', atLimit), { type: 'go', candidate: atLimit });
  assert.equal(decodeNavCommand('go', `${atLimit}x`), null);
  assert.equal(decodeNavCommand('go', `${atLimit} `), null);
  assert.equal(decodeNavCommand('go', `${atLimit.slice(0, -1)}😀`), null);
});

test('go repairs isolated UTF-16 surrogates, preserves pairs and rejects a malformed host', () => {
  for (const [arg, candidate] of [
    [' https://example.org/\uD800\uD83D\uDE00 ', 'https://example.org/\uFFFD😀'],
    ['example.org/\uDC00', 'https://example.org/\uFFFD'],
  ]) {
    assert.deepEqual(decodeNavCommand('go', arg), { type: 'go', candidate });
  }
  for (const arg of ['https://\uD800.org/', ' ', 'javascript:alert(1)', 'file:///path', 'data:text/plain,x',
    'about:blank', null, undefined, new URL('https://example.org'), 123]) {
    assert.equal(decodeNavCommand('go', arg), null);
  }
});

test('go still emits a candidate for focus when loadUrl will reject the bare-host result', () => {
  const cmd = decodeNavCommand('go', '1.2.3.999');
  assert.deepEqual(cmd, { type: 'go', candidate: 'https://1.2.3.999' });
  assert.ok(cmd?.type === 'go');
  assert.equal(isHttpUrl(cmd.candidate), false);
});

test('panel close ignores height; open requires a finite height in [0, 2000] before rounding', () => {
  for (const height of [undefined, NaN, Infinity, 2000.4, '20', Symbol('not-a-height')]) {
    assert.deepEqual(decodePanelCommand(false, height), { type: 'panel-close' });
  }
  for (const open of [null, undefined, 0, 1, 'true', new Boolean(true)]) {
    assert.equal(decodePanelCommand(open, 20), null);
  }
  for (const height of [2000.4, -1, -0.1, NaN, Infinity, -Infinity, '20', null, undefined, new Number(20)]) {
    assert.equal(decodePanelCommand(true, height), null);
  }
  for (const [height, rounded] of [[-0, -0], [0, 0], [0.49, 0], [0.5, 1], [1999.5, 2000], [2000, 2000]]) {
    assert.deepEqual(decodePanelCommand(true, height), { type: 'panel-open', height: rounded });
  }
});

test('resize channels have no payload and only recognize the three registered names', () => {
  for (const channel of ['resize-start', 'resize-move', 'resize-end']) {
    assert.deepEqual(decodeResizeCommand(channel), { type: channel });
  }
  for (const channel of ['resize', 'resize-stop', 'Resize-start', 'nav', 'panel', '', null, 42]) {
    assert.equal(decodeResizeCommand(channel), null);
  }
});

test('every go candidate accepted by the loadUrl guard has an HTTP(S) protocol', () => {
  const input = fc.oneof(fc.string(), fc.tuple(
    fc.constantFrom('http://', 'https://', 'javascript:', 'file://', 'data:', 'about:', ''),
    fc.string(),
  ).map(([scheme, path]) => `${scheme}example.org/${path}`));
  fc.assert(fc.property(input, arg => {
    const cmd = decodeNavCommand('go', arg);
    if (cmd?.type !== 'go') return;
    if (isHttpUrl(cmd.candidate)) assert.match(new URL(cmd.candidate).protocol, /^https?:$/);
  }), { seed: 15982, numRuns: 300 });
});

test('actions outside the exact nav whitelist never yield commands', () => {
  const outsideWhitelist = fc.oneof(
    fc.string().filter(action => !navActions.has(action)),
    fc.constantFrom(...navActions).map(action => `${action} `),
    fc.anything().filter(action => typeof action !== 'string'),
  );
  fc.assert(fc.property(outsideWhitelist, fc.constantFrom(0.5, 'https://example.org', null), (action, arg) => {
    assert.equal(decodeNavCommand(action, arg), null);
  }), { seed: 15982, numRuns: 300 });
});

test('decoding a finite in-range panel height yields an integer stable under another decode', () => {
  fc.assert(fc.property(fc.oneof(
    fc.double({ min: 0, max: 2000, noNaN: true }),
    fc.integer({ min: 0, max: 19999 }).map(tenths => tenths / 10),
  ), height => {
    const cmd = decodePanelCommand(true, height);
    assert.ok(cmd?.type === 'panel-open');
    assert.ok(Number.isInteger(cmd.height));
    assert.ok(Math.abs(cmd.height - height) <= 0.5);
    assert.deepEqual(decodePanelCommand(true, cmd.height), cmd);
  }), { seed: 15982, numRuns: 300 });
});
