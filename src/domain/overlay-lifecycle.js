'use strict';
// Regole pure del lifecycle overlay (estratte verbatim da src/main.js @ 8225542).
// Stato passato come dati, effetti restituiti come decisione ordinata.
// Electron, finestre, timer, tray e IPC restano nell'adattatore.

/**
 * @typedef {Object} RecoveryState
 * @property {boolean} tray tray presente
 * @property {boolean} recoveryHotkey hotkey di recupero registrata
 */

/** Passi di zoom per tacca di rotella (main.js:363). */
const WHEEL_ZOOM_STEP = 0.1;
/** Opacità massima in click-through (main.js:139). */
const CLICK_THROUGH_OPACITY_CAP = 0.6;

/**
 * main.js:444 — `recoveryHotkey = hk.toggle.registered || hk.clickThrough.registered`
 * @param {{ toggle: { registered: boolean }, clickThrough: { registered: boolean } }} hk
 * @returns {boolean}
 */
function recoveryHotkeyAvailable(hk) {
  return hk.toggle.registered || hk.clickThrough.registered;
}

/**
 * main.js:122 — `clickThroughAvailable: !!tray || recoveryHotkey`
 * @param {RecoveryState} s
 * @returns {boolean}
 */
function clickThroughAvailable(s) {
  return !!s.tray || s.recoveryHotkey;
}

/**
 * main.js:139 — effectiveOpacity()
 * @param {boolean} clickThrough
 * @param {number} opacity opacità configurata
 * @returns {number}
 */
function effectiveOpacity(clickThrough, opacity) {
  return clickThrough ? Math.min(opacity, CLICK_THROUGH_OPACITY_CAP) : opacity;
}

/**
 * main.js:162 — toggleOverlay: visibile => hide, altrimenti show.
 * @param {boolean} visible
 * @returns {'hide' | 'show'}
 */
function toggleAction(visible) {
  return visible ? 'hide' : 'show';
}

/** @typedef {'closePanel' | 'setIgnoreMouseEvents(true,forward)' | 'blur' | 'focusGame' | 'setIgnoreMouseEvents(false)' | 'focusWindowAndContent' | 'applyOpacity' | 'refreshTray' | 'sendState'} ClickThroughEffect */

/**
 * main.js:163-178 — setClickThrough(on, refocus). Prima di `clickThrough = !!on`
 * (e `resizeDrag = null`, sempre eseguito se applicato) gli effetti seguono l'ordine restituito.
 * @param {{ on: unknown, refocus: boolean, windowOpen: boolean, visible: boolean } & RecoveryState} s
 * @returns {{ apply: boolean, clickThrough: boolean, effects: ClickThroughEffect[] }}
 */
function decideSetClickThrough(s) {
  if (!s.windowOpen || (s.on && !s.tray && !s.recoveryHotkey)) {
    return { apply: false, clickThrough: false, effects: [] };
  }
  const clickThrough = !!s.on;
  /** @type {ClickThroughEffect[]} */
  const effects = [];
  if (clickThrough) effects.push('closePanel');
  if (clickThrough) {
    effects.push('setIgnoreMouseEvents(true,forward)', 'blur', 'focusGame');
  } else {
    effects.push('setIgnoreMouseEvents(false)');
    if (s.refocus && s.visible) effects.push('focusWindowAndContent');
  }
  effects.push('applyOpacity', 'refreshTray', 'sendState');
  return { apply: true, clickThrough, effects };
}

/** @typedef {'setClickThrough(false,false)' | 'closePanel' | 'hide' | 'setBackgroundThrottling(true)' | 'focusGame' | 'refreshTray'} HideEffect */

/**
 * main.js:153-161 — hideOverlay. Rifiutato se finestra chiusa o senza alcuna via di recupero
 * (anche quando la finestra è già nascosta).
 * @param {{ windowOpen: boolean, clickThrough: boolean } & RecoveryState} s
 * @returns {{ proceed: boolean, effects: HideEffect[] }}
 */
