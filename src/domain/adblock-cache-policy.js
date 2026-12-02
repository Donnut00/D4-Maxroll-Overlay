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
 * blockerLoadedAt is the time setupAdblock installed the engine, regardless
 * of its source. It is not the disk mtime or the offline retry deadline.
 * @param {boolean} hasBlocker
 * @param {number} blockerLoadedAt
 * @param {number} now
 */
function canReuseEngine(hasBlocker, blockerLoadedAt, now) {
  return !(!hasBlocker || now - blockerLoadedAt >= MAX_AGE);
}

module.exports = { MAX_AGE, RETRY_DELAY, decideCacheLoad, decideDownloadResult, fallbackMtime, canReuseEngine };
