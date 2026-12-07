// The allowed places on the settings page (ES§77, allowed_places_setting). A person allows a folder or a web address
// here. It is kept in Obsidian's local storage, which stays on this device and is never synced with a vault.
// A place a graph asked for and was refused waits here by its handle, and is allowed by a press, never shown as a path.
import { DevicePlaces, word } from '@thoughtknot/core';
import type { PlaceLimits, PlacesStore } from '@thoughtknot/core';
import type { SettingDefinitionItem } from 'obsidian';

/** The control key of the place typed in. */
export const PLACE_KEY = 'places-typed';

/** The store over Obsidian's per-device local storage. */
export function placesStoreOf(host: {
  loadLocalStorage(key: string): unknown;
  saveLocalStorage(key: string, data: unknown): void;
}): PlacesStore {
  return {
    getItem: (key) => {
      const kept = host.loadLocalStorage(key);
      return typeof kept === 'string' ? kept : null;
    },
    setItem: (key, value) => host.saveLocalStorage(key, value),
  };
}

const kept = new WeakMap<object, DevicePlaces>();

/** The host a window gives: its local storage, and the vault's adapter when it is a folder on this device. */
type PlacesHost = Parameters<typeof placesStoreOf>[0] & { vault?: { adapter?: unknown } };

/**
 * The home folder and the vault folder of this device, which no allowed place may hold (allowed_places_setting). The core
 * reaches no global, so the host reads them: the vault from its adapter, the home from the environment of this window.
 */
export function limitsOf(app: PlacesHost): PlaceLimits {
  const base = (app.vault?.adapter as { basePath?: unknown } | undefined)?.basePath;
  const env = (window as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  return { home: env.HOME || env.USERPROFILE || null, vault: typeof base === 'string' ? base : null };
}

/** The places this device allows, one object for the session of this Obsidian window. */
export function placesOf(app: PlacesHost): DevicePlaces {
  let places = kept.get(app);
  if (!places) {
    places = new DevicePlaces(placesStoreOf(app), (bytes) => crypto.getRandomValues(bytes), limitsOf(app));
    kept.set(app, places);
  }
  return places;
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
      // this row is the one place the real path is shown, before Allow: to the person, on their own device
      ...places.offers.waiting().map((w) => {
        const place = places.offers.placeForSettingsRow(w.handle);
        const shown = place?.kind === 'folder' ? place.real : (place?.url ?? '');
        return { handle: w.handle, kind: w.kind, shown };
      }).map((w) => ({
        name: word('places.setting.waiting', { handle: w.handle }),
        desc: word(`places.setting.waiting.${w.kind}`, { place: w.shown }),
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
