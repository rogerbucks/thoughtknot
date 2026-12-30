// MCP App HTML assembly, Arbux font inlining, and portable user config/Keychain loaders.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStage2CssBundle, buildStage2JsBundle } from './mcp-stage2-bundle.mjs';
import { isPlainObject } from './schema.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROUTER_PATH = path.resolve(THIS_DIR, 'router.mjs');
const TYPE_REGISTRY_DEFS_PATH = path.resolve(THIS_DIR, 'type-registry-defs.mjs');
const TYPE_REGISTRY_PATH = path.resolve(THIS_DIR, 'type-registry.mjs');
const WORKBACK_GRAPH_PATH = path.resolve(THIS_DIR, 'workback-graph.mjs');
const WORKBACK_CORE_PATH = path.resolve(THIS_DIR, 'workback-planner.mjs');
const MCP_SHELL_PATH = path.resolve(THIS_DIR, '..', 'web', 'mcp-shell.html');
const MCP_APP_JS_PATH = path.resolve(THIS_DIR, '..', 'web', 'mcp-app.js');
const _fontCssCache = new Map();

export const APP_URI = 'ui://thoughtknot/app.html';
export const SERVER_INFO = Object.freeze({ name: 'thoughtknot', version: '0.1.0' });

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
  return `(function () {\n${defs}\n${reg}\n  window.__TK_TYPE_REGISTRY__ = { BUILTIN_TYPES, registerDataType, getTypeDef, listTypes, deriveCollectionLists, buildDefaultRecord, extractSearchableText, getQueryableFieldKeys };\n})();`;
}

function inlineWorkbackCore() {
  const graph = stripEsmModule(fs.readFileSync(WORKBACK_GRAPH_PATH, 'utf8'));
  const planner = stripEsmModule(fs.readFileSync(WORKBACK_CORE_PATH, 'utf8'));
  return `(function () {\n${graph}\n${planner}\n  window.__TK_WORKBACK_CORE__ = { classifyWorkbackReadiness, buildWorkbackGraph, computeWorkbackPlan, formatWorkbackSummary };\n})();`;
}

function buildArbuxFontCss(baseWeb) {
  if (_fontCssCache.has(baseWeb)) return _fontCssCache.get(baseWeb);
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
  _fontCssCache.set(baseWeb, css);
  return css;
}

const SCRIPT_SLOTS = [
  ['{{MM_CHROME_JS}}', 'mm-chrome.js'],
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
  ['{{MM_REVIEW_INBOX_JS}}', 'mm-review-inbox.js'],
  ['{{MM_STAGE4_JS}}', 'mm-stage4.js'],
  ['{{MM_STAGE5_JS}}', 'mm-stage5.js'],
  ['{{MM_STAGE6_JS}}', 'mm-stage6.js'],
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

export function buildMcpAppHtml({ mcpBridgeJs = '', webDir = null } = {}) {
  const baseWeb = webDir ? path.resolve(webDir) : path.resolve(THIS_DIR, '..', 'web');
  const readOpt = (fp) => (fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : '');
  let html = readOpt(path.join(baseWeb, 'mcp-shell.html')) || readOpt(MCP_SHELL_PATH);

  html = html
    .replace('{{ARBUX_FONT_CSS}}', () => buildArbuxFontCss(baseWeb))
    .replace('{{MISSION_THEME_CSS}}', () => readOpt(path.join(baseWeb, 'mission-theme.css')))
    .replace('{{MM_CHROME_CSS}}', () => readOpt(path.join(baseWeb, 'mm-chrome.css')))
    .replace('{{PUBLISHER_CSS}}', () => readOpt(path.join(baseWeb, 'publisher.css')))
    .replace('{{SETTINGS_DIALOG_CSS}}', () => readOpt(path.join(baseWeb, 'settings-dialog.css')))
    .replace('{{STAGE2_CSS}}', () => buildStage2CssBundle(baseWeb))
    .replace('{{ROUTER_JS}}', () => escapeHtmlScript(inlineRouterModule()))
    .replace('{{WORKBACK_CORE_JS}}', () => escapeHtmlScript(inlineWorkbackCore()))
    .replace('{{STAGE2_BUNDLE_JS}}', () => escapeHtmlScript(buildStage2JsBundle(baseWeb)));

  for (const [token, file] of SCRIPT_SLOTS) {
    html = html.replace(token, () => escapeHtmlScript(readOpt(path.join(baseWeb, file))));
  }
  const appJs = escapeHtmlScript(readOpt(path.join(baseWeb, 'mcp-app.js')) || readOpt(MCP_APP_JS_PATH));
  return html
    .replace('{{TYPE_REGISTRY_JS}}', () => escapeHtmlScript(inlineTypeRegistry()))
    .replace('{{APP_JS}}', () => appJs)
    .replace('{{BRIDGE_JS}}', () => escapeHtmlScript(mcpBridgeJs));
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
  try {
    return execFileSync('security', ['find-generic-password', '-s', service, '-a', account, '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}
