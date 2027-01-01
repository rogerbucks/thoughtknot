// Topics that the user marked as Finance (#3584, docs/design/ai-levels.md, "What counts as finance"). All that is in one is
// left out for an AI without Finance, in the same way as a contract (leave-out-views.mjs). The mark isn't on the topic
// itself, which an AI can read and change, but in a line that only the signed-in user reaches.
import { Refusal } from './schema.mjs';
import { logChoices } from './settings-log.mjs';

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
    db.prepare(
      'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    ).run(FINANCE_TOPICS, JSON.stringify(after));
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
