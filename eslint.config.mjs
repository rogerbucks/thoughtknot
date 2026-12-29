// Lean ESLint configuration for ThoughtKnot (packages/studio + root scripts/tests).
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';

const NODE_GLOBALS = {
  AbortController: 'readonly',
  AbortSignal: 'readonly',
  Blob: 'readonly',
  Buffer: 'readonly',
  FormData: 'readonly',
  Headers: 'readonly',
  Request: 'readonly',
  Response: 'readonly',
  TextDecoder: 'readonly',
  TextEncoder: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  clearInterval: 'readonly',
  clearTimeout: 'readonly',
  console: 'readonly',
  fetch: 'readonly',
  process: 'readonly',
  setInterval: 'readonly',
  setTimeout: 'readonly',
  structuredClone: 'readonly',
};

const BROWSER_GLOBALS = {
  ...NODE_GLOBALS,
  CustomEvent: 'readonly',
  DOMParser: 'readonly',
  Event: 'readonly',
  EventSource: 'readonly',
  FileReader: 'readonly',
  MutationObserver: 'readonly',
  Node: 'readonly',
  NodeFilter: 'readonly',
  ResizeObserver: 'readonly',
  WebSocket: 'readonly',
  alert: 'readonly',
  atob: 'readonly',
  btoa: 'readonly',
  caches: 'readonly',
  cancelAnimationFrame: 'readonly',
  confirm: 'readonly',
  crypto: 'readonly',
  document: 'readonly',
  history: 'readonly',
  localStorage: 'readonly',
  location: 'readonly',
  navigator: 'readonly',
  performance: 'readonly',
  prompt: 'readonly',
  requestAnimationFrame: 'readonly',
  self: 'readonly',
  sessionStorage: 'readonly',
  window: 'readonly',
};

export default defineConfig([
  {
    ignores: ['.claude/', '**/node_modules/', '**/dist/'],
  },
  js.configs.recommended,
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: NODE_GLOBALS,
    },
    rules: {
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    // packages/studio was previously ignored by the legacy Obsidian ESLint config;
    // keep pre-existing studio warnings off here so this streamline PR touches no app logic.
    files: ['packages/studio/**/*.mjs', 'packages/studio/**/*.js'],
    rules: {
      'no-dupe-class-members': 'off',
      'no-misleading-character-class': 'off',
      'no-unused-vars': 'off',
    },
  },
  {
    files: ['packages/studio/web/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...BROWSER_GLOBALS,
        routeConnector: 'readonly',
      },
    },
  },
]);
