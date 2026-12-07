// What the core gives out for graphs from outside the vault (ES§77). It also gives out the places a person allows.
// They are kept apart so index.ts stays short.
export { limitOutside, looksLikePlace, readOutside } from './outside-graph.ts';
export type { OutsideLeft, OutsideOrigin, OutsideRead } from './outside-graph.ts';
export {
  ALLOWED_PLACES_KEY,
  NO_PLACES,
  PlaceOffers,
  addressAllowed,
  allowedFrom,
  checkPlace,
  SHOWN_MOST,
  insideFolder,
  placeShown,
  readPlaces,
  redirectAllowed,
  tooBroad,
  trimTrailingSlashes,
  waitingPlaceShown,
  withPlace,
  withoutPlace,
  writePlaces,
} from './allowed-places.ts';
export { DevicePlaces, placeTyped } from './device-places.ts';
export type {
  AllowedPlaces,
  PlacesStore,
  Place as AllowedPlace,
  PlaceCheck,
  PlaceLimits,
  PlaceOffer,
  PlaceWhy,
} from './allowed-places.ts';
