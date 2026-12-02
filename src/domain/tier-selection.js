'use strict';

/**
 * Regola di selezione tier/hub, copiata verbatim da src/toolbar.js:92-95 e 129-133.
 * UMD minimale (nessun global oltre a TierSelectionApi/TierSelection): CommonJS in Node, globalThis.TierSelection in un <script> classico.
 */
const TierSelectionApi = (() => {
  /** @typedef {{ id?: string, label?: string, url: string }} Tier */

  /**
   * @param {string} url
   * @param {string} homeUrl
   * @returns {boolean}
   */
  function isHub(url, homeUrl) {
    try { const u = new URL(url); return (u.origin + u.pathname).replace(/\/+$/, '') === homeUrl.replace(/\/+$/, ''); } catch { return false; }
  }

  /**
   * @param {string | undefined} url
   * @param {Tier[]} tiers
   * @returns {Tier | null}
   */
  function currentTier(url, tiers) { return url ? tiers.find(t => url.startsWith(t.url)) || null : null; }

  /**
   * hub e tier sono calcolati indipendentemente (come in render()); `kind`
   * riflette la precedenza del menu: tier > hub > none.
   * @param {string | undefined} currentUrl
   * @param {Tier[]} tierlists
   * @param {string} [homeUrl]
   * @returns {{ kind: 'tier', tier: Tier, index: number, hub: boolean } | { kind: 'hub', tier: null, index: -1, hub: true } | { kind: 'none', tier: null, index: -1, hub: false }}
   */
  function selectTier(currentUrl, tierlists, homeUrl) {
    const home = homeUrl || '';
    const hub = isHub(/** @type {string} */ (currentUrl), home);
    const cur = currentTier(currentUrl, tierlists);
    if (cur) return { kind: 'tier', tier: cur, index: tierlists.indexOf(cur), hub };
    if (hub) return { kind: 'hub', tier: null, index: -1, hub: true };
    return { kind: 'none', tier: null, index: -1, hub: false };
  }

  return { isHub, currentTier, selectTier };
})();

if (typeof module === 'object' && module && module.exports) module.exports = TierSelectionApi;
else /** @type {any} */ (globalThis).TierSelection = TierSelectionApi;
