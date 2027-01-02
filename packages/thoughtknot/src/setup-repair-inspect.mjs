// Strict canonical setup inspection & legacy artifact detection (zero secret values ever returned).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SETTINGS_KEYCHAIN_ACCOUNT,
  DEFAULT_SETTINGS_KEYCHAIN_SERVICE,
  LEGACY_SETTINGS_KEYCHAIN_SERVICE,
} from './app-settings.mjs';
import { LEGACY_RESEARCH_KEYCHAIN_SERVICE } from './key-ring.mjs';
import { expandHome } from './mcp-html.mjs';
import { isPlainObject } from './schema.mjs';

export const LEGACY_ENV_MAP = Object.freeze({
  STUDIO_VAULT_ROOT: 'THOUGHTKNOT_VAULT_ROOT',
  STUDIO_CONFIG_DIR: 'THOUGHTKNOT_CONFIG_DIR',
  STUDIO_CONFIG_PATH: 'THOUGHTKNOT_CONFIG_PATH',
  STUDIO_SESSION_SECRET: 'THOUGHTKNOT_SESSION_SECRET',
  STUDIO_PORT: 'THOUGHTKNOT_PORT',
  STUDIO_BIND_HOST: 'THOUGHTKNOT_BIND_HOST',
  STUDIO_AUTO_LOCK_MS: 'THOUGHTKNOT_AUTO_LOCK_MS',
  STUDIO_MCP_BRIDGE_JS: 'THOUGHTKNOT_MCP_BRIDGE_JS',
  STUDIO_VAULT_PASSPHRASE: 'THOUGHTKNOT_VAULT_PASSPHRASE',
  STUDIO_SQLCIPHER_URL: 'THOUGHTKNOT_SQLCIPHER_URL',
  STUDIO_SQLCIPHER_TOKEN: 'THOUGHTKNOT_SQLCIPHER_TOKEN',
});

/** How `security` ends when the Keychain has no such entry. */
const NO_SUCH_ENTRY = 44;

export const KEYCHAIN_PAIRS = Object.freeze([
  {
    label: 'App Settings Master Key',
    legacy: LEGACY_SETTINGS_KEYCHAIN_SERVICE,
    canonical: DEFAULT_SETTINGS_KEYCHAIN_SERVICE,
    account: DEFAULT_SETTINGS_KEYCHAIN_ACCOUNT,
  },
  {
    label: 'Tier 2 Research SQLite Key',
    legacy: LEGACY_RESEARCH_KEYCHAIN_SERVICE,
    canonical: 'thoughtknot.research',
    account: 'default',
  },
]);

function hasUserEntries(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const ent of entries) {
    if (ent.name === '.cache' || ent.name === '.DS_Store') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (hasUserEntries(full)) return true;
    } else {
      return true;
    }
  }
  return false;
}

export function isVaultDirEmpty(vaultDir) {
  if (!vaultDir || !fs.existsSync(vaultDir)) return true;
  if (hasUserEntries(path.join(vaultDir, 'research')) || hasUserEntries(path.join(vaultDir, 'private'))) return false;
  try {
    return fs.readdirSync(vaultDir).every((name) => name === 'research' || name === 'private' || name === '.DS_Store');
  } catch {
    return true;
  }
}

