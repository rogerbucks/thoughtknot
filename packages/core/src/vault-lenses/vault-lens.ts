// A lens over the vault: a saved question and a view of its answer (editor spec §33, lenses_filter_chips and
// lenses_list_board). Roger, 8 Dec 2026: "Lenses from my point of view are ways of looking at information."
// A lens holds its filters: a tag, a folder and one property's value. It holds how its notes are sorted. And it holds
// whether they show as a list of cards or a board grouped by a property. Running it never changes a note and never calls an AI. Host-free and pure.
import type { NoteFacts } from './note-index.ts';

/** How a lens shows its notes: a list of cards, or a board of columns. */
export type LensView = 'list' | 'board';
/** The views, in the order the switch offers them. */
export const LENS_VIEWS: readonly LensView[] = ['list', 'board'];
/** How a lens sorts its notes: newest change first, by name, or soonest due first. */
export type LensSort = 'changed' | 'title' | 'due';
/** The sorts a lens may name. */
export const LENS_SORTS: readonly LensSort[] = ['changed', 'title', 'due'];

/** A lens's filters: each one optional, all of them met by every note it shows. */
export interface LensFilters {
  tag?: string;
  folder?: string;
  property?: { key: string; value: string };
}

/** A lens over the vault: its name, filters, view, the property its board groups by, and its sort. */
export interface VaultLens {
  name: string;
  filters: LensFilters;
  view: LensView;
  groupBy: string;
  sort: LensSort;
}

/** The property a board groups by when none is chosen. */
export const GROUP_BY = 'status';

/** A new lens with nothing filtered: a list, newest first, its board by status. */
export const blankLens = (name: string): VaultLens => ({
  name,
  filters: {},
  view: 'list',
  groupBy: GROUP_BY,
  sort: 'changed',
});

/** A property's value as a word: a list joined by commas, nothing as ''. */
export function valueSaid(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(valueSaid).join(', ');
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return JSON.stringify(v) ?? '';
}

/** The words of a property's value, each one, so a list property matches any of its items. */
const valuesIn = (v: unknown): string[] => (Array.isArray(v) ? v.map(valueSaid) : [valueSaid(v)]).filter(Boolean);

/** Whether `note` sits in `folder` or a folder inside it. */
const inFolder = (note: NoteFacts, folder: string) => note.folder === folder || note.folder.startsWith(`${folder}/`);

/** Whether `note` meets every filter of `filters`; case is ignored. */
export function meets(note: NoteFacts, filters: LensFilters): boolean {
  if (filters.tag && !note.tags.includes(filters.tag.toLowerCase())) return false;
  if (filters.folder !== undefined && !inFolder(note, filters.folder)) return false;
  const p = filters.property;
  if (p && !valuesIn(note.props[p.key]).some((v) => v.toLowerCase() === p.value.toLowerCase())) return false;
  return true;
}

/** The keys a due date is written under, first found first used. */
export const DUE_KEYS = ['due', 'due_date', 'due-date', 'deadline'] as const;

/** A note's due day as milliseconds at its midnight, UTC; none when it has no readable due date. */
export function dueOf(note: NoteFacts): number | null {
  for (const key of DUE_KEYS) {
    const v = note.props[key];
    const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
    if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return null;
}

/** Sorts `notes` as `sort` says, ties by name, never changing the list given. */
export function sorted(notes: readonly NoteFacts[], sort: LensSort): NoteFacts[] {
  const byTitle = (a: NoteFacts, b: NoteFacts) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path);
  const due = (n: NoteFacts) => dueOf(n) ?? Infinity;
  const by: Record<LensSort, (a: NoteFacts, b: NoteFacts) => number> = {
    changed: (a, b) => b.changed - a.changed || byTitle(a, b),
    title: byTitle,
    due: (a, b) => due(a) - due(b) || byTitle(a, b),
  };
  return [...notes].sort(by[sort]);
}

/** The notes `lens` shows, filtered and sorted; a saved lens's own note is never among them. */
export function runLens(notes: readonly NoteFacts[], lens: VaultLens): NoteFacts[] {
  return sorted(
    notes.filter((n) => !isLensNote(n) && meets(n, lens.filters)),
    lens.sort,
  );
}

/** The property that marks a note as a saved lens, and its value. */
export const LENS_MARK = { key: 'thoughtknot', value: 'lens' } as const;

/** Whether `note` is a saved lens, which no lens shows. */
export const isLensNote = (note: NoteFacts): boolean => note.props[LENS_MARK.key] === LENS_MARK.value;

/** One column of a board: the value its notes share, '' for those with none, and the notes. */
export interface BoardColumn {
  value: string;
  notes: NoteFacts[];
}

/**
 * `notes` on a board grouped by the property `key`, in the order they come. The columns follow the order the values
 * are first met. A note with a list in that property sits in the column of its first item. Notes with no value come
 * last, in a column of their own.
 */
export function boardColumns(notes: readonly NoteFacts[], key: string): BoardColumn[] {
  const columns = new Map<string, NoteFacts[]>();
  for (const n of notes) {
    const value = valuesIn(n.props[key])[0] ?? '';
    (columns.get(value) ?? columns.set(value, []).get(value))?.push(n);
  }
  const none = columns.get('');
  columns.delete('');
  const out = [...columns].map(([value, ns]) => ({ value, notes: ns }));
  return none ? [...out, { value: '', notes: none }] : out;
}

/** The kinds of filter a chip adds. */
export type FilterKind = 'tag' | 'folder' | 'property';
/** The kinds, in the order the chips show them. */
export const FILTER_KINDS: readonly FilterKind[] = ['tag', 'folder', 'property'];

/** The choices a filter of `kind` offers among `notes`, most notes first, then by name; for a property, its values. */
export function filterChoices(notes: readonly NoteFacts[], kind: FilterKind, key = ''): string[] {
  const counts = new Map<string, number>();
  const count = (v: string) => counts.set(v, (counts.get(v) ?? 0) + 1);
  for (const n of notes) {
    if (isLensNote(n)) continue;
    if (kind === 'tag') n.tags.forEach(count);
    else if (kind === 'folder') {
      if (n.folder) count(n.folder);
    } else valuesIn(n.props[key]).forEach(count);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
}

/** The property keys the notes use, most used first, the lens mark and tags left out. */
export function propertyKeys(notes: readonly NoteFacts[]): string[] {
  const counts = new Map<string, number>();
  for (const n of notes)
    for (const k of Object.keys(n.props))
      if (k !== LENS_MARK.key && k !== 'tags' && k !== 'tag') counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

/** `lens` with the filter of `kind` set to `value`, or taken off when `value` is null. */
export function withFilter(
  lens: VaultLens,
  kind: FilterKind,
  value: string | { key: string; value: string } | null,
): VaultLens {
  const filters: LensFilters = { ...lens.filters };
  if (value === null) delete filters[kind];
  else if (kind === 'property' && typeof value === 'object') filters.property = value;
  else if (kind !== 'property' && typeof value === 'string') filters[kind] = value;
  return { ...lens, filters };
}
