// The words that say which graph a view reads and which layers (editor spec §77, view_says_layer). One function makes
// them for the card, the pane, the tool answer and the shared page. The words come from the catalogue, in the person's
// language (words.ts). The layers come from the table of views (view-layer-table.ts). Host-free and pure.
import { currentLanguage, word } from '../words.ts';
import { VIEW_LAYER_TABLE } from './view-layer-table.ts';
import type { ViewBlock, ViewId } from './view-layer-table.ts';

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
