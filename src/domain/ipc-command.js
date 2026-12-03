/// <reference lib="es2024.string" />
'use strict';
const { normalizeNavigationInput } = require('./web-url');
const { MAX_TABS } = require('./tab-set');

/**
 * @typedef {{ type: 'back' | 'forward' | 'home' | 'reload' | 'stop' | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'click-through' | 'adblock' | 'hide' | 'quit' | 'tab-new' | 'tab-duplicate' }
 *   | { type: 'tab-close' | 'tab-activate', id: number }
 *   | { type: 'tab-rename', id: number, name: string }
 *   | { type: 'tab-move', id: number, toIndex: number }
 *   | { type: 'go', candidate: string }
 *   | { type: 'opacity', opacity: number }} NavCommand
 * @typedef {{ type: 'panel-close' } | { type: 'panel-open', height: number }} PanelCommand
 * @typedef {{ type: 'resize-start' | 'resize-move' | 'resize-end' }} ResizeCommand
 */

/**
 * A go candidate still goes through loadUrl's isHttpUrl guard. The adapter
 * focuses the view for any candidate, even if that guard rejects the load.
 * @param {unknown} action
 * @param {unknown} [arg]
 * @returns {NavCommand | null}
 */
function decodeNavCommand(action, arg) {
  if (typeof action !== 'string') return null;
  switch (action) {
    case 'back': case 'forward': case 'home': case 'reload': case 'stop':
    case 'zoom-in': case 'zoom-out': case 'zoom-reset': case 'click-through':
    case 'adblock': case 'hide': case 'quit': case 'tab-new': case 'tab-duplicate':
      return { type: action };
    case 'tab-close': case 'tab-activate':
      return typeof arg === 'number' && Number.isSafeInteger(arg) && arg > 0 ? { type: action, id: arg } : null;
    case 'tab-rename': case 'tab-move': {
      if (!arg || typeof arg !== 'object' || Array.isArray(arg)) return null;
      const { id, name, toIndex } = /** @type {{ id?: unknown, name?: unknown, toIndex?: unknown }} */ (arg);
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
      if (action === 'tab-rename') return typeof name === 'string' && name.length <= 200 ? { type: action, id, name } : null;
      return typeof toIndex === 'number' && Number.isSafeInteger(toIndex) && toIndex >= 0 && toIndex < MAX_TABS
        ? { type: action, id, toIndex } : null;
    }
    case 'go': {
      if (typeof arg !== 'string' || arg.length > 8192) return null;
      const candidate = normalizeNavigationInput(arg.toWellFormed());
      return candidate ? { type: 'go', candidate } : null;
    }
    case 'opacity':
      return typeof arg === 'number' && Number.isFinite(arg) ? { type: 'opacity', opacity: arg } : null;
    default:
      return null;
  }
}

/**
 * @param {unknown} open
 * @param {unknown} [height]
 * @returns {PanelCommand | null}
 */
function decodePanelCommand(open, height) {
  if (typeof open !== 'boolean') return null;
  if (!open) return { type: 'panel-close' };
  if (typeof height !== 'number' || !Number.isFinite(height) || height < 0 || height > 2000) return null;
  return { type: 'panel-open', height: Math.round(height) };
}

/** @param {unknown} channel @returns {ResizeCommand | null} */
function decodeResizeCommand(channel) {
  switch (channel) {
    case 'resize-start': case 'resize-move': case 'resize-end':
      return { type: channel };
    default:
      return null;
  }
}

module.exports = { decodeNavCommand, decodePanelCommand, decodeResizeCommand };
