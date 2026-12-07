// The kinds a graph declares, by the id each ElementType is written under (editor spec ES§77, author_ban_one_check).
// The author ban judges a kind by its name, and a link such as `(t_emp)-[:SUBKIND_OF]->(t_person)` holds only ids. So
// each path a model writes through is given what the graph holds: `t_person` is `Person`.
import { elementTypeNames } from './author-ban.ts';
import type { KindNames } from './author-ban.ts';
import { gqlBlocks } from './blocks.ts';
import { readNote } from './drawing.ts';

/** The ElementTypes of a graph as the reader holds it, by id, with their names. */
export function kindNamesIn(
  g: { labelled(kind: string): string[]; p(id: string): Record<string, unknown> } | undefined,
): KindNames {
  return elementTypeNames(
    (g?.labelled('ElementType') ?? []).map((id) => ({ id, kinds: ['ElementType'], name: g?.p(id).name })),
  );
}

/** The ElementTypes of graph `graph` in `note`, by id, with their names; none when the note has no such graph. */
export function kindNamesOf(note: string, graph: string, shared: string[] = []): KindNames {
  const reading = readNote(
    gqlBlocks(note).map((b) => b.text),
    undefined,
    shared,
  );
  return kindNamesIn(reading.world[graph] ?? reading.whole[graph]);
}
