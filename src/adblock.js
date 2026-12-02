'use strict';
const fs = require('node:fs/promises');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');

const MAX_AGE = 24 * 60 * 60 * 1000;

async function loadBlocker(cachePath) {
  let cached, fresh;
  try {
    const stat = await fs.stat(cachePath);
    cached = ElectronBlocker.deserialize(await fs.readFile(cachePath));
    fresh = Date.now() - stat.mtimeMs < MAX_AGE;
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('Cache AdBlock non leggibile:', e.message);
  }
  if (fresh) return { engine: cached, source: 'cache' };

  const signal = AbortSignal.timeout(12000);
  let engine;
  try {
    engine = await ElectronBlocker.fromPrebuiltFull(async (url) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
      return response;
    });
  } catch (e) {
    if (!cached) throw e;
    console.warn('Aggiornamento AdBlock non riuscito; uso la cache:', e.message);
    return { engine: cached, source: 'cache-offline' };
  }
  try {
    await fs.writeFile(cachePath + '.tmp', engine.serialize());
    await fs.rename(cachePath + '.tmp', cachePath);
  } catch (e) { console.warn('Cache AdBlock non salvata:', e.message); }
  return { engine, source: 'download' };
}

// Run in a separate world on Maxroll only. Use its own dismissal action so
// React removes the backdrop and releases any scroll lock, not just the text.
function dismissMaxrollModal() {
  if (location.origin !== 'https://maxroll.gg' || window.__d4ModalObserver) return;
  const state = window.__d4ModalObserver = { dismissed: 0 };
  const attempted = new WeakSet();
  function scan() {
    for (const heading of document.querySelectorAll('[data-nosnippet] h3')) {
      if (!/^attention ad[\s\u2010-\u2015-]*block user$/i.test(heading.textContent.trim())) continue;
      const overlay = heading.closest('.fixed.inset-0');
      if (!overlay || attempted.has(overlay)) continue;
      const dismiss = [...overlay.querySelectorAll('button')].find(b => /^no thanks$/i.test(b.textContent.trim()));
      if (!dismiss || dismiss.disabled) continue;
      attempted.add(overlay);
      state.dismissed++;
      dismiss.click();
    }
  }
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  scan();
}

module.exports = { loadBlocker, dismissMaxrollModal };
