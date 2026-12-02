'use strict';
const { packager } = require('@electron/packager');
const path = require('path');
require('./make-icon.js');
const root = path.join(__dirname, '..');
packager({
  dir: root, name: 'D4MaxrollOverlay', platform: 'win32', arch: 'x64', out: path.join(root, 'dist'),
  overwrite: true, icon: path.join(root, 'assets', 'icon.ico'), prune: true,
  ignore: [/^\/dist($|\/)/, /^\/smoke($|\/)/, /^\/\.git($|\/)/],
}).then((p) => console.log('Pacchetto:', p.join(', '))).catch((e) => { console.error(e); process.exit(1); });
