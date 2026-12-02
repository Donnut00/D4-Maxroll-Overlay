'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  nav: (action, arg) => ipcRenderer.send('nav', action, arg),
  onInit: (cb) => ipcRenderer.on('init', (_e, d) => cb(d)),
  onState: (cb) => ipcRenderer.on('state', (_e, d) => cb(d)),
});
