// The feed a published Mac app reads to find a newer build (packages/research/spec/64-native-apps.md, "Updates").
// scripts/mac-appcast.mjs checks a build's signature against the key inside the app, then writes the feed.
// Spec section 81: test_research_app_mac_updates proves research_app_mac_updates. The keys here are made up.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { appcast, feedFor, plistText, signedBy } from '../scripts/mac-appcast.mjs';
import { UPDATE_FEED, UPDATE_KEY, infoPlist } from '../scripts/native-mac-app.mjs';

/** A made-up update key: its public half as an Info.plist holds it, and a signer for its private half. */
const madeUpKey = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { key: raw.toString('base64'), signs: (bytes) => sign(null, bytes, privateKey).toString('base64') };
};
const zip = Buffer.from('a made-up build');
const url = 'https://github.com/rogerbucks/thoughtknot/releases/download/mac-nightly/ThoughtKnot-202612251800.zip';
const date = new Date('2026-12-25T18:00:00Z');

describe('the update feed of the Mac app', () => {
  test('a signature is taken only for the file and the key it was made with', () => {
    const mine = madeUpKey();
    const other = madeUpKey();
    assert.equal(signedBy(zip, mine.signs(zip), mine.key), true);
    assert.equal(signedBy(zip, mine.signs(zip), other.key), false);
    assert.equal(signedBy(Buffer.from('a changed build'), mine.signs(zip), mine.key), false);
    assert.equal(signedBy(zip, '', mine.key), false);
    assert.equal(signedBy(zip, mine.signs(zip), 'not a key'), false);
  });

  test('a feed is written only for a build signed for the key inside its own app', () => {
    const mine = madeUpKey();
    const plist = infoPlist('1.2.3', { build: '202612251800', feed: UPDATE_FEED, key: mine.key });
    const text = feedFor({ zip, signature: mine.signs(zip), plist, url, date });
    assert.match(text, /<sparkle:version>202612251800<\/sparkle:version>/);
    assert.match(text, /<sparkle:shortVersionString>1\.2\.3<\/sparkle:shortVersionString>/);
    assert.match(text, /<sparkle:minimumSystemVersion>14\.0<\/sparkle:minimumSystemVersion>/);
    assert.ok(text.includes(`url="${url}"`));
    assert.ok(text.includes(`sparkle:edSignature="${mine.signs(zip)}"`));
    assert.ok(text.includes(`length="${zip.length}"`));
    // a build signed with another key would be refused by every installed app: no feed leads to it
    const other = madeUpKey();
    assert.throws(
      () => feedFor({ zip, signature: other.signs(zip), plist, url, date }),
      /not signed for the app's own/,
    );
    // an app with no key would take no update at all
    assert.throws(
      () => feedFor({ zip, signature: mine.signs(zip), plist: infoPlist('1.2.3'), url, date }),
      /no public/,
    );
  });

  test('a feed never names a download that is not over https, or a build with no number, size or signature', () => {
    const mine = madeUpKey();
    const item = { version: '1.2.3', build: '7', url, signature: mine.signs(zip), length: 9, minimum: '14.0', date };
    assert.match(appcast(item), /<rss version="2\.0"/);
    assert.throws(() => appcast({ ...item, url: 'http://example.com/a.zip' }), /https/);
    assert.throws(() => appcast({ ...item, build: 'seven' }), /number/);
    assert.throws(() => appcast({ ...item, length: 0 }), /size/);
    assert.throws(() => appcast({ ...item, signature: 'c2hvcnQ=' }), /signature/);
  });

  test('a published app names its feed and its key, and a build to try out names neither', () => {
    const published = infoPlist('1.2.3', { build: '202612251800', feed: UPDATE_FEED, key: UPDATE_KEY });
    assert.equal(plistText(published, 'SUFeedURL'), UPDATE_FEED);
    assert.equal(plistText(published, 'SUPublicEDKey'), UPDATE_KEY);
    assert.equal(plistText(published, 'CFBundleVersion'), '202612251800');
    assert.equal(plistText(published, 'CFBundleShortVersionString'), '1.2.3');
    assert.match(published, /<key>SUAutomaticallyUpdate<\/key>\n {2}<true\/>/);
    // the model on this Mac is still reached
    assert.match(published, /<key>NSAllowsLocalNetworking<\/key>/);
    const tried = infoPlist('1.2.3');
    assert.equal(plistText(tried, 'SUFeedURL'), '');
    assert.equal(plistText(tried, 'CFBundleVersion'), '1.2.3');
    assert.doesNotMatch(tried, /SU[A-Z]/);
    // a feed with no key, a key that is not one, or a feed not over https is never written into an app
    assert.throws(() => infoPlist('1.2.3', { feed: UPDATE_FEED }), /public update key/);
    assert.throws(() => infoPlist('1.2.3', { feed: UPDATE_FEED, key: 'short' }), /public update key/);
    assert.throws(() => infoPlist('1.2.3', { feed: 'http://example.com/feed.xml', key: UPDATE_KEY }), /https/);
    assert.throws(() => infoPlist('1.2.3', { build: 'tonight' }), /number/);
    assert.match(UPDATE_FEED, /^https:\/\/github\.com\/rogerbucks\/thoughtknot\/releases\/download\/mac-nightly\//);
  });
});
