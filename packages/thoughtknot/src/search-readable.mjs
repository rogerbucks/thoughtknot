// A search looks through everything a note holds, also a reason that names something which the assistant who asks can't read
// (#3457). Finding the note for a word of such a reason would tell what it says, so those matches are looked at again.
import Database from 'better-sqlite3-multiple-ciphers';
import { readEscapes } from './search-lines.mjs';
import { whoWrites } from './who-writes.mjs';

const COLUMNS = ['title', 'content_json', 'properties_json', 'topic'];

/** The matches that are still one without what this assistant can't read. For the user that is all of them. */
export function onlyReadable(rows, words) {
  const { leaveOut } = whoWrites();
  if (!leaveOut) return rows;
  const again = rows.flatMap((row, i) => {
    const whole = Object.fromEntries(COLUMNS.map((key) => [key, row[key]]));
    const read = leaveOut(whole);
    return read === whole ? [] : [{ i, read }];
  });
  if (again.length === 0) return rows;
  const db = new Database(':memory:');
  try {
    // The same way to cut a text into words as the search of the vault has.
    db.exec(`CREATE VIRTUAL TABLE again USING fts5(${COLUMNS.join(', ')})`);
    const add = db.prepare(`INSERT INTO again(rowid, ${COLUMNS.join(', ')}) VALUES (?, ?, ?, ?, ?)`);
    for (const { i, read } of again) add.run(i + 1, ...COLUMNS.map((key) => readEscapes(read[key])));
    const found = new Set(db.prepare('SELECT rowid FROM again WHERE again MATCH ?').pluck().all(words));
    const lost = new Set(again.filter(({ i }) => !found.has(i + 1)).map(({ i }) => i));
    return rows.filter((_, i) => !lost.has(i));
  } finally {
    db.close();
  }
}
