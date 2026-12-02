// Flat config minimale: solo correttezza (@eslint/js recommended), nessuna regola di formattazione.
const js = require('@eslint/js');
const globals = require('globals');

const commonjs = { sourceType: 'commonjs', globals: { ...globals.node } };

module.exports = [
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  // Default: CommonJS Node (main, adblock, preload-*, scripts, test, domain).
  { files: ['**/*.js'], languageOptions: commonjs },
  // src/toolbar.js: script browser caricato nel renderer (window.overlay via preload).
  {
    files: ['src/toolbar.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, overlay: 'readonly', TierSelection: 'readonly' },
    },
  },
  // main.js/adblock.js/preload-*.js: contengono funzioni serializzate e iniettate nel DOM
  // (o preload con accesso a window/document) -> servono anche i globals browser.
  {
    files: ['src/main.js', 'src/adblock.js', 'src/preload-*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  // File legacy: le regole rumorose sul codice esistente sono declassate a warn
  // (il codice runtime non si tocca in questo commit). src/domain/** e test/** restano error.
  {
    files: ['src/*.js', 'scripts/**/*.js'],
    rules: {
      'no-unused-vars': 'warn',
      'no-empty': 'warn',
    },
  },
];
