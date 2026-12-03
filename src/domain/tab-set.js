'use strict';
const { isHttpUrl } = require('./web-url');

const MAX_TABS = 6;
const MAX_TITLE = 200;
/** @typedef {Readonly<{ id: number, url: string, title: string }>} Tab */
/** @typedef {Readonly<{ tabs: readonly Tab[], activeId: number, nextId: number }>} TabSet */

/** @param {readonly Tab[]} tabs @param {number} activeId @param {number} nextId @returns {TabSet} */
function state(tabs, activeId, nextId) {
  return Object.freeze({ tabs: Object.freeze(tabs), activeId, nextId });
}

/** @param {number} id @param {string} url @param {string} [title] @returns {Tab} */
function tab(id, url, title = '') { return Object.freeze({ id, url, title }); }

/** @param {string} url A validated HTTP(S) URL. */
function create(url) { return state([tab(1, url)], 1, 2); }

/** @param {TabSet} set @param {number} [id] */
function indexOf(set, id = set.activeId) { return set.tabs.findIndex(t => t.id === id); }

/** @param {TabSet} set @returns {Tab} */
function activeTab(set) { return set.tabs[indexOf(set)]; }

/** @param {TabSet} set @param {number} index @param {string} url @param {string} [title] */
function insert(set, index, url, title) {
  const tabs = set.tabs.slice();
  tabs.splice(index, 0, tab(set.nextId, url, title));
  return state(tabs, set.nextId, set.nextId + 1);
}

/** @param {TabSet} set @param {string} url */
function open(set, url, max = MAX_TABS) {
  return set.tabs.length >= Math.min(max, MAX_TABS) || !isHttpUrl(url) ? set : insert(set, set.tabs.length, url);
}

/** @param {TabSet} set */
function duplicate(set, max = MAX_TABS) {
  if (set.tabs.length >= Math.min(max, MAX_TABS)) return set;
  const index = indexOf(set), { url, title } = set.tabs[index];
  return insert(set, index + 1, url, title);
}

/** @param {TabSet} set @param {number} id */
function close(set, id) {
  const index = indexOf(set, id);
  if (index < 0 || set.tabs.length === 1) return set;
  const tabs = set.tabs.slice();
  tabs.splice(index, 1);
  return state(tabs, id === set.activeId ? (tabs[index] ?? tabs[index - 1]).id : set.activeId, set.nextId);
}

/** @param {TabSet} set @param {number} id */
function activate(set, id) {
  return id === set.activeId || indexOf(set, id) < 0 ? set : state(set.tabs, id, set.nextId);
}

/** @param {TabSet} set @param {number} delta */
function step(set, delta) {
  const n = set.tabs.length;
  return activate(set, set.tabs[(indexOf(set) + delta + n) % n].id);
}
/** @param {TabSet} set */
function next(set) { return step(set, 1); }
/** @param {TabSet} set */
function prev(set) { return step(set, -1); }

/** @param {TabSet} set @param {number} id @param {'url' | 'title'} key @param {string} value */
function update(set, id, key, value) {
  const index = indexOf(set, id);
  if (index < 0 || set.tabs[index][key] === value) return set;
  const tabs = set.tabs.slice();
  tabs[index] = Object.freeze({ ...tabs[index], [key]: value });
  return state(tabs, set.activeId, set.nextId);
}
/** @param {TabSet} set @param {number} id @param {string} url */
function updateUrl(set, id, url) { return isHttpUrl(url) ? update(set, id, 'url', url) : set; }
/** @param {TabSet} set @param {number} id @param {unknown} title */
function updateTitle(set, id, title) {
  return update(set, id, 'title', typeof title === 'string' ? title.trim().slice(0, MAX_TITLE) : '');
}

/** @param {unknown} raw @param {string} fallbackUrl */
function fromConfig(raw, fallbackUrl, max = MAX_TABS) {
  const cfg = /** @type {{ tabs?: unknown, activeTab?: unknown } | null} */ (raw);
  if (!Array.isArray(cfg?.tabs)) return create(fallbackUrl);
  const tabs = cfg.tabs.filter(isHttpUrl).slice(0, Math.max(0, Math.min(max, MAX_TABS))).map((url, i) => tab(i + 1, url));
  if (!tabs.length) return create(fallbackUrl);
  const index = cfg.activeTab;
  const selected = typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < tabs.length ? index : 0;
  return state(tabs, tabs[selected].id, tabs.length + 1);
}

/** @param {TabSet} set @returns {{ tabs: string[], activeTab: number }} */
function toConfig(set) { return { tabs: set.tabs.map(t => t.url), activeTab: indexOf(set) }; }

module.exports = { MAX_TABS, create, open, duplicate, close, activate, next, prev, updateUrl, updateTitle, activeTab, fromConfig, toConfig };
