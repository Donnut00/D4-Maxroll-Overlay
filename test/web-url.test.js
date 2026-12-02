'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fc = require('fast-check');
const { isHttpUrl, normalizeNavigationInput } = require('../src/domain/web-url');

const forbidden = ['javascript:alert(1)', 'file:///path', 'data:text/plain,x', 'about:blank'];

test('isHttpUrl requires a string parseable as HTTP(S), not an explicit // prefix', () => {
  for (const value of ['http://example.org', 'HTTPS://example.org/a b', 'http:example.org']) {
    assert.equal(isHttpUrl(value), true, value);
  }
  for (const value of [...forbidden, 'example.org', 'https://', 'https://1.2.3.999', null, new URL('https://example.org')]) {
    assert.equal(isHttpUrl(value), false, String(value));
  }
});

test('normalizeNavigationInput trims and preserves HTTP(S) text, or prefixes a bare dotted host', () => {
  for (const [input, expected] of [
    [' \tHTTP://EXAMPLE.ORG/a b\n', 'HTTP://EXAMPLE.ORG/a b'],
    ['https://example.org:8080?x=1', 'https://example.org:8080?x=1'],
    [' https://example.org/\uD800 ', 'https://example.org/\uD800'],
    [' \texample.org\n', 'https://example.org'],
    ['example.org/?x=1', 'https://example.org/?x=1'],
    ['1.2.3.999', 'https://1.2.3.999'], // The bare-host regex is not the final loadUrl guard.
  ]) {
    assert.equal(normalizeNavigationInput(input), expected, input);
  }
});

test('normalizeNavigationInput rejects unsupported schemes, bare ports/queries and bare paths with spaces', () => {
  for (const input of [...forbidden, '', ' \t\n', 'localhost', 'example.org:8080', 'example.org?x=1',
    'example.org/a b', 'https://exa mple.org', 'http:example.org', 'https://', null, 123]) {
    assert.equal(normalizeNavigationInput(input), null, String(input));
  }
});

test('explicit HTTP(S) candidates parse as HTTP(S) or are rejected', () => {
  fc.assert(fc.property(
    fc.constantFrom('http://', 'https://', 'HTTPS://'),
    fc.oneof(fc.string(), fc.string().map(path => `example.org/${path}`)),
    (prefix, rest) => {
      const candidate = normalizeNavigationInput(`${prefix}${rest}`);
      if (candidate !== null) assert.match(new URL(candidate).protocol, /^https?:$/);
    },
  ), { seed: 15982, numRuns: 200 });
});
