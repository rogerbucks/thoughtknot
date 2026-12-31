// MCP App HTML assembly, Arbux font inlining, and portable user config/Keychain loaders.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateKeychainAccount, validateKeychainIdentifier } from './core-security.mjs';
import { buildStage2CssBundle, buildStage2JsBundle, STAGE2_CSS_FILES } from './mcp-stage2-bundle.mjs';
import { isPlainObject } from './schema.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(THIS_DIR, '..');
const ROUTER_PATH = path.resolve(THIS_DIR, 'router.mjs');
const TYPE_REGISTRY_DEFS_PATH = path.resolve(THIS_DIR, 'type-registry-defs.mjs');
const TYPE_REGISTRY_PATH = path.resolve(THIS_DIR, 'type-registry.mjs');
const VIEW_REGISTRY_PATH = path.resolve(THIS_DIR, 'view-registry.mjs');
const WORKBACK_GRAPH_PATH = path.resolve(THIS_DIR, 'workback-graph.mjs');
const WORKBACK_CORE_PATH = path.resolve(THIS_DIR, 'workback-planner.mjs');
const MCP_SHELL_PATH = path.resolve(THIS_DIR, '..', 'web', 'mcp-shell.html');
const MCP_APP_JS_PATH = path.resolve(THIS_DIR, '..', 'web', 'mcp-app.js');
const HTML_CACHE_MAX = 16;
const _fontCssCache = new Map();
const _htmlCache = new Map();

function readPackageVersion(pkgRoot = PKG_ROOT) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
    return typeof parsed?.version === 'string' && parsed.version.trim() ? parsed.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function readReleaseMetadata(releaseDir = null) {
  const candidates = releaseDir
    ? [path.join(path.resolve(releaseDir), 'release.json')]
    : [path.resolve(PKG_ROOT, '..', '..', 'release.json'), path.join(PKG_ROOT, 'release.json')];
  for (const fp of candidates) {
    try {
      if (!fs.existsSync(fp)) continue;
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (isPlainObject(parsed)) return parsed;
    } catch {
      // Ignore unreadable or corrupt optional release metadata.
    }
  }
  return null;
}

export const PKG_VERSION = readPackageVersion();
export const APP_URI = 'ui://thoughtknot/app.html';
// Sent inside the message, because an MCP client may reject a localhost link.
export const APP_ICONS = Object.freeze([
  {
    src: `data:image/svg+xml;base64,${fs.readFileSync(path.join(PKG_ROOT, 'web', 'icon.svg')).toString('base64')}`,
    mimeType: 'image/svg+xml',
    sizes: ['any'],
  },
]);
export const SERVER_INFO = Object.freeze({
  name: 'thoughtknot',
  title: 'ThoughtKnot',
  version: PKG_VERSION,
  icons: APP_ICONS,
});

/**
 * Where the user's own app is, so a link from an assistant's window opens the right page. Passkeys need `localhost`.
 * A test plugin gives none unless its port is set, because the usual port is the app with the user's real notes.
 */
function readAppAddress(devMode, https) {
  const port = Number(process.env.THOUGHTKNOT_PORT) || 0;
  if (devMode && !port) return '';
  return `${https ? 'https' : 'http'}://localhost:${port || 8787}`;
}

export function getRuntimeInfo({ devMode = false, hotReload = false, releaseDir = null, https = false } = {}) {
  const meta = readReleaseMetadata(releaseDir);
  const version = typeof meta?.version === 'string' && meta.version.trim() ? meta.version.trim() : PKG_VERSION;
  const releaseTag =
    typeof meta?.tag === 'string' && meta.tag.trim()
      ? meta.tag.trim()
      : typeof meta?.releaseTag === 'string' && meta.releaseTag.trim()
        ? meta.releaseTag.trim()
        : null;
  const commit = typeof meta?.commit === 'string' && meta.commit.trim() ? meta.commit.trim() : null;
  return {
    version,
    mode: process.env.THOUGHTKNOT_TEST_COPY === '1' ? 'test' : devMode ? 'dev' : 'release',
    releaseTag,
    commit,
    hotReload: Boolean(hotReload),
    appAddress: readAppAddress(devMode, https),
  };
}

