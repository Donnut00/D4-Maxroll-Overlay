'use strict';
// Caratterizzazione delle regole di lifecycle di src/main.js @ 8225542.
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const L = require('../src/domain/overlay-lifecycle');

const FC = { seed: 20260602, numRuns: 1000 };
const B = [false, true];

/** @param {(t: boolean, h: boolean, o: boolean, v: boolean, c: boolean) => void} fn */
function matrix(fn) {
  for (const t of B) for (const h of B) for (const o of B) for (const v of B) for (const c of B) fn(t, h, o, v, c);
}

test('recoveryHotkeyAvailable: toggle || clickThrough (main.js:444)', () => {
  for (const a of B) for (const b of B) {
    assert.equal(L.recoveryHotkeyAvailable({ toggle: { registered: a }, clickThrough: { registered: b } }), a || b);
  }
});

test('clickThroughAvailable: tray || hotkey (main.js:122)', () => {
  assert.equal(L.clickThroughAvailable({ tray: false, recoveryHotkey: false }), false);
  assert.equal(L.clickThroughAvailable({ tray: true, recoveryHotkey: false }), true);
  assert.equal(L.clickThroughAvailable({ tray: false, recoveryHotkey: true }), true);
  assert.equal(L.clickThroughAvailable({ tray: true, recoveryHotkey: true }), true);
});

test('toggleAction: visibile => hide, nascosto => show', () => {
  assert.equal(L.toggleAction(true), 'hide');
  assert.equal(L.toggleAction(false), 'show');
});

test('panelOpenAllowed: rifiutata in click-through', () => {
  assert.equal(L.panelOpenAllowed(true), false);
  assert.equal(L.panelOpenAllowed(false), true);
});

test('effectiveOpacity: cap 0.6 solo in click-through', () => {
  assert.equal(L.effectiveOpacity(true, 0.35), 0.35);
  assert.equal(L.effectiveOpacity(true, 0.6), 0.6);
  assert.equal(L.effectiveOpacity(true, 0.61), 0.6);
  assert.equal(L.effectiveOpacity(true, 1), 0.6);
  assert.equal(L.effectiveOpacity(false, 1), 1);
  assert.equal(L.effectiveOpacity(false, 0.35), 0.35);
  // ripristino all'uscita dal click-through: torna l'opacità configurata
  assert.equal(L.effectiveOpacity(false, 0.9), 0.9);
});

test('decideSetClickThrough: matrice tray x hotkey x aperta x visibile x click-through attuale', () => {
  matrix((tray, recoveryHotkey, windowOpen, visible, on) => {
    // `on` = valore richiesto
    const r = L.decideSetClickThrough({ on, refocus: true, windowOpen, visible, tray, recoveryHotkey });
    const refused = !windowOpen || (on && !tray && !recoveryHotkey);
    assert.equal(r.apply, !refused, JSON.stringify({ tray, recoveryHotkey, windowOpen, visible, on }));
    if (refused) {
      assert.deepEqual(r.effects, []);
      assert.equal(r.clickThrough, false);
    } else {
      assert.equal(r.clickThrough, on);
      assert.deepEqual(r.effects.slice(-3), ['applyOpacity', 'refreshTray', 'sendState']);
    }
  });
});

test('decideSetClickThrough: ordine degli effetti (esempi)', () => {
  const base = { windowOpen: true, visible: true, tray: true, recoveryHotkey: false, refocus: true };
  assert.deepEqual(L.decideSetClickThrough({ ...base, on: true }).effects, [
    'closePanel', 'setIgnoreMouseEvents(true,forward)', 'blur', 'focusGame', 'applyOpacity', 'refreshTray', 'sendState']);
  assert.deepEqual(L.decideSetClickThrough({ ...base, on: false }).effects, [
    'setIgnoreMouseEvents(false)', 'focusWindowAndContent', 'applyOpacity', 'refreshTray', 'sendState']);
  assert.deepEqual(L.decideSetClickThrough({ ...base, on: false, refocus: false }).effects, [
    'setIgnoreMouseEvents(false)', 'applyOpacity', 'refreshTray', 'sendState']);
  assert.deepEqual(L.decideSetClickThrough({ ...base, on: false, visible: false }).effects, [
    'setIgnoreMouseEvents(false)', 'applyOpacity', 'refreshTray', 'sendState']);
});

