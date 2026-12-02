'use strict';

const MAX_AGE = 24 * 60 * 60 * 1000;
const RETRY_DELAY = 60 * 60 * 1000;

/**
 * A mtime belongs to a successfully deserialized cache; missing and corrupt
 * files both supply undefined, even if stat succeeded for the latter.
 * @param {number | undefined} cachedMtimeMs
 * @param {number} now
 */
function decideCacheLoad(cachedMtimeMs, now) {
  return cachedMtimeMs !== undefined && now - cachedMtimeMs < MAX_AGE ? 'cache' : 'download';
}

/**
 * An update failure propagates the original error only without a decoded cache.
 * Retimestamping on offline fallback and persisting a download are best effort.
 * @param {boolean} downloadSucceeded
 * @param {boolean} hasCachedEngine
 */
function decideDownloadResult(downloadSucceeded, hasCachedEngine) {
  if (downloadSucceeded) return 'download';
  if (!hasCachedEngine) return 'error';
  return 'cache-offline';
}

/** @param {number} now */
function fallbackMtime(now) {
  return now - MAX_AGE + RETRY_DELAY;
}

/**
 * blockerLoadedAt is the time setupAdblock installed the engine. Offline
 * fallback uses the shorter disk retry interval instead of the usual TTL.
 * @param {boolean} hasBlocker
 * @param {number} blockerLoadedAt
 * @param {number} now
 * @param {string | null} [source]
 */
function canReuseEngine(hasBlocker, blockerLoadedAt, now, source) {
  const maxAge = source === 'cache-offline' ? RETRY_DELAY : MAX_AGE;
  return !(!hasBlocker || now - blockerLoadedAt >= maxAge);
}

module.exports = { MAX_AGE, RETRY_DELAY, decideCacheLoad, decideDownloadResult, fallbackMtime, canReuseEngine };
