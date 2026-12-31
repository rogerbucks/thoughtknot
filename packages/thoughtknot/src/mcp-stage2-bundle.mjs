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
]);

// Topological order: every relative import ./dep.js must appear earlier in this list.
export const STAGE2_JS_MODULES = Object.freeze([
  'container-nav-bar-core.js',
  'container-nav-bar.js',
  'markdown-body.js',
  'drawn-words.js',
  'moving-marks.js',
  'tags-ui.js',
  'altitude-and-media-ui.js',
  'view-overrides.js',
  'layout-registry.js',
  'slash-commands.js',
  'timeline-engine.js',
  'ink-anywhere.js',
  'stage2-fallback.js',
  'uxin-nav-and-preview.js',
  'research-groupings-ui.js',
  'research-scope.js',
  'focus-filter.js',
  'search-filter-ui.js',
  'linked-inspector.js',
  'note-screen-menus.js',
  'note-screen-used.js',
  'note-words.js',
  'multimedia-block-view.js',
  'uxin-capture-and-tabs.js',
  'timeline-ui.js',
  'container-render-views.js',
  'note-screen-undo.js',
  'note-page.js',
  'container-renderer.js',
  'containers-ui.js',
  'stage2-slash-actions.js',
  'stage2-scope.js',
  'stage2-workspace-actions.js',
  'note-screen-check.js',
  'note-screen-add.js',
  'note-screen-move.js',
  'note-screen-group.js',
  'note-screen-remove.js',
  'note-screen-bin.js',
  'note-screen-pick.js',
  'note-screen-highlights.js',
  'note-screen-panels.js',
  'note-screen-drag.js',
  'note-screen-highlight-bar.js',
  'note-screen-marks.js',
  'note-screen-edit-marks.js',
  'note-screen-edit.js',
  'note-screen-keys.js',
  'note-screen-item.js',
  'note-screen-bind.js',
  'note-screen.js',
  'stage2-workspace.js',
]);

const IMPORT_RE = /^import\s*\{([\s\S]*?)\}\s*from\s*['"](\.\/[^'"]+)['"];?\s*$/gm;
const EXPORT_DECL_RE = /^export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_BLOCK_RE = /^export\s*\{([\s\S]*?)\};?\s*$/gm;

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

function transformEsmModule(fileName, source, registered) {
  const exports = [];
  let code = String(source || '').replace(IMPORT_RE, (_match, specBlock, relPath) => {
    if (!registered.has(relPath)) {
      throw new Error(`Stage 2 bundle order error: ${fileName} imports ${relPath} before it is registered.`);
    }
    return `const { ${rewriteImportSpecifiers(specBlock)} } = __m[${JSON.stringify(relPath)}];`;
  });

  code = code.replace(EXPORT_DECL_RE, (match, name) => {
    exports.push(name);
    return match.replace(/^export\s+/, '');
  });

  code = code.replace(EXPORT_BLOCK_RE, (_match, specBlock) => {
    for (const part of specBlock.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const m = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      exports.push(m ? `${m[2]}: ${m[1]}` : trimmed);
    }
    return '';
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
  for (const file of STAGE2_JS_MODULES) {
    const fp = path.join(webDir, file);
    if (!fs.existsSync(fp)) continue;
    const src = fs.readFileSync(fp, 'utf8');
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
  ].join('\n');
}
