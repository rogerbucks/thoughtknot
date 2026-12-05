// Each host gives a setting, kept on this device, where a person allows a folder or a web address. A refused place
// offers to be allowed without showing its real path (editor spec §77, allowed_places_setting; decision D-22).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getRandomValues } from 'node:crypto';
import { DevicePlaces, placeTyped } from '../packages/core/src/device-places.ts';
import { ALLOWED_PLACES_KEY, insideFolder, redirectAllowed, readPlaces } from '../packages/core/src/allowed-places.ts';
import { placesStoreOf, placesGroup } from '../packages/obsidian/src/places/places-settings.ts';
import { placesOnHere, settingsWithPlace } from '../packages/claude-code/src/device-settings.ts';
import { settingsEnvironment } from '../packages/claude-code/src/editor-settings-env.ts';

/** The random source a host passes in, here Node's own. */
const fill = (bytes) => getRandomValues(bytes);

const store = () => {
  const kept = new Map();
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
};
const folder = (real) => ({ kind: 'folder', real });

describe('the setting is kept on this device and says yes only to what a person allowed', () => {
  test('nothing is allowed until a person allows it; the vault is, but not its hidden folders', () => {
    const p = new DevicePlaces(store(), fill);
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
    const p = new DevicePlaces(store(), fill);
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
    new DevicePlaces(s, fill).allowTyped('/data');
    assert.ok(s.kept.has(ALLOWED_PLACES_KEY));
    assert.deepEqual(readPlaces(s).folders, ['/data']);
    s.kept.set(ALLOWED_PLACES_KEY, '{nonsense');
    assert.deepEqual(readPlaces(s), { folders: [], addresses: [] });
    assert.equal(placeTyped('relative/path'), null);
  });
});

describe('a refused place offers to be allowed without showing its real path', () => {
  test('the refusal holds a handle and words, never the path, and pressing Allow on the handle allows it', () => {
    const p = new DevicePlaces(store(), fill);
    const r = p.check(folder('/srv/private/hidden'), '/v');
    assert.equal(r.ok, false);
    assert.doesNotMatch(JSON.stringify(r), /srv|private|hidden/);
    assert.match(r.offer.words, new RegExp(r.offer.handle));
    assert.doesNotMatch(JSON.stringify(p.offers.waiting()), /secret/);
    assert.equal(p.allowOffer('00000000'), false, 'a handle nobody was refused under allows nothing');
    assert.equal(p.allowOffer(r.offer.handle), true);
    assert.equal(p.check(folder('/srv/private/hidden/x'), '/v').ok, true);
  });
});

describe('each host keeps the setting on its own device', () => {
  test('Obsidian: local storage, shown as a group with the waiting refusal by handle only', () => {
    const saved = new Map();
    const app = { loadLocalStorage: (k) => saved.get(k), saveLocalStorage: (k, v) => void saved.set(k, v) };
    const p = new DevicePlaces(placesStoreOf(app), fill);
    const r = p.check(folder('/srv/private'), '/v');
    const group = placesGroup(
      p,
      () => {},
      () => {},
    );
    const text = JSON.stringify(group.items.map((i) => [i.name, i.desc]));
    assert.match(text, new RegExp(r.offer.handle));
    assert.doesNotMatch(text, /secret/);
    p.allowOffer(r.offer.handle);
    assert.ok(saved.has(ALLOWED_PLACES_KEY));
  });

  test('Claude Code: settings.json in the data folder, handed to the server, never a vault file', () => {
    const saved = settingsWithPlace({ aiUnlabelled: 'Restricted' }, folder('/data'));
    assert.equal(saved.aiUnlabelled, 'Restricted');
    assert.deepEqual(placesOnHere(saved).folders, ['/data']);
    assert.deepEqual(placesOnHere(null), { folders: [], addresses: [] });
    assert.deepEqual(placesOnHere({ places: 'all' }), { folders: [], addresses: [] });
    const env = JSON.parse(settingsEnvironment({ places: saved.places }, '{}'));
    assert.deepEqual(placesOnHere(env).folders, ['/data']);
  });
});
