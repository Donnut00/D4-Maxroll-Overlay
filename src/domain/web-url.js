'use strict';

/** @param {unknown} value */
function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}

/**
 * Returns a candidate, not a guarantee of loadability: bare hosts were only
 * checked by regex here; loadUrl applies isHttpUrl before actual navigation.
 * @param {unknown} input
 * @returns {string | null}
 */
function normalizeNavigationInput(input) {
  if (typeof input !== 'string') return null;
  const txt = input.trim();
  if (!txt) return null;
  if (/^https?:\/\//i.test(txt)) return isHttpUrl(txt) ? txt : null;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(txt) && !/\s/.test(txt)) return 'https://' + txt;
  return null;
}

module.exports = { isHttpUrl, normalizeNavigationInput };
