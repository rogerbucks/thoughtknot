// The to-dos in the words of a note (#3452). A tick changes one letter of the text, and what that does to the check of
// the note depends on who made it: the user's leaves the check, and an assistant's is refused on a checked note.
import { readLines, seenIn } from '../web/note-screen-words-read.js';
import { sameColumn } from './checked-records.mjs';
import { toDoComments } from './core-repo-comments.mjs';
import { plansIn } from './core-repo-places.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const FIELDS = ['note', 'text', 'summary', 'body'];
const WORD_BLOCKS = new Set(['rich_text', 'text']);
const PRIVATE = /^(?:tier1_private|private|tier1)$/i;
const COULD_HOLD_ONE = /\[[ xX]\]/;

const parse = (raw) => {
  try {
    const content = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    return isPlainObject(content) ? content : {};
  } catch {
    return {};
  }
};

/** Every to-do in a text: the place of the letter that is its tick, its words, and whether it is done. */
export function toDosIn(text) {
  if (typeof text !== 'string' || !COULD_HOLD_ONE.test(text)) return [];
  const clean = text.replace(/\r\n?/g, '\n');
  return readLines(clean)
    .filter((line) => line.kind === 'task')
    .map((line) => ({
      line: line.from,
      at: line.signs.at(-1).from + 1,
      start: line.start,
      end: line.to,
      words: seenIn(clean, line).trim(),
      isDone: line.isDone,
    }));
}

const isWords = (block) => WORD_BLOCKS.has(block?.type) && typeof block.text === 'string';

/** The content with each text replaced by what `change` makes of it. */
export function withTexts(content, change) {
  const next = { ...content };
  for (const name of FIELDS) if (typeof next[name] === 'string') next[name] = change(next[name]);
  if (Array.isArray(next.blocks)) {
    next.blocks = next.blocks.map((block) => (isWords(block) ? { ...block, text: change(block.text) } : block));
  }
  return next;
}

function withoutTicks(text) {
  const clean = text.replace(/\r\n?/g, '\n');
  const letters = clean.split('');
  for (const { at } of toDosIn(clean)) letters[at] = ' ';
  return letters.join('');
}

/** Whether ticks are all that differs between two versions of what a note says. */
export function differsInTicksOnly(before, after) {
  if (![before, after].every((raw) => COULD_HOLD_ONE.test(String(raw ?? '')))) return false;
  const [a, b] = [before, after].map((raw) => JSON.stringify(withTexts(parse(raw), withoutTicks)));
  return !sameColumn('content_json', before, after) && sameColumn('content_json', a, b);
}

/** How many of the to-dos with the same words are done, and how many are there. */
function countTicks(raw) {
  const counts = new Map();
  withTexts(parse(raw), (text) => {
    for (const { words, isDone } of toDosIn(text)) {
      const { done = 0, all = 0 } = counts.get(words) ?? {};
      counts.set(words, { done: done + Number(isDone), all: all + 1 });
    }
    return text;
  });
  return counts;
}

/** An assistant can't say that something in a checked note is done, or not done, whatever else it changes with it. */
export function refuseTicks(existing, updates) {
  if (existing.trust_status !== 'official' || updates.content_json === undefined) return;
  const now = countTicks(updates.content_json);
  for (const [words, was] of countTicks(existing.content_json)) {
    const is = now.get(words);
    if (is && is.all === was.all && is.done !== was.done) {
      throw new Refusal(
        'forbidden',
        'You checked this note, so only you can tick a to-do in it. Do that in the browser app.',
      );
    }
  }
}

/** The words of a note that may be shown, by their part. A block marked private in a research note is left out. */
export function openTexts({ content_json: raw }, privacyTier) {
  const content = parse(raw);
  const blocks = Array.isArray(content.blocks) ? content.blocks : [];
  const isLocked = (block) => privacyTier !== 'tier1_private' && PRIVATE.test(String(block.privacy_tier || ''));
  const parts = blocks.flatMap((block, i) => (isWords(block) && !isLocked(block) ? [[`b${i}`, block.text]] : []));
  // An older field can hold the same words as a block, also as one with a lock, and it does not show beside blocks.
  if (blocks.some(isWords)) return parts;
  const field = FIELDS.find((name) => typeof content[name] === 'string' && content[name].trim());
  return field ? [...parts, [field, content[field]]] : parts;
}

const MOST = 500;

/**
 * Every open to-do in the notes of one vault, and every comment that is one. It is read from the notes each time, and
 * nothing is kept (#3452).
 */
export function listToDos({ db, privacyTier }) {
  const inComments = toDoComments(db);
  const rows = db.prepare(
    `SELECT id, title, kind, content_json FROM nodes WHERE deleted_at IS NULL AND lifecycle_status IS NOT 'archived'
      AND role IS NOT 'lens' AND kind NOT IN ('journal', 'comments')
      AND (instr(content_json, '[ ]') > 0 OR id IN (SELECT value FROM json_each(?)))
      ORDER BY updated_at DESC, id`,
  );
  const isLive = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const out = [];
  let count = 0;
  for (const row of rows.all(JSON.stringify([...inComments.keys()]))) {
    const plans = plansIn(db, row, privacyTier).filter(({ id }) => isLive.get(id));
    const inWords = openTexts(row, privacyTier).flatMap(([part, text]) =>
      toDosIn(text)
        .filter((one) => !one.isDone && one.words)
        .map(({ at, words, start, end }) => {
          const isPlanned = plans.some(({ place: p }) => p?.part === part && p.start < end && p.end > start);
          return { part, at, words, ...(isPlanned ? { is_planned: true } : {}) };
        }),
    );
    const open = [...inWords, ...(inComments.get(row.id) ?? [])];
    if (open.length > 0) out.push({ id: row.id, title: row.title, to_dos: open });
    count += open.length;
    if (count >= MOST) return { notes: out, is_cut: true };
  }
  return { notes: out, is_cut: false };
}
