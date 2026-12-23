import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'dist/'] },
  js.configs.recommended,
  { languageOptions: { ecmaVersion: 2025, sourceType: 'module', globals: globals.node } },
  { files: ['server/public/**'], languageOptions: { globals: globals.browser } },
];
