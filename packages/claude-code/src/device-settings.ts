// The settings that gate an outside host are kept on this device (ES§77, gate_settings_per_device; decision D-22:
// "a vault may ask; only this device says yes"). A vault is shared, synced and cloned, so nothing in it may set the gate:
// - the classifications and the ceilings, which notes Claude may read;
// - the plug-ins from outside that the browser page runs, each with the SHA-256 it was turned on with.
// They live in settings.json in the mod's data folder. That folder is the user's alone: the data guard refuses Claude's
// writes to it (data-guard.ts). The MCP server reads the same file, never one inside the folder it serves.
// The places the person allows are kept there too, under `places` (ES§77, allowed_places_setting).
// Pure: no Node, so the mod, the editor server and the MCP process share it.
import { allowedFrom, trimTrailingSlashes, withPlace } from '@thoughtknot/core';
import type { AllowedPlaces, AllowedPlace as Place, PlaceLimits, PlaceOffers } from '@thoughtknot/core';

/** The key in settings.json that lists the plug-ins turned on on this device: `{ "<file>.js": { "sha": "<hex>" } }`. */
export const OUTSIDE_KEY = 'outside';

/** The mod's data folder: the plugin data folder Claude Code names, else the plugins data folder under the home folder. */
export function dataFolderFrom(pluginData: string | undefined, home: string | undefined): string | null {
  // an empty variable is unset, as the mod reads it
  if (pluginData) return pluginData;
  return home ? `${trimTrailingSlashes(home)}/.claude/plugins/data/thoughtknot` : null;
}

/** Where the device's settings file is, from the data folder; null when there is no data folder. */
export const deviceSettingsFile = (data: string | null): string | null =>
  data ? `${trimTrailingSlashes(data)}/settings.json` : null;

/** Whether `path` is `folder` or inside it, both as real paths with `/` between their parts. */
export function within(path: string, folder: string): boolean {
  const top = trimTrailingSlashes(folder);
  return path === top || path.startsWith(`${top}/`);
}

/**
 * The device's saved settings, for a host that serves `folder` (its real path): the JSON in `file`, or null for the
 * strictest defaults. Null too when the file cannot be read. Null when its real path is inside the folder served:
 * a file there is the vault's, not the device's.
 */
export async function readDeviceSettings(
  file: string | null,
  folder: string,
  ports: { realPath: (path: string) => Promise<string>; read: (path: string) => Promise<string> },
): Promise<unknown> {
  if (!file) return null;
  try {
    const real = await ports.realPath(file);
    if (within(real, folder)) return null;
    return JSON.parse(await ports.read(real)) as unknown;
  } catch {
    return null;
  }
}

/**
 * The plug-ins turned on on this device, from the saved settings: each file's name and the SHA-256 it was turned on
 * with. Anything else in the list, or no list, is none.
 */
export function pluginsOnHere(saved: unknown): [string, string][] {
  const outside = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[OUTSIDE_KEY] : undefined;
  if (!outside || typeof outside !== 'object' || Array.isArray(outside)) return [];
  return Object.entries(outside as Record<string, unknown>).flatMap(([name, on]) => {
    const sha = (on as { sha?: unknown } | null)?.sha;
    return typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha) ? [[name, sha] as [string, string]] : [];
  });
}

/** The key in settings.json that lists the places this device allows: `{ "folders": [...], "addresses": [...] }`. */
export const PLACES_KEY = 'places';

/**
 * The places this device allows, from the saved settings (allowed_places_setting). Anything else in the key, or no key,
 * allows none. A vault never sets it: the file is the device's, and Claude may not write it (data-guard.ts).
 */
export function placesOnHere(saved: unknown): AllowedPlaces {
  const kept = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[PLACES_KEY] : undefined;
  return allowedFrom(kept);
}

/**
 * The saved settings with `place` allowed, for the mod to write back on the person's own Allow press. A folder that is
 * the root, or holds the home folder or the vault (`limits`), is never added.
 */
export function settingsWithPlace(saved: unknown, place: Place, limits: PlaceLimits): Record<string, unknown> {
  const own = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  return { ...own, [PLACES_KEY]: withPlace(placesOnHere(own), place, limits) };
}

/**
 * The text this device's own settings row shows for a waiting place, before the person presses Allow: the real folder or
 * address. Only that row calls it; the refusal's words, a note and a model hold the handle alone. Empty when none waits.
 */
export function waitingPlaceShown(offers: PlaceOffers, handle: string): string {
  const place = offers.placeForSettingsRow(handle);
  return place ? (place.kind === 'folder' ? place.real : place.url) : '';
}
