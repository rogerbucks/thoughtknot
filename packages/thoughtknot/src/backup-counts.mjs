// How much a vault holds, so that a restored backup can be compared with what was backed up (#3537). Counts only.
import { queryStoredFileRefs } from './stored-files.mjs';

export function countVault(studioDb) {
  const count = (from) => studioDb.db.prepare(`SELECT count(*) AS n FROM ${from}`).get().n;
  return {
    notes: count('nodes WHERE deleted_at IS NULL'),
    drawings: count('ink_strokes WHERE deleted_at IS NULL'),
    files: queryStoredFileRefs(studioDb).length + count('blobs'),
    history: count('revisions'),
  };
}
