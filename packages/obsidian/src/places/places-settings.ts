// The allowed places on the settings page (ES§77, allowed_places_setting). A person allows a folder or a web address
// here. It is kept in Obsidian's local storage, which stays on this device and is never synced with a vault.
// A place a graph asked for and was refused waits here by its handle, and is allowed by a press, never shown as a path.
import { word } from '@thoughtknot/core';
import type { DevicePlaces, PlacesStore } from '@thoughtknot/core';
import type { SettingDefinitionItem } from 'obsidian';

/** The control key of the place typed in. */
export const PLACE_KEY = 'places-typed';

/** The store over Obsidian's per-device local storage. */
export function placesStoreOf(app: {
  loadLocalStorage(key: string): unknown;
  saveLocalStorage(key: string, data: unknown): void;
}): PlacesStore {
  return {
    getItem: (key) => {
      const kept = app.loadLocalStorage(key);
      return typeof kept === 'string' ? kept : null;
    },
    setItem: (key, value) => app.saveLocalStorage(key, value),
  };
}

/** The section: what it is, the place typed and its Allow, each refused place waiting, and each allowed place. */
export function placesGroup(places: DevicePlaces, allow: () => void, again: () => void): SettingDefinitionItem {
  const now = places.list();
  const held = [
    ...now.folders.map((real) => ({ kind: 'folder' as const, real })),
    ...now.addresses.map((url) => ({ kind: 'address' as const, url })),
  ];
  return {
    type: 'group',
    heading: word('places.setting.heading'),
    items: [
      { name: word('places.setting.heading'), desc: word('places.setting.sentence') },
      {
        name: word('places.setting.typed'),
        desc: word('places.setting.typed.sentence'),
        control: { type: 'text', key: PLACE_KEY },
      },
      { name: word('places.setting.allow'), action: allow },
      ...places.offers.waiting().map((w) => ({
        name: word('places.setting.waiting', { handle: w.handle }),
        desc: word(`places.setting.waiting.${w.kind}`),
        action: () => (places.allowOffer(w.handle), again()),
      })),
      ...(held.length ? [] : [{ name: word('places.setting.none') }]),
      ...held.map((p) => ({
        name: p.kind === 'folder' ? p.real : p.url,
        desc: word('places.setting.remove'),
        action: () => (places.forget(p), again()),
      })),
    ],
  };
}
