// Which items that a folder brought in have words that the user typed and that are not saved yet (#3589). Undoing the load
// leaves those, so that the words still have a place to go.

const LOADED = /loaded-[0-9a-f]{40}/g;

/** The items that a text names. */
export const loadedIn = (text) => String(text ?? '').match(LOADED) ?? [];

/** `kept` is what waits to be saved, as `{ id, data }`. Only what it was typed on counts, not what the words link to. */
export const typedOn = (kept) => [
  ...new Set(kept.flatMap(({ id, data }) => [id, data?.id, data?.key, data?.note].flatMap(loadedIn))),
];
