// The mark a line keeps once an AI made it (editor spec ES§77, ai_mark_kept). A line a person accepted from an AI
// carries one reserved comment in one exact form: `// by AI: <model>, <d Mon yyyy>`. When a person then edits the line it
// changes to `// edited, from AI: <model>, <date>`. The send log is the record; the mark is a courtesy for readers.
// - It is a comment, so it is never graph data.
// - A many-line answer carries it on its first line, and it covers the group: the run of lines under it.
// - It goes at the end of the line when the library still reads the block with it there.
//   Otherwise it goes on a line of its own above. The library reads a comment after a space (comment_after_space).
// Host-free and pure: it works on the note's text.
import gs from '@thoughtknot/graph-spec';
import { gqlSpans } from './blocks.ts';
import { word } from './words.ts';

/** The months a mark's date is written in, as `29 Nov 2026`. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const BY = '// by AI: ';
const EDITED = '// edited, from AI: ';
/** A mark's tail: the model, a comma and a date. The model may hold anything but a comma followed by a space. */
const TAIL = /^(.+), (\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4})$/;

/** A mark as read from a line. */
export interface AiMark {
  /** `ai` is the first form, `edited` is the form after a person changed the line. */
  kind: 'ai' | 'edited';
  model: string;
  date: string;
  /** The mark as written, exactly. */
  text: string;
  /** True when the mark has a line to itself: it covers the line under it. */
  own: boolean;
  /** Where the mark starts on the line, in characters. */
  at: number;
}

/** A date as a mark writes it: `29 Nov 2026`, in UTC. An ISO date or a Date is taken; nothing else is. */
export function markDate(when: string | Date): string {
  const d = typeof when === 'string' ? new Date(when) : when;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * The mark for a line an AI made: the model's id and the day of the send, taken from the send log. A model the host
 * does not know is written `unknown model`, never left out. A comma in a model's id is a space, so the form reads back.
 */
export function aiMarkText(model: string, when: string | Date): string {
  const name = model.replace(/,\s*/g, ' ').trim() || 'unknown model';
  return `${BY}${name}, ${markDate(when)}`;
}

/** The mark on `line` of text, with where it starts, or null. It is at the end of the line, or is all of it. */
export function readAiMark(line: string): AiMark | null {
  const own = line.trim();
  for (const [prefix, kind] of [
    [BY, 'ai'],
    [EDITED, 'edited'],
  ] as const) {
    const starts = own.startsWith(prefix) ? 0 : own.lastIndexOf(` ${prefix}`) + 1;
    if (own.startsWith(prefix) || starts > 0) {
      const text = own.slice(starts);
      const m = TAIL.exec(text.slice(prefix.length));
      if (m) {
        const at = line.indexOf(text);
        return { kind, model: m[1] ?? '', date: m[2] ?? '', text, own: starts === 0, at };
      }
    }
  }
  return null;
}

/** The line without its mark: the code, as the readers take it. */
export const withoutMark = (line: string): string => {
  const m = readAiMark(line);
  return m && !m.own ? line.slice(0, m.at).trimEnd() : m ? '' : line;
};

/** Whether the library reads the block `line` is in, which says whether a mark may sit at the end of a line. */
const reads = (note: string, line: number): boolean => {
  const span = gqlSpans(note).find((s) => s.open < line && line < s.close);
  return !span || !gs.checkSyntax(span.text);
};

/**
 * The note with the mark `text` on 0-based `line`, the first line of what an AI made. It goes at the end of the line
 * if the library still reads the block. If not, it goes on a line of its own above, at the line's indent. A line that
 * has a mark already is left as it is.
 */
export function withAiMark(note: string, line: number, text: string): string {
  const lines = note.split('\n');
  const was = lines[line];
  if (was === undefined || readAiMark(was) || readAiMark(lines[line - 1] ?? '')?.own) return note;
  const trailing = [...lines];
  trailing[line] = `${was} ${text}`;
  const out = trailing.join('\n');
  if (reads(out, line)) return out;
  const indent = /^\s*/.exec(was)?.[0] ?? '';
  return [...lines.slice(0, line), `${indent}${text}`, ...lines.slice(line)].join('\n');
}

/**
 * Each mark of the note, with the 0-based lines it covers. A mark at the end of a line covers that line and those
 * under it. A mark on a line of its own covers those under it.
 */
export function marksOfNote(note: string): { line: number; mark: AiMark; covers: number[] }[] {
  const lines = note.split('\n');
  const found: { line: number; mark: AiMark; covers: number[] }[] = [];
  for (const span of gqlSpans(note)) {
    for (let i = span.open + 1; i < span.close; i++) {
      const mark = readAiMark(lines[i] ?? '');
      if (!mark) continue;
      const covers = mark.own ? [] : [i];
      // the group: the lines under the mark, up to a blank line, a comment or the end of the block
      for (let j = i + 1; j < span.close && (lines[j] ?? '').trim() && !/^\s*\/\//.test(lines[j] ?? ''); j++)
        covers.push(j);
      found.push({ line: i, mark, covers });
    }
  }
  return found;
}

/**
 * The note `next` with each mark changed to the edited form where a person changed the line it is on, since `prev`.
 * Only lines changed are looked at: those between what the two share at the start and at the end. Null when nothing
 * changes. A change to the mark alone is not an edit of the line.
 */
export function markEdited(prev: string, next: string): string | null {
  if (prev === next) return null;
  const a = prev.split('\n'),
    b = next.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length,
    endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  // a line that is as one the note had before is not edited, wherever it moved to
  const before = new Set(a.map(withoutMark));
  let changed = false;
  const out = [...b];
  for (let i = start; i < endB; i++) {
    const mark = readAiMark(b[i] ?? '');
    const target = mark?.own ? i + 1 : i;
    if (!mark || mark.kind !== 'ai') continue;
    // the line the mark is for is as it was: its code is among the code the old lines had
    if (before.has(withoutMark(b[target] ?? ''))) continue;
    out[i] = (b[i] ?? '').replace(mark.text, `${EDITED}${mark.model}, ${mark.date}`);
    changed = true;
  }
  // a line under a mark on its own line that was edited, with the mark itself untouched
  for (let i = Math.max(start, 1); i < endB; i++) {
    const mark = readAiMark(b[i - 1] ?? '');
    if (!mark?.own || mark.kind !== 'ai' || i - 1 >= start) continue;
    if (before.has(withoutMark(b[i] ?? ''))) continue;
    out[i - 1] = (b[i - 1] ?? '').replace(mark.text, `${EDITED}${mark.model}, ${mark.date}`);
    changed = true;
  }
  return changed ? out.join('\n') : null;
}

/**
 * The chip a mark is drawn as (ai_mark_chip): a sign, words and the model and day. The sign differs for a line edited
 * since, and the words say it, so the two forms are never told by colour alone. `said` is all of it as one sentence.
 */
export function markChip(m: Pick<AiMark, 'kind' | 'model' | 'date'>): {
  sign: string;
  words: string;
  detail: string;
  said: string;
} {
  const edited = m.kind === 'edited';
  const words = word(edited ? 'ai-mark.chip-edited' : 'ai-mark.chip');
  const detail = word('ai-mark.chip-detail', { model: m.model, date: m.date });
  return { sign: edited ? '✎' : '✦', words, detail, said: `${words}. ${detail}` };
}
