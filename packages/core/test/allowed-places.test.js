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
  const offers = new PlaceOffers();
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
