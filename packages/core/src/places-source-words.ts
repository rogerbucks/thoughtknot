// The words for allowed places and for graphs from outside the vault, in UK English (editor spec §77,
// allowed_places_setting and outside_graph_limited). None names a real path: a refused place is named by a handle alone.
// source-words.ts keeps them with every other word.

/** The words of allowed places and outside graphs, by key, in UK English. */
export const PLACES_SOURCE_WORDS = {
  'places.refused.folder':
    'A folder outside this vault was refused. To read it, press Allow for place {handle} in this device’s settings. A note cannot allow it.',
  'places.refused.address':
    'A web address was refused. To read it, press Allow for place {handle} in this device’s settings. A note cannot allow it.',
  'places.setting.heading': 'Allowed places',
  'places.setting.sentence':
    'A folder or a web address a graph may read, besides this vault. It is kept on this device only, never in a note.',
  'places.setting.typed': 'Folder or web address',
  'places.setting.typed.sentence': 'Type a full folder path or an https address. Nothing else can be allowed.',
  'places.setting.allow': 'Allow',
  'places.setting.waiting': 'Refused place {handle}',
  'places.setting.waiting.folder': 'A graph asked for a folder. Press to allow it, or leave it refused.',
  'places.setting.waiting.address': 'A graph asked for a web address. Press to allow it, or leave it refused.',
  'places.setting.none': 'No place is allowed. Only this vault is read.',
  'places.setting.remove': 'Press to take this place off the list.',
  'outside.left.source':
    'Block {block}, line {line}, from {origin}, names a source. No source is read for a graph from outside the vault.',
  'outside.left.place':
    'Block {block}, line {line}, from {origin}, names a place. Every place a graph from outside names is refused.',
  'outside.left.layer':
    'Block {block}, from {origin}, is not a graph of things and links. A graph from outside brings only those.',
  'outside.left.items':
    'Block {block}, line {line}, from {origin}, is not a thing or a link. A graph from outside brings only those.',
} as const;
