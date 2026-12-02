'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/** @type {{ main: string, productName: string, scripts: Record<string, string>,
 *  build: { appId: string, productName: string, artifactName: string,
 *  nsis: { oneClick: boolean, perMachine: boolean } } }} */
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

test('package.json: entry point e smoke script', () => {
  assert.equal(pkg.main, 'src/main.js');
  assert.equal(pkg.scripts.smoke, 'electron . --smoke-test');
});

test('package.json: nome prodotto', () => {
  assert.equal(pkg.productName, 'D4MaxrollOverlay');
  assert.equal(pkg.build.productName, 'D4MaxrollOverlay');
});

test('build: appId e NSIS', () => {
  assert.equal(pkg.build.appId, 'com.donnut00.d4maxrolloverlay');
  assert.equal(pkg.build.nsis.oneClick, true);
  assert.equal(pkg.build.nsis.perMachine, false);
});

test('build: artifactName contiene ${version}', () => {
  assert.ok(pkg.build.artifactName.includes('${version}'));
});
