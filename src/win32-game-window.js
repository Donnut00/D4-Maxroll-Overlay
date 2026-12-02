'use strict';
const { isGameWindowCandidate, selectGameWindow, gameRectToScreenRect } = require('./domain/game-window-match');

function initWin32() {
  let u32;
  try {
    const koffi = require('koffi');
    const lib = koffi.load('user32.dll');
    const WNDENUMPROC = koffi.proto('int __stdcall WNDENUMPROC(void* h, intptr_t param)');
    u32 = {
      EnumWindows: lib.func('EnumWindows', 'int', [koffi.pointer(WNDENUMPROC), 'intptr_t']),
      IsWindowVisible: lib.func('int __stdcall IsWindowVisible(void* h)'),
      GetWindowTextW: lib.func('int __stdcall GetWindowTextW(void* h, void* text, int length)'),
      keybd_event: lib.func('void __stdcall keybd_event(uint8_t key, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      FindWindowW: lib.func('void* __stdcall FindWindowW(const char16_t* cls, const char16_t* name)'),
      SetForegroundWindow: lib.func('bool __stdcall SetForegroundWindow(void* h)'),
      ShowWindow: lib.func('bool __stdcall ShowWindow(void* h, int cmd)'),
      IsIconic: lib.func('bool __stdcall IsIconic(void* h)'),
      GetWindowRect: null,
    };
    try {
      const RECT = koffi.struct('RECT', { left: 'int', top: 'int', right: 'int', bottom: 'int' });
      u32.GetWindowRect = lib.func('bool __stdcall GetWindowRect(void* h, _Out_ RECT* r)');
    } catch (_) {}
  } catch { return null; }

  function findGameWindow(title) {
    try {
      const exact = selectGameWindow(title, u32.FindWindowW(null, title), []);
      if (exact !== null) return exact;
      const text = Buffer.alloc((title.length + 1) * 2);
      let match = null;
      u32.EnumWindows(h => {
        const visible = u32.IsWindowVisible(h);
        if (!visible) return 1;
        const length = u32.GetWindowTextW(h, text, title.length + 1);
        const candidate = { handle: h, title: text.toString('utf16le', 0, length * 2), visible };
        // Stop in the native callback, even when the matched handle is falsy.
        if (isGameWindowCandidate(title, candidate)) { match = candidate.handle; return 0; }
        return 1;
      }, 0);
      return match;
    } catch { return null; }
  }

  let focusRetry;
  function cancelFocusRetry() { clearTimeout(focusRetry); }
  function focusGame(title, shouldRetry) {
    cancelFocusRetry();
    const h = findGameWindow(title);
    if (!h) return;
    try {
      if (u32.IsIconic(h)) u32.ShowWindow(h, 9);
      if (u32.SetForegroundWindow(h)) return;
      const VK_MENU = 0x12, KEYEVENTF_KEYUP = 0x0002;
      u32.keybd_event(VK_MENU, 0, 0, 0);
      u32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
      focusRetry = setTimeout(() => {
        if (shouldRetry()) {
          try { const target = findGameWindow(title); if (target) u32.SetForegroundWindow(target); } catch {}
        }
      }, 50);
    } catch {}
  }

  function gameScreenRect(title) {
    const h = findGameWindow(title);
    if (!h || !u32.GetWindowRect || u32.IsIconic(h)) return null;
    try {
      const r = {};
      if (u32.GetWindowRect(h, r)) return gameRectToScreenRect(r);
    } catch {}
    return null;
  }

  return { findGameWindow, focusGame, gameScreenRect, cancelFocusRetry };
}

module.exports = { initWin32 };
