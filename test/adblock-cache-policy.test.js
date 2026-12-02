'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const fc = require('fast-check');
const {
  decideCacheLoad, decideDownloadResult, fallbackMtime, canReuseEngine,
} = require('../src/domain/adblock-cache-policy');

const HOUR = 3_600_000;
const DAY = 86_400_000;
const NOW = 1_700_000_000_000;

const adapterPath = require.resolve('../src/adblock');
const adapterCode = readFileSync(adapterPath, 'utf8');
const adapterRequire = createRequire(adapterPath);

/**
 * Exercise loadBlocker itself, replacing only its I/O and clock.
 * @param {'missing' | 'corrupt' | 'expired' | number} cache A number is a valid cache's mtime.
 * @param {'ok' | 'http-error' | 'timeout'} download
 * @param {boolean} [failUtimes]
 */
function adapterFixture(cache, download, failUtimes = false) {
  const cached = {};
  const downloaded = { serialize: () => Buffer.alloc(0) };
  const timeout = new DOMException('Timed out', 'TimeoutError');
  /** @type {number[]} */
  const utimes = [];
  const fs = {
    stat() {
      if (cache === 'missing') throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      const mtimeMs = typeof cache === 'number' ? cache : cache === 'corrupt' ? NOW : NOW - DAY;
      return { mtimeMs, atime: new Date(mtimeMs) };
    },
    readFile: () => Buffer.alloc(0),
    /** @param {string} _path @param {Date} _atime @param {Date} mtime */
    utimes(_path, _atime, mtime) {
      utimes.push(mtime.getTime());
      if (failUtimes) throw new Error('utimes failed');
    },
    writeFile() {},
    rename() {},
  };
  const ElectronBlocker = {
    deserialize() {
      if (cache === 'corrupt') throw new Error('corrupt cache');
      return cached;
    },
    /** @param {(url: string) => Promise<unknown>} fetchList */
    async fromPrebuiltFull(fetchList) {
      await fetchList('fixture');
      return downloaded;
    },
  };
  const { loadBlocker } = runInNewContext(adapterCode + '\nmodule.exports', {
    module: { exports: {} },
    /** @param {string} id */
    require(id) {
      if (id === 'node:fs/promises') return fs;
      if (id === '@ghostery/adblocker-electron') return { ElectronBlocker };
      return adapterRequire(id);
    },
    Date: class extends Date { static now() { return NOW; } },
    AbortSignal,
    console: { warn() {} },
    async fetch() {
      if (download === 'timeout') throw timeout;
      return { ok: download === 'ok', status: download === 'ok' ? 200 : 503 };
    },
  });
  return { load: () => loadBlocker('cache.bin'), cached, downloaded, timeout, utimes };
}

test('disk cache is fresh strictly before TTL and accepts future mtime', async () => {
  for (const [mtime, expected] of /** @type {const} */ ([
    [NOW - DAY + 1, 'cache'],
    [NOW - DAY, 'download'],
    [NOW - DAY - 1, 'download'],
    [NOW + 1, 'cache'],
  ])) {
    assert.equal((await adapterFixture(mtime, 'ok').load()).source, expected);
    assert.equal(decideCacheLoad(mtime, NOW), expected);
  }
});

for (const cache of /** @type {const} */ (['missing', 'corrupt', 'expired'])) {
  for (const download of /** @type {const} */ (['ok', 'http-error', 'timeout'])) {
    test(`${cache} cache + ${download} download`, async () => {
      const fixture = adapterFixture(cache, download);
      const hasCachedEngine = cache === 'expired';
      const expected = download === 'ok' ? 'download' : hasCachedEngine ? 'cache-offline' : 'error';
      if (expected === 'error') {
        await assert.rejects(fixture.load(), download === 'timeout'
          ? (error) => error === fixture.timeout
          : /HTTP 503: fixture/);
      } else {
        const result = await fixture.load();
        assert.equal(result.source, expected);
        assert.equal(result.engine, expected === 'download' ? fixture.downloaded : fixture.cached);
      }
      assert.deepEqual(fixture.utimes, expected === 'cache-offline' ? [NOW - DAY + HOUR] : []);
      assert.equal(decideCacheLoad(hasCachedEngine ? NOW - DAY : undefined, NOW), 'download');
      assert.equal(decideDownloadResult(download === 'ok', hasCachedEngine), expected);
    });
  }
}

test('failed utimes does not turn a usable offline fallback into an error', async () => {
  const fixture = adapterFixture('expired', 'timeout', true);
  const result = await fixture.load();
  assert.equal(result.source, 'cache-offline');
  assert.equal(result.engine, fixture.cached);
  assert.deepEqual(fixture.utimes, [NOW - DAY + HOUR]);
  assert.equal(fallbackMtime(NOW), fixture.utimes[0]);
  assert.equal(decideDownloadResult(false, true), result.source);
});

test('memory reuses a downloaded or fresh cached engine for 24 h', () => {
  assert.equal(canReuseEngine(false, NOW, NOW), false);
  for (const source of /** @type {const} */ (['download', 'cache'])) {
    assert.equal(canReuseEngine(true, NOW, NOW + DAY - 1, source), true);
    assert.equal(canReuseEngine(true, NOW, NOW + DAY, source), false);
  }
});

test('offline fallback retries after 1 h with either disk or memory cache', () => {
  assert.equal(decideCacheLoad(fallbackMtime(NOW), NOW + HOUR - 1), 'cache');
  assert.equal(decideCacheLoad(fallbackMtime(NOW), NOW + HOUR), 'download');
  assert.equal(canReuseEngine(true, NOW, NOW + HOUR - 1, 'cache-offline'), true);
  assert.equal(canReuseEngine(true, NOW, NOW + HOUR, 'cache-offline'), false);
});

const timestamps = fc.integer({ min: 0, max: 4_102_444_800_000 });
const propertyOptions = { seed: 0xB5, numRuns: 500 };

test('at a fixed mtime, an expired cache stays expired as now increases', () => {
  fc.assert(fc.property(
    timestamps,
    fc.integer({ min: DAY, max: 365 * DAY }),
    fc.integer({ min: 1, max: 365 * DAY }),
    (mtime, elapsed, advance) => {
      const now = mtime + elapsed;
      assert.equal(decideCacheLoad(mtime, now), 'download');
      assert.equal(decideCacheLoad(mtime, now + advance), 'download');
    },
  ), propertyOptions);
});

test('fallback mtime remains fresh until precisely one hour after fallback', () => {
  fc.assert(fc.property(timestamps, (now) => {
    const mtime = fallbackMtime(now);
    assert.equal(decideCacheLoad(mtime, now + HOUR - 1), 'cache');
    assert.equal(decideCacheLoad(mtime, now + HOUR), 'download');
  }), propertyOptions);
});
