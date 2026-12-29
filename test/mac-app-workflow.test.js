// The workflow that signs, notarises and publishes the Mac app (.github/workflows/mac-app.yml; spec 64, "Updates").
// It holds how the keys are kept apart from the repository's code, and that nothing is published unsigned.
// Spec section 81: test_research_app_mac_updates proves research_app_mac_updates.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { jobs, read, stripComment } from './repository/repo.js';

const text = read('.github/workflows/mac-app.yml');
const all = jobs(text);
const job = (name) => (all[name] ?? []).map(stripComment).join('\n');

describe('the Mac app workflow', () => {
  test('it runs by hand only while nightly builds are paused, one build at a time, and reads only unless a job says more', () => {
    assert.match(text, /\non:\n {2}workflow_dispatch:\n/);
    assert.doesNotMatch(text, /\n {2}schedule:\n/);
    assert.match(text, /\npermissions:\n {2}contents: read\n/);
    assert.match(text, /\nconcurrency:\n {2}group: mac-app\n {2}cancel-in-progress: false\n/);
    assert.deepEqual(Object.keys(all), ['check', 'build', 'sign', 'feed', 'publish', 'report-failure']);
  });

  test('a key is never beside code of the repository', () => {
    // the keys are in the signing job alone, and that job has no checkout and runs no script of the repository
    for (const name of ['check', 'build', 'feed', 'publish', 'report-failure']) {
      assert.doesNotMatch(job(name), /secrets\./, name);
    }
    const sign = job('sign');
    assert.doesNotMatch(sign, /actions\/checkout/);
    assert.doesNotMatch(sign, /\b(node|npm|npx|swift) /);
    assert.doesNotMatch(sign, /scripts\//);
    for (const key of [
      'APPLE_CERTIFICATE',
      'APPLE_CERTIFICATE_PASSWORD',
      'APPLE_SIGNING_IDENTITY',
      'APPLE_API_ISSUER',
      'APPLE_API_KEY',
      'APPLE_API_PRIVATE_KEY',
      'SPARKLE_PRIVATE_KEY',
    ]) {
      assert.match(sign, new RegExp(`secrets\\.${key}\\b`), key);
    }
    // the update key goes in on standard input, and its keychain is removed whatever happened
    assert.match(sign, /printf '%s' "\$SPARKLE_PRIVATE_KEY" \| \.\/sign_update --ed-key-file - /);
    assert.match(sign, /if: always\(\)\n\s+run: security delete-keychain/);
    // the job that builds has no key and no leave to write
    assert.doesNotMatch(job('build'), /permissions:/);
    assert.match(job('build'), /persist-credentials: false/);
  });

  test('a missing key stops the run with its name, and nothing unsigned is published', () => {
    const sign = job('sign');
    assert.match(sign, /Not set, so nothing is published:/);
    assert.match(sign, /codesign --force --timestamp --options runtime /);
    // each part of the updater is signed on its own, from the inside out, and then the app
    const order = [
      'Installer.xpc',
      'Downloader.xpc',
      'Autoupdate"',
      'Updater.app"',
      'sign "$updater"',
      'sign --entitlements "$RUNNER_TEMP/app.entitlements" ThoughtKnot.app',
    ];
    const at = order.map((part) => sign.indexOf(part));
    assert.ok(
      at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])),
      `signed out of order: ${at}`,
    );
    assert.doesNotMatch(sign, /codesign[^\n]*--deep[^\n]*--sign/);
    // the app asks for the microphone and for nothing else that a hardened app must ask for
    assert.deepEqual(
      [...sign.matchAll(/<key>(com\.apple\.security\.[\w.-]+)<\/key>/g)].map((m) => m[1]),
      ['com.apple.security.device.audio-input'],
    );
    assert.match(sign, /notarytool submit notarise\.zip /);
    assert.match(sign, /grep -q 'status: Accepted' notary\.log \|\| \{/);
    assert.match(sign, /xcrun stapler staple ThoughtKnot\.app/);
    assert.match(job('publish'), /needs: \[check, feed\]/);
    assert.match(job('feed'), /needs: \[check, sign\]/);
  });

  test('the feed is written only after the signature is checked against the key inside the app', () => {
    const feed = job('feed');
    assert.match(
      feed,
      /scripts\/mac-appcast\.mjs" --zip "ThoughtKnot-\$BUILD\.zip" --signature "\$\(cat signature\.txt\)" --plist Info\.plist/,
    );
    assert.match(feed, /releases\/download\/mac-nightly\/ThoughtKnot-\$BUILD\.zip/);
    // the app that was signed is the one whose key is read: the plist comes out of the signed app
    assert.match(job('sign'), /cp ThoughtKnot\.app\/Contents\/Info\.plist Info\.plist/);
  });

  test('the job that writes runs no code of the repository, and uploads the feed after the build it names', () => {
    const publish = job('publish');
    assert.match(publish, /permissions:\n\s+contents: write\n/);
    assert.doesNotMatch(publish, /actions\/checkout|setup-node|\bnode |\bnpm /);
    const zip = publish.indexOf('gh release upload mac-nightly "ThoughtKnot-$BUILD.zip"');
    const feed = publish.indexOf('gh release upload mac-nightly appcast.xml');
    assert.ok(zip > 0 && feed > zip);
    assert.match(publish, /gh release create mac-nightly [^\n]*--prerelease/);
    assert.match(publish, /head -n -3/);
    // the commit is kept in the notes, which is how the next night knows what changed
    assert.match(publish, /Commit: %s/);
    assert.match(job('check'), /sed -n 's\/\^Commit: /);
  });

  test('a night with nothing new for the Mac app builds nothing, and a run by hand always builds', () => {
    const check = job('check');
    assert.match(check, /BY_HAND: \$\{\{ github\.event_name == 'workflow_dispatch' \}\}/);
    assert.match(check, /\^\(swift\/\|packages\/research\/\|scripts\//);
    assert.match(job('build'), /if: needs\.check\.outputs\.moved == 'true'/);
    assert.match(job('build'), /native-mac-app\.mjs --out "\$RUNNER_TEMP\/mac" --build "\$BUILD" --feed/);
  });
});
