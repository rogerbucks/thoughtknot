// Before private notes open in another workspace, the ones here close (#3553). The server asks this window to save first.

const WAIT_MS = 2500;
const LOOK_MS = 50;
/** A form with a Save button keeps its words in the browser, locked, a quarter of a second after the last key. */
const KEPT_AFTER_MS = 400;

const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `saving` says whether all that was typed is saved. `finish` stores a recording and waits for changes on their way.
 * `tell` lets the server know. Nothing is said when something is not saved, and not kept in this browser either.
 */
export function createSaveNow({ doc, saving, finish, tell, by = globalThis.crypto.randomUUID(), waitMs = WAIT_MS }) {
  const isSafe = () => saving.state() === 'saved' || (saving.state() === 'waiting' && saving.isKept());
  return async function saveNow({ id }) {
    const until = Date.now() + waitMs;
    const isLate = () => Date.now() >= until;
    // Leaving a field is what saves it, or keeps it, a moment later.
    doc.activeElement?.blur?.();
    await rest(KEPT_AFTER_MS);
    const isDone = await Promise.race([finish().then(() => true), rest(until - Date.now()).then(() => false)]);
    while (isDone && !isSafe() && !isLate()) await rest(LOOK_MS);
    if (!isDone || !isSafe()) return false;
    await tell({ id, by });
    return true;
  };
}
