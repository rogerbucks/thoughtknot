// The store for a command that saves notes: the same encrypted database as the app uses, or none.
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { VaultStore } from './vault-store.mjs';

const MAKE_DATABASE = path.join(import.meta.dirname, 'legacy-migrate.mjs');

/** A command never makes the database itself: the app would then use it, and no longer show the notes in older files. */
export function assertResearchDatabase(vaultRoot) {
  if (hasLocalResearchSqlite(vaultRoot)) return;
  throw new Refusal(
    'not_found',
    `This vault has no encrypted database, and a command needs one. Make it with its key: node "${MAKE_DATABASE}" --vault "${vaultRoot}". Nothing was saved.`,
  );
}

/**
 * Research notes go in `research.sqlite`. Without it, or without its key, the command stops, because the older store
 * would write them as plain files. Private notes can use the older store, which seals each file, but only in a vault that
 * has no database at all: beside one, the app would not find them.
 */
export function openCommandStore({ vaultRoot, zone, ownerRole, autoLockMs = 30 * 60 * 1000 }) {
  if (zone === 'private') {
    if (hasLocalResearchSqlite(vaultRoot) || fs.existsSync(path.join(vaultRoot, 'private.sqlite'))) {
      throw new Refusal(
        'privacy',
        'A command can’t search or add to the private notes of this vault. Open them in ThoughtKnot itself. Nothing was changed.',
      );
    }
    return { store: new VaultStore(vaultRoot, { autoLockMs }), coordinator: null };
  }
  assertResearchDatabase(vaultRoot);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole });
  return { store: new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs }), coordinator };
}
