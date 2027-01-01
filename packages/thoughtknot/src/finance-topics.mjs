// Topics that the user marked as Finance (#3584, docs/design/ai-levels.md, "What counts as finance"). All that is in one is
// left out for an AI without Finance, in the same way as a contract (leave-out-views.mjs). The mark isn't on the topic
// itself, which an AI can read and change, but in a line that only the signed-in user reaches.
import fs from 'node:fs';
import { Refusal } from './schema.mjs';
import { logChoices } from './settings-log.mjs';
import { deriveSubkeys } from './key-ring.mjs';
import { openEncryptedSqlite } from './sqlite-engine.mjs';

export const FINANCE_TOPICS = 'finance_topics';
/** Notes without a topic of their own are in this one, or in none, so it can't be told what a mark on it would hide. */
export const MAIN_TOPIC = 'workspace-main';

const MARKS = `SELECT value FROM json_each((SELECT value FROM main.vault_meta WHERE key = '${FINANCE_TOPICS}'))`;
const isIn = (one) => `${one} IN (${MARKS})`;
const alsoIn = (column) =>
  `EXISTS (SELECT 1 FROM json_each(${column}, '$.classification.topics') c WHERE ${isIn('c.value')})`;

/** Whether the row `n` of nodes is a marked topic, or is in one. A record can name more topics than the one it is in. */
export const isInFinanceTopic = (n) => `(EXISTS (${MARKS}) AND (${isIn(`${n}.topic`)}
  OR (LOWER(${n}.kind) = 'topics' AND (${isIn(`${n}.id`)} OR ${isIn(`json_extract(${n}.properties_json, '$._legacy_id')`)}))
  OR ${alsoIn(`${n}.content_json`)} OR ${alsoIn(`${n}.properties_json`)}))`;

export function readFinanceTopics({ db }) {
  const kept = db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(FINANCE_TOPICS);
  return kept === undefined ? [] : JSON.parse(kept);
}

const KEEP = 'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';

/** Adds marks to those that are there. It takes none away. */
export function addFinanceTopics(db, ids) {
  const all = [...new Set([...readFinanceTopics({ db }), ...ids])].sort();
  if (all.length > 0) db.prepare(KEEP).run(FINANCE_TOPICS, JSON.stringify(all));
}

/** The mark of a topic that was copied here, with its line in this history. */
export function markCopiedTopic(db, id) {
  addFinanceTopics(db, [id]);
  const title = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck().get(id) ?? id;
  logChoices(db, FINANCE_TOPICS, [{ path: `/${id}`, name: `Finance topic: ${title}`, before: 'No', after: 'Yes' }]);
}

/** Which of the items with these ids are in a marked topic. */
export function financeAmong(db, ids) {
  const sql = `SELECT n.id FROM main.nodes n WHERE n.id IN (SELECT value FROM json_each(?)) AND ${isInFinanceTopic('n')}`;
  return db.prepare(sql).pluck().all(JSON.stringify(ids));
}

/**
 * A backup from before a mark must not show the topic to an AI again. Gives what adds the marks of the notes that are there
 * now to those that take their place. Notes that can't be read now don't stop a restore: it can be what the restore is for.
 */
export function keepingFinanceTopics(dbPath, keyProvider) {
  // Straight to the file: a restore holds it against everyone else, and this is a part of the restore.
  const open = (readonly) => {
    const key = keyProvider.getMasterKey({ createIfMissing: false });
    const { dbKeyHex } = deriveSubkeys(key, 'tier2_research');
    key.fill(0);
    return openEncryptedSqlite(dbPath, dbKeyHex, { readonly });
  };
  let marks = [];
  try {
    if (keyProvider && fs.existsSync(dbPath)) {
      const db = open(true);
      try {
        marks = readFinanceTopics({ db });
      } finally {
        db.close();
      }
    }
  } catch {
    /* nothing to keep */
  }
  return () => {
    if (marks.length === 0) return;
    const db = open(false);
    try {
      addFinanceTopics(db, marks);
    } finally {
      db.close();
    }
  };
}

/** Only for the signed-in user. `topics` are those that are there now, with their names. */
export function setFinanceTopics(studioDb, ids, topics) {
  const isKnown = (id) => id !== MAIN_TOPIC && topics.some((one) => one.id === id);
  if (!Array.isArray(ids) || !ids.every(isKnown)) throw new Refusal('schema', 'Pick from the topics that are here.');
  studioDb.writeImmediate((db) => {
    const before = readFinanceTopics({ db });
    // One that is in the Bin keeps its mark, so that it still has it when it is put back.
    const gone = before.filter((id) => !topics.some((one) => one.id === id));
    const after = [...new Set([...gone, ...ids])].sort();
    const changed = topics.filter(({ id }) => before.includes(id) !== after.includes(id));
    if (changed.length === 0) return;
    db.prepare(KEEP).run(FINANCE_TOPICS, JSON.stringify(after));
    const say = (isMarked) => (isMarked ? 'Yes' : 'No');
    logChoices(
      db,
      FINANCE_TOPICS,
      changed.map(({ id, title }) => ({
        path: `/${id}`,
        name: `Finance topic: ${title}`,
        before: say(before.includes(id)),
        after: say(after.includes(id)),
      })),
    );
  });
}
