'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  nav: (action, arg) => ipcRenderer.send('nav', action, arg),
  panel: (open, height) => ipcRenderer.send('panel', !!open, Number(height) || 0),
  onInit: (cb) => ipcRenderer.on('init', (_e, d) => cb(d)),
  onState: (cb) => ipcRenderer.on('state', (_e, d) => cb(d)),
  onPanelClose: (cb) => ipcRenderer.on('panel-close', () => cb()),
});
