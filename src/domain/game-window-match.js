'use strict';

/**
 * Pure decisions behind the Diablo IV window lookup. Win32 calls, koffi ABI,
 * UTF-16 buffers and handles stay in the adapter (src/main.js); handles are
 * opaque here and returned unchanged.
 */

/**
 * @typedef {{ handle: unknown, title: string, visible: unknown }} GameWindowCandidate
 * `title` is the text already read for the window (UTF-16 decoded); `visible`
 * is IsWindowVisible's result, only its truthiness matters.
 */

/**
 * main.js:121-122 (b02c12c): a visible window matches when its text starts,
 * case-sensitively, with the configured title.
 * @param {string} title
 * @param {GameWindowCandidate} candidate
 */
function isGameWindowCandidate(title, candidate) {
  return !!candidate.visible && candidate.title.startsWith(title);
}

/**
 * main.js:113-125: an exact FindWindowW handle (any truthy value, no visibility
 * filter) wins; otherwise the first matching candidate in enumeration order.
 * Stops at the first match, so `candidates` may be a lazy iterable.
 * @param {string} title
 * @param {unknown} exactHandle
 * @param {Iterable<GameWindowCandidate>} candidates
 * @returns {unknown} handle, or null when nothing matches
 */
function selectGameWindow(title, exactHandle, candidates) {
  if (exactHandle) return exactHandle;
  for (const candidate of candidates) {
    if (isGameWindowCandidate(title, candidate)) return candidate.handle;
  }
  return null;
}

/**
 * main.js:137-140: the 50 ms focus retry only runs while the overlay window
 * is open and either hidden or click-through.
 * @param {{ windowOpen: unknown, visible: unknown, clickThrough: unknown }} state
 */
function shouldRetryFocus({ windowOpen, visible, clickThrough }) {
  return !!(windowOpen && (!visible || clickThrough));
}

/**
 * main.js:148-150: only a strictly positive-size rect is converted; returns the
 * physical-pixel rect to give to screenToDipRect, or null.
 * @param {{ left: number, top: number, right: number, bottom: number }} r
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
function gameRectToScreenRect(r) {
  if (!(r.right > r.left && r.bottom > r.top)) return null;
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}

module.exports = { isGameWindowCandidate, selectGameWindow, shouldRetryFocus, gameRectToScreenRect };
