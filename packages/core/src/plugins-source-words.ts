// What the plug-ins' calls say when one fails, in UK English (editor spec §42, words_catalogue, and §43). They say
// that nothing adds what was asked for, or that a call failed, ran too long or gave back nothing it could use. Each
// names the plug-in, so the person knows whose it was. What a plug-in's developer is told about a manifest or what it
// adds stays in the code: no person reads it. source-words.ts keeps these with every other word.

/** The words of the plug-ins' calls, by key, in UK English. */
export const PLUGINS_SOURCE_WORDS = {
  // nothing adds what was asked for (plugins.ts)
  'plugins.none.format': 'No plug-in adds the format "{name}".',
  'plugins.none.storage': 'No plug-in adds the storage "{name}".',
  'plugins.none.syncstore': 'No plug-in adds the record store "{name}".',
  'plugins.none.transport': 'No plug-in adds the transport "{name}".',
  'plugins.none.identity': 'No plug-in adds the identity system "{name}".',
  'plugins.none.command': 'No plug-in adds the command "{name}".',
  'plugins.none.panel': 'No plug-in adds the panel "{name}".',
  'plugins.none.source': 'No plug-in adds the source "{name}".',
  'plugins.none.step': 'No plug-in adds the step "{name}".',
  'plugins.none.diagram': 'No plug-in adds the diagram type "{name}".',
  'plugins.none.layout': 'No plug-in adds the layout "{name}".',
  'plugins.none.provider': 'No plug-in adds the AI provider "{name}".',
  // what was called, by its title, as the sentences below name it
  'plugins.what.export': 'The export {title}',
  'plugins.what.storage': 'The storage {title}',
  'plugins.what.syncstore': 'The record store {title}',
  'plugins.what.transport': 'The transport {title}',
  'plugins.what.identity': 'The identity system {title}',
  'plugins.what.command': 'The command {title}',
  'plugins.what.panel': 'The panel {title}',
  'plugins.what.source': 'The source {title}',
  'plugins.what.step': 'The step {title}',
  'plugins.what.diagram': 'The diagram type {title}',
  'plugins.what.layout': 'The layout {title}',
  'plugins.what.provider': 'The AI provider {title}',
  // a call that failed, ran too long or was not run (plugin-calls.ts)
  'plugins.not-run': '{what} of {plugin} was not run: {why}',
  'plugins.failed': '{what} of {plugin} failed: {why}',
  'plugins.stopped-slow': 'the plug-in was stopped, as {what} took {ms} ms, over the {most} ms allowed',
  'plugins.too-long': '{what} of {plugin} ran too long: {why}.',
  // what a call gave back that cannot be used (plugins.ts, plugin-sources.ts, plugin-diagrams.ts, plugin-ai.ts)
  'plugins.export-no-text': 'The export {title} of {plugin} gave no text.',
  'plugins.graph.bytes': 'it is {size} bytes, over the {most} a graph may be',
  'plugins.graph.lines': 'it is {size} lines, over the {most} a graph may be',
  'plugins.graph.no-text': '{what} of {plugin} gave no graph text.',
  'plugins.graph.refused': '{what} of {plugin} was refused: {why}.',
  'plugins.diagram.no-space': '{what} of {plugin} was not drawn: the space has no width and height.',
  'plugins.diagram.not-drawn': '{what} of {plugin} was not drawn: {why}.',
  'plugins.layout.not-placed': '{what} of {plugin} placed nothing: {why}.',
  'plugins.provider.no-request': '{what} of {plugin} gave no request text.',
  'plugins.provider.no-answer': '{what} of {plugin} read no answer from the reply.',
  // a plug-in run apart, in a worker, and stopped (plugin-isolated.ts)
  'plugins.isolated.by-host': 'it was stopped by the host',
  'plugins.isolated.stopped': 'the plug-in was stopped, as {why}',
  'plugins.isolated.slow-call': 'a call ran over the {most} ms allowed',
  'plugins.isolated.worker-failed': 'its worker failed: {why}',
  // the core's own storage, by its title (core-storage.ts)
  'plugins.storage.memory': 'In memory',
  // the core's own AI provider, by its title (core-ai.ts)
  'plugins.ai.chat-completions': 'Chat completions',
  // the host's own graph sources, by their titles (host-sources.ts)
  'plugins.source.file': 'Graph file',
  'plugins.source.note': 'Note',
  'plugins.source.table': 'Table (CSV)',
  'plugins.source.database': 'Database table (SQLite)',
  'plugins.source.workbook': 'Workbook sheet (Excel)',
  'plugins.source.text': 'Plain text',
  'plugins.source.unread': 'Nothing could be read at "{target}".',
  // the places a person allows, and a graph from outside the vault (allowed-places.ts, outside-graph.ts; ES§77)
  'places.refused.folder':
    'A folder outside this vault was refused. To read it, press Allow for place {handle} in this device’s settings. A note cannot allow it.',
  'places.refused.address':
    'A web address was refused. To read it, press Allow for place {handle} in this device’s settings. A note cannot allow it.',
  'places.refused.broad':
    'A folder that is the root, a drive, or holds your home folder or this vault was refused. It cannot be allowed.',
  'places.setting.heading': 'Allowed places',
  'places.setting.sentence':
    'A folder or a web address a graph may read, besides this vault. It is kept on this device only, never in a note.',
  'places.setting.typed': 'Folder or web address',
  'places.setting.typed.sentence': 'Type a full folder path or an https address. Nothing else can be allowed.',
  'places.setting.allow': 'Allow',
  'places.setting.waiting': 'Refused place {handle}',
  'places.setting.waiting.folder': 'A graph asked for the folder {place}. Press to allow it, or leave it refused.',
  'places.setting.waiting.address':
    'A graph asked for the web address {place}. Press to allow it, or leave it refused.',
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
