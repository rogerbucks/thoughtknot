// Opens a challenge with each link that speaks against a note (#3573, research-challenges.mjs). Many routes make links, so
// this watches the table itself, and a route can't forget it. The triggers belong to the open connection, and only take
// note of what happened. What it comes to is written in the change log just before the change is saved.
import crypto from 'node:crypto';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { heldIn, isByMe } from './research-guard.mjs';
import { isMyLink } from './research-mine.mjs';
import { whoWrites } from './who-writes.mjs';

/** What the entries are filed under in the change log. */
export const CHALLENGES = 'challenges';
const whyOf = (props) => (typeof props?.why === 'string' ? props.why : '');
const parse = (raw) => JSON.parse(raw || '{}');

/** Before the switch was ever used there is nothing to look after. Once it was, a warning shows also with the steps off. */
export const hasMarks = (db) =>
  Boolean(db.prepare("SELECT 1 FROM vault_meta WHERE key = 'research_steps'").pluck().get());

/** Evidence for a hypothesis that the user refuted speaks against that, as much as what contradicts a statement. */
export function speaksAgainst(kind, toContent) {
  if (kind === 'contradicts') return true;
  return kind === 'supports' && heldIn(toContent)?.result?.[0]?.is === 'refuted';
}

/** `isMe`: whether the user says this, where they signed in. An entry by anyone else says nothing of how it stands. */
export function logChallenge(db, { note, ...diff }, { isMe = true } = {}) {
  const isAssistant = !isMe && whoWrites().kind === 'assistant';
  const other = isAssistant ? { actorKind: 'ai', actorId: 'mcp' } : { actorKind: 'system', actorId: 'research' };
  logRevision(db, {
    ...{ txId: `challenge/${crypto.randomUUID()}`, recordRev: 1, tableName: CHALLENGES, recordId: note, op: 'batch' },
    ...{ diff, recordedAt: nowUtcZ(), source: 'host' },
    ...(isMe ? { actorKind: 'human', actorId: 'human' } : other),
  });
}

/** What a link says against the note that it goes to, or null. */
export function againstBy(db, { id, kind: link, from_id: from, to_id: note, properties_json: props }) {
  const read = db.prepare('SELECT title, content_json FROM nodes WHERE id = ?');
  const [source, about] = [read.get(from), read.get(note)];
  if (!source || !about || !speaksAgainst(link, about.content_json)) return null;
  return {
    ...{ kind: 'open', note, id, link, from, source: source.title, statement: about.title, why: whyOf(parse(props)) },
  };
}

/** Opens what has none yet: links from before the steps were used, by an older app, or in notes that were copied here. */
export function openMissing(db) {
  if (!hasMarks(db)) return;
  const rows = db.prepare(
    `SELECT e.* FROM edges e JOIN nodes f ON f.id = e.from_id AND f.deleted_at IS NULL
       JOIN nodes t ON t.id = e.to_id AND t.deleted_at IS NULL
     WHERE e.kind IN ('contradicts', 'supports') AND e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM revisions r
       WHERE r.table_name = '${CHALLENGES}' AND r.record_id = e.to_id AND json_extract(r.diff_json, '$.id') = e.id)`,
  );
  for (const edge of rows.all()) {
    const found = againstBy(db, edge);
    if (found) logChallenge(db, found, { isMe: isMyLink(db, edge) });
  }
}

const waiting = new WeakMap();

/** Writes what the links of this change come to, as the last thing before it is saved. */
export function settleChallenges(db) {
  const all = waiting.get(db)?.splice(0) ?? [];
  if (all.length === 0 || !hasMarks(db)) return;
  const isMe = isByMe();
  const last = db
    .prepare(
      `SELECT json_extract(diff_json, '$.kind') FROM revisions WHERE table_name = '${CHALLENGES}' AND record_id = ?
         AND json_extract(diff_json, '$.id') = ? ORDER BY rev_id DESC LIMIT 1`,
    )
    .pluck();
  const isHere = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL');
  for (const { change, edge, was, title } of all) {
    if (change === 'lost') {
      const isThere = db.prepare('SELECT 1 FROM nodes WHERE id = ?').get(edge.from_id);
      if (isThere)
        logChallenge(db, { kind: 'lost', note: edge.from_id, cause: edge.to_id, title, gone: was }, { isMe: false });
      continue;
    }
    const now = last.get(edge.to_id, edge.id);
    // The user who takes the link itself away has looked at it. Hidden with one of its notes, by whatever way, it says
    // nothing new.
    if (change === 'taken') {
      const isAlone = [edge.from_id, edge.to_id].every((id) => isHere.get(id));
      if (isMe && now && isAlone) logChallenge(db, { kind: 'taken', note: edge.to_id, id: edge.id });
      continue;
    }
    const [before, after] = [parse(was), parse(edge.properties_json)];
    const isSame = whyOf(before) === whyOf(after) && Boolean(before.research) === Boolean(after.research);
    if ((change === 'changed' && isSame && now) || (change === 'back' && now && now !== 'taken')) continue;
    const found = againstBy(db, edge);
    if (found) logChallenge(db, found, { isMe });
  }
}

/** The change was not saved after all. */
export const forgetChallenges = (db) => void waiting.get(db)?.splice(0);

/** Watches the links of an open vault. */
export function guardChallenges(db) {
  const all = [];
  waiting.set(db, all);
  db.function('tk_link', { varargs: true }, (change, edge, was, title) => {
    // A copy is half there until the end, and openMissing looks at it then.
    if (whoWrites().kind !== 'copy') all.push({ change, edge: JSON.parse(edge), was, title });
    return 0;
  });
  const COLUMNS = ['id', 'kind', 'from_id', 'to_id', 'properties_json', 'deleted_at'];
  const row = (name) => `json_object(${COLUMNS.map((one) => `'${one}', ${name}.${one}`).join(', ')})`;
  const isOne = (name) => `${name}.kind IN ('contradicts', 'supports')`;
  const gone = '(SELECT deleted_at FROM main.nodes WHERE id = OLD.to_id)';
  db.exec(`CREATE TEMP TRIGGER tk_link_new AFTER INSERT ON main.edges
      WHEN ${isOne('NEW')} AND NEW.deleted_at IS NULL
      BEGIN SELECT tk_link('new', ${row('NEW')}, NULL, NULL); END;
    CREATE TEMP TRIGGER tk_link_set AFTER UPDATE ON main.edges
      WHEN ${isOne('NEW')} AND NEW.deleted_at IS NULL AND OLD.deleted_at IS NULL
      BEGIN SELECT tk_link('changed', ${row('NEW')}, OLD.properties_json, NULL); END;
    CREATE TEMP TRIGGER tk_link_taken AFTER UPDATE ON main.edges
      WHEN ${isOne('OLD')} AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
      BEGIN SELECT tk_link('taken', ${row('OLD')}, NULL, NULL); END;
    CREATE TEMP TRIGGER tk_link_back AFTER UPDATE ON main.edges
      WHEN ${isOne('NEW')} AND NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL
      BEGIN SELECT tk_link('back', ${row('NEW')}, NULL, NULL); END;
    CREATE TEMP TRIGGER tk_link_lost BEFORE DELETE ON main.edges
      WHEN OLD.kind = 'rests_on' AND json_extract(OLD.properties_json, '$.research') IS NOT NULL
        AND ${gone} IS NOT NULL AND (OLD.deleted_at IS NULL OR OLD.deleted_at >= ${gone})
      BEGIN SELECT tk_link('lost', ${row('OLD')}, ${gone}, (SELECT title FROM main.nodes WHERE id = OLD.to_id)); END;`);
}
