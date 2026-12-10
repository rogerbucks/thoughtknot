// What the View menu says beside an option a view cannot take, in UK English (editor spec §68, view_options_everywhere;
// §42, words_catalogue). The option stays in the menu, greyed, with this line under it. source-words.ts keeps these with
// every other word, through views-source-words.ts. The words of a view's label are here too.

/** Why an option is greyed in this view, by key, in UK English. */
export const VIEW_SUPPORT_SOURCE_WORDS = {
  'view.not-here.cells':
    'Not in this view: it lines things up in rows and cells, and a bend would pull them out of line. Zoom in instead.',
  'view.not-here.no-links': 'Not in this view: it draws no links to hide, fold or merge.',
  'view.not-here.own-shape': 'Not in this view: its shape is its layout.',
  'view.not-here.fixed-way': 'Not in this view: its shape sets which way it runs.',
  'view.not-here.yet': 'Not in this view yet: still to be built.',
  // what a view says of the graph and layers it reads (editor spec §77, view_says_layer; view-types/view-label.ts).
  // The layers are named by their blocks, as D-21 says: "Layers" stays the board's word
  'view.layer.things': 'Things',
  'view.layer.kinds': 'Kinds',
  'view.layer.lists': 'Lists',
  'view.layer.numbers': 'Numbers',
  'view.layer.questions': 'Questions',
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
