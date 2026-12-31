// What the user can do with a whole workspace, and what the app does to one while nobody else uses it (#3553): archive it,
// open it again, update it, and look whether it is well again.
import { Refusal } from './schema.mjs';
import { backUpSpace } from './space-backup.mjs';
import { changeSpaceState, findSpace, requireSpaceList, runAlone } from './space-list.mjs';
import { mendSwap } from './space-swap.mjs';
import { openSpace, tellSpace } from './spaces.mjs';
import { getLatestSchemaVersion } from './sqlite-engine.mjs';

const isNotDone = (fn) => {
  try {
    return fn();
  } catch (err) {
    // Nothing was changed, so the workspace goes back to the state that it had.
    err.isUnchanged = true;
    throw err;
  }
};

/** Brings the format of one workspace up to date. The database does that in one save, and keeps a copy from before. */
export const updateSpace = (app, code, { waitMs } = {}) =>
  runAlone(app, code, { during: 'updating', waitMs }, () =>
    isNotDone(() => {
      openSpace({ ...app, code, isAlone: true, mayUpdate: true, mayNote: true }).close();
      return { format: getLatestSchemaVersion() };
    }),
  );

/** Refuses when the database itself is damaged. */
export function assertWhole({ db }) {
  if (db.pragma('integrity_check', { simple: true }) !== 'ok')
    throw new Refusal('corrupt', 'The notes of this workspace are damaged. Put a backup in their place.');
}

/** For one that is up for repair: when its notes open and are whole, it is ready again. */
export const checkSpace = (app, code, { waitMs } = {}) =>
  runAlone(app, code, { during: 'updating', waitMs }, () =>
    isNotDone(() => {
      if (!findSpace(requireSpaceList(app), code).first) mendSwap(app.spacesRoot, code);
      const space = openSpace({ ...app, code, isAlone: true, readonly: true, anyFormat: true });
      try {
        assertWhole(space.db);
      } finally {
        space.close();
      }
    }),
  );

/**
 * Archives a workspace. No assistant keeps it. Its last backup is made first, and without one it isn't archived, because
 * it is not in the way of anybody after that. The first one is backed up by the job, archived or not.
 */
export function archiveSpace(app, code, { backupRoot }) {
  const entry = findSpace(requireSpaceList(app), code);
  if (!entry.first) {
    const { ok, reason } = backUpSpace(app, entry, { backupRoot });
    if (!ok) throw new Refusal('precondition', `It was not archived, because it could not be backed up: ${reason}`);
  }
  const archived = changeSpaceState(app, code, { from: 'ready', to: 'archived' });
  tellSpace(app, code);
  return archived;
}

export const reopenSpace = (app, code) => changeSpaceState(app, code, { from: 'archived', to: 'ready' });
