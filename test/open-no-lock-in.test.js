// Open, with no lock-in (editor spec §40, open_no_lock_in). The library is open source with no vendor lock-in, and is
// usable on mobile, desktop and the web, at work and at home.
// - Its licence is open: MPL-2.0 for every package, and only open licences among what it carries at run time.
// - No proprietary runtime dependency: no vendor's SDK, and no vendor's address in its code.
// - It runs on each platform. The library reaches no Node, Obsidian, Electron or VS Code module, so it runs in a page
//   and on a phone. CI builds the Mac app, and the iPhone and iPad app.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { read, readJSON, walk } from './repository/repo.js';
import { bundledPackages, licenceAllowed } from './repository/licences.js';

// the library, as lib_github_release names it
const LIBRARY = ['packages/graph-spec', 'packages/core'];
const VENDOR_SDK =
  /^(@azure\/|@microsoft\/|@pnp\/|@aws-sdk\/|aws-sdk$|googleapis$|@google-cloud\/|firebase|@salesforce\/|@atlassian\/)/;
const VENDOR_HOST =
  /\b(graph\.microsoft\.com|sharepoint\.com|amazonaws\.com|googleapis\.com|firebaseio\.com|azure\.com)\b/;
const HOST_ONLY =
  /(?:from\s+|require\()\s*['"](node:[\w/]+|fs|path|os|http|https|net|child_process|electron|obsidian|vscode)['"]/;
const code = (pkg) => walk(`${pkg}/src`).filter((f) => /\.(ts|js|mjs|cjs)$/.test(f));

describe('open_no_lock_in', () => {
  // proves: open_no_lock_in
  test('the library’s licence is open, and so is all it carries at run time', () => {
    assert.match(read('LICENSE'), /^Mozilla Public License Version 2\.0/);
    for (const p of LIBRARY) assert.equal(readJSON(`${p}/package.json`).license, 'MPL-2.0', p);
    for (const p of bundledPackages())
      if (!p.name.startsWith('@thoughtknot/') && p.licence)
        assert.ok(licenceAllowed(p.licence), `${p.name}: ${p.licence}`);
    for (const [name, rec] of Object.entries(readJSON('licences/bundled.json').packages))
      assert.ok(licenceAllowed(rec.licence, name.slice(0, name.lastIndexOf('@'))), `${name} carries ${rec.licence}`);
  });

  // proves: open_no_lock_in
  test('it has no proprietary runtime dependency: no vendor SDK and no vendor address', () => {
    for (const p of LIBRARY) {
      const deps = Object.keys(readJSON(`${p}/package.json`).dependencies ?? {});
      for (const d of deps) assert.doesNotMatch(d, VENDOR_SDK, `${p} depends on ${d}`);
      for (const f of code(p)) assert.doesNotMatch(read(f), VENDOR_HOST, `${f} names a vendor's address`);
    }
  });

  // proves: open_no_lock_in
  test('it runs on each platform: page, phone and desktop', () => {
    for (const p of LIBRARY)
      for (const f of code(p)) assert.doesNotMatch(read(f), HOST_ONLY, `${f} reaches one host's module`);
    const ci = read('.github/workflows/ci.yml');
    assert.match(ci, /node scripts\/native-mac-app\.mjs/, 'the Mac app is built');
    assert.match(ci, /xcodebuild [^\n]*ThoughtKnotApp[^\n]*iOS/, 'the iPhone and iPad app is built');
  });
});
