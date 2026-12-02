'use strict';
const fs = require('node:fs/promises');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');

const { decideCacheLoad, decideDownloadResult, fallbackMtime } = require('./domain/adblock-cache-policy');
const PREMIUM_SELECTOR = 'section[aria-label="Maxroll Premium"], section[class*="_PremiumStrip_"]';

async function loadBlocker(cachePath) {
  let cached, stat;
  try {
    stat = await fs.stat(cachePath);
    cached = ElectronBlocker.deserialize(await fs.readFile(cachePath));
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('Cache AdBlock non leggibile:', e.message);
  }
  if (decideCacheLoad(cached ? stat.mtimeMs : undefined, Date.now()) === 'cache') return { engine: cached, source: 'cache' };

  let engine;
  try {
    engine = await ElectronBlocker.fromPrebuiltFull(async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
      return response;
    });
  } catch (e) {
    if (decideDownloadResult(false, !!cached) === 'error') throw e;
    console.warn('Aggiornamento AdBlock non riuscito; uso la cache:', e.message);
    // The existing file expires again in one hour, without rewriting the engine.
    try { await fs.utimes(cachePath, stat.atime, new Date(fallbackMtime(Date.now()))); }
    catch (err) { console.warn('Scadenza cache AdBlock non aggiornata:', err.message); }
    return { engine: cached, source: 'cache-offline' };
  }
  try {
    await fs.writeFile(cachePath + '.tmp', engine.serialize());
    await fs.rename(cachePath + '.tmp', cachePath);
  } catch (e) { console.warn('Cache AdBlock non salvata:', e.message); }
  return { engine, source: 'download' };
}

// Also used by smoke, independently of whether the cosmetics are installed.
function findAdLabels() {
  const labels = new Set();
  if (!document.body) return [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const el = node.parentElement;
    if (!el.childElementCount && (/this website is supported by ads/i.test(el.textContent) || /^ADVERTISEMENT$/i.test(el.textContent.trim())) &&
        !el.closest('script,style,template,svg,textarea')) labels.add(el);
  }
  return [...labels];
}

// Runs in the content's isolated world, only on Maxroll with AdBlock active.
function dismissMaxrollModal(findAdLabels, premiumSelector) {
  if (location.origin !== 'https://maxroll.gg' || window.__d4ModalObserver) return;
  const state = window.__d4ModalObserver = { dismissed: 0 };
  const attempts = new Map();
  const modalSelector = '.fixed.inset-0, [role="dialog"]';
  const contentLink = 'a[href^="/d4/"], a[href^="https://maxroll.gg/d4/"]';
  let pending = false;

  function hide(el) {
    if (el.style.getPropertyValue('display') !== 'none' || el.style.getPropertyPriority('display') !== 'important') {
      el.style.setProperty('display', 'none', 'important');
    }
  }
  function unlockScroll() {
    for (const el of [document.documentElement, document.body]) {
      if (el && ['hidden', 'clip'].includes(getComputedStyle(el).overflowY)) el.style.setProperty('overflow-y', 'auto', 'important');
    }
  }
  function finish(overlay, entry) {
    clearTimeout(entry.retry);
    clearTimeout(entry.fallback);
    attempts.delete(overlay);
    if (!overlay.isConnected && entry.count) state.dismissed++;
  }
  function clickDismiss(overlay, entry) {
    if (!overlay.isConnected) { finish(overlay, entry); return; }
    if (entry.count >= 5 || entry.hidden) return;
    const dismiss = [...overlay.querySelectorAll('button, [role="button"]')].find(button =>
      !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
      /no\s+thanks|continue|dismiss|close/i.test(`${button.textContent} ${button.getAttribute('aria-label') || ''}`));
    if (dismiss) { entry.count++; dismiss.click(); }
    else if (!entry.warned) { entry.warned = true; console.warn('D4 Overlay: pulsante di chiusura del modal AdBlock non trovato'); }
    entry.retry = setTimeout(() => clickDismiss(overlay, entry), 300);
  }
  function scanModals() {
    for (const [overlay, entry] of attempts) if (!overlay.isConnected) finish(overlay, entry);
    const candidates = [...document.querySelectorAll(modalSelector)].filter(overlay => /ad.?block/i.test(overlay.textContent));
    for (const candidate of candidates) {
      // Prefer the outer backdrop for a nested dialog, not just its panel.
      if (attempts.has(candidate) || candidates.some(other => other !== candidate && other.contains(candidate))) continue;
      const entry = { count: 0, warned: false, hidden: false };
      attempts.set(candidate, entry);
      entry.fallback = setTimeout(() => {
        if (!candidate.isConnected || !/ad.?block/i.test(candidate.textContent)) { finish(candidate, entry); return; }
        clearTimeout(entry.retry);
        entry.hidden = true;
        hide(candidate);
        unlockScroll();
      }, 3000);
      clickDismiss(candidate, entry);
    }
  }
  function scanCosmetics() {
    for (const strip of document.querySelectorAll(premiumSelector)) hide(strip);
    const targets = new Set();
    for (const label of findAdLabels()) {
      let slot = label;
      for (let node = label.parentElement; node && !node.matches('body, main, article, aside, section'); node = node.parentElement) {
        if (node.matches(contentLink) || node.querySelector(contentLink) ||
            [...node.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].some(h => !/^ADVERTISEMENT$/i.test(h.textContent.trim())) ||
            node.textContent.replace(/ADVERTISEMENT|this website is supported by ads\.?/gi, '').trim()) break;
        slot = node;
        // Stop at the live Maxroll rail widget, before its shared AuthorCard row.
        if (node.matches('[class*="_AdWidget_"]')) break;
      }
      targets.add(slot);
    }
    for (const slot of targets) hide(slot);
  }
  function scan() { pending = false; scanModals(); scanCosmetics(); }
  new MutationObserver(() => {
    if (!pending) { pending = true; setTimeout(scan, 150); }
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
}

module.exports = { PREMIUM_SELECTOR, loadBlocker, findAdLabels, dismissMaxrollModal };