function escapeHtmlScript(code) {
  return String(code || '').replace(/<\/script/gi, '<\\/script');
}

function inlineRouterModule() {
  return fs.readFileSync(ROUTER_PATH, 'utf8').replace(/\bexport\s+function\b/g, 'function');
}

function stripEsmModule(src) {
  return src
    .replace(/^import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '')
    .replace(/\bexport\s+(?=(?:function|const|let|var)\b)/g, '');
}

function inlineTypeRegistry() {
  const defs = stripEsmModule(fs.readFileSync(TYPE_REGISTRY_DEFS_PATH, 'utf8'));
  const reg = stripEsmModule(fs.readFileSync(TYPE_REGISTRY_PATH, 'utf8'));
  return `(function () {\n${defs}\n${reg}\n  window.__TK_TYPE_REGISTRY__ = { BUILTIN_TYPES, registerDataType, getTypeDef, listTypes, deriveCollectionLists, buildDefaultRecord, extractSearchableText, getQueryableFieldKeys, roleForCollection, defaultLayoutForCollection };\n})();`;
}

function inlineViewRegistry() {
  const reg = stripEsmModule(fs.readFileSync(VIEW_REGISTRY_PATH, 'utf8'));
  return `(function () {\n${reg}\n  window.__TK_VIEW_REGISTRY__ = { BUILTIN_VIEWS, registerView, getViewDef, listViews, getContextModes, getLensLabels };\n})();`;
}

function inlineWorkbackCore() {
  const graph = stripEsmModule(fs.readFileSync(WORKBACK_GRAPH_PATH, 'utf8'));
  const planner = stripEsmModule(fs.readFileSync(WORKBACK_CORE_PATH, 'utf8'));
  return `(function () {\n${graph}\n${planner}\n  window.__TK_WORKBACK_CORE__ = { classifyWorkbackReadiness, buildWorkbackGraph, computeWorkbackPlan, formatWorkbackSummary };\n})();`;
}

/** The older scripts of the app are not modules, so they reach the user's formats and words through `window`. */
function inlineLanguage(baseWeb) {
  const [formats, words] = ['region.js', 'words.js'].map((name) => {
    const own = path.join(baseWeb, name);
    return stripEsmModule(fs.readFileSync(fs.existsSync(own) ? own : path.join(PKG_ROOT, 'web', name), 'utf8'));
  });
  return `(function () {\n${formats}\n})();\n(function () {\nconst { region } = window.__TK_REGION__;\n${words}\n})();`;
}

function computeFontVersionKey(baseWeb) {
  const parts = [];
  for (const fname of ['ArbuxSans-Variable.woff2', 'ArbuxMono-Variable.woff2']) {
    const fp = path.join(baseWeb, 'fonts', fname);
    try {
      const st = fs.statSync(fp);
      parts.push(`${fname}:${st.mtimeMs}:${st.size}`);
    } catch {
      parts.push(`${fname}:missing`);
    }
  }
  return parts.join('|');
}

function buildArbuxFontCss(baseWeb) {
  const fontKey = computeFontVersionKey(baseWeb);
  const cached = _fontCssCache.get(baseWeb);
  if (cached && cached.key === fontKey) return cached.css;
  const rules = [];
  for (const [family, fname] of [
    ['ArbuxSans', 'ArbuxSans-Variable.woff2'],
    ['ArbuxMono', 'ArbuxMono-Variable.woff2'],
  ]) {
    const fp = path.join(baseWeb, 'fonts', fname);
    if (fs.existsSync(fp)) {
      const b64 = fs.readFileSync(fp).toString('base64');
      rules.push(
        `@font-face { font-family: '${family}'; src: url('data:font/woff2;base64,${b64}') format('woff2'); font-weight: 100 900; font-style: normal; font-display: swap; }`,
      );
    }
  }
  const css = rules.join('\n');
  _fontCssCache.set(baseWeb, { key: fontKey, css });
  return css;
}

