// Non-destructive Setup & Repair actions (migrate, point-folder, start-fresh) and /api/host/setup/* routes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS_KEYCHAIN_SERVICE, LEGACY_SETTINGS_KEYCHAIN_SERVICE } from './app-settings.mjs';
import { quoteSecurityInteractiveArg, validateKeychainAccount, validateKeychainIdentifier } from './core-security.mjs';
import { atomicWriteJson, ensureDir } from './intake-validate.mjs';
import { expandHome } from './mcp-html.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import {
  LEGACY_ENV_MAP,
  assertCliSetupReady,
  detectLegacyKeychainServices,
  inspectSetupState,
  isVaultDirEmpty,
  resolveLegacyVaultCandidate,
} from './setup-repair-inspect.mjs';

export { LEGACY_ENV_MAP, assertCliSetupReady, inspectSetupState };

function defaultCopyKeychainEntry(fromService, toService, account) {
  if (process.platform !== 'darwin') return false;
  const safeFrom = validateKeychainIdentifier(fromService, { label: 'legacy Keychain service' });
  const safeTo = validateKeychainIdentifier(toService, { label: 'target Keychain service' });
  const safeAccount = validateKeychainAccount(account, { label: 'Keychain account' });
  const secret = execFileSync('security', ['find-generic-password', '-s', safeFrom, '-a', safeAccount, '-w'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  if (!secret) return false;
  const cmd = `add-generic-password -U -s ${quoteSecurityInteractiveArg(safeTo, 'target Keychain service')} -a ${quoteSecurityInteractiveArg(safeAccount, 'Keychain account')} -w ${quoteSecurityInteractiveArg(secret, 'Keychain secret')}\n`;
  execFileSync('security', ['-i'], { input: cmd, stdio: ['pipe', 'ignore', 'pipe'] });
  return true;
}

function archiveNonDestructively(targetPath, suffix = '.archived') {
  if (!fs.existsSync(targetPath)) return null;
  let dest = `${targetPath}${suffix}`;
  if (fs.existsSync(dest)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    dest = `${targetPath}${suffix}-${stamp}`;
  }
  fs.renameSync(targetPath, dest);
  return dest;
}

function moveDirContentsInto(srcDir, destDir) {
  ensureDir(destDir, 0o700);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      moveDirContentsInto(src, dst);
    } else if (!fs.existsSync(dst)) {
      fs.renameSync(src, dst);
    }
  }
}

export function runMigrateLegacy({
  vaultRoot,
  configDir,
  homeDir = os.homedir(),
  env = process.env,
  vaultExistedBeforeBoot = null,
  checkKeychain = null,
  copyKeychainSecret = defaultCopyKeychainEntry,
} = {}) {
  const before = inspectSetupState({ vaultRoot, configDir, homeDir, env, vaultExistedBeforeBoot, checkKeychain });
  const actions = [];
  const resolvedVault = before.canonical.vaultRoot;
  const resolvedConfigDir = before.canonical.configDir;
  const settingsPath = before.canonical.settingsPath;
  const legacySettingsPath = before.legacy.settingsPath;
  const legacyVaultPath = before.legacy.vaultPath;

  let migratedVault = false;
  if (legacyVaultPath && fs.existsSync(legacyVaultPath)) {
    if (!isVaultDirEmpty(resolvedVault)) {
      throw new Refusal(
        'conflict',
        `Canonical vault "${resolvedVault}" already contains data. Refusing to overwrite; choose "Point to existing folder" instead.`,
      );
    }
    if (fs.existsSync(resolvedVault)) {
      moveDirContentsInto(legacyVaultPath, resolvedVault);
      archiveNonDestructively(legacyVaultPath, '.migrated');
    } else {
      ensureDir(path.dirname(resolvedVault), 0o700);
      fs.renameSync(legacyVaultPath, resolvedVault);
    }
    migratedVault = true;
    actions.push(`Moved legacy vault "${legacyVaultPath}" → "${resolvedVault}".`);
  }

  if (fs.existsSync(legacySettingsPath)) {
    ensureDir(resolvedConfigDir, 0o700);
    if (!fs.existsSync(settingsPath)) {
      let parsed = {};
      try {
        const raw = JSON.parse(fs.readFileSync(legacySettingsPath, 'utf8'));
        if (isPlainObject(raw)) parsed = raw;
      } catch (err) {
        if (err instanceof SyntaxError) {
          throw new Refusal('schema', `Legacy settings file "${legacySettingsPath}" is not valid JSON.`);
        }
        throw err;
      }
      if (migratedVault && typeof parsed.vaultRoot === 'string') {
        const oldResolved = path.resolve(expandHome(parsed.vaultRoot, homeDir));
        if (oldResolved === legacyVaultPath) parsed.vaultRoot = resolvedVault;
      }
      if (parsed.settingsKeychainService === LEGACY_SETTINGS_KEYCHAIN_SERVICE) {
        parsed.settingsKeychainService = DEFAULT_SETTINGS_KEYCHAIN_SERVICE;
      }
      atomicWriteJson(settingsPath, parsed, 0o600);
      const archived = archiveNonDestructively(legacySettingsPath, '.migrated');
      actions.push(`Migrated "${legacySettingsPath}" → "${settingsPath}" (archived old file to "${archived}").`);
    } else {
      const archived = archiveNonDestructively(legacySettingsPath, '.archived');
      actions.push(`Kept existing "${settingsPath}" and archived legacy "${archived}".`);
    }
  }

  const remainingKeychain = detectLegacyKeychainServices(resolvedConfigDir, homeDir, checkKeychain);
  for (const pair of remainingKeychain) {
    const copied = copyKeychainSecret(pair.legacy, pair.canonical, pair.account);
    if (copied) actions.push(`Copied Keychain entry "${pair.legacy}" → "${pair.canonical}".`);
  }

  const setupStatus = inspectSetupState({
    vaultRoot: resolvedVault,
    configDir: resolvedConfigDir,
    homeDir,
    env,
    vaultExistedBeforeBoot: fs.existsSync(resolvedVault),
    checkKeychain,
  });
  return { ok: true, actions, restartRequired: actions.length > 0, setupStatus };
}

