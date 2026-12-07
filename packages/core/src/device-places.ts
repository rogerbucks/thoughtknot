// The setting every host gives for allowed places (ES§77, allowed_places_setting). It is one object over the store a
// host keeps on this device. It holds the list a person allowed. It checks a place against it. It takes the Allow
// press on a refused place's handle. A host gives it only its own device store; each host's own page or command calls it.
// - What a person types is a folder as an absolute path, or an https address. Anything else is not allowed.
// - Only this object writes the list. A note, a vault or a model has no way to reach it.
import { PlaceOffers, checkPlace, readPlaces, withPlace, withoutPlace, writePlaces } from './allowed-places.ts';
import type { AllowedPlaces, PlaceLimits, PlacesStore, Place, PlaceCheck, RandomFill } from './allowed-places.ts';

/** What a person typed as a place: an https address, or an absolute folder path. Null when it is neither. */
export function placeTyped(text: string): Place | null {
  const typed = text.trim();
  if (/^https:\/\//i.test(typed)) return { kind: 'address', url: typed };
  return /^([/\\]|[A-Za-z]:[/\\])/.test(typed) ? { kind: 'folder', real: typed } : null;
}

/** The allowed places of one device, kept in the host's own store for this device. */
export class DevicePlaces {
  /** The refused places of this session, waiting for a person's press. */
  readonly offers: PlaceOffers;

  private readonly store: PlacesStore | null;
  private readonly limits: PlaceLimits;

  /**
   * `fill` is the host's crypto.getRandomValues, for the refused places' handles. `limits` are the home folder and the
   * vault as the host knows them: no folder that holds either, nor the root, can be allowed.
   */
  constructor(store: PlacesStore | null, fill: RandomFill, limits: PlaceLimits) {
    this.store = store;
    this.limits = limits;
    this.offers = new PlaceOffers(fill, limits);
  }

  /** What this device allows now. Read each time, so a change made elsewhere on this device shows at once. */
  list(): AllowedPlaces {
    return readPlaces(this.store, this.limits);
  }

  /** Whether a place may be read, for a vault at `vault` (its real path). A refusal carries its offer, never the path. */
  check(place: Place, vault: string | null): PlaceCheck {
    return checkPlace(place, vault, this.list(), this.offers);
  }

  /** Allows a place the person typed; false when it is not a folder or an https address that can be allowed. */
  allowTyped(text: string): boolean {
    const place = placeTyped(text);
    return !!place && this.add(place);
  }

  /** Allows the place under a refused place's handle, as the person pressed Allow; false when none is kept. */
  allowOffer(handle: string): boolean {
    const next = this.offers.allow(handle, this.list());
    if (!next || !this.store) return false;
    writePlaces(this.store, next);
    return true;
  }

  /** Takes a place off the list. */
  forget(place: Place): void {
    if (this.store) writePlaces(this.store, withoutPlace(this.list(), place));
  }

  private add(place: Place): boolean {
    const now = this.list();
    const next = withPlace(now, place, this.limits);
    if (next === now || !this.store) return false;
    writePlaces(this.store, next);
    return true;
  }
}
