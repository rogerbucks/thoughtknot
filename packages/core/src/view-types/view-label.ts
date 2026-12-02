// The words that say which graph a view reads and which layers (editor spec §77, view_says_layer). One function makes
// them for the card, the pane, the tool answer and the shared page. The words come from the catalogue, in the person's
// language (words.ts). The layers come from the table of views (view-layer-table.ts). Host-free and pure.
import { currentLanguage, word } from '../words.ts';
import { DIAGRAM_IDS, VIEW_LAYER_TABLE } from './view-layer-table.ts';
import type { ViewBlock, ViewId } from './view-layer-table.ts';
import { VIEW_TYPES } from './view-types.ts';

/** `layer`, named by its block, in the person's language. */
export const layerWord = (layer: ViewBlock): string => word(`view.layer.${layer}`);

/** `layers` as one list in the person's language: "Things and Numbers". */
function listOf(layers: readonly string[]): string {
  try {
    return new Intl.ListFormat(currentLanguage(), { style: 'long', type: 'conjunction' }).format(layers);
  } catch {
    return layers.join(', ');
  }
}

/**
 * The words naming the graph `graph` and the layers the view `id` reads. A mixed view also says which part reads which
 * layer. A view that finds its own groups says so, so no one takes them for a written list.
 */
export function viewLabel(id: ViewId, graph: string): string {
  const e = VIEW_LAYER_TABLE[id];
  const sentences: string[] = [];
  if (e.other === 'notes') sentences.push(word('view.label.notes'));
  else if (e.other === 'run') sentences.push(word('view.label.run', { graph }));
  else if (e.borrows) sentences.push(word('view.label.borrows', { graph }));
  else if (e.layers.length === 0) sentences.push(word('view.label.presentation', { graph }));
  else sentences.push(word('view.label.reads', { graph, layers: listOf(e.layers.map(layerWord)) }));
  if (e.layers.length > 1)
    for (const p of e.parts ?? [])
      sentences.push(word('view.label.part', { part: word(`view.part.${p.part}`), layer: layerWord(p.layer) }));
  if (e.other === 'count') sentences.push(word('view.label.count'));
  if (e.finds) sentences.push(word('view.label.finds'));
  return sentences.join(' ');
}

/** What a card gives of the view it draws: the mark views offered, the type drawn and whether it is a table. */
interface CardDrawing {
  views: readonly { type: string; now: boolean }[];
  choice: { drawn: string; plugin?: unknown };
  table?: unknown;
}

/** The diagram types a card labels: all but the table, a mixed view that waits for step 4 of the conversion. */
const LABELLED_DIAGRAMS: readonly string[] = DIAGRAM_IDS.filter((id) => id !== 'table');

/** The view a card draws, when its label is made: one of the 15 mark views, or a diagram type but the table. */
export function drawnViewId(d: CardDrawing | undefined): ViewId | undefined {
  if (!d || d.table) return undefined;
  const mark = d.views.find((v) => v.now);
  if (mark) {
    const id = mark.type.slice(mark.type.lastIndexOf('.') + 1);
    return (VIEW_TYPES as readonly string[]).includes(id) ? (id as ViewId) : undefined;
  }
  const type = d.choice.drawn;
  return d.choice.plugin === undefined && LABELLED_DIAGRAMS.includes(type) ? (type as ViewId) : undefined;
}

/** The words saying which graph and layers a card reads, or none when its view is not labelled yet. */
export function cardLayerLabel(graph: string, d: CardDrawing | undefined): string | undefined {
  const id = drawnViewId(d);
  return id === undefined ? undefined : viewLabel(id, graph);
}
