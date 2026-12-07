// The values src/index.ts exports that came after index-values-late.js grew full: test support only, nothing here
// ships. index-values-late.js joins them to its own, and index-names.js sorts the whole list.

/** The values added since, each with its day. */
export const VALUES_LATER = [
  // a loose line turned into GQL, by code or with AI (ES§47, line_to_gql_code and line_to_gql_ai), 24 Nov 2026
  'aiOnFor',
  'convertLine',
  'lineFromProposal',
  'lineOffer',
  'lineToGqlAsk',
  'lineWithGql',
  'looseLine',
  'noteWithoutLine',
  // board item kinds and templates a plug-in adds, handed to the board by the host (ES§45, board_item_plugins), 29 Nov 2026
  'useBoardPlugins',
  // a look's signs, the warning for a colour alone, and the mark a line keeps once an AI made it (ES§77), 30 Nov 2026
  'ICONS',
  'SECOND_SIGNS',
  'SHAPES',
  'SIZES',
  'WEIGHTS',
  'aiMarkText',
  'markChip',
  'markDate',
  'markEdited',
  'marksOfNote',
  'readAiMark',
  'ruleWarning',
  'signGlyphs',
  'withAiMark',
  'withoutMark',
  // the one check of what a model may never write: an author kind or a provenance link (author_ban_one_check), 30 Nov 2026
  'declaresAuthor',
  // the places a person allows on this device, and the graphs from outside the vault (ES§77), 5 Dec 2026
  'ALLOWED_PLACES_KEY',
  'DevicePlaces',
  'NO_PLACES',
  'PlaceOffers',
  'addressAllowed',
  'allowedFrom',
  'checkPlace',
  'insideFolder',
  'limitOutside',
  'looksLikePlace',
  'placeTyped',
  'readOutside',
  'readPlaces',
  'redirectAllowed',
  'withPlace',
  'withoutPlace',
  'writePlaces',
  'declaresProvenance',
  'declaresUnderAuthor',
  'declaresUnderAuthorBy',
  'elementTypeNames',
  'kindNamesOf',
  // the words saying which graph and layer a view reads (ES§77, view_says_layer), 2 Dec 2026
  'viewLabel',
  // the places a setting may not name, and the slash-trim the settings paths share (ES§77, allowed_places_setting), 7 Dec 2026
  'tooBroad',
  'trimTrailingSlashes',
  // a place as a settings row shows it, escaped and cut, 7 Dec 2026
  'SHOWN_MOST',
  'placeShown',
  'waitingPlaceShown',
];
