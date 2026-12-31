// Lean ESLint configuration for ThoughtKnot (packages/thoughtknot + root scripts/tests).
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import { wordListFilled, wordListInSight, wordsInAList } from './scripts/loose-words.mjs';
import { WORDS_TO_MOVE } from './scripts/words-to-move.mjs';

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
      'no-restricted-syntax': [
        'error',
        {
          selector: "Property[key.name='rejectUnauthorized'], Property[key.value='rejectUnauthorized']",
          message: 'Never switch off certificate checks. Handle the certificate error instead.',
        },
      ],
    },
  },
  {
    files: ['packages/thoughtknot/web/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: BROWSER_GLOBALS,
    },
  },
  {
    files: ['packages/thoughtknot/web/**/*.js'],
    plugins: {
      thoughtknot: {
        rules: {
          'word-list-filled': wordListFilled,
          'word-list-in-sight': wordListInSight,
          'words-in-a-list': wordsInAList,
        },
      },
    },
    rules: { 'thoughtknot/word-list-filled': 'error', 'thoughtknot/word-list-in-sight': 'error' },
  },
  {
    // Words that a person reads come from a word list, so they can be translated (#3470).
    files: ['packages/thoughtknot/web/**/*.js'],
    ignores: WORDS_TO_MOVE.map((file) => `packages/thoughtknot/web/${file}`),
    rules: { 'thoughtknot/words-in-a-list': 'error' },
  },
  {
    // routeConnector is injected into the MCP App HTML bundle at runtime by src/mcp-html.mjs.
    files: ['packages/thoughtknot/web/mcp-app.js'],
    languageOptions: {
      globals: {
        routeConnector: 'readonly',
      },
    },
  },
]);
