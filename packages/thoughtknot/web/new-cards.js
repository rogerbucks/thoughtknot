// New notes on the whiteboard, from the press on + Note until they are stored with their name. The page is the only place
// that has them, so each one stays on the whiteboard, the sign says that it is not saved, and closing the page asks first.

import { createCardName } from './card-name.js';
import { isOffline } from './save-state.js';

const keyOf = ({ rec }) => `new-card/${rec.id}`;

/**
 * `store` puts a new note among the others, `rename` gives a stored one its name, and `find` gives the stored one.
 * `saving` gives what the sign shows, `tell(what, words)` says something to the user, and `draw` draws the whiteboard.
 */
export function createNewCards({ doc, view = null, zoneOf, find, store, rename, saving = () => null, tell, draw }) {
  /** Those that are not stored with their name yet, by id. */
  const waiting = new Map();
  const names = createCardName({ doc, save: (rec, name) => void nameIt(waiting.get(rec.id), name) });
  const isHere = (one) => one.zone === zoneOf();
  const isInBox = (one) => names.of()?.id === one.rec.id;

  const ask = (ev) => ev.preventDefault();
  let isAsking = false;
  /** Only what would be lost counts. A box with nothing in it, for a note that is stored, is not. */
  const isBusy = () => [...waiting.values()].some((one) => !one.isStored || one.words !== null || names.words());
  function watch() {
    if (isBusy() === isAsking) return;
    isAsking = !isAsking;
    view?.[isAsking ? 'addEventListener' : 'removeEventListener']?.('beforeunload', ask);
  }

  function letGo(one) {
    waiting.delete(one.rec.id);
    saving()?.saved(keyOf(one));
    openNext();
  }

  /** The first one that could not be saved gets its box, as soon as the user types in no other one. */
  function openNext() {
    const { id } = names.of() ?? {};
    // One of the other vault, or of a note that is stored by now.
    if (id && (!waiting.has(id) || !isHere(waiting.get(id)))) names.takeBack();
    if (names.of()) return;
    const next = [...waiting.values()].find((one) => one.why && isHere(one));
    if (next) names.start(next.rec, next.words ?? next.rec.name);
  }

  async function attempt(one) {
    // The other vault is open. It goes on when this one is opened again.
    if (!waiting.has(one.rec.id) || !isHere(one)) return;
    const { words } = one;
    saving()?.typed(keyOf(one));
    try {
      if (!one.isStored) {
        if (words) one.rec.name = words;
        // It can have arrived the last time, and only the answer got lost.
        if (!find(one.rec.id)) await store(one.rec);
        one.isStored = true;
      }
      const now = isHere(one) ? find(one.rec.id) : null;
      if (words && now && now.name !== words) await rename(now, words);
      one.why = null;
      // The user can have typed another one meanwhile, and that one is next.
      if (one.words === words) one.words = null;
      if (isInBox(one) && one.words === null) names.takeBack();
      if (words) tell('named', { name: words });
      if (!isInBox(one) && one.words === null) letGo(one);
      else saving()?.saved(keyOf(one));
    } catch (err) {
      one.why = err.message;
      if (isOffline(err)) saving()?.unsaved(keyOf(one));
      else saving()?.refused(keyOf(one), err.message);
      if (words) tell('notNamed', { name: words, why: err.message });
      else tell('failed', { why: err.message });
      openNext();
    }
    if (isHere(one)) draw();
    watch();
  }

  /** One try after the other, so that a name never overtakes its note. */
  const send = (one) => (one.going = one.going.then(() => attempt(one)));

  function nameIt(one, name) {
    if (!one) return;
    // An empty box for one that was not stored: the user doesn't want it.
    if (!name && one.why && !one.isStored) {
      letGo(one);
      draw();
      return watch();
    }
    if (name) one.words = name;
    else if (one.why) one.words = null;
    return send(one);
  }

  return {
    names,
    /** Shows a new note with the cursor in it. Nothing that is typed gets lost, because it is stored after that. */
    begin(rec) {
      const one = { rec, zone: zoneOf(), words: null, why: null, isStored: false, going: Promise.resolve() };
      // First, because the box of another note can end by it.
      waiting.set(rec.id, one);
      names.start(rec);
      tell('added');
      watch();
      return send(one);
    },
    /** Adds those that are not among the stored notes yet. */
    addTo(items) {
      const has = new Set(items.map(({ id }) => id));
      const more = [...waiting.values()].filter((one) => isHere(one) && !has.has(one.rec.id));
      return [...items, ...more.map((one) => ({ ...one.rec, name: one.words ?? one.rec.name, isWaiting: true }))];
    },
    /** For when the server answers again, the user has signed in again, or this vault is opened again. */
    async sendAgain() {
      for (const one of [...waiting.values()])
        // A name can also have waited for its note when the other vault was chosen.
        if ((one.why || one.words !== null) && isHere(one) && !names.isUsed(one.rec.id)) await send(one);
    },
    isBusy,
    /** The names in this vault that are typed and not stored, for the user to copy. */
    wordsIn(zone) {
      const all = [...waiting.values()].filter((one) => one.zone === zone);
      return all.map((one) => one.words ?? (isInBox(one) ? names.words() : '')).filter(Boolean);
    },
    /** For a vault that is locked, or without one for both. What is private does not stay in the page. */
    forget(zone = null) {
      const gone = [...waiting.values()].filter((one) => zone === null || one.zone === zone);
      if (gone.length === 0) return;
      for (const one of gone) {
        if (isInBox(one)) names.takeBack({ isUsed: true });
        waiting.delete(one.rec.id);
        saving()?.saved(keyOf(one));
      }
      openNext();
      watch();
    },
  };
}
