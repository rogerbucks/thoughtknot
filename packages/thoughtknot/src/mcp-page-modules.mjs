// Modules of the server that the page of the Antigravity app uses too. Each is put in that page as it is, without its imports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROUTER_PATH = path.resolve(THIS_DIR, 'router.mjs');
const LAYOUT_LIST_PATH = path.resolve(THIS_DIR, '../web/layout-list.js');
const TYPE_REGISTRY_DEFS_PATH = path.resolve(THIS_DIR, 'type-registry-defs.mjs');
const TYPE_REGISTRY_PATH = path.resolve(THIS_DIR, 'type-registry.mjs');
const VIEW_REGISTRY_PATH = path.resolve(THIS_DIR, 'view-registry.mjs');
const WORKBACK_GRAPH_PATH = path.resolve(THIS_DIR, '../web/workback-graph.js');
const WORKBACK_CORE_PATH = path.resolve(THIS_DIR, '../web/workback-planner.js');
/** The page is made again when one of these changes. */
export const PAGE_MODULE_PATHS = Object.freeze([
  ROUTER_PATH,
  LAYOUT_LIST_PATH,
  TYPE_REGISTRY_DEFS_PATH,
  TYPE_REGISTRY_PATH,
  VIEW_REGISTRY_PATH,
  WORKBACK_GRAPH_PATH,
  WORKBACK_CORE_PATH,
]);

export function inlineRouterModule() {
  return fs.readFileSync(ROUTER_PATH, 'utf8').replace(/\bexport\s+function\b/g, 'function');
}

function stripEsmModule(src) {
  return src
    .replace(/^import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '')
    .replace(/\bexport\s+(?=(?:function|const|let|var)\b)/g, '');
}

/** These modules one after the other, without their imports, and then `last`. */
const inModule = (paths, last) =>
  `(function () {\n${paths.map((file) => stripEsmModule(fs.readFileSync(file, 'utf8'))).join('\n')}\n  ${last}\n})();`;

export const inlineTypeRegistry = () =>
  inModule(
    [LAYOUT_LIST_PATH, TYPE_REGISTRY_DEFS_PATH, TYPE_REGISTRY_PATH],
    'window.__TK_TYPE_REGISTRY__ = { BUILTIN_TYPES, registerDataType, getTypeDef, listTypes, deriveCollectionLists, buildDefaultRecord, extractSearchableText, getQueryableFieldKeys, roleForCollection, defaultLayoutForCollection };',
  );

export const inlineViewRegistry = () =>
  inModule(
    [VIEW_REGISTRY_PATH],
    'window.__TK_VIEW_REGISTRY__ = { BUILTIN_VIEWS, registerView, getViewDef, listViews, getContextModes, getLensLabels };',
  );

export const inlineWorkbackCore = () =>
  inModule(
    [WORKBACK_GRAPH_PATH, WORKBACK_CORE_PATH],
    'window.__TK_WORKBACK_CORE__ = { classifyWorkbackReadiness, buildWorkbackGraph, computeWorkbackPlan, formatWorkbackSummary };',
  );