test('decideSetClickThrough: disattivare è sempre permesso se la finestra è aperta, anche senza recupero (congelato)', () => {
  const r = L.decideSetClickThrough({ on: false, refocus: true, windowOpen: true, visible: true, tray: false, recoveryHotkey: false });
  assert.equal(r.apply, true);
  assert.equal(r.clickThrough, false);
});

test('decideSetClickThrough: `on` truthy non booleano coerce con !! (congelato)', () => {
  const r = L.decideSetClickThrough({ on: 'x', refocus: true, windowOpen: true, visible: true, tray: true, recoveryHotkey: false });
  assert.equal(r.clickThrough, true);
  const z = L.decideSetClickThrough({ on: 0, refocus: true, windowOpen: true, visible: true, tray: false, recoveryHotkey: false });
  assert.equal(z.apply, true);
  assert.equal(z.clickThrough, false);
});

test('decideHide: matrice completa', () => {
  matrix((tray, recoveryHotkey, windowOpen, visible, clickThrough) => {
    const r = L.decideHide({ windowOpen, clickThrough, tray, recoveryHotkey });
    const ok = windowOpen && (tray || recoveryHotkey);
    assert.equal(r.proceed, ok);
    if (!ok) return assert.deepEqual(r.effects, []);
    assert.equal(r.effects[0] === 'setClickThrough(false,false)', clickThrough);
    assert.deepEqual(r.effects.slice(-5), ['closePanel', 'hide', 'setBackgroundThrottling(true)', 'focusGame', 'refreshTray']);
    assert.equal(r.effects.length, clickThrough ? 6 : 5);
    void visible;
  });
});

test('decideHide: ordine degli effetti da click-through (esempio)', () => {
  assert.deepEqual(L.decideHide({ windowOpen: true, clickThrough: true, tray: false, recoveryHotkey: true }).effects, [
    'setClickThrough(false,false)', 'closePanel', 'hide', 'setBackgroundThrottling(true)', 'focusGame', 'refreshTray']);
});

test('decideHide: senza recupero rifiuta anche se la finestra è già nascosta/in click-through (congelato)', () => {
  assert.equal(L.decideHide({ windowOpen: true, clickThrough: true, tray: false, recoveryHotkey: false }).proceed, false);
});

test('decideShow: matrice e ordine', () => {
  for (const windowOpen of B) for (const minimized of B) for (const clickThrough of B) {
    const r = L.decideShow({ windowOpen, minimized, clickThrough });
    assert.equal(r.proceed, windowOpen);
    if (!windowOpen) { assert.deepEqual(r.effects, []); continue; }
    assert.equal(r.effects[0] === 'restore', minimized);
    assert.equal(r.effects.includes('showInactive'), clickThrough);
    assert.equal(r.effects.includes('show'), !clickThrough);
    assert.equal(r.effects.includes('focusWindowAndContent'), !clickThrough);
  }
  assert.deepEqual(L.decideShow({ windowOpen: true, minimized: true, clickThrough: false }).effects, [
    'restore', 'show', 'setAlwaysOnTop', 'setBackgroundThrottling(false)', 'snapToGame', 'focusWindowAndContent', 'refreshTray', 'sendState']);
  assert.deepEqual(L.decideShow({ windowOpen: true, minimized: false, clickThrough: true }).effects, [
    'showInactive', 'setAlwaysOnTop', 'setBackgroundThrottling(false)', 'snapToGame', 'refreshTray', 'sendState']);
});

test('decideClickThroughToggle: mostra prima se nascosto, poi inverte', () => {
  for (const visible of B) for (const clickThrough of B) {
    assert.deepEqual(L.decideClickThroughToggle({ visible, clickThrough }), { showFirst: !visible, requestedClickThrough: !clickThrough });
  }
});