/** What the Mac's Keychain says about an entry: 'yes', 'no', or 'unknown' when it gave no clear answer. */
function askKeychain(service, account) {
  if (process.platform !== 'darwin' || !service || !account) return 'no';
  try {
    execFileSync('security', ['find-generic-password', '-s', service, '-a', account], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return 'yes';
  } catch (err) {
    return err.status === NO_SUCH_ENTRY ? 'no' : 'unknown';
  }
}

/**
 * Finds the entries that still have to be moved. Each question starts a program, and the whole server waits for it, so
 * what is in order is asked once: only a version from before the rename makes an old entry. What is not in order, or not
 * clear, is asked again each time, so that Recheck sees what was put right.
 */
export function createLegacyEntryCheck(ask = askKeychain) {
  const inOrder = new Set();
  return () =>
    KEYCHAIN_PAIRS.filter((pair) => {
      if (inOrder.has(pair)) return false;
      const old = ask(pair.legacy, pair.account);
      if (old === 'no' || (old === 'yes' && ask(pair.canonical, pair.account) === 'yes')) inOrder.add(pair);
      return old === 'yes' && !inOrder.has(pair);
    });
}
const findLegacyEntries = createLegacyEntryCheck();

export function resolveLegacyVaultCandidate(resolvedVault, homeDir) {
  if (path.basename(resolvedVault) === 'vault') {
    return path.join(path.dirname(resolvedVault), 'studio-vault');
  }
  const canonicalHomeVault = path.join(homeDir, '.thoughtknot', 'vault');
  if (resolvedVault === canonicalHomeVault) {
    return path.join(homeDir, '.thoughtknot', 'studio-vault');
  }
  return '';
}

export function detectLegacyKeychainServices(resolvedConfigDir, homeDir, checkKeychain) {
  if (typeof checkKeychain === 'function')
    return createLegacyEntryCheck((...entry) => (checkKeychain(...entry) ? 'yes' : 'no'))();
  return resolvedConfigDir === path.join(homeDir, '.config', 'thoughtknot') ? findLegacyEntries() : [];
}

function detectExplicitVaultConfigured(settingsPath, env) {
  if (env.THOUGHTKNOT_VAULT_ROOT) return true;
  if (!fs.existsSync(settingsPath)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    return Boolean(isPlainObject(parsed) && typeof parsed.vaultRoot === 'string' && parsed.vaultRoot.trim());
  } catch {
    return false;
  }
}

export function inspectSetupState({
  vaultRoot,
  configDir,
  homeDir = os.homedir(),
  env = process.env,
  vaultExistedBeforeBoot = null,
  checkKeychain = null,
} = {}) {
  const resolvedVault = path.resolve(expandHome(vaultRoot || path.join(homeDir, '.thoughtknot', 'vault'), homeDir));
  const resolvedConfigDir = path.resolve(
    expandHome(configDir || path.join(homeDir, '.config', 'thoughtknot'), homeDir),
  );
  const settingsPath = path.join(resolvedConfigDir, 'thoughtknot.json');
  const legacySettingsPath = path.join(resolvedConfigDir, 'studio.json');
  const legacyVaultPath = resolveLegacyVaultCandidate(resolvedVault, homeDir);

  const legacyEnvVars = Object.entries(LEGACY_ENV_MAP)
    .filter(([oldKey]) => Boolean(env && String(env[oldKey] || '').trim()))
    .map(([legacy, canonical]) => ({ legacy, canonical }));

  const vaultExistsNow = fs.existsSync(resolvedVault);
  const vaultEmpty = isVaultDirEmpty(resolvedVault);
  const legacyVaultExists = Boolean(legacyVaultPath && fs.existsSync(legacyVaultPath));
  const settingsExists = fs.existsSync(settingsPath);
  const legacySettingsExists = fs.existsSync(legacySettingsPath);
  const keychainServices = detectLegacyKeychainServices(resolvedConfigDir, homeDir, checkKeychain);

  const issues = [];
  if (legacyEnvVars.length > 0) {
    issues.push({
      code: 'legacy_env_vars',
      title: 'Legacy environment variables are set',
      detail: `Replace old STUDIO_* variables with THOUGHTKNOT_* equivalents and restart: ${legacyEnvVars.map((e) => `${e.legacy} → ${e.canonical}`).join(', ')}.`,
      recommendedAction: 'recheck',
      envVars: legacyEnvVars,
    });
  }
  if (legacyVaultExists) {
    const canonicalHasData = vaultExistedBeforeBoot !== false && !vaultEmpty;
    issues.push(
      canonicalHasData
        ? {
            code: 'split_brain_vault',
            title: 'Both canonical and legacy vaults exist',
            detail: `Found data in both "${resolvedVault}" and legacy "${legacyVaultPath}". Pick which folder to use or start fresh (the legacy folder is archived, never deleted).`,
            recommendedAction: 'point_folder',
            foundPath: legacyVaultPath,
            expectedPath: resolvedVault,
          }
        : {
            code: 'legacy_vault_found',
            title: 'Legacy vault found at old location',
            detail: `Your data is still in "${legacyVaultPath}", while ThoughtKnot expects "${resolvedVault}". Migrate to move it cleanly.`,
            recommendedAction: 'migrate',
            foundPath: legacyVaultPath,
            expectedPath: resolvedVault,
          },
    );
  }
  if (legacySettingsExists) {
    issues.push({
      code: settingsExists ? 'split_brain_config' : 'legacy_config_found',
      title: settingsExists
        ? 'Both thoughtknot.json and legacy studio.json exist'
        : 'Legacy studio.json settings found',
      detail: settingsExists
        ? `Both "${settingsPath}" and legacy "${legacySettingsPath}" exist. Archive studio.json so ThoughtKnot only uses thoughtknot.json.`
        : `Found legacy "${legacySettingsPath}" without "${settingsPath}". Migrate to copy settings into thoughtknot.json and archive studio.json.`,
      recommendedAction: 'migrate',
      foundPath: legacySettingsPath,
      expectedPath: settingsPath,
    });
  }
  if (keychainServices.length > 0) {
    issues.push({
      code: 'legacy_keychain_entry',
      title: 'Legacy macOS Keychain entries found',
      detail: `Found old Keychain service(s): ${keychainServices.map((k) => `${k.legacy} → ${k.canonical}`).join(', ')}. Migrate to copy them safely (secret values never leave Keychain or cross MCP).`,
      recommendedAction: 'migrate',
      services: keychainServices.map((k) => ({ label: k.label, legacy: k.legacy, canonical: k.canonical })),
    });
  }
  if (
    vaultExistedBeforeBoot === false &&
    !legacyVaultExists &&
    detectExplicitVaultConfigured(settingsPath, env) &&
    (!vaultExistsNow || vaultEmpty)
  ) {
    issues.push({
      code: 'missing_vault_folder',
      title: 'Configured vault folder does not exist',
      detail: `ThoughtKnot expected a vault at "${resolvedVault}", but that folder was not found. Point to an existing folder or start fresh.`,
      recommendedAction: 'point_folder',
      expectedPath: resolvedVault,
    });
  }

  const canMigrate = issues.some((i) =>
    ['legacy_vault_found', 'legacy_config_found', 'split_brain_config', 'legacy_keychain_entry'].includes(i.code),
  );
  return {
    needsSetup: issues.length > 0,
    blockingCount: issues.length,
    issues,
    canMigrate,
    canonical: { vaultRoot: resolvedVault, configDir: resolvedConfigDir, settingsPath },
    legacy: {
      vaultPath: legacyVaultPath,
      vaultExists: legacyVaultExists,
      settingsPath: legacySettingsPath,
      settingsExists: legacySettingsExists,
      envVars: legacyEnvVars,
      keychainServices: keychainServices.map((k) => ({ label: k.label, legacy: k.legacy, canonical: k.canonical })),
    },
  };
}

export function assertCliSetupReady({ vaultRoot, configDir, homeDir = os.homedir(), env = process.env } = {}) {
  const resolvedVault = path.resolve(expandHome(vaultRoot || path.join(homeDir, '.thoughtknot', 'vault'), homeDir));
  const useConfigDir =
    Boolean(env.THOUGHTKNOT_CONFIG_DIR) ||
    resolvedVault === path.join(homeDir, '.thoughtknot', 'vault') ||
    (configDir && path.resolve(expandHome(configDir, homeDir)) !== path.join(homeDir, '.config', 'thoughtknot'));
  const status = inspectSetupState({
    vaultRoot: resolvedVault,
    configDir: useConfigDir ? configDir : path.join(resolvedVault, '.no-config-check'),
    homeDir,
    env,
    vaultExistedBeforeBoot: fs.existsSync(resolvedVault),
  });
  const blocking = status.issues.filter((i) =>
    ['legacy_env_vars', 'legacy_vault_found', 'legacy_config_found'].includes(i.code),
  );
  if (blocking.length === 0) return status;
  const lines = ['ThoughtKnot setup repair required (refusing silent fallback):'];
  for (const issue of blocking) lines.push(`- ${issue.title}: ${issue.detail}`);
  lines.push('Open http://127.0.0.1:8787 to run Setup & Repair, or update your THOUGHTKNOT_* environment variables.');
  const err = new Error(lines.join('\n'));
  err.setupStatus = status;
  err.exitCode = 2;
  throw err;
}
