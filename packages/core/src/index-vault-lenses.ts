// The names the core's entry exports for the Lenses screen: lenses over the whole vault (editor spec §33). Kept apart
// from index.ts so each file stays short.
export { NoteIndex, factsOf, folderOf, tagOf, titleOf, type NoteFacts } from './vault-lenses/note-index.ts';
export {
  FILTER_KINDS,
  GROUP_BY,
  LENS_VIEWS,
  blankLens,
  boardColumns,
  filterChoices,
  propertyKeys,
  runLens,
  valueSaid,
  withFilter,
  type BoardColumn,
  type FilterKind,
  type LensFilters,
  type LensView,
  type VaultLens,
} from './vault-lenses/vault-lens.ts';
export { NOW_REASONS, nowLens, type NowNote, type NowReason } from './vault-lenses/now-lens.ts';
export { LENS_FOLDER, lensFromProps, lensNoteText, lensPath } from './vault-lenses/lens-note.ts';
