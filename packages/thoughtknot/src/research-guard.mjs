// Keeps `research` in a note to the user (#3573): what it is a step of, and what they made of it. Many routes write to a
// note, so this watches the table itself, and a route can't forget it. The triggers belong to the open connection.
import { isDeepStrictEqual } from 'node:util';
import { MOST_SUGGESTED, SUGGESTED, isWholeSuggestion, needResearch } from './research-shape.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { whoWrites } from './who-writes.mjs';

/**
 * Whether the user is writing, where they signed in. The window beside an assistant is not enough, because the app can't
 * tell which of the two used it. Nor is a row that says it was written by the user.
 */
export function isByMe() {
  const { kind, isSignedIn } = whoWrites();
  return kind === 'owner' || (kind === 'window' && isSignedIn === true);
}

export function needMe() {
  if (!isByMe()) throw new Refusal('forbidden', 'Only you can change this, in the browser where you signed in.');
}

const parse = (raw) => {
  // Most notes have none. A letter can also be written as its number.
  if (typeof raw === 'string' && !raw.includes('research') && !raw.includes('\\u')) return {};
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return isPlainObject(value) ? value : {};
  } catch {
    return {};
  }
};

/** What a note holds as its step, or undefined. */
export const heldIn = (raw) => parse(raw).research;

/** Whether an entry of the change log changes the step of a note. Tidying never makes one of two such entries. */
export function changesResearch(diffJson) {
  if (!diffJson.includes('research')) return false;
  const diff = JSON.parse(diffJson);
  const one = Array.isArray(diff) && diff.find(({ path }) => path === '/content_json');
  return Boolean(one) && !isDeepStrictEqual(heldIn(one.before), heldIn(one.after));
}

const asRead = (name, value) => {
  const { leaveOut } = whoWrites();
  return leaveOut ? leaveOut({ [name]: value })[name] : value;
};

/** What a note holds that someone else than the user can't change by leaving it out. */
const KEPT = ['research', SUGGESTED];

/**
 * The content that someone else than the user saves, with the step and the suggestion that the note has. They may leave
 * them out, or send back what they read of them. Any other step is left as it is sent, and the guard refuses it.
 */
export function putBack(stored, given) {
  if (isByMe() || !isPlainObject(given)) return given;
  const held = parse(stored);
  let next = given;
  for (const name of KEPT) {
    if (held[name] === undefined || isDeepStrictEqual(next[name], held[name])) continue;
    const isLeftOut = next[name] === undefined || isDeepStrictEqual(next[name], asRead(name, held[name]));
    if (isLeftOut) next = { ...next, [name]: held[name] };
  }
  return next;
}

/** The same for content as text, which stays the very same when there is nothing to put back. */
export function putBackText(stored, text) {
  const held = parse(stored);
  if (KEPT.every((name) => held[name] === undefined)) return text;
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return text;
  }
  const next = putBack(stored, given);
  return next === given ? text : JSON.stringify(next);
}

/** What a note holds as a suggestion, or undefined. */
export const suggestedIn = (raw) => parse(raw)[SUGGESTED];

/** Anyone may suggest. A new suggestion by someone else waits its turn once many notes hold one. */
function checkSuggested(before, after, others, isOn) {
  const [was, now] = [before, after].map(suggestedIn);
  if (now === undefined || isDeepStrictEqual(was, now)) return;
  if (!isWholeSuggestion(now)) {
    throw new Refusal('schema', `"${SUGGESTED}" holds a step, "refute", "result", "likelihood" or "missing", as text.`);
  }
  // With the steps off the user would not see it, and it would still take one of the places.
  if (!isOn) throw new Refusal('forbidden', 'Research steps are off in this workspace. Leave the suggestion out.');
  if (was !== undefined || others < MOST_SUGGESTED) return;
  throw new Refusal('forbidden', `${MOST_SUGGESTED} notes already hold a suggestion. The user looks at those first.`);
}

function check(before, after, others, isOn) {
  if (whoWrites().kind === 'copy') return 0;
  if (!isByMe()) checkSuggested(before, after, others, isOn === 1);
  const [was, now] = [before, after].map(heldIn);
  if (isDeepStrictEqual(was, now)) return 0;
  if (!isByMe()) {
    throw new Refusal(
      'forbidden',
      'Only the user can set or change the research step of a note, in the browser where they signed in. Leave "research" ' +
        `as it is. Put a suggestion in "${SUGGESTED}": {"step", "refute", "result": {"is", "why"}, "likelihood": {"is", "why"}, "missing"}.`,
    );
  }
  if (now !== undefined) needResearch(now);
  return 0;
}

let going = 0;
/** Runs `fn`, which hides a whole note. Anyone may do that, and the links of the note go with it until it is back. */
export function goingWithNote(fn) {
  going += 1;
  try {
    return fn();
  } finally {
    going -= 1;
  }
}

/** A link that the user stands behind is theirs: what it joins, its kind, its reason, and whether it is there. */
function checkLink({ before, after, isSame, isHidden }) {
  if (whoWrites().kind === 'copy' || isByMe()) return 0;
  const [was, now] = [before, after].map(heldIn);
  if (was === undefined && now === undefined) return 0;
  // To hide it with its note, and to bring it back as it was.
  if (isSame && (!isHidden || going > 0)) return 0;
  throw new Refusal(
    'forbidden',
    'The user stands behind this link, so only they can change it or take it away. Suggest another link instead.',
  );
}

/** Puts the guard on an open vault. */
export function guardResearch(db) {
  db.function('tk_research', check);
  db.function('tk_research_link', (before, after, isSame, isHidden) =>
    checkLink({ before, after, isSame: isSame === 1, isHidden: isHidden === 1 }),
  );
  // The others are counted only when a note gets its first suggestion, so no other save reads every note.
  const has = (row) => `CASE WHEN json_valid(${row}.content_json)
    THEN json_type(${row}.content_json, '$.${SUGGESTED}') IS 'object' ELSE 0 END`;
  const count = `(SELECT count(*) FROM main.nodes WHERE deleted_at IS NULL AND id <> NEW.id
    AND CASE WHEN json_valid(content_json) THEN json_type(content_json, '$.${SUGGESTED}') END = 'object')`;
  const others = (isNew) => `CASE WHEN ${isNew} THEN ${count} ELSE 0 END`;
  const isOn = `(SELECT value FROM main.vault_meta WHERE key = 'research_steps') IS 'on'`;
  db.exec(`CREATE TEMP TRIGGER tk_research_new BEFORE INSERT ON main.nodes
      BEGIN SELECT tk_research(NULL, NEW.content_json, ${others(has('NEW'))}, ${isOn}); END;
    CREATE TEMP TRIGGER tk_research_set BEFORE UPDATE OF content_json ON main.nodes
      WHEN NEW.content_json IS NOT OLD.content_json
      BEGIN SELECT tk_research(OLD.content_json, NEW.content_json, ${others(`(${has('NEW')}) AND NOT (${has('OLD')})`)}, ${isOn}); END;
    CREATE TEMP TRIGGER tk_research_link_new BEFORE INSERT ON main.edges
      BEGIN SELECT tk_research_link(NULL, NEW.properties_json, 0, 0); END;
    CREATE TEMP TRIGGER tk_research_link_set BEFORE UPDATE ON main.edges
      BEGIN SELECT tk_research_link(OLD.properties_json, NEW.properties_json,
        OLD.from_id IS NEW.from_id AND OLD.to_id IS NEW.to_id AND OLD.kind IS NEW.kind
          AND OLD.properties_json IS NEW.properties_json,
        OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL); END;`);
}
