// Bundles the plugin into main.js at the repository root, where the Obsidian
// plugin store expects it. Obsidian and CodeMirror come from the app at run
// time, so they are left out of the bundle.
import esbuild from 'esbuild';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Renames `from` over `to`. Windows refuses a rename over a file another process has open or is renaming over just
 * then (EPERM, EACCES, EBUSY). A test may read main.js while another builds it. Then the rename is tried again, for a
 * second at most.
 */
function renameOver(from, to) {
  for (let tries = 0; ; tries += 1) {
    try {
      return renameSync(from, to);
    } catch (e) {
      if (tries >= 50 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

// Writes each output to a file of its own, then renames it into place. So whatever reads main.js sees the old build or
// the new one, never half of one. Readers include tests building in parallel, or Obsidian while `npm run dev` rebuilds.
const swapIn = {
  name: 'swap-in',
  setup(build) {
    build.onEnd((result) => {
      for (const f of result.outputFiles ?? []) {
        const part = `${f.path}.${process.pid}.part`;
        writeFileSync(part, f.contents);
        renameOver(part, f.path);
      }
    });
  },
};

// The layout worker (spec §9, layout_contained). src/layout-worker/worker-entry.ts is bundled on its own, the plugin's
// own layout engine inside it. It is handed to the plugin as the body of one function, `layoutWorker`, from the module
// 'thoughtknot:layout-worker'. main.js holds it once. The worker is started from the function's own text. The page
// calls the function where no worker can run (src/layout-worker/layout-worker.ts says why). Rebuilt with every build, and
// watched with the rest in --watch. The worker's last build is kept in `workerBuild`, so scripts/quality-metrics.mjs can
// say what is inside that one function.
export const workerBuild = { metafile: null };
export const layoutWorker = {
  name: 'layout-worker',
  setup(build) {
    build.onResolve({ filter: /^thoughtknot:layout-worker$/ }, (a) => ({ path: a.path, namespace: 'layout-worker' }));
    build.onLoad({ filter: /.*/, namespace: 'layout-worker' }, async () => {
      const inner = await esbuild.build({
        absWorkingDir: here,
        entryPoints: ['src/layout-worker/worker-entry.ts'],
        bundle: true,
        platform: 'browser',
        format: 'iife',
        globalName: 'thoughtknotLayoutWorker',
        target: 'es2022',
        legalComments: 'inline',
        write: false,
        metafile: true,
        logLevel: 'warning',
      });
      workerBuild.metafile = inner.metafile;
      const code = inner.outputFiles[0].text;
      return {
        contents: `export function layoutWorker(scope) {\n${code}\nreturn thoughtknotLayoutWorker;\n}\n`,
        loader: 'js',
        resolveDir: here,
        watchFiles: Object.keys(inner.metafile.inputs).map((f) => join(here, f)),
      };
    });
  },
};

// The document worker (ES§67 format_untrusted_files). src/document-worker/worker-entry.ts is bundled on its own, as the
// layout worker is, and is the body of one function, `documentWorker`, from 'thoughtknot:document-worker'. A Word file or
// a PDF is read in it under a time limit (src/document-worker/document-reads.ts).
export const documentWorker = {
  name: 'document-worker',
  setup(build) {
    build.onResolve({ filter: /^thoughtknot:document-worker$/ }, (a) => ({
      path: a.path,
      namespace: 'document-worker',
    }));
    build.onLoad({ filter: /.*/, namespace: 'document-worker' }, async () => {
      const inner = await esbuild.build({
        absWorkingDir: here,
        entryPoints: ['src/document-worker/worker-entry.ts'],
        bundle: true,
        platform: 'browser',
        format: 'iife',
        globalName: 'thoughtknotDocumentWorker',
        target: 'es2022',
        legalComments: 'inline',
        write: false,
        metafile: true,
        logLevel: 'warning',
      });
      return {
        contents: `export function documentWorker(scope) {\n${inner.outputFiles[0].text}\n}\n`,
        loader: 'js',
        resolveDir: here,
        watchFiles: Object.keys(inner.metafile.inputs).map((f) => join(here, f)),
      };
    });
  },
};

// The worker an outside plug-in runs in (spec §54, plugin_outside_file). src/outside/plugin-worker-entry.ts is bundled on
// its own, as the layout worker is. It is the body of one function, `pluginWorker`, from 'thoughtknot:plugin-worker'.
// The worker's script is that function's text, run on `self` first, then the plug-in's file.
export const pluginWorker = {
  name: 'plugin-worker',
  setup(build) {
    build.onResolve({ filter: /^thoughtknot:plugin-worker$/ }, (a) => ({ path: a.path, namespace: 'plugin-worker' }));
    build.onLoad({ filter: /.*/, namespace: 'plugin-worker' }, async () => {
      const inner = await esbuild.build({
        absWorkingDir: here,
        entryPoints: ['src/outside/plugin-worker-entry.ts'],
        bundle: true,
        platform: 'browser',
        format: 'iife',
        globalName: 'thoughtknotPluginWorker',
        target: 'es2022',
        legalComments: 'inline',
        write: false,
        metafile: true,
        logLevel: 'warning',
      });
      return {
        contents: `export function pluginWorker(scope) {\n${inner.outputFiles[0].text}\nreturn thoughtknotPluginWorker.serve;\n}\n`,
        loader: 'js',
        resolveDir: here,
        watchFiles: Object.keys(inner.metafile.inputs).map((f) => join(here, f)),
      };
    });
  },
};

// The research app's sync core (packages/research, spec/19), the same file the app runs. It is written for the app's one
// closure, so it has no exports; they are added here, by name, as the module 'thoughtknot:vault-core'. The plugin then
// reads and writes notes exactly as the app does.
const VAULT_CORE = join(here, '..', 'research', 'src', 'js', '80-vault-core.js');
export const VAULT_CORE_NAMES = ['vtRead', 'vtUnzip', 'vtSafePath', 'vtPlan'];
export const vaultCore = {
  name: 'vault-core',
  setup(build) {
    build.onResolve({ filter: /^thoughtknot:vault-core$/ }, () => ({ path: VAULT_CORE, namespace: 'vault-core' }));
    build.onLoad({ filter: /.*/, namespace: 'vault-core' }, () => ({
      contents: `${readFileSync(VAULT_CORE, 'utf8')}\nexport { ${VAULT_CORE_NAMES.join(', ')} };\n`,
      loader: 'js',
      watchFiles: [VAULT_CORE],
    }));
  },
};

// Arbux type (editor spec §44, arbux_type): the three font subsets in packages/obsidian/fonts, as base64 decoded on
// first use, so main.js carries them and nothing is decoded until a window turns Arbux type on.
const ARBUX_FONTS = {
  sans: 'ArbuxSans-ThoughtKnot.woff2',
  sansItalic: 'ArbuxSans-Italic-ThoughtKnot.woff2',
  mono: 'ArbuxMono-ThoughtKnot.woff2',
};
const arbuxFonts = {
  name: 'arbux-fonts',
  setup(build) {
    build.onResolve({ filter: /^thoughtknot:arbux-fonts$/ }, () => ({ path: 'arbux-fonts', namespace: 'arbux-fonts' }));
    build.onLoad({ filter: /.*/, namespace: 'arbux-fonts' }, () => {
      const files = Object.entries(ARBUX_FONTS).map(([k, f]) => [k, join(here, 'fonts', f)]);
      const parts = files.map(([k, f]) => `${k}: bytes(${JSON.stringify(readFileSync(f).toString('base64'))})`);
      return {
        contents:
          'const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));\n' +
          `let fonts;\nexport function arbuxFonts() {\n  return (fonts ??= { ${parts.join(', ')} });\n}\n`,
        loader: 'js',
        watchFiles: files.map(([, f]) => f),
      };
    });
  },
};

// Exported so scripts/quality-metrics.mjs measures the bundle this build makes, not a copy of its settings.
export const options = {
  absWorkingDir: here,
  entryPoints: ['src/main.ts'],
  outfile: join(here, '..', '..', 'main.js'),
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  external: ['obsidian', '@codemirror/*', '@lezer/*'],
  legalComments: 'inline',
  sourcemap: false,
  // Whitespace and syntax are minified, names are kept: main.js is 15% smaller, and a stack trace in Obsidian's console
  // still says which function failed. Obsidian's submission requirements make no rule on minifying (checked 24 Oct 2026).
  minify: false,
  minifyWhitespace: true,
  minifySyntax: true,
  logLevel: 'info',
  write: false,
  plugins: [layoutWorker, pluginWorker, documentWorker, vaultCore, swapIn, arbuxFonts],
};

// --watch (npm run dev): rebuild on every save, for installing into a test vault. Only when run, never when imported.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--watch')) await (await esbuild.context(options)).watch();
  else await esbuild.build(options);
}
