// The workflow of a workspace (#3553, docs/design/workspaces.md, "Workflow for each workspace"): whether what an assistant
// changes shows in other places straight away, or after the user has looked. The note itself always has the change. It is
// kept in the workspace's own database, so every program that saves there follows it at once. baseline-guard.mjs reads it.
import { WORKFLOW } from './baseline-guard.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';

/** 'straight': use straight away. 'check': use after I check. */
export const WORKFLOWS = Object.freeze(['straight', 'check']);

export function readWorkflow({ db }) {
  const kept = db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(WORKFLOW);
  return WORKFLOWS.includes(kept) ? kept : 'straight';
}

/** Only for the signed-in user. What waits keeps waiting, and the change is in History. */
export function setWorkflow(studioDb, workflow) {
  if (!WORKFLOWS.includes(workflow)) throw new Refusal('schema', 'Pick one of the ways to work.');
  studioDb.writeImmediate((db) => {
    const before = readWorkflow({ db });
    if (before === workflow) return;
    db.prepare(
      'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    ).run(WORKFLOW, workflow);
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM revisions WHERE table_name = 'workflow'").get();
    logRevision(db, {
      tableName: 'workflow',
      recordId: 'workflow',
      recordRev: n + 1,
      op: n === 0 ? 'insert' : 'update',
      diff: { value: { before, after: workflow } },
    });
  });
}
