#!/usr/bin/env node
// Packs the research app's page for the iPhone and iPad app (packages/research/spec/64-native-apps.md).
// The Xcode project in swift/ThoughtKnotApp copies the folder `web` into the app. That folder is made here, from the
// built page and the bridge script, and is never committed. Run this before Xcode builds the app.
//
// Usage: node scripts/native-app-web.mjs        (on any system)
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The folder the Xcode project packs, from the repository root. */
export const WEB_FOLDER = 'swift/ThoughtKnotApp/web';

/**
 * Makes the folder the app packs. A missing or empty file stops it before anything is written.
 * A folder made earlier is removed first, so nothing of an older page stays behind.
 * @param {{ page: string, bridge: string, out: string }} parts
 * @returns {string} the folder
 */
export function packWeb({ page, bridge, out }) {
  for (const [what, file] of Object.entries({ page, bridge })) {
    if (!existsSync(file)) throw new Error(`The ${what} is missing: ${file}`);
    if (readFileSync(file).length === 0) throw new Error(`The ${what} is empty: ${file}`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  copyFileSync(page, join(out, 'index.html'));
  copyFileSync(bridge, join(out, 'store-bridge.js'));
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { ensureBuilt } = await import('../packages/research/build.mjs');
    ensureBuilt();
    const out = packWeb({
      page: join(ROOT, 'packages/research/app/index.html'),
      bridge: join(ROOT, 'packages/research/native/store-bridge.js'),
      out: join(ROOT, WEB_FOLDER),
    });
    console.log(`native-app-web: packed the page and the bridge script in ${out}`);
  } catch (e) {
    console.error(`native-app-web: ${e.message}`);
    process.exit(1);
  }
}
