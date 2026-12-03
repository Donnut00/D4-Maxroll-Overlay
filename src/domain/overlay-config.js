'use strict';
// Logica pura della config overlay, copiata VERBATIM da src/main.js @ f15982e
// (DEFAULTS r.40-49, loadConfig r.60-72, bounded r.163, scelta URL r.543).
// I/O fs, debounce e rename .tmp restano nell'adattatore (main.js).

/**
 * @typedef {{ [key: string]: unknown }} Config  Chiavi note + chiavi sconosciute conservate.
 * @typedef {{ smoke?: boolean }} NormalizeOptions
 */

const HOME_URL = 'https://maxroll.gg/d4/tierlists';

const DEFAULTS = {
  bounds: null, opacity: 1.0, zoomFactor: 1.0, lastUrl: HOME_URL, restoreLastUrl: true,
  adblock: true, snapToGame: false, gameWindowTitle: 'Diablo IV', muteAudio: true,
  hotkey: {
    toggle: 'CommandOrControl+Shift+M', clickThrough: 'CommandOrControl+Shift+N',
    back: 'CommandOrControl+Shift+B', forward: 'CommandOrControl+Shift+F', home: 'CommandOrControl+Shift+H',
    scrollUp: 'CommandOrControl+Shift+PageUp', scrollDown: 'CommandOrControl+Shift+PageDown',
    opacityUp: 'CommandOrControl+Shift+Up', opacityDown: 'CommandOrControl+Shift+Down',
    tabNext: 'CommandOrControl+Shift+.', tabPrev: 'CommandOrControl+Shift+,',
    tabNew: 'CommandOrControl+Shift+T', tabDuplicate: 'CommandOrControl+Shift+D',
  },
};

/**
 * @param {any} n
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function bounded(n, min, max, fallback) { return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback; }

/**
 * Decodifica il testo del file: JSON rotto / testo assente / radice non oggetto (array, null, numero...) => {}.
 * @param {unknown} text
 * @returns {Record<string, any>}
 */
function parseConfigText(text) {
  /** @type {any} */
  let c = {};
  try { c = JSON.parse(/** @type {string} */ (text)); } catch { /* JSON rotto/assente: resta {} (come main.js) */ }
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  return c;
}

/**
 * Merge con DEFAULTS + normalizzazione. Accetta qualsiasi valore (radici non oggetto => {}).
 * @param {unknown} raw
 * @param {NormalizeOptions} [opts]
 * @returns {Config}
 */
function normalizeConfig(raw, opts = {}) {
  const SMOKE = !!opts.smoke;
  /** @type {any} */
  let c = raw;
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  /** @type {any} */
  let cfg = { ...DEFAULTS, ...c, hotkey: { ...DEFAULTS.hotkey, ...(c.hotkey || {}) } };
  cfg.opacity = bounded(cfg.opacity, 0.35, 1, DEFAULTS.opacity);
  cfg.zoomFactor = bounded(cfg.zoomFactor, 0.3, 3, DEFAULTS.zoomFactor);
  cfg.adblock = cfg.adblock !== false;
  cfg.muteAudio = cfg.muteAudio !== false;
  cfg.gameWindowTitle = typeof cfg.gameWindowTitle === 'string' && cfg.gameWindowTitle.trim() && !cfg.gameWindowTitle.includes('\0')
    ? cfg.gameWindowTitle.trim() : DEFAULTS.gameWindowTitle;
  if (SMOKE) cfg = { ...cfg, adblock: true, bounds: null, opacity: 1, zoomFactor: 1, snapToGame: false, hotkey: { ...DEFAULTS.hotkey } };
  return cfg;
}

/** Equivale a loadConfig() senza fs: testo del file => Config. */
/**
 * @param {unknown} text
 * @param {NormalizeOptions} [opts]
 * @returns {Config}
 */
function loadConfigFromText(text, opts) { return normalizeConfig(parseConfigText(text), opts); }

/**
 * URL iniziale (main.js r.543: `cfg.restoreLastUrl && isHttpUrl(cfg.lastUrl) ? cfg.lastUrl : HOME_URL`).
 * isHttpUrl è iniettata. In main.js è applicata solo se !SMOKE (responsabilità dell'adattatore).
 * @param {Config} cfg
 * @param {(value: unknown) => boolean} isHttpUrl
 * @returns {unknown}
 */
function chooseStartUrl(cfg, isHttpUrl) {
  return cfg.restoreLastUrl && isHttpUrl(cfg.lastUrl) ? cfg.lastUrl : HOME_URL;
}

module.exports = { HOME_URL, DEFAULTS, bounded, parseConfigText, normalizeConfig, loadConfigFromText, chooseStartUrl };
