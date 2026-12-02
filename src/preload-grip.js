'use strict';
const { ipcRenderer } = require('electron');

window.addEventListener('DOMContentLoaded', () => {
  const grip = document.body;
  let pointer = null;
  grip.addEventListener('pointerdown', event => {
    if (!event.isTrusted || event.button !== 0 || pointer !== null) return;
    pointer = event.pointerId;
    grip.setPointerCapture(pointer);
    ipcRenderer.send('resize-start');
  });
  grip.addEventListener('pointermove', event => {
    if (event.isTrusted && event.pointerId === pointer) ipcRenderer.send('resize-move');
  });
  function finish(event) {
    if (!event.isTrusted || event.pointerId !== pointer) return;
    if (event.type === 'pointerup') ipcRenderer.send('resize-move');
    pointer = null;
    ipcRenderer.send('resize-end');
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) grip.addEventListener(event, finish);
});
