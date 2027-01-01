// A note opens in the note screen, front and centre, and never in a panel at the side (#3675). A record that is no note,
// and every field of a note, open as a page over the screen they came from. This is what both apps share.
import { recordAt } from './other-records.js';
import { wordsFor } from './words.js';

const say = wordsFor('recordPage', {
  back: 'Back',
  backTo: 'Back to {title}',
  allFields: 'All fields of this note',
  lastScreen: 'the last screen',
});

export { say as recordWords, recordAt };

/** Whether this record can be opened in the note screen. `read` asks for it there, and fails when it has no such note. */
export async function isNote(collection, rec, read) {
  if (collection !== 'items' || !rec?.id) return false;
  try {
    const got = await read(`/nodes/${encodeURIComponent(rec.id)}`);
    const node = got?.node ?? got;
    return Boolean(node?.id) && !node.deleted_at;
  } catch {
    return false;
  }
}

/** Keeps the keyboard and a screen reader on the page that is open. What lies under it stays as it was left. */
export function showAsPage(doc, under, isOpen) {
  doc.body?.classList?.toggle('is-record-page', isOpen);
  for (const one of under) if (one) one.inert = isOpen;
}
