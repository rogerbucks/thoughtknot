// What the /graph mod's hooks module takes from this package. esbuild.config.mjs bundles it into mod/hooks/graph.js. It
// is reading, the layout source, theming and the pane's view. It has no Graphviz, which runs as a process (spec §10).
export { viewOf, PANE_PALETTE, notePath, SVG_MAX, noGraph } from './graph-view.ts';
export { followSystemLanguage } from './mod-language.ts';
export type { GraphView } from './graph-view.ts';
export { cleanSvg, settingsFrom, viewLabel, word } from '@thoughtknot/core';
export { EditorLauncher, confirmArgs, editArgs, sayEdit, sayProposed, sayStopped } from './editor-launch.ts';
export { dataFolderRefusal, guardDataFolder, guardOpenNote, pathOf } from './data-guard.ts';
export { guardGateFiles, raisesFrom } from './gate-guard.ts';
export { dataFolderFrom, OUTSIDE_KEY, PLACES_KEY } from './device-settings.ts';
export { linkCountVia, readLinkVia, realPathVia } from './editor-realpath.ts';
export type { EditOutcome, EditorPorts, Spawned } from './editor-launch.ts';
export { layOut, nodeMissing, RENDER_SCRIPT } from './graphviz-process.ts';
export type { Laid, ProcessResult, RunProcess } from './graphviz-process.ts';
// Claude shows, presents and asks (spec §49)
export { decideThrough, Asking, pickArgs, pressFromPerson } from './claude-decide.ts';
export { noteData, pickedView, presentThrough, showThrough } from './claude-present.ts';
export type { StagePorts } from './claude-present.ts';
export { Walk } from '@thoughtknot/core';
export type { DecisionAnswer, PresentStep } from '@thoughtknot/core';
