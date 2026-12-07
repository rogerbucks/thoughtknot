// Each host gives a setting, kept on this device, where a person allows a folder or a web address. A refused place
// offers to be allowed without showing its real path (ES§77, allowed_places_setting; decision D-22).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getRandomValues } from 'node:crypto';
import { DevicePlaces, placeTyped } from '../packages/core/src/device-places.ts';
import {
  ALLOWED_PLACES_KEY,
  insideFolder,
  redirectAllowed,
  readPlaces,
  waitingPlaceShown,
} from '../packages/core/src/allowed-places.ts';
import { placesStoreOf, placesGroup } from '../packages/obsidian/src/places/places-settings.ts';
import {
  dataFolderFrom,
  deviceSettingsFile,
  placesOnHere,
  settingsWithPlace,
  within,
} from '../packages/claude-code/src/device-settings.ts';
import { settingsEnvironment } from '../packages/claude-code/src/editor-settings-env.ts';

/** The random source a host passes in, here Node's own. */
const fill = (bytes) => getRandomValues(bytes);

const store = () => {
  const kept = new Map();
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
};
/** The home folder and the vault a host passes in: no allowed place may hold either. */
const LIMITS = { home: '/people/me', vault: '/v' };
const folder = (real) => ({ kind: 'folder', real });

describe('the setting is kept on this device and says yes only to what a person allowed', () => {
  test('nothing is allowed until a person allows it; the vault is, but not its hidden folders', () => {
    const p = new DevicePlaces(store(), fill, LIMITS);
    assert.equal(p.check(folder('/v/notes'), '/v').ok, true);
    assert.equal(p.check(folder('/v/.obsidian/x'), '/v').why, 'hidden');
    assert.equal(p.check(folder('/data'), '/v').why, 'outside');
    assert.equal(p.allowTyped('/data'), true);
    assert.equal(p.check(folder('/data/a/b'), '/v').ok, true);
  });

  test('a folder is compared by whole parts: /data never allows /data-private, .. or a relative path', () => {
    assert.equal(insideFolder('/data-private', '/data'), false);
    assert.equal(insideFolder('/data/../etc', '/data'), false);
    assert.equal(insideFolder('data/x', '/data'), false);
    assert.equal(insideFolder('/data/x', '/'), false);
    assert.equal(insideFolder('/café/x', '/café'), true, 'Unicode forms match');
  });

  test('a web address must be https and allowed; a redirect that leaves it is refused', () => {
    const p = new DevicePlaces(store(), fill, LIMITS);
    assert.equal(p.allowTyped('http://a.test'), false);
    assert.equal(p.allowTyped('https://a.test/data'), true);
    const at = (url) => p.check({ kind: 'address', url }, null).ok;
    assert.equal(at('https://a.test/data/x.csv'), true);
    assert.equal(at('https://a.test/data-private'), false);
    assert.equal(at('https://a.test.evil.test/data'), false);
    assert.equal(at(['https://u', 'a.test/data'].join(':p@')), false);
    assert.equal(redirectAllowed('https://b.test/data', p.list()), false);
  });

  test('the list is kept in the device’s own store, and a store that cannot be read allows nothing', () => {
    const s = store();
    new DevicePlaces(s, fill, LIMITS).allowTyped('/data');
    assert.ok(s.kept.has(ALLOWED_PLACES_KEY));
    assert.deepEqual(readPlaces(s).folders, ['/data']);
    s.kept.set(ALLOWED_PLACES_KEY, '{nonsense');
    assert.deepEqual(readPlaces(s), { folders: [], addresses: [] });
    assert.equal(placeTyped('relative/path'), null);
  });
});

describe('a refused place offers to be allowed without showing its real path', () => {
  test('the refusal holds a handle and words, never the path, and pressing Allow on the handle allows it', () => {
    const p = new DevicePlaces(store(), fill, LIMITS);
    const r = p.check(folder('/srv/private/hidden'), '/v');
    assert.equal(r.ok, false);
    assert.doesNotMatch(JSON.stringify(r), /srv|private|hidden/);
    assert.match(r.offer.words, new RegExp(r.offer.handle));
    // what a note or the page is given: the refusal and the waiting list hold no part of the path
    assert.doesNotMatch(JSON.stringify(p.offers.waiting()), /srv|private|hidden/);
    assert.doesNotMatch(JSON.stringify([r.why, r.offer, p.offers.waiting()]), /srv|private|hidden/);
    assert.equal(p.allowOffer('00000000'), false, 'a handle nobody was refused under allows nothing');
    assert.equal(p.allowOffer(r.offer.handle), true);
    assert.equal(p.check(folder('/srv/private/hidden/x'), '/v').ok, true);
  });
});

