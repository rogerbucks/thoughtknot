// When an assistant deletes a note, a data table in it moves up or loses its link, as it does for the user (#3542). The
// assistant may not know that there are tables, so it is neither refused nor told. Nothing else can touch those rows.
const guarded = new WeakMap();

/** For the connection of an assistant's change. `isTable` says whether an id is of a data table. */
export function guardTables(db, isTable) {
  const state = { isOn: false, isTable };
  guarded.set(db, state);
  db.function('is_letting_go', { deterministic: false }, () => Number(state.isOn));
}

export function letGo(db, fn) {
  const state = guarded.get(db);
  if (!state) return fn();
  state.isOn = true;
  try {
    return fn();
  } finally {
    state.isOn = false;
  }
}

/** The rows that this connection may be told of. `ends` are the columns with the ids of notes. */
export function toldOf(db, rows, ends) {
  const state = guarded.get(db);
  return state ? rows.filter((row) => !ends.some((end) => state.isTable(row[end]))) : rows;
}
