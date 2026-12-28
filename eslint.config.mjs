// The Obsidian review rules, as the plugin store's review bot checks them.
// Repository tooling (tests, scripts) runs in Node, not in Obsidian. So it is
// left to the Node test suite rather than linted against the plugin rules.
// packages/graph-spec/src is linted as CommonJS modules, which the plugin bundles
// and Node requires; its released single file is built from them.
import { defineConfig } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  {
    ignores: [
      'main.js',
      '.claude/',
      '**/node_modules/',
      '**/dist/',
      'test/',
      'scripts/',
      'python/',
      '.venv/',
      'packages/*/esbuild.config.mjs',
      'packages/*/esbuild.*.mjs',
      'packages/*/test/',
      'packages/*/bin/',
      'packages/*/harness/',
      'spikes/',
      // the sample plug-in is plain JavaScript a person writes, run in a worker; test/sample-plugin.test.js checks it
      'examples/',
      // the research app's modules are joined into one closure by its build, so none parses alone as a module. They are
      // linted once each is converted to TypeScript (packages/research/GUIDE.md); its tests and build run in Node
      'packages/research/',
      // the studio app is a plain Node 24 loopback server, stdio MCP host and browser PWA. Its tests run in Node
      // through npm test --workspace packages/studio
      'packages/studio/',
    ],
  },
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['eslint.config.mjs'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // GQL is the name of the language the graphs are written in, an acronym like SQL. The interface says "standard GQL"
    // (spec §21), so the word is kept as written. The rule's own settings otherwise, as the recommended set gives them.
    rules: {
      'obsidianmd/ui/sentence-case': ['warn', { enforceCamelCaseLower: true, ignoreWords: ['GQL'] }],
    },
  },
  {
    // The graph-spec library is plain CommonJS modules, gathered by its entry point and bundled into one file for pages
    // (packages/graph-spec/GUIDE.md). require() is how its modules import.
    // (graph-layout.js stays one UMD file, page global and module.exports, so it is left as it was.)
    files: ['packages/graph-spec/src/**/*.js'],
    ignores: ['packages/graph-spec/src/graph-layout.js'],
    // sourceType gives each file Node's module globals; globalReturn gives it the module scope it has at run time
    languageOptions: { sourceType: 'commonjs', parserOptions: { ecmaFeatures: { globalReturn: true } } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