const SCRIPT_SLOTS = [
  ['{{MM_CHROME_JS}}', 'mm-chrome.js'],
  ['{{MM_MARKDOWN_JS}}', 'mm-markdown.js'],
  ['{{MM_NOTE_CONTEXT_JS}}', 'mm-note-context.js'],
  ['{{MM_OUTCOME_GRAPH_JS}}', 'mm-outcome-graph.js'],
  ['{{MM_PLAN_TIMELINE_JS}}', 'mm-plan-timeline.js'],
  ['{{MM_ATLAS_JS}}', 'mm-connection-atlas.js'],
  ['{{MM_PORTFOLIO_MAP_JS}}', 'mm-portfolio-map.js'],
  ['{{MM_PROOF_JS}}', 'mm-proof-inspector.js'],
  ['{{MM_FINANCE_JS}}', 'mm-finance.js'],
  ['{{MM_FINANCE_DEEP_JS}}', 'mm-finance-deep.js'],
  ['{{MM_GOV_DEEP_JS}}', 'mm-governance-deep.js'],
  ['{{MM_STAGE2_JS}}', 'mm-stage2.js'],
  ['{{MM_STAGE3_JS}}', 'mm-stage3.js'],
  ['{{MM_KANBAN_JS}}', 'mm-kanban-board.js'],
  ['{{MM_EXECUTION_VIEWS_JS}}', 'mm-execution-views.js'],
  ['{{MM_DECISION_LOG_JS}}', 'mm-decision-log.js'],
  ['{{MM_REVIEW_SCORING_JS}}', 'mm-review-scoring.js'],
  ['{{MM_REVIEW_INBOX_JS}}', 'mm-review-inbox.js'],
  ['{{MM_STAGE4_JS}}', 'mm-stage4.js'],
  ['{{MM_STAGE5_JS}}', 'mm-stage5.js'],
  ['{{MM_STAGE6_JS}}', 'mm-stage6.js'],
  ['{{MM_FEEDS_JS}}', 'mm-feeds.js'],
  ['{{MM_REFERENCES_JS}}', 'mm-references.js'],
  ['{{MM_WATCHERS_JS}}', 'mm-watchers.js'],
  ['{{MM_DASHBOARD_JS}}', 'mm-dashboard.js'],
  ['{{MM_WORKBACK_JS}}', 'mm-workback.js'],
  ['{{SETUP_REPAIR_UI_JS}}', 'setup-repair-ui.js'],
  ['{{PASSKEY_CLIENT_JS}}', 'passkey-client.js'],
  ['{{SETTINGS_DIALOG_JS}}', 'settings-dialog.js'],
  ['{{MCP_STAGE2_HOST_JS}}', 'mcp-stage2-host.js'],
  ['{{FLOATING_NOTE_JS}}', 'floating-note-composer.js'],
];

const STATIC_CSS_FILES = [
  'mcp-shell.html',
  'mission-theme.css',
  'mm-chrome.css',
  'mm-markdown.css',
  'publisher.css',
  'settings-dialog.css',
  'mcp-app.js',
  'icon.svg',
];

const SRC_BUNDLE_PATHS = [
  ROUTER_PATH,
  TYPE_REGISTRY_DEFS_PATH,
  TYPE_REGISTRY_PATH,
  VIEW_REGISTRY_PATH,
  WORKBACK_GRAPH_PATH,
  WORKBACK_CORE_PATH,
  MCP_SHELL_PATH,
  MCP_APP_JS_PATH,
];

