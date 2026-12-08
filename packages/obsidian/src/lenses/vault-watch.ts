// The Lenses screen's index of the vault, read from Obsidian's metadata cache (editor spec §33, lenses_index_metadata).
// The cache has already parsed each note's properties, tags and links, so nothing is read from disk. The whole vault is
// read once when the screen opens. After that one note is read again when the cache says it changed, and a note
// deleted or renamed is followed. That keeps a big vault, and a phone, quick.
import { TFile } from 'obsidian';
import type { App, Component, TAbstractFile } from 'obsidian';
import { NoteIndex, factsOf } from '@thoughtknot/core';
import type { NoteFacts } from '@thoughtknot/core';

/** The parts of the app the index reads. */
type VaultApp = Pick<App, 'vault' | 'metadataCache'>;

/** Whether `f` is a Markdown note. */
const isNote = (f: TAbstractFile | null): f is TFile => f instanceof TFile && f.extension === 'md';

/** One note's facts, from what the metadata cache holds for it. */
export function noteFacts({ metadataCache }: VaultApp, file: TFile): NoteFacts {
  const cache = metadataCache.getFileCache(file);
  return factsOf(
    file.path,
    {
      props: cache?.frontmatter ?? null,
      tags: (cache?.tags ?? []).map((t) => t.tag),
      links: (cache?.links ?? []).map((l) => l.link),
    },
    file.stat.mtime,
  );
}

/** Every note of the vault, read once from the cache. */
export function indexVault(host: VaultApp): NoteIndex {
  const index = new NoteIndex();
  for (const f of host.vault.getMarkdownFiles()) index.put(noteFacts(host, f));
  return index;
}

/**
 * Keeps `index` up to date for as long as `owner` is loaded: a note the cache read again, one deleted and one renamed.
 * `changed` is told after each, so the screen can draw again.
 */
export function watchNotes(owner: Component, host: VaultApp, index: NoteIndex, changed: () => void): void {
  owner.registerEvent(
    host.metadataCache.on('changed', (file) => {
      if (!isNote(file)) return;
      index.put(noteFacts(host, file));
      changed();
    }),
  );
  owner.registerEvent(
    host.vault.on('delete', (file) => {
      index.drop(file.path);
      changed();
    }),
  );
  owner.registerEvent(
    host.vault.on('rename', (file, old) => {
      if (isNote(file)) index.move(old, noteFacts(host, file));
      else index.drop(old);
      changed();
    }),
  );
}
