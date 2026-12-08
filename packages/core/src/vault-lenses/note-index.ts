// What the Lenses screen knows of each note in the vault (editor spec §33, lenses_index_metadata). Roger, 8 Dec 2026: a
// lens is a way of looking at information, a saved question over the whole vault. The host reads each note's facts
// from its own cache: properties, tags, links, folder and when it changed. It hands them here one note at a time, as
// each changes. So a big vault is read once, then kept up to date cheaply. Items inside graph blocks are not read
// yet. Host-free and pure.

/** One note's facts, as the host's metadata cache gives them. */
export interface NoteFacts {
  path: string;
  /** Its folder, '' for the vault's root. */
  folder: string;
  /** Its name without the ending. */
  title: string;
  /** Its tags without the #, each once, in lower case. */
  tags: string[];
  /** Its properties, as its front matter holds them. */
  props: Record<string, unknown>;
  /** The notes it links to, as written. */
  links: string[];
  /** When it last changed, in milliseconds. */
  changed: number;
}

/** The folder of `path`: everything before its last slash, '' for the root. */
export const folderOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** The name of `path` without its folder or its ending. */
export const titleOf = (path: string): string => (path.split('/').pop() ?? path).replace(/\.[^.]*$/, '');

/** A tag as the index keeps it: no leading #, in lower case. */
export const tagOf = (tag: string): string => tag.replace(/^#/, '').toLowerCase();

/** The facts of the note at `path`, from what the host's cache holds; tags in the properties count too. */
export function factsOf(
  path: string,
  cache: { props?: Record<string, unknown> | null; tags?: readonly string[]; links?: readonly string[] },
  changed: number,
): NoteFacts {
  const props = { ...(cache.props ?? {}) };
  const written = props.tags ?? props.tag;
  const fromProps = Array.isArray(written)
    ? written.map(String)
    : typeof written === 'string'
      ? written.split(/[\s,]+/)
      : [];
  const tags = [...new Set([...(cache.tags ?? []), ...fromProps].map(tagOf).filter(Boolean))];
  return { path, folder: folderOf(path), title: titleOf(path), tags, props, links: [...(cache.links ?? [])], changed };
}

/**
 * Every note's facts, by path, kept up to date one note at a time. `version` goes up with each change, so a view can
 * tell whether to draw again.
 */
export class NoteIndex {
  private readonly notes = new Map<string, NoteFacts>();
  version = 0;

  /** Puts in a note's facts, or replaces those it had. */
  put(facts: NoteFacts): void {
    this.notes.set(facts.path, facts);
    this.version++;
  }

  /** Takes out the note at `path`, gone from the vault. */
  drop(path: string): void {
    if (this.notes.delete(path)) this.version++;
  }

  /** Moves the note at `from` to `to`, as a rename does; its facts are read again by the host. */
  move(from: string, to: NoteFacts): void {
    this.notes.delete(from);
    this.put(to);
  }

  /** The note at `path`, if the index holds it. */
  get(path: string): NoteFacts | undefined {
    return this.notes.get(path);
  }

  /** Every note held. */
  all(): NoteFacts[] {
    return [...this.notes.values()];
  }

  /** How many notes it holds. */
  get size(): number {
    return this.notes.size;
  }
}
