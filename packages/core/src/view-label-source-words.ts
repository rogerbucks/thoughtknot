// What a view says about the graph and layers it reads, in UK English (editor spec §77, view_says_layer; §42,
// words_catalogue). The label's function is view-types/view-label.ts. The layer words are the block names of D-21.
// source-words.ts keeps these with every other word, through views-source-words.ts.

/** The words of a view's label, by key, in UK English. */
export const VIEW_LABEL_SOURCE_WORDS = {
  // the five layers, named by their blocks (D-21): "Layers" stays the board's word
  'view.layer.things': 'Things',
  'view.layer.kinds': 'Kinds',
  'view.layer.lists': 'Lists',
  'view.layer.numbers': 'Numbers',
  'view.layer.questions': 'Questions',
  // the sentences of a label
  'view.label.reads': 'Graph {graph}. Reads {layers}.',
  'view.label.presentation': 'Graph {graph}. Shows presentation only.',
  'view.label.borrows': 'Graph {graph}. Reads the layers of the view it shows.',
  'view.label.run': 'Graph {graph}. Reads a run of a process.',
  'view.label.notes': 'Notes from the host, not a graph block.',
  'view.label.count': 'It shows a count of things.',
  'view.label.finds': 'It finds its own groups.',
  'view.label.part': '{part}: {layer}.',
  // the parts of a view that read another layer than the rest of it
  'view.part.cells': 'Cells',
  'view.part.calculated-columns': 'Calculated columns',
  'view.part.totals-row': 'Totals row',
  'view.part.properties': 'Properties',
  'view.part.value-types': 'Value types',
  'view.part.calculated-values': 'Calculated values',
  'view.part.index-rows': 'Index rows',
  'view.part.facet-totals': 'Facet totals',
  'view.part.saved-filter': 'Saved filter',
} as const;