test('hotkey click-through composta: nascosta + senza recupero => mostra ma non entra in click-through', () => {
  const rec = { tray: false, recoveryHotkey: false };
  const t = L.decideClickThroughToggle({ visible: false, clickThrough: false });
  assert.equal(t.showFirst, true);
  const r = L.decideSetClickThrough({ on: t.requestedClickThrough, refocus: true, windowOpen: true, visible: true, ...rec });
  assert.equal(r.apply, false);
});

test('wheelStep: solo trusted + ctrl + deltaY non nullo', () => {
  assert.equal(L.wheelStep({ isTrusted: true, ctrlKey: true, deltaY: -120 }), 1);
  assert.equal(L.wheelStep({ isTrusted: true, ctrlKey: true, deltaY: 120 }), -1);
  assert.equal(L.wheelStep({ isTrusted: true, ctrlKey: true, deltaY: 0 }), 0);
  assert.equal(L.wheelStep({ isTrusted: true, ctrlKey: true, deltaY: NaN }), 0);
  assert.equal(L.wheelStep({ isTrusted: false, ctrlKey: true, deltaY: -120 }), 0);
  assert.equal(L.wheelStep({ isTrusted: true, ctrlKey: false, deltaY: -120 }), 0);
});

test('decideWheelZoom: delta obsoleto/invalid scartato', () => {
  const ok = { windowOpen: true, documentId: 3, currentDocumentId: 3, steps: 2, zoomFactor: 1 };
  assert.equal(L.decideWheelZoom(ok), 1 + 2 * 0.1);
  assert.equal(L.decideWheelZoom({ ...ok, steps: -3 }), 1 + -3 * 0.1);
  assert.equal(L.decideWheelZoom({ ...ok, currentDocumentId: 4 }), null);
  assert.equal(L.decideWheelZoom({ ...ok, windowOpen: false }), null);
  for (const steps of [0, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '2', null, undefined]) {
    assert.equal(L.decideWheelZoom({ ...ok, steps }), null, String(steps));
  }
});

// ---------- property (seed fisso) ----------
test('property: senza via di recupero non si entra mai in click-through (set, toggle, hide)', () => {
  const none = { tray: false, recoveryHotkey: false };
  fc.assert(fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (windowOpen, visible, clickThrough, refocus) => {
    // set diretto
    const s = L.decideSetClickThrough({ on: true, refocus, windowOpen, visible, ...none });
    assert.equal(s.apply, false);
    // toggle da hotkey/tray: richiesta = !clickThrough, se true viene rifiutata
    const t = L.decideClickThroughToggle({ visible, clickThrough });
    if (t.requestedClickThrough) {
      assert.equal(L.decideSetClickThrough({ on: true, refocus: true, windowOpen, visible: true, ...none }).apply, false);
    }
    // hide non procede (quindi non può passare da click-through)
    assert.equal(L.decideHide({ windowOpen, clickThrough, ...none }).proceed, false);
  }), FC);
});

test('property: opacità effettiva in click-through <= 0.6 e <= configurata; fuori è identica', () => {
  fc.assert(fc.property(fc.double({ min: 0.35, max: 1, noNaN: true }), (o) => {
    const e = L.effectiveOpacity(true, o);
    assert.ok(e <= 0.6 && e <= o);
    assert.equal(L.effectiveOpacity(false, o), o);
  }), FC);
});

test('property: hide procede sse finestra aperta e recupero disponibile; disattiva click-through come primo effetto', () => {
  fc.assert(fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (tray, recoveryHotkey, windowOpen, clickThrough) => {
    const r = L.decideHide({ tray, recoveryHotkey, windowOpen, clickThrough });
    assert.equal(r.proceed, windowOpen && L.clickThroughAvailable({ tray, recoveryHotkey }));
    if (r.proceed && clickThrough) assert.equal(r.effects[0], 'setClickThrough(false,false)');
  }), FC);
});
