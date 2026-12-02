'use strict';
const { spawnSync } = require('node:child_process');

// Electron 45 installs its binary lazily and has no dependency lifecycle script.
let installer;
try { installer = require.resolve('electron/install.js'); }
catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  // Production-only installs intentionally omit the Electron development package.
  process.exit(0);
}
const result = spawnSync(process.execPath, [installer], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