/** Every script in the web folder. A new file or a new import then changes the key, with no list to keep. */
function listWebScripts(baseWeb) {
  return fs.existsSync(baseWeb) ? fs.readdirSync(baseWeb).filter((name) => name.endsWith('.js')) : [];
}

function computeSourcesVersionKey(baseWeb) {
  let maxMtime = 0;
  let totalSize = 0;
  let fileCount = 0;
  const checkPath = (fp) => {
    try {
      const st = fs.statSync(fp);
      if (st.mtimeMs > maxMtime) maxMtime = st.mtimeMs;
      totalSize += st.size;
      fileCount += 1;
    } catch {
      // Optional asset missing.
    }
  };
  for (const fp of SRC_BUNDLE_PATHS) checkPath(fp);
  for (const f of STATIC_CSS_FILES) checkPath(path.join(baseWeb, f));
  for (const f of STAGE2_CSS_FILES) checkPath(path.join(baseWeb, f));
  for (const f of listWebScripts(baseWeb)) checkPath(path.join(baseWeb, f));
  for (const [, f] of SCRIPT_SLOTS) checkPath(path.join(baseWeb, f));
  checkPath(path.join(baseWeb, 'fonts', 'ArbuxSans-Variable.woff2'));
  checkPath(path.join(baseWeb, 'fonts', 'ArbuxMono-Variable.woff2'));
  return `${maxMtime}:${fileCount}:${totalSize}`;
}

function hashBridgeJs(mcpBridgeJs) {
  return crypto
    .createHash('sha256')
    .update(String(mcpBridgeJs || ''))
    .digest('hex');
}

export function buildMcpAppHtml({ mcpBridgeJs = '', webDir = null } = {}) {
  const baseWeb = webDir ? path.resolve(webDir) : path.resolve(THIS_DIR, '..', 'web');
  const bridgeText = String(mcpBridgeJs || '');
  const versionKey = computeSourcesVersionKey(baseWeb);
  const bridgeHash = hashBridgeJs(bridgeText);
  const cacheKey = `${baseWeb}\0${versionKey}\0${bridgeHash}`;
  const cached = _htmlCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const readOpt = (fp) => (fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : '');
  let html = readOpt(path.join(baseWeb, 'mcp-shell.html')) || readOpt(MCP_SHELL_PATH);

  html = html
    .replace('{{ARBUX_FONT_CSS}}', () => buildArbuxFontCss(baseWeb))
    .replace('{{MISSION_THEME_CSS}}', () => readOpt(path.join(baseWeb, 'mission-theme.css')))
    .replace('{{MM_CHROME_CSS}}', () => readOpt(path.join(baseWeb, 'mm-chrome.css')))
    .replace('{{MM_MARKDOWN_CSS}}', () => readOpt(path.join(baseWeb, 'mm-markdown.css')))
    .replace('{{PUBLISHER_CSS}}', () => readOpt(path.join(baseWeb, 'publisher.css')))
    .replace('{{SETTINGS_DIALOG_CSS}}', () => readOpt(path.join(baseWeb, 'settings-dialog.css')))
    .replace('{{STAGE2_CSS}}', () => buildStage2CssBundle(baseWeb))
    .replace('{{ICON_SVG}}', () => readOpt(path.join(baseWeb, 'icon.svg')).trim())
    .replace('{{LANGUAGE_JS}}', () => escapeHtmlScript(inlineLanguage(baseWeb)))
    .replace('{{ROUTER_JS}}', () => escapeHtmlScript(inlineRouterModule()))
    .replace('{{WORKBACK_CORE_JS}}', () => escapeHtmlScript(inlineWorkbackCore()))
    .replace('{{STAGE2_BUNDLE_JS}}', () => escapeHtmlScript(buildStage2JsBundle(baseWeb)));

  for (const [token, file] of SCRIPT_SLOTS) {
    html = html.replace(token, () => escapeHtmlScript(readOpt(path.join(baseWeb, file))));
  }
  const appJs = escapeHtmlScript(readOpt(path.join(baseWeb, 'mcp-app.js')) || readOpt(MCP_APP_JS_PATH));
  html = html
    .replace('{{TYPE_REGISTRY_JS}}', () => escapeHtmlScript(inlineTypeRegistry()))
    .replace('{{VIEW_REGISTRY_JS}}', () => escapeHtmlScript(inlineViewRegistry()))
    .replace('{{APP_JS}}', () => appJs);

  if (bridgeText.trim()) {
    html = html.replace('{{BRIDGE_JS}}', () => escapeHtmlScript(bridgeText));
  } else {
    html = html.replace(/<script>\s*\{\{BRIDGE_JS\}\}\s*<\/script>\s*/, '').replace('{{BRIDGE_JS}}', '');
  }

  if (_htmlCache.size >= HTML_CACHE_MAX) {
    const oldestKey = _htmlCache.keys().next().value;
    if (oldestKey !== undefined) _htmlCache.delete(oldestKey);
  }
  _htmlCache.set(cacheKey, html);
  return html;
}