describe('each host keeps the setting on its own device', () => {
  test('Obsidian: local storage, shown as a group with the waiting refusal by handle only', () => {
    const saved = new Map();
    const app = { loadLocalStorage: (k) => saved.get(k), saveLocalStorage: (k, v) => void saved.set(k, v) };
    const p = new DevicePlaces(placesStoreOf(app), fill, LIMITS);
    const r = p.check(folder('/srv/private'), '/v');
    const group = placesGroup(
      p,
      () => {},
      () => {},
    );
    const text = JSON.stringify(group.items.map((i) => [i.name, i.desc]));
    assert.match(text, new RegExp(r.offer.handle));
    // the row is the one place the real path is shown, to the person, before Allow; the refusal itself never holds it
    assert.match(text, /\/srv\/private/, 'the settings row shows the real path');
    assert.doesNotMatch(JSON.stringify(r), /srv|private/);
    assert.doesNotMatch(JSON.stringify(group.items.map((i) => i.name)), /srv|private/);
    p.allowOffer(r.offer.handle);
    assert.ok(saved.has(ALLOWED_PLACES_KEY));
  });

  test('Claude Code: settings.json in the data folder, handed to the server, never a vault file', () => {
    const saved = settingsWithPlace({ aiUnlabelled: 'Restricted' }, folder('/data'), LIMITS);
    assert.equal(saved.aiUnlabelled, 'Restricted');
    assert.deepEqual(placesOnHere(saved).folders, ['/data']);
    assert.deepEqual(placesOnHere(null), { folders: [], addresses: [] });
    assert.deepEqual(placesOnHere({ places: 'all' }), { folders: [], addresses: [] });
    const env = JSON.parse(settingsEnvironment({ places: saved.places }, '{}'));
    assert.deepEqual(placesOnHere(env).folders, ['/data']);
  });
});

describe('what the device reads and shows is held to what a person could allow (ES§77, allowed_places_setting)', () => {
  test('a settings value that is not a well-formed list reaches the server as only its well-formed entries', () => {
    const read = (places) => JSON.parse(settingsEnvironment({ places }, '{}')).places;
    assert.deepEqual(read('all'), { folders: [], addresses: [] });
    assert.deepEqual(read({ folders: ['relative', '/'], addresses: ['http://x'] }), { folders: [], addresses: [] });
    assert.deepEqual(read({ folders: ['relative', '/data'], addresses: ['http://x', 'https://a.test'] }), {
      folders: ['/data'],
      addresses: ['https://a.test'],
    });
  });

  test('a saved broad folder no longer counts on the device or at the server', () => {
    const saved = { places: { folders: ['/people', '/data'], addresses: [] } };
    assert.deepEqual(placesOnHere(saved, LIMITS).folders, ['/data']);
    const env = JSON.parse(settingsEnvironment(saved, '{}', LIMITS));
    assert.deepEqual(env.places.folders, ['/data']);
  });

  test('a path of 200,000 slashes then a letter is trimmed promptly', { timeout: 10_000 }, () => {
    const long = `${'/'.repeat(200_000)}x`;
    assert.equal(typeof dataFolderFrom(undefined, long), 'string');
    assert.equal(deviceSettingsFile(long), `${long}/settings.json`);
    assert.equal(within(long, long), true);
  });

  test('the settings row shows the real path of a waiting place; a note, the page and the words never get it', () => {
    const p = new DevicePlaces(store(), fill, LIMITS);
    const folderRefusal = p.check(folder('/srv/private/hidden'), '/v');
    const addressRefusal = p.check({ kind: 'address', url: 'https://a.test/data' }, null);
    assert.equal(waitingPlaceShown(p.offers, folderRefusal.offer.handle), '/srv/private/hidden');
    assert.equal(waitingPlaceShown(p.offers, addressRefusal.offer.handle), 'https://a.test/data');
    assert.equal(waitingPlaceShown(p.offers, '00000000'), '');
    assert.doesNotMatch(JSON.stringify([folderRefusal, p.offers.waiting()]), /srv|private|hidden/);
  });

  test('a place that holds the home folder, the vault or a drive root is refused as broad, with no offer', () => {
    const p = new DevicePlaces(store(), fill, LIMITS);
    for (const real of ['/people/me', '/people', '/v', '/', 'C:/', 'D:\\']) {
      const r = p.check(folder(real), '/other');
      assert.equal(r.ok, false, real);
      assert.equal(r.why, 'broad', real);
      assert.equal(r.offer, null, real);
      assert.ok(r.words.length > 0);
      assert.equal(p.allowTyped(real), false, `${real} cannot be typed in`);
    }
    assert.deepEqual(p.offers.waiting(), [], 'a broad place is not kept for a press');
    assert.deepEqual(p.list(), { folders: [], addresses: [] });
    assert.equal(p.check(folder('/people/me/data'), '/other').why, 'outside', 'a folder below home is not broad');
    assert.equal(p.allowTyped('/people/me/data'), true);
  });
});
