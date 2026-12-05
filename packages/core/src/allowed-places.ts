// The places a person allows, kept on this device (ES§77, allowed_places_setting; decision D-22: a vault may ask, only
// this device says yes). A place is a folder or a web address outside the vault. The vault itself is allowed, but not
// its config folder or any hidden folder in it.
// - The list is kept by the host in a store that stays on this device: never in a note, never synced with a vault.
// - A refused place gives its reason and a handle, never its real path. The person presses Allow on the handle. The
//   host then adds the place it kept in memory, so the path is never shown, and none can be typed into a note's words.
// - Folders are compared by whole parts after Unicode normalising, so /data never allows /data-private.
// - Web addresses must be https, with no sign-in in them, and are compared by origin and by whole path parts.
// - Unsure is refused: a path with a `..` part, a relative path, the root folder and an unreadable list allow nothing.
// Pure: no Node, so each host and the MCP process share it.
import { word } from './words.ts';

/** The key every host keeps the list under, in the store that stays on its device. */
export const ALLOWED_PLACES_KEY = 'thoughtknot-allowed-places';

/** What the person allowed: real folders as absolute paths, and web addresses as https origins with an optional path. */
export interface AllowedPlaces {
  folders: string[];
  addresses: string[];
}

/** A place a note names, as the host resolved it: a folder by its real path, or a web address as it was asked for. */
export type Place = { kind: 'folder'; real: string } | { kind: 'address'; url: string };

/** Why a place is refused. */
export type PlaceWhy = 'outside' | 'hidden' | 'insecure' | 'unlisted';

/** What a refused place offers: a handle to press Allow on, and words that never name the place. */
export interface PlaceOffer {
  handle: string;
  kind: Place['kind'];
  words: string;
}

/** The answer to whether a place may be read. */
export type PlaceCheck = { ok: true } | { ok: false; why: PlaceWhy; offer: PlaceOffer };

/** The store each host keeps per device: the shape of the browser's Storage, so a window's own store fits as it is. */
export interface PlacesStore {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
}

/** Nothing allowed: what an unreadable or missing list means. */
export const NO_PLACES: AllowedPlaces = Object.freeze({
  folders: Object.freeze([]) as unknown as string[],
  addresses: Object.freeze([]) as unknown as string[],
});

/** Whether a folder's parts go below the root or a drive's root: `C:` alone, like `/`, can never be allowed. */
const belowRoot = (parts: string[] | null): parts is string[] =>
  !!parts && parts.length > (/^[A-Za-z]:$/.test(parts[0] ?? '') ? 1 : 0);

/** The parts of a folder path, normalised, or null when it is not an absolute path or holds a `.` or `..` part. */
export function partsOf(path: string): string[] | null {
  const text = path.normalize('NFC').replace(/\\/g, '/');
  if (text.startsWith('//')) return null;
  const parts = text.split('/');
  if (parts[0] !== '' && !/^[A-Za-z]:$/.test(parts[0] ?? '')) return null;
  const rest = parts.slice(1).filter((p) => p !== '');
  if (parts.slice(1).some((p) => p === '.' || p === '..')) return null;
  return parts[0] === '' ? rest : [parts[0] as string, ...rest];
}

/** Whether `real` is `folder` or inside it, by whole parts. A path that cannot be read as absolute is never inside. */
export function insideFolder(real: string, folder: string): boolean {
  const a = partsOf(real),
    b = partsOf(folder);
  if (!a || !b || !b.length) return false;
  return b.length <= a.length && b.every((p, i) => p === a[i]);
}