export function runPointToFolder({
  targetVaultRoot,
  configDir,
  homeDir = os.homedir(),
  env = process.env,
  appSettings,
  checkKeychain = null,
} = {}) {
  const raw = String(targetVaultRoot || '').trim();
  if (!raw || raw.includes('\0')) throw new Refusal('schema', 'Enter a valid existing vault folder path.');
  const resolvedTarget = path.resolve(expandHome(raw, homeDir));
  if (!fs.existsSync(resolvedTarget) || !fs.statSync(resolvedTarget).isDirectory()) {
    throw new Refusal('schema', `Folder not found: "${resolvedTarget}".`);
  }
  const resolvedConfigDir = path.resolve(
    expandHome(configDir || path.join(homeDir, '.config', 'thoughtknot'), homeDir),
  );
  appSettings.updateSettings({ vaultRoot: resolvedTarget });
  const legacySettingsPath = path.join(resolvedConfigDir, 'studio.json');
  const actions = [`Saved vaultRoot "${resolvedTarget}" to "${path.join(resolvedConfigDir, 'thoughtknot.json')}".`];
  if (fs.existsSync(legacySettingsPath)) {
    const archived = archiveNonDestructively(legacySettingsPath, '.archived');
    actions.push(`Archived legacy settings to "${archived}".`);
  }
  const setupStatus = inspectSetupState({
    vaultRoot: resolvedTarget,
    configDir: resolvedConfigDir,
    homeDir,
    env,
    vaultExistedBeforeBoot: true,
    checkKeychain,
  });
  return { ok: true, vaultRoot: resolvedTarget, actions, restartRequired: true, setupStatus };
}

export function runStartFresh({
  vaultRoot,
  configDir,
  homeDir = os.homedir(),
  env = process.env,
  appSettings,
  confirm = false,
  checkKeychain = null,
} = {}) {
  if (confirm !== true) {
    throw new Refusal('confirm_required', 'Confirm starting fresh before archiving legacy paths.');
  }
  const resolvedVault = path.resolve(expandHome(vaultRoot || path.join(homeDir, '.thoughtknot', 'vault'), homeDir));
  const resolvedConfigDir = path.resolve(
    expandHome(configDir || path.join(homeDir, '.config', 'thoughtknot'), homeDir),
  );
  const actions = [];
  const legacyVaultPath = resolveLegacyVaultCandidate(resolvedVault, homeDir);
  if (legacyVaultPath && fs.existsSync(legacyVaultPath)) {
    const archivedVault = archiveNonDestructively(legacyVaultPath, '.archived');
    actions.push(`Archived legacy vault to "${archivedVault}".`);
  }
  const legacySettingsPath = path.join(resolvedConfigDir, 'studio.json');
  if (fs.existsSync(legacySettingsPath)) {
    const archivedCfg = archiveNonDestructively(legacySettingsPath, '.archived');
    actions.push(`Archived legacy settings to "${archivedCfg}".`);
  }
  ensureDir(path.join(resolvedVault, 'research'), 0o755);
  ensureDir(path.join(resolvedVault, 'private'), 0o700);
  appSettings.updateSettings({ vaultRoot: resolvedVault });
  actions.push(`Initialised fresh vault at "${resolvedVault}".`);
  const setupStatus = inspectSetupState({
    vaultRoot: resolvedVault,
    configDir: resolvedConfigDir,
    homeDir,
    env,
    vaultExistedBeforeBoot: true,
    checkKeychain,
  });
  return { ok: true, vaultRoot: resolvedVault, actions, restartRequired: true, setupStatus };
}

export async function handleSetupRoutes({
  req,
  res,
  method,
  pathname,
  vaultRoot,
  configDir,
  appSettings,
  getSetupStatus,
}) {
  if (!pathname.startsWith('/api/host/setup/')) return false;
  if (method === 'GET' && pathname === '/api/host/setup/status') {
    sendJson(res, 200, getSetupStatus());
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/setup/migrate') {
    sendJson(res, 200, runMigrateLegacy({ vaultRoot, configDir }));
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/setup/point-folder') {
    const body = await readJsonBody(req);
    sendJson(res, 200, runPointToFolder({ targetVaultRoot: body.vaultRoot, configDir, appSettings }));
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/setup/start-fresh') {
    const body = await readJsonBody(req);
    sendJson(res, 200, runStartFresh({ vaultRoot, configDir, appSettings, confirm: body.confirm === true }));
    return true;
  }
  return false;
}
