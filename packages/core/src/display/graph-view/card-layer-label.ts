// What a graph card says about the layers it reads (ES§77, view_says_layer; docs/design/semantic-layers-next.md, Part 2,
// step 2). One place finds which view the card draws and asks the label function for the words. The 15 mark views, the
// five layouts and the timeline are labelled. The table, a plug-in's own type and a card with no type strip are not yet.
import { CORE_DIAGRAMS_ID } from '@thoughtknot/core';
import { DIAGRAM_IDS } from '../../view-types/view-layer-table.ts';
import type { ViewId } from '../../view-types/view-layer-table.ts';
import { viewLabel } from '../../view-types/view-label.ts';
import { VIEW_TYPES } from '../../view-types/view-types.ts';
import type { DiagramShown } from './type-strip';

/** The diagram types this step labels: every one but the table, which is a mixed view for step 4. */
const LABELLED_DIAGRAMS: readonly string[] = DIAGRAM_IDS.filter((id) => id !== 'table');

type Drawing = Pick<DiagramShown, 'views' | 'choice' | 'table'> | undefined;

/** The view `d` draws, if this step labels it: a mark view of the core, or one of the six diagram types. */
export function drawnViewId(d: Drawing): ViewId | undefined {
  if (!d || d.table) return undefined;
  const mark = d.views.find((v) => v.now);
  if (mark) {
    const id = mark.type.slice(CORE_DIAGRAMS_ID.length + 1);
    return (VIEW_TYPES as readonly string[]).includes(id) ? (id as ViewId) : undefined;
  }
  if (d.choice.plugin) return undefined;
  return LABELLED_DIAGRAMS.includes(d.choice.drawn) ? (d.choice.drawn as ViewId) : undefined;
}

/** The words saying which graph and layers the card reads, or none when its view is not labelled yet. */
export function cardLayerLabel(graph: string, d: Drawing): string | undefined {
  const id = drawnViewId(d);
  return id === undefined ? undefined : viewLabel(id, graph);
}
