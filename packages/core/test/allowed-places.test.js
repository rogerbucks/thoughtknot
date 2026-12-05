// The check of an allowed place by whole path parts (ES§77, allowed_places_setting). The setting across hosts is in
// test/allowed-places-setting.test.js; this is the module's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_PLACES,
  PlaceOffers,
  allowedFrom,
  checkPlace,
  insideFolder,
  trimTrailingSlashes,
  withPlace,
  withoutPlace,
} from '../src/allowed-places.ts';
import { getRandomValues } from 'node:crypto';

/** The random source a host passes in, here Node's own. */
const fill = (bytes) => getRandomValues(bytes);

test('a folder is inside another only by whole parts, never by a shared start', () => {
  assert.equal(insideFolder('/data/a', '/data'), true);
  assert.equal(insideFolder('/data-private', '/data'), false);
  assert.equal(insideFolder('/data/../x', '/data'), false);
});

test('a list that is not a list of places allows none, and a place that cannot be allowed is not added', () => {
  assert.deepEqual(allowedFrom('all'), NO_PLACES);
  assert.deepEqual(allowedFrom({ folders: ['relative', '/ok'], addresses: ['http://a.test'] }), {
    folders: ['/ok'],
    addresses: [],
  });
  assert.equal(withPlace(NO_PLACES, { kind: 'folder', real: '/' }), NO_PLACES);
});

test('a refusal keeps the place under a handle that tells nothing of it', () => {
  const offers = new PlaceOffers(fill);
  const r = checkPlace({ kind: 'folder', real: '/srv/data/one' }, '/v', NO_PLACES, offers);
  assert.equal(r.ok, false);
  assert.doesNotMatch(JSON.stringify(r), /srv|data|one/);
  assert.deepEqual(offers.allow(r.offer.handle, NO_PLACES), { folders: ['/srv/data/one'], addresses: [] });
});

// A long run of slashes before the end took the old pattern far past this limit; a plain scan takes a moment.
test(
  'trailing slashes come off an address in time that grows only with its length (code-scanning/168)',
  {
    timeout: 10_000,
  },
  () => {
    assert.equal(trimTrailingSlashes('https://a.test/x///'), 'https://a.test/x');
    assert.equal(trimTrailingSlashes('///'), '');
    assert.equal(trimTrailingSlashes('https://a.test'), 'https://a.test');
    const slow = `https://a.test${'/'.repeat(200_000)}x`;
    assert.equal(trimTrailingSlashes(slow), slow);
    assert.equal(withoutPlace({ folders: [], addresses: [slow] }, { kind: 'address', url: slow }).addresses.length, 0);
  },
);

// the security review of 5 Dec 2026
test('a handle is random: it cannot be worked out from the place, and one place keeps one handle', () => {
  const a = new PlaceOffers(fill),
    b = new PlaceOffers(fill);
  const place = { kind: 'folder', real: '/srv/data/one' };
  const first = a.offer(place).handle;
  assert.match(first, /^[0-9a-f]{16}$/);
  assert.equal(a.offer(place).handle, first, 'the same place keeps its handle');
  assert.notEqual(b.offer(place).handle, first, 'another session gives another handle');
});

test('no offered place ever replaces another one waiting', () => {
  const offers = new PlaceOffers(fill);
  const handles = new Set();
  for (let i = 0; i < 20; i++) handles.add(offers.offer({ kind: 'folder', real: `/srv/data/p${i}` }).handle);
  assert.equal(handles.size, 20);
  assert.equal(offers.waiting().length, 20);
});

test('a drive root is never allowed, like the root folder', () => {
  for (const root of ['C:\\', 'C:', 'c:/', '/'])
    assert.deepEqual(withPlace(NO_PLACES, { kind: 'folder', real: root }), NO_PLACES, root);
  assert.deepEqual(allowedFrom({ folders: ['C:\\', 'D:/'], addresses: [] }).folders, []);
  assert.deepEqual(withPlace(NO_PLACES, { kind: 'folder', real: 'C:\\data' }).folders, ['C:/data']);
});

test('a hidden part under an allowed folder is refused, as it is under the vault', () => {
  const allowed = { folders: ['/srv/data'], addresses: [] };
  const offers = new PlaceOffers(fill);
  assert.equal(
    checkPlace({ kind: 'folder', real: '/srv/data/.git/config' }, '/srv/vault', allowed, offers).why,
    'hidden',
  );
  assert.equal(checkPlace({ kind: 'folder', real: '/srv/data/a/b' }, '/srv/vault', allowed, offers).ok, true);
});

test('nothing allowed cannot be changed, and the kept places are a private field', () => {
  assert.throws(() => NO_PLACES.folders.push('/srv/x'));
  assert.throws(() => NO_PLACES.addresses.push('https://x.test'));
  const offers = new PlaceOffers(fill);
  offers.offer({ kind: 'folder', real: '/srv/private/x' });
  assert.doesNotMatch(JSON.stringify(Object.entries(offers)), /private/);
  assert.equal(Object.getOwnPropertyNames(offers).length, 0);
});