export function expandHome(filePath, homeDir = os.homedir()) {
  const s = String(filePath || '');
  if (s === '~') return homeDir;
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(homeDir, s.slice(2));
  return s;
}

export function resolveDefaultVaultRoot(homeDir = os.homedir(), env = process.env) {
  return env.THOUGHTKNOT_VAULT_ROOT
    ? expandHome(env.THOUGHTKNOT_VAULT_ROOT, homeDir)
    : path.join(homeDir, '.thoughtknot', 'vault');
}

export function resolveConfigDir(homeDir = os.homedir(), env = process.env) {
  return env.THOUGHTKNOT_CONFIG_DIR
    ? expandHome(env.THOUGHTKNOT_CONFIG_DIR, homeDir)
    : path.join(homeDir, '.config', 'thoughtknot');
}

export function resolveSettingsFilePath(configDir) {
  return path.join(configDir, 'thoughtknot.json');
}

export function loadUserConfig(
  configPath = process.env.THOUGHTKNOT_CONFIG_PATH || resolveSettingsFilePath(resolveConfigDir()),
  homeDir = os.homedir(),
) {
  try {
    const resolved = expandHome(configPath, homeDir);
    if (!fs.existsSync(resolved)) return {};
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    if (!isPlainObject(parsed)) return {};
    return {
      vaultRoot: typeof parsed.vaultRoot === 'string' && parsed.vaultRoot ? expandHome(parsed.vaultRoot, homeDir) : '',
      mcpBridgeJsPath:
        typeof parsed.mcpBridgeJsPath === 'string' && parsed.mcpBridgeJsPath
          ? expandHome(parsed.mcpBridgeJsPath, homeDir)
          : '',
      sqlcipherUrl: typeof parsed.sqlcipherUrl === 'string' ? parsed.sqlcipherUrl : '',
      sqlcipherKeychainService:
        typeof parsed.sqlcipherKeychainService === 'string' ? parsed.sqlcipherKeychainService : '',
      sqlcipherKeychainAccount:
        typeof parsed.sqlcipherKeychainAccount === 'string' ? parsed.sqlcipherKeychainAccount : '',
    };
  } catch {
    return {};
  }
}

export const loadUserStudioConfig = loadUserConfig;

export function readKeychainSecret(service, account) {
  if (!service || !account || process.platform !== 'darwin') return '';
  let safeService;
  let safeAccount;
  try {
    safeService = validateKeychainIdentifier(service, { label: 'sqlcipherKeychainService' });
    safeAccount = validateKeychainAccount(account, { label: 'sqlcipherKeychainAccount' });
  } catch {
    return '';
  }
  try {
    return execFileSync('security', ['find-generic-password', '-s', safeService, '-a', safeAccount, '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}
