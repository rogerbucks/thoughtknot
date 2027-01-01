// When an assistant deletes a note, what is in it moves up or loses its link, as it does for the user (#3542). Some of that
// no assistant is told of, such as a data table, so then it is neither refused nor told. Nothing else can touch those rows.
import { goingWithNote } from './research-guard.mjs';

const guarded = new WeakMap();

/** For the connection of an assistant's change. `isUntold` says whether an id is of something it isn't told of. */
export function guardUntold(db, isUntold) {
  const state = { isOn: false, isUntold };
  guarded.set(db, state);
  db.function('is_letting_go', { deterministic: false }, () => Number(state.isOn));
}

/** `fn` deletes the note `id`. That one can't be something that the assistant isn't told of. */
export function letGo(db, id, fn) {
  const state = guarded.get(db);
  if (!state || state.isUntold(id)) return goingWithNote(fn);
  state.isOn = true;
  try {
    return goingWithNote(fn);
  } finally {
    state.isOn = false;
  }
}

/** The rows that this connection may be told of. `ends` are the columns with the ids of notes. */
export function toldOf(db, rows, ends) {
  const state = guarded.get(db);
  if (!state) return rows;
  return rows.filter((row) => !['id', ...ends].some((key) => row[key] && state.isUntold(row[key])));
}
