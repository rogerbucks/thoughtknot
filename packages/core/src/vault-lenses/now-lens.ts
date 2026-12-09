// The Now lens, the Lenses screen's home (editor spec §33, lenses_now_home). It answers "what needs me?" from the notes'
// own properties and change times. It shows notes overdue or due within a week and open questions. It also shows
// notes changed since the person last opened the screen. It is worked out on the device from the index alone. It never calls an AI
// (never_in_background) and never changes a note. Host-free and pure.
import type { NoteFacts } from './note-index.ts';
import { dueOf, isLensNote, meets, valueSaid } from './vault-lens.ts';
import type { LensFilters } from './vault-lens.ts';

/** How many days ahead a due date counts as soon. */
export const SOON_DAYS = 7;
/** A day in milliseconds. */
const DAY = 86_400_000;

/** Why a note is in the Now lens, most pressing first. */
export type NowReason = 'overdue' | 'due-soon' | 'open' | 'changed';
/** The reasons, most pressing first: the order the lens lists its notes in. */
export const NOW_REASONS: readonly NowReason[] = ['overdue', 'due-soon', 'open', 'changed'];

/** A note the Now lens shows, and why. */
export interface NowNote {
  note: NoteFacts;
  why: NowReason[];
}

/** What the Now lens is asked: today, and when the person last opened the screen (null the first time). */
export interface NowAsk {
  now: number;
  lastOpened: number | null;
  filters?: LensFilters;
}

/** Whether a note is an open question: its status is open, in any case. */
const isOpen = (note: NoteFacts) => valueSaid(note.props.status).toLowerCase() === 'open';

/** The reasons `note` needs the person now, none when it does not. */
export function nowReasons(note: NoteFacts, ask: NowAsk): NowReason[] {
  const why: NowReason[] = [];
  const due = dueOf(note);
  const d = new Date(ask.now);
  const today = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  if (due !== null && due < today) why.push('overdue');
  else if (due !== null && due <= today + SOON_DAYS * DAY) why.push('due-soon');
  if (isOpen(note)) why.push('open');
  if (ask.lastOpened !== null && note.changed > ask.lastOpened) why.push('changed');
  return why;
}

/**
 * The Now lens over `notes`: each note that needs the person, with why. The most pressing come first: overdue, then
 * due soon, then open questions, then those changed since. Within each, the soonest due, then the newest change.
 */
export function nowLens(notes: readonly NoteFacts[], ask: NowAsk): NowNote[] {
  const rank = (n: NowNote) => NOW_REASONS.indexOf(n.why[0] ?? 'changed');
  return notes
    .filter((n) => !isLensNote(n) && meets(n, ask.filters ?? {}))
    .map((note) => ({ note, why: nowReasons(note, ask) }))
    .filter((n) => n.why.length > 0)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (dueOf(a.note) ?? Infinity) - (dueOf(b.note) ?? Infinity) ||
        b.note.changed - a.note.changed ||
        a.note.path.localeCompare(b.note.path),
    );
}
