// A lens saved as a small Markdown note (editor spec §33, lenses_saved_note). Its properties hold the filters, the view,
// the property its board groups by and its sort. So it syncs as any note does, through Obsidian Sync, and a note can
// link to it. The note is read back from the host's metadata cache, which has already parsed its properties. Host-free
// and pure.
import { LENS_MARK, LENS_SORTS, LENS_VIEWS, GROUP_BY } from './vault-lens.ts';
import type { LensFilters, LensSort, LensView, VaultLens } from './vault-lens.ts';

/** The folder saved lenses go in, at the vault's root. */
export const LENS_FOLDER = 'Lenses';

/** The keys of a saved lens's properties. */
const KEYS = {
  view: 'lens-view',
  groupBy: 'lens-group-by',
  sort: 'lens-sort',
  tag: 'lens-tag',
  folder: 'lens-folder',
  property: 'lens-property',
  value: 'lens-value',
} as const;

/** A name made safe as a note's name: no slashes, colons or other marks a file name may not hold. */
export const lensFileName = (name: string): string =>
  name
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Lens';

/** Where a lens named `name` is saved. */
export const lensPath = (name: string): string => `${LENS_FOLDER}/${lensFileName(name)}.md`;

/** A value written as YAML reads it back: plain where that is safe, else in double quotes. */
function yamlValue(v: string): string {
  return /^[\w][\w ./-]*$/.test(v) && !/^(true|false|null|yes|no|~|\d[\d.-]*)$/i.test(v) ? v : JSON.stringify(v);
}

/** The text of the note that saves `lens`: its properties, then a line saying what it is. */
export function lensNoteText(lens: VaultLens, said: string): string {
  const f = lens.filters;
  const lines = [
    `${LENS_MARK.key}: ${LENS_MARK.value}`,
    `${KEYS.view}: ${lens.view}`,
    `${KEYS.groupBy}: ${yamlValue(lens.groupBy)}`,
    `${KEYS.sort}: ${lens.sort}`,
    ...(f.tag ? [`${KEYS.tag}: ${yamlValue(f.tag)}`] : []),
    ...(f.folder !== undefined ? [`${KEYS.folder}: ${yamlValue(f.folder)}`] : []),
    ...(f.property
      ? [`${KEYS.property}: ${yamlValue(f.property.key)}`, `${KEYS.value}: ${yamlValue(f.property.value)}`]
      : []),
  ];
  return `---\n${lines.join('\n')}\n---\n\n${said}\n`;
}

/** A property's value as text, with the double quotes a plain reader may leave on it taken off. */
function text(v: unknown): string | undefined {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v !== 'string') return undefined;
  const quoted = /^"(.*)"$/.exec(v);
  if (!quoted) return v;
  try {
    return JSON.parse(v) as string;
  } catch {
    return quoted[1];
  }
}

/** One of `among`, else `or`. */
const oneOf = <T extends string>(v: unknown, among: readonly T[], or: T): T => (among.includes(v as T) ? (v as T) : or);

/**
 * The lens a note's properties save, named after the note; none when the note is not a saved lens. A value it cannot
 * read is left at the lens's own default, so an odd note still opens.
 */
export function lensFromProps(name: string, props: Record<string, unknown> | null | undefined): VaultLens | null {
  if (!props || props[LENS_MARK.key] !== LENS_MARK.value) return null;
  const filters: LensFilters = {};
  const tag = text(props[KEYS.tag]),
    folder = text(props[KEYS.folder]),
    key = text(props[KEYS.property]),
    value = text(props[KEYS.value]);
  if (tag) filters.tag = tag;
  if (folder !== undefined) filters.folder = folder;
  if (key && value !== undefined) filters.property = { key, value };
  return {
    name,
    filters,
    view: oneOf<LensView>(props[KEYS.view], LENS_VIEWS, 'list'),
    groupBy: text(props[KEYS.groupBy]) || GROUP_BY,
    sort: oneOf<LensSort>(props[KEYS.sort], LENS_SORTS, 'changed'),
  };
}
