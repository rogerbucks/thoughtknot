// The one line in a note's text that stands for something shown there (#3459): a note, or a table, board or chart of what
// is in it. It names the original by its id and says how to show it. A place that is frozen names its dated copy too, and the second
// place of the same note has a number, `n`. It
// never holds a title or a value.

import { wordsFor } from './words.js';

export const EMBED_VIEWS = ['card', 'table', 'board', 'calendar', 'schedule', 'hierarchy', 'pivot', 'chart', 'map'];
const WHOLE =
  /^\[[^[\]\n]*\]\(tk:note\/([A-Za-z0-9_.:-]+)\?as=([a-z]+)(?:&n=([1-9]\d{0,2}))?(?:&kept=([A-Za-z0-9_.:-]+))?\)$/;

const say = wordsFor('embedLine', {
  cardHere: 'A note is shown here.',
  tableHere: 'A table is shown here.',
  boardHere: 'A board is shown here.',
  calendarHere: 'A calendar is shown here.',
  scheduleHere: 'A schedule is shown here.',
  hierarchyHere: 'A hierarchy is shown here.',
  pivotHere: 'A pivot is shown here.',
  chartHere: 'A chart is shown here.',
  mapHere: 'A canvas is shown here.',
});

/** What a line stands for, or null when it is ordinary text. An id or a view that is not known leaves it as text. */
export function readEmbed(line) {
  const [, id, as, n, kept] = WHOLE.exec(String(line ?? '').trim()) ?? [];
  return id && EMBED_VIEWS.includes(as) ? { id, as, ...(n && { n: Number(n) }), ...(kept && { kept }) } : null;
}

/** The ids of all that is shown in the words of a note, from its content as it is stored. */
export function embedIdsIn(content) {
  const text = typeof content === 'string' ? content : content ? JSON.stringify(content) : '';
  if (!text.includes('(tk:note/')) return [];
  return [
    ...new Set(
      [...text.matchAll(/\(tk:note\/([A-Za-z0-9_.:-]+)\?as=[a-z]+(?:&n=\d+)?(?:&kept=[A-Za-z0-9_.:-]+)?\)/g)].map(
        ([, id]) => id,
      ),
    ),
  ];
}

/** The line for a place. An older version of the app, or another program, shows it as it is. */
export function writeEmbed({ id, as, n = null, kept = null }) {
  const line = `[Shown here: ${as}](tk:note/${id}?as=${as}${n ? `&n=${n}` : ''}${kept ? `&kept=${kept}` : ''})`;
  if (!readEmbed(line)) throw new Error("This can't be shown inside a note.");
  return line;
}

/**
 * Where a line is drawn, until the note screen fills it. Anywhere else these words are all there is to see. `at` is where
 * the line begins in the words as they are stored.
 */
export function embedPlace(doc, line, at = null) {
  const found = readEmbed(line);
  if (!found) return null;
  const el = doc.createElement('div');
  el.className = 'tk-embed';
  Object.assign(el.dataset, { embedId: found.id, embedAs: found.as });
  if (found.n) el.dataset.embedN = String(found.n);
  if (found.kept) el.dataset.embedKept = found.kept;
  if (at !== null) el.dataset.embedAt = String(at);
  el.textContent = say(`${found.as}Here`);
  return el;
}

/** Shown by a line in the words of a note, and not one of its items: it has no place, order or size among those. */
export const isShownInWords = (el) => Boolean(el?.parentElement?.classList?.contains('tk-embed'));

const boards = new WeakMap();
/** Keeps the lanes of a board in the words with its box. The same note can be drawn elsewhere on the screen without them. */
export const keepLanesOf = (box, items) => void boards.set(box, items);
/** The place in the words where this note shows the item, or null where the note itself does. */
export function placeAround(el, noteId) {
  const box = el?.closest?.('.tk-embed-box');
  return box?.dataset.nodeId === noteId ? box : null;
}
export const lanesIn = (box) => boards.get(box) ?? null;

/** Inside a place that shows another version than the note has now. A change there would land on words that aren't shown. */
export const isFixed = (el) => Boolean(el?.closest?.('.tk-embed-box.is-fixed'));

/** Which line of the words shows it. The same note can be shown by two lines, and be an item as well. */
export const lineAt = (el) => (isShownInWords(el) ? el.parentElement.dataset.embedAt : undefined);
