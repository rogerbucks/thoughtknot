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
  placeShown,
  readPlaces,
  tooBroad,
  trimTrailingSlashes,
  withPlace,
  withoutPlace,
} from '../src/allowed-places.ts';
import { getRandomValues } from 'node:crypto';

/** The random source a host passes in, here Node's own. */
const fill = (bytes) => getRandomValues(bytes);

/** The home folder and the vault, as a host passes them in. */
const LIMITS = { home: '/people/me', vault: '/srv/vault' };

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
  assert.equal(withPlace(NO_PLACES, { kind: 'folder', real: '/' }, LIMITS), NO_PLACES);
});

test('a refusal keeps the place under a handle that tells nothing of it', () => {
  const offers = new PlaceOffers(fill, LIMITS);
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
  const a = new PlaceOffers(fill, LIMITS),
    b = new PlaceOffers(fill, LIMITS);
  const place = { kind: 'folder', real: '/srv/data/one' };
  const first = a.offer(place).handle;
  assert.match(first, /^[0-9a-f]{16}$/);
  assert.equal(a.offer(place).handle, first, 'the same place keeps its handle');
  assert.notEqual(b.offer(place).handle, first, 'another session gives another handle');
});

test('no offered place ever replaces another one waiting', () => {
  const offers = new PlaceOffers(fill, LIMITS);
  const handles = new Set();
  for (let i = 0; i < 20; i++) handles.add(offers.offer({ kind: 'folder', real: `/srv/data/p${i}` }).handle);
  assert.equal(handles.size, 20);
  assert.equal(offers.waiting().length, 20);
});

test('a drive root is never allowed, like the root folder', () => {
  for (const root of ['C:\\', 'C:', 'c:/', '/'])
    assert.deepEqual(withPlace(NO_PLACES, { kind: 'folder', real: root }, LIMITS), NO_PLACES, root);
  assert.deepEqual(allowedFrom({ folders: ['C:\\', 'D:/'], addresses: [] }).folders, []);
  assert.deepEqual(withPlace(NO_PLACES, { kind: 'folder', real: 'C:\\data' }, LIMITS).folders, ['C:/data']);
});

test('a hidden part under an allowed folder is refused, as it is under the vault', () => {
  const allowed = { folders: ['/srv/data'], addresses: [] };
  const offers = new PlaceOffers(fill, LIMITS);
  assert.equal(
    checkPlace({ kind: 'folder', real: '/srv/data/.git/config' }, '/srv/vault', allowed, offers).why,
    'hidden',
  );
  assert.equal(checkPlace({ kind: 'folder', real: '/srv/data/a/b' }, '/srv/vault', allowed, offers).ok, true);
});

test('nothing allowed cannot be changed, and the kept places are a private field', () => {
  assert.throws(() => NO_PLACES.folders.push('/srv/x'));
  assert.throws(() => NO_PLACES.addresses.push('https://x.test'));
  const offers = new PlaceOffers(fill, LIMITS);
  offers.offer({ kind: 'folder', real: '/srv/private/x' });
  assert.doesNotMatch(JSON.stringify(Object.entries(offers)), /private/);
  assert.equal(Object.getOwnPropertyNames(offers).length, 0);
});

// the security review of 5 Dec 2026, H4: one Allow press must never open the whole home folder
test('a folder that is, or holds, the home folder or the vault is too broad; one inside either is not', () => {
  const folder = (real) => ({ kind: 'folder', real });
  for (const real of ['/', 'C:\\', '/people', '/people/', '/people/me', '/srv', '/srv/vault', '/people/me/../x'])
    assert.equal(tooBroad(folder(real), LIMITS), true, real);
  for (const real of ['/people/me/Documents', '/people2', '/srv/vault/notes', '/srv/other', '/people/mee'])
    assert.equal(tooBroad(folder(real), LIMITS), false, real);
  assert.equal(tooBroad({ kind: 'address', url: 'https://a.test' }, LIMITS), false);
  assert.equal(tooBroad(folder('/people'), { home: null, vault: null }), false, 'no home given, none judged');
  assert.equal(tooBroad(folder('C:\\people'), { home: 'C:\\people\\me', vault: null }), true, 'a Windows home too');
});

test('a too broad place is refused with no handle, is never kept, and cannot be added by any route', () => {
  const offers = new PlaceOffers(fill, LIMITS);
  for (const real of ['/', '/people', '/people/me', '/srv']) {
    const place = { kind: 'folder', real };
    assert.equal(offers.offer(place), null, real);
    const r = checkPlace(place, '/srv/vault', NO_PLACES, offers);
    assert.deepEqual([r.ok, r.why, r.offer], [false, 'broad', null], real);
    assert.doesNotMatch(JSON.stringify(r), /people|srv/);
    assert.equal(withPlace(NO_PLACES, place, LIMITS), NO_PLACES, real);
  }
  assert.equal(offers.waiting().length, 0);
});

test('the kept place is given only by the settings-row method, and a handle nobody holds gives none', () => {
  const offers = new PlaceOffers(fill, LIMITS);
  const place = { kind: 'folder', real: '/srv/data/one' };
  const { handle } = offers.offer(place);
  assert.deepEqual(offers.placeForSettingsRow(handle), place);
  assert.equal(offers.placeForSettingsRow('0000000000000000'), null);
  assert.doesNotMatch(JSON.stringify(offers.waiting()), /srv|data/);
  assert.equal(Object.getOwnPropertyNames(offers).length, 0);
});

test('a folder that holds the home folder is too broad whatever its case', () => {
  const folder = (real) => ({ kind: 'folder', real });
  const limits = { home: '/People/me', vault: null };
  for (const real of ['/people', '/PEOPLE/Me', '/People/Me', '/People/me'])
    assert.equal(tooBroad(folder(real), limits), true, real);
  assert.equal(tooBroad(folder('/people/me/Docs'), limits), false);
  assert.equal(tooBroad(folder('c:\\people'), { home: 'C:\\People\\me', vault: null }), true, 'a Windows folder too');
});

test('a saved folder that is too broad no longer counts, where the list is read', () => {
  const limits = { home: '/people/me', vault: '/srv/vault' };
  const saved = { folders: ['/people', '/PEOPLE/me', '/srv', '/data'], addresses: [] };
  assert.deepEqual(allowedFrom(saved, limits).folders, ['/data']);
  assert.deepEqual(allowedFrom(saved).folders, ['/people', '/PEOPLE/me', '/srv', '/data'], 'no limits, none judged');
  const store = { getItem: () => JSON.stringify(saved), setItem: () => {} };
  assert.deepEqual(readPlaces(store, limits).folders, ['/data']);
});

test('a place is shown with control and bidi characters escaped, and cut to 200 characters', () => {
  assert.equal(placeShown({ kind: 'folder', real: '/data/a\u202Eb\nc' }), '/data/a\\u{202E}b\\u{A}c');
  assert.equal(placeShown({ kind: 'address', url: 'https://a.test/x' }), 'https://a.test/x');
  const long = placeShown({ kind: 'folder', real: `/${'a'.repeat(500)}` });
  assert.equal(long.length, 201);
  assert.ok(long.endsWith('…'));
  assert.equal(placeShown(null), '');
  assert.equal(placeShown({ kind: 'folder', real: '\u202E'.repeat(300) }).length <= 201, true);
});
