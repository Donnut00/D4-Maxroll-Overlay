'use strict';
// Geometria pura dell'overlay (estratta verbatim da src/main.js @ f15982e).
// Selezione display Electron, cursore e conversione DIP restano nell'adattatore.

/** @typedef {import('./types').Bounds} Bounds */

const MIN_WIDTH = 480;
const MIN_HEIGHT = 400;

/** main.js:168-173 */
/**
 * @param {Bounds} b
 * @param {Bounds} w workArea
 * @returns {Bounds}
 */
function clampBounds(b, w) {
  const width = Math.min(Math.max(MIN_WIDTH, b.width), Math.max(MIN_WIDTH, w.width));
  const height = Math.min(Math.max(MIN_HEIGHT, b.height), Math.max(MIN_HEIGHT, w.height));
  return { x: Math.max(w.x, Math.min(b.x, w.x + w.width - width)),
    y: Math.max(w.y, Math.min(b.y, w.y + w.height - height)), width, height };
}

/**
 * main.js:174-177 (rightPreset, usato da setSizePreset:282-284 e defaultBounds:178-182)
 * @param {Bounds} wa workArea
 * @param {number} fraction
 * @returns {Bounds}
 */
function rightPreset(wa, fraction) {
  const width = Math.max(MIN_WIDTH, Math.ceil(wa.width * fraction));
  return clampBounds({ x: wa.x + wa.width - width, y: wa.y, width, height: wa.height }, wa);
}

/**
 * main.js:178-182: metà destra della workArea del display scelto dall'adattatore.
 * @param {Bounds} workArea
 * @returns {Bounds}
 */
function defaultBoundsFor(workArea) {
  return rightPreset(workArea, 1 / 2);
}

/**
 * main.js:183-189. Le dipendenze nascoste sono callback pigre (come in main.js,
 * i display vengono interrogati solo quando servono).
 * @param {unknown} b
 * @param {(b: Bounds) => Bounds} workAreaFor  display.workArea di screen.getDisplayMatching(b)
 * @param {() => Bounds} defaultWorkArea       workArea del display del gioco o del cursore
 * @returns {Bounds}
 */
function fitBounds(b, workAreaFor, defaultWorkArea) {
  const r = /** @type {any} */ (b);
  if (!r || !['x', 'y', 'width', 'height'].every(k => Number.isSafeInteger(r[k]) && Math.abs(r[k]) <= 1000000) || r.width <= 0 || r.height <= 0) return defaultBoundsFor(defaultWorkArea());
  const w = workAreaFor(r);
  if (r.x >= w.x + w.width || r.x + r.width <= w.x || r.y >= w.y + w.height || r.y + r.height <= w.y) return defaultBoundsFor(defaultWorkArea());
  return clampBounds(r, w);
}

/**
 * main.js:155-160: rect (prima di fitBounds) per agganciarsi alla metà destra del gioco.
 * @param {Bounds} game
 * @returns {Bounds}
 */
function snapRect(game) {
  const width = Math.round(game.width);
  const half = Math.floor(width / 2);
  return { ...game, x: Math.round(game.x) + half, y: Math.round(game.y), width: width - half, height: Math.round(game.height) };
}

/**
 * main.js:285-291: calcolo di moveResizeGrip. `drag` = resizeDrag {bounds,cursor,area},
 * `now` = posizione corrente del cursore. Restituisce i nuovi bounds (il confronto con
 * i bounds correnti resta nell'adattatore).
 * @param {{ bounds: Bounds, cursor: { x: number, y: number }, area: Bounds }} drag
 * @param {{ x: number, y: number }} now
 * @returns {Bounds}
 */
function resizeGripBounds(drag, now) {
  const { bounds, cursor, area } = drag;
  const width = Math.max(MIN_WIDTH, Math.min(bounds.width + now.x - cursor.x, area.x + area.width - bounds.x));
  const height = Math.max(MIN_HEIGHT, Math.min(bounds.height + now.y - cursor.y, area.y + area.height - bounds.y));
  return clampBounds({ ...bounds, width, height }, area);
}

module.exports = { MIN_WIDTH, MIN_HEIGHT, clampBounds, rightPreset, defaultBoundsFor, fitBounds, snapRect, resizeGripBounds };
