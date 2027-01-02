// Zero-dependency inline bundler for Stage 2–4 CSS + ES modules inside the MCP App HTML bundle.
// Transforms relative ESM imports/exports into an ordered module registry without eval or external tools.
import fs from 'node:fs';
import path from 'node:path';

export const STAGE2_CSS_FILES = Object.freeze([
  'container-nav-bar.css',
  'stage2.css',
  'stage2-slice5.css',
  'stage3-search-groupings.css',
  'stage4-multimedia-ink.css',
  'note-screen.css',
  'note-fields.css',
  'note-table.css',
  'data-table.css',
  'note-embed.css',
  'note-text-table.css',
  'note-lanes.css',
  'layout-dates.css',
  'layout-tree.css',
  'layout-pivot.css',
  'note-document.css',
  'note-read-layouts.css',
  'note-overview.css',
  'note-box-layouts.css',
  'note-idea-layouts.css',
  'layout-links.css',
  'layout-measures.css',
  'note-details.css',
  'note-lines.css',
  'note-timeline.css',
  'note-theme.css',
  'note-views.css',
  'side-bar.css',
  'note-show.css',
  'note-copy.css',
  'note-ink-full.css',
  'note-pens.css',
  'note-motion.css',
  'app-palette.css',
  'quick-buttons.css',
  'save-sign.css',
  'app-help.css',
  'less-on-screen.css',
  'record-page.css',
  'reminders.css',
  'problem-report.css',
  'folder-load.css',
  'spaces-ui.css',
]);

// The files the Antigravity app starts from. Every other module is found by following their imports, so a new file needs
// no line here, and two pull requests that each add one do not conflict (#3384).
export const STAGE2_JS_ENTRIES = Object.freeze([
  'container-nav-bar.js',
  'containers-ui.js',
  'dashboard-notes.js',
  'objectives-shelf.js',
  'record-page.js',
  'research-scope.js',
  'ink-anywhere.js',
  'app-shell-actions.js',
  'app-version.js',
  'own-typing.js',
  'page-keeping.js',
  'language-settings.js',
  'private-one-open.js',
  'private-recover.js',
  'private-setup.js',
  'stage2-workspace.js',
]);

/** The name that the browser gives the bundle in an error, so that a line of it can be found again. */
export const STAGE2_BUNDLE_NAME = 'thoughtknot-bundle.js';

const IMPORT_RE = /^import\s*\{([\s\S]*?)\}\s*from\s*['"](\.\/[^'"]+)['"];?\s*$/gm;
const EXPORT_DECL_RE = /^export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_BLOCK_RE = /^export\s*\{([\s\S]*?)\};?\s*$/gm;

/** Keeps the later lines of a file at the same distance from its first one. See `placeInBundle`. */
const sameLines = (from, to) => to + '\n'.repeat(from.split('\n').length - to.split('\n').length);

function rewriteImportSpecifiers(specBlock) {
  return specBlock
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part);
      return m ? `${m[1]}: ${m[2]}` : part;
    })
    .join(', ');
}

/** Every module the app needs, each after the ones it imports. A missing import or a circle of them is refused. */
export function stage2JsModules(webDir) {
  const ordered = new Set();
  const visit = (file, trail) => {
    if (ordered.has(file)) return;
    if (trail.includes(file)) {
      throw new Error(`Stage 2 bundle error: imports go in a circle: ${[...trail, file].join(' -> ')}.`);
    }
    const fp = path.join(webDir, file);
    if (!fs.existsSync(fp)) {
      throw new Error(`Stage 2 bundle error: ${trail.at(-1)} needs ${file}, which is missing.`);
    }
    for (const [, , relPath] of fs.readFileSync(fp, 'utf8').matchAll(IMPORT_RE)) {
      visit(relPath.slice(2), [...trail, file]);
    }
    ordered.add(file);
  };
  for (const file of STAGE2_JS_ENTRIES) if (fs.existsSync(path.join(webDir, file))) visit(file, []);
  return [...ordered];
}

function transformEsmModule(fileName, source, registered) {
  const exports = [];
  let code = String(source || '').replace(IMPORT_RE, (match, specBlock, relPath) => {
    if (!registered.has(relPath)) {
      throw new Error(`Stage 2 bundle order error: ${fileName} imports ${relPath} before it is registered.`);
    }
    return sameLines(match, `const { ${rewriteImportSpecifiers(specBlock)} } = __m[${JSON.stringify(relPath)}];`);
  });

  code = code.replace(EXPORT_DECL_RE, (match, name) => {
    exports.push(name);
    return match.replace(/^export\s+/, '');
  });

  code = code.replace(EXPORT_BLOCK_RE, (match, specBlock) => {
    for (const part of specBlock.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const m = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      exports.push(m ? `${m[2]}: ${m[1]}` : trimmed);
    }
    return sameLines(match, '');
  });

  const exportList = [...new Set(exports)].join(', ');
  return `  __m[${JSON.stringify(`./${fileName}`)}] = (function () {\n${code}\n    return { ${exportList} };\n  })();`;
}

export function buildStage2CssBundle(webDir) {
  const parts = [];
  for (const file of STAGE2_CSS_FILES) {
    const fp = path.join(webDir, file);
    if (fs.existsSync(fp)) parts.push(`/* ${file} */\n${fs.readFileSync(fp, 'utf8')}`);
  }
  return parts.join('\n\n');
}

export function buildStage2JsBundle(webDir) {
  const registered = new Set();
  const blocks = [];
  for (const file of stage2JsModules(webDir)) {
    const src = fs.readFileSync(path.join(webDir, file), 'utf8');
    blocks.push(transformEsmModule(file, src, registered));
    registered.add(`./${file}`);
  }
  return [
    '(function () {',
    '  const __m = Object.create(null);',
    ...blocks,
    '  window.__TK_STAGE2_MODULES__ = __m;',
    "  window.__TK_CONTAINER_NAV__ = __m['./container-nav-bar.js'] || null;",
    "  window.__TK_STAGE2_WORKSPACE__ = __m['./stage2-workspace.js'] || null;",
    "  window.__TK_CONTAINERS_UI__ = __m['./containers-ui.js'] || null;",
    "  window.__TK_RESEARCH_SCOPE__ = __m['./research-scope.js'] || null;",
    "  window.__TK_INK_ANYWHERE__ = __m['./ink-anywhere.js'] || null;",
    '})();',
    `//# sourceURL=${STAGE2_BUNDLE_NAME}`,
  ].join('\n');
}

/** Which file a line of the bundle came from, and which line of that file. Null when it is from no file. */
export function placeInBundle(webDir, line) {
  const lines = buildStage2JsBundle(webDir).split('\n');
  for (let at = Math.min(line, lines.length) - 1; at >= 0; at -= 1) {
    const file = /^ {2}__m\["\.\/([\w.-]+)"\] = \(function \(\) \{$/.exec(lines[at])?.[1];
    if (file) return { file, line: line - at - 1 };
  }
  return null;
}

const OWN_WEB = path.resolve(import.meta.dirname, '..', 'web');

/** The user's formats and the app's words, for the older scripts, which are not modules and find them on `window`. */
export function buildLanguageJs(webDir) {
  const registered = new Set();
  const blocks = ['region.js', 'words.js', 'known-names.js'].map((file) => {
    const own = path.join(webDir, file);
    const source = fs.readFileSync(fs.existsSync(own) ? own : path.join(OWN_WEB, file), 'utf8');
    const block = transformEsmModule(file, source, registered);
    registered.add(`./${file}`);
    return block;
  });
  return ['(function () {', '  const __m = Object.create(null);', ...blocks, '})();'].join('\n');
}
