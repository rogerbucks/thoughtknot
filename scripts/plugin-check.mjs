// Runs the health check of an installed release (#3536), with that release's own code.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.join('packages', 'thoughtknot', 'src', 'release-check.mjs');

/**
 * Throws in plain words when the release does not work. `vaultRoot` is '' for the default vault, and null when it is
 * unclear which one is live. Returns what was tested, or null for an older release that has no check.
 */
export function checkInstalled(releaseDir, { vaultRoot = null, at = '', env = process.env } = {}) {
  const script = path.join(releaseDir, SCRIPT);
  if (!fs.existsSync(script)) return null;
  const args = [script];
  const home = (dir) => dir.replace(/^~(?=\/|$)/, () => os.homedir());
  if (vaultRoot !== null) args.push('--vault', home(vaultRoot || '~/.thoughtknot/vault'));
  if (at) args.push('--at', at);
  // No time limit, because reading all of a very large vault takes long.
  const done = spawnSync(process.execPath, args, { encoding: 'utf8', env });
  let result;
  try {
    result = JSON.parse(done.stdout);
  } catch {
    result = { ok: false, why: 'Its check could not run.' };
  }
  if (!result.ok) throw new Error(`The new version did not pass its health check. ${result.why}`);
  return result.tested;
}