/** An https address as an origin and its path parts, or null: not https, a sign-in in it, or a `.` or `..` part. */
function addressParts(url: string): { origin: string; parts: string[] } | null {
  // the core has no URL class (no DOM): https, then a host with an optional port and no sign-in, then a path
  const m = /^https:\/\/([A-Za-z0-9.-]+)(:\d{1,5})?((?:\/[^?#\s]*)?)(?:[?#].*)?$/.exec(url.normalize('NFC'));
  if (!m) return null;
  const raw = (m[3] ?? '').split('/').slice(1);
  if (raw.some((p) => p === '.' || p === '..' || /%2e|%2f|%5c|\\/i.test(p))) return null;
  const port = m[2] === ':443' ? '' : (m[2] ?? '');
  return { origin: `https://${(m[1] ?? '').toLowerCase()}${port}`, parts: raw.filter(Boolean) };
}

/** Whether a web address is one the person allowed: the same origin, and a path at or under the allowed one. */
export function addressAllowed(url: string, allowed: AllowedPlaces): boolean {
  const want = addressParts(url);
  if (!want) return false;
  return allowed.addresses.some((a) => {
    const have = addressParts(a);
    return !!have && have.origin === want.origin && have.parts.every((p, i) => p === want.parts[i]);
  });
}

/** Whether a redirect from an allowed address may be followed: only to an allowed one, so one that leaves is refused. */
export const redirectAllowed = (to: string, allowed: AllowedPlaces): boolean => addressAllowed(to, allowed);

/** The saved list, read strictly: anything not a list of strings that could be allowed is dropped, and none is none. */
export function allowedFrom(saved: unknown): AllowedPlaces {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return NO_PLACES;
  const { folders, addresses } = saved as Record<string, unknown>;
  const list = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
  return {
    folders: list(folders).filter((f) => belowRoot(partsOf(f))),
    addresses: list(addresses).filter((a) => addressParts(a) !== null),
  };
}

/** The list a host kept on this device; nothing allowed when none is kept or it cannot be read. */
export function readPlaces(store: PlacesStore | null | undefined): AllowedPlaces {
  try {
    const text = store?.getItem(ALLOWED_PLACES_KEY);
    return text ? allowedFrom(JSON.parse(text) as unknown) : NO_PLACES;
  } catch {
    return NO_PLACES;
  }
}

/** Keeps the list on this device. */
export function writePlaces(store: PlacesStore, allowed: AllowedPlaces): void {
  store.setItem(ALLOWED_PLACES_KEY, JSON.stringify(allowedFrom(allowed)));
}

/** The text with its trailing slashes taken off, by a plain scan: a pattern for it is slow on a long run of slashes. */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}

/** The place as one key, the same however it was written. */
const keyOf = (place: Place): string =>
  place.kind === 'folder' ? `folder ${partsOf(place.real)?.join('/') ?? ''}` : `address ${place.url.normalize('NFC')}`;

/** The list with a place added; the list as it was when the place could not be allowed (relative, `..`, the root). */
export function withPlace(allowed: AllowedPlaces, place: Place): AllowedPlaces {
  if (place.kind === 'folder') {
    const parts = partsOf(place.real);
    if (!belowRoot(parts)) return allowed;
    const folder = `${/^[A-Za-z]:$/.test(parts[0] ?? '') ? '' : '/'}${parts.join('/')}`;
    return allowed.folders.includes(folder) ? allowed : { ...allowed, folders: [...allowed.folders, folder] };
  }
  const url = trimTrailingSlashes(place.url.normalize('NFC'));
  if (!addressParts(url)) return allowed;
  return allowed.addresses.includes(url) ? allowed : { ...allowed, addresses: [...allowed.addresses, url] };
}

/** The list with a place taken off it. */
export function withoutPlace(allowed: AllowedPlaces, place: Place): AllowedPlaces {
  const drop = (list: string[], value: string) => list.filter((x) => x !== trimTrailingSlashes(value));
  return place.kind === 'folder'
    ? { ...allowed, folders: drop(allowed.folders, place.real) }
    : { ...allowed, addresses: drop(allowed.addresses, place.url) };
}

/** The most refused places kept for an Allow press; the oldest is forgotten past it. */
const KEPT = 20;

/** Fills bytes with random values: the host's own crypto.getRandomValues, as the core reaches no global. */
export type RandomFill = (bytes: Uint8Array<ArrayBuffer>) => unknown;

/** A new handle: 16 random hex digits, so it tells nothing of the place and cannot be guessed from it. */
function freshHandle(fill: RandomFill): string {
  const bytes = new Uint8Array(8);
  fill(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The refused places of this session, each kept in memory under its handle. A handle is random, made when a place is
 * first offered. The same place keeps its handle while it waits, and no place ever takes another's. The real place never
 * leaves this object except into the allowed list.
 */
export class PlaceOffers {
  readonly #kept = new Map<string, { place: Place; key: string }>();
  readonly #handles = new Map<string, string>();
  readonly #fill: RandomFill;

  /** `fill` is the host's crypto.getRandomValues, which makes each handle. */
  constructor(fill: RandomFill) {
    this.#fill = fill;
  }

  /** Keeps a refused place and gives its offer. */
  offer(place: Place): PlaceOffer {
    const key = keyOf(place);
    let handle = this.#handles.get(key);
    while (handle === undefined || (this.#kept.has(handle) && this.#kept.get(handle)?.key !== key))
      handle = freshHandle(this.#fill);
    this.#handles.set(key, handle);
    this.#kept.delete(handle);
    this.#kept.set(handle, { place, key });
    if (this.#kept.size > KEPT) this.#forget(this.#kept.keys().next().value as string);
    return { handle, kind: place.kind, words: word(`places.refused.${place.kind}`, { handle }) };
  }

  /** The list with the place under `handle` added, as the person pressed Allow; null when no such place is kept. */
  allow(handle: string, allowed: AllowedPlaces): AllowedPlaces | null {
    const kept = this.#kept.get(handle);
    if (!kept) return null;
    const next = withPlace(allowed, kept.place);
    if (next === allowed) return null;
    this.#forget(handle);
    return next;
  }

  /** The handles waiting for a press, with the kind of each, never the place. */
  waiting(): { handle: string; kind: Place['kind'] }[] {
    return [...this.#kept].map(([handle, k]) => ({ handle, kind: k.place.kind }));
  }

  #forget(handle: string): void {
    const kept = this.#kept.get(handle);
    this.#kept.delete(handle);
    if (kept) this.#handles.delete(kept.key);
  }
}

/**
 * Whether a place may be read, for a vault whose real path is `vault`. A folder is allowed inside the vault, but not in
 * a hidden folder of it. It is allowed inside a folder the person allowed, but not in a hidden folder of that either. An address must be https and an allowed one. A place
 * refused is kept in `offers`, and its answer gives its reason and a handle: never its path.
 */
export function checkPlace(
  place: Place,
  vault: string | null,
  allowed: AllowedPlaces,
  offers: PlaceOffers,
): PlaceCheck {
  const refuse = (why: PlaceWhy): PlaceCheck => ({ ok: false, why, offer: offers.offer(place) });
  if (place.kind === 'address') {
    if (!addressParts(place.url)) return refuse('insecure');
    return addressAllowed(place.url, allowed) ? { ok: true } : refuse('unlisted');
  }
  const parts = partsOf(place.real);
  if (!parts) return refuse('outside');
  // a hidden part under the vault or under an allowed folder is refused, however the folder above it is spelt
  const hiddenUnder = (top: string) => parts.slice(partsOf(top)?.length ?? 0).some((p) => p.startsWith('.'));
  const under = [...(vault ? [vault] : []), ...allowed.folders].filter((f) => insideFolder(place.real, f));
  if (!under.length) return refuse('outside');
  return under.some(hiddenUnder) ? refuse('hidden') : { ok: true };
}
