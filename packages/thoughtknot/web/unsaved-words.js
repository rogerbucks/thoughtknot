// The words that the user typed in the notes of one vault and that are not saved (#3503). Every kind starts its keys with
// the address of the vault, so words from one are never shown as the other's.

import { readCell } from './data-table-save.js';

function cellsOf({ drafts, pending, lost }, seen) {
  // The table and its boards and charts have one list of what waits.
  const typed = new Map([...pending, ...(seen.has(drafts) ? [] : drafts)]);
  seen.add(drafts);
  return [...typed.values(), ...lost].map(({ field, value }) => readCell(field, value).text);
}

/** `base` is where that vault is, such as /api/core/research/. `part` asks for one kind only, such as 'toDoDrafts'. */
export function unsavedIn(everything, base, part = null) {
  const local = part ? { unsaved: new Map(), [part]: everything[part] } : everything;
  const { unsaved, drafts = [], reasonDrafts = [], fieldDrafts = [], formulaDrafts = [], timelineTyping = [] } = local;
  const { toDoDrafts = [], dataTables = [], researchDrafts = [] } = local;
  const seen = new Set();
  const all = [
    // Titles and text, and a line that was drawn, which has a name instead of words.
    ...[...unsaved].map(([key, it]) => [key, it.what ?? it.title]),
    ...[...fieldDrafts].map(([key, it]) => [key, it.text]),
    ...[...formulaDrafts].filter(([, words]) => words.trim() !== '='),
    // The name of a moment or the words of a sound, while they are typed.
    ...[...timelineTyping].flatMap(([key, it]) => (unsaved.has(key) ? [] : [[key, it.words]])),
    // Comments, and what was typed for a new to-do.
    ...drafts,
    ...toDoDrafts,
    // The forms of the research steps.
    ...[...researchDrafts].map(([key, it]) => [key, typeof it === 'string' ? it : it.text || it.why]),
    // Cells of data tables: refused, in a row that is gone, or still on their way.
    ...[...dataTables].flatMap(([key, model]) => cellsOf(model, seen).map((words) => [key, words])),
    // Reasons.
    ...[...reasonDrafts].flatMap(([key, it]) => (unsaved.has(key) ? [] : [[key, Object.values(it.boxes).join(' / ')]])),
  ];
  return all.flatMap(([key, words]) => (key.startsWith(base) && String(words ?? '').trim() ? [String(words)] : []));
}