function decideHide(s) {
  if (!s.windowOpen || (!s.tray && !s.recoveryHotkey)) return { proceed: false, effects: [] };
  /** @type {HideEffect[]} */
  const effects = [];
  if (s.clickThrough) effects.push('setClickThrough(false,false)');
  effects.push('closePanel', 'hide', 'setBackgroundThrottling(true)', 'focusGame', 'refreshTray');
  return { proceed: true, effects };
}

/** @typedef {'restore' | 'show' | 'showInactive' | 'setAlwaysOnTop' | 'setBackgroundThrottling(false)' | 'snapToGame' | 'focusWindowAndContent' | 'refreshTray' | 'sendState'} ShowEffect */

/**
 * main.js:143-152 — showOverlay.
 * @param {{ windowOpen: boolean, minimized: boolean, clickThrough: boolean }} s
 * @returns {{ proceed: boolean, effects: ShowEffect[] }}
 */
function decideShow(s) {
  if (!s.windowOpen) return { proceed: false, effects: [] };
  /** @type {ShowEffect[]} */
  const effects = [];
  if (s.minimized) effects.push('restore');
  effects.push(s.clickThrough ? 'showInactive' : 'show');
  effects.push('setAlwaysOnTop', 'setBackgroundThrottling(false)', 'snapToGame');
  if (!s.clickThrough) effects.push('focusWindowAndContent');
  effects.push('refreshTray', 'sendState');
  return { proceed: true, effects };
}

/**
 * main.js:197 e 220 — hotkey/tray click-through: `if (!isVisible()) showOverlay(); setClickThrough(!clickThrough)`.
 * @param {{ visible: boolean, clickThrough: boolean }} s
 * @returns {{ showFirst: boolean, requestedClickThrough: boolean }}
 */
function decideClickThroughToggle(s) {
  return { showFirst: !s.visible, requestedClickThrough: !s.clickThrough };
}

/**
 * main.js:408 — apertura pannello rifiutata in click-through.
 * @param {boolean} clickThrough
 * @returns {boolean}
 */
function panelOpenAllowed(clickThrough) {
  return !clickThrough;
}

/**
 * main.js:25-27 (logica dentro installWheelZoom, che resta serializzato nella pagina):
 * solo eventi trusted con ctrl e deltaY non nullo; passo = +1 (deltaY<0) o -1.
 * @param {{ isTrusted: boolean, ctrlKey: boolean, deltaY: number }} e
 * @returns {1 | -1 | 0} 0 = evento ignorato
 */
function wheelStep(e) {
  if (!e.isTrusted || !e.ctrlKey || !e.deltaY) return 0;
  return e.deltaY < 0 ? 1 : -1;
}

/**
 * main.js:363 — applica lo zoom solo se finestra aperta, stesso documento (delta obsoleto scartato)
 * e `steps` intero sicuro non nullo. Ritorna il nuovo zoom grezzo (prima di `bounded`) o null.
 * @param {{ windowOpen: boolean, documentId: number, currentDocumentId: number, steps: unknown, zoomFactor: number }} s
 * @returns {number | null}
 */
function decideWheelZoom(s) {
  if (s.windowOpen && s.documentId === s.currentDocumentId
    && typeof s.steps === 'number' && Number.isSafeInteger(s.steps) && s.steps) {
    return s.zoomFactor + s.steps * WHEEL_ZOOM_STEP;
  }
  return null;
}

module.exports = {
  WHEEL_ZOOM_STEP, CLICK_THROUGH_OPACITY_CAP,
  recoveryHotkeyAvailable, clickThroughAvailable, effectiveOpacity, toggleAction,
  decideSetClickThrough, decideHide, decideShow, decideClickThroughToggle,
  panelOpenAllowed, wheelStep, decideWheelZoom,
};
