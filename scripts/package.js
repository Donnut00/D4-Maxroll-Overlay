'use strict';
const { packager } = require('@electron/packager');
const path = require('path');
require('./make-icon.js');
const root = path.join(__dirname, '..');
packager({
  dir: root, name: 'D4MaxrollOverlay', platform: 'win32', arch: 'x64', out: path.join(root, 'dist'),
  overwrite: true, icon: path.join(root, 'assets', 'icon.ico'), prune: true,
  ignore: [
    /^\/dist($|\/)/, /^\/smoke($|\/)/, /^\/\.git($|\/)/,
    /\/node_modules\/koffi\/build\/koffi\/(?!win32_x64(?:\/|$))/,
    /\/node_modules\/@koromix\/koffi-(?!win32-x64(?:\/|$))/,
  ],
}).then((p) => console.log('Pacchetto:', p.join(', '))).catch((e) => { console.error(e); process.exit(1); });
