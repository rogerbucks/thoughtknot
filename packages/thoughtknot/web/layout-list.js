// The one list of layouts (#3860), by kind. The picker, the types of records and the tools of assistants all read it, so a new
// layout is one word here, its name and picture in layout-picker.js, and how it is drawn in layout-registry.js. No imports:
// it is also put in the page of the Antigravity app as it is (src/mcp-page-modules.mjs).

export const LAYOUT_KINDS = Object.freeze({
  arrange: Object.freeze(['flow', 'columns', 'grid', 'main', 'gallery', 'tabs']),
  read: Object.freeze(['document', 'fold', 'flashcards']),
  plan: Object.freeze(['board', 'checklist', 'steps', 'cycle', 'bydate', 'calendar', 'schedule', 'hill']),
  think: Object.freeze([
    'overview',
    'spatial',
    'mind',
    'network',
    'hierarchy',
    'boxes',
    'matrix',
    'pyramid',
    'fishbone',
    'overlap',
  ]),
  numbers: Object.freeze(['table', 'dashboard', 'compare', 'pivot', 'chart', 'scatter', 'blocks']),
});

/** What is stored in a note is one of these. An older or newer name that is not here opens as `flow`, the list. */
export const LAYOUTS = Object.freeze(Object.values(LAYOUT_KINDS).flat());

/** The ones that a data table can have. Its rows are no notes, so the others have nothing to show. The first is its usual one. */
export const TABLE_LAYOUTS = Object.freeze(['table', 'board', 'calendar', 'schedule', 'pivot', 'chart']);
