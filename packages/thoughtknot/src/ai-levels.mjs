// How far each AI is trusted, and for which kind of work. The rules are in docs/design/ai-levels.md.
// This is the one place that says what a level may do. Callers ask `mayDo` and never copy the table.
// The door of the workspaces does (space-router.mjs, #3553), which is switched off until step 9.

/** The values that are stored. Anything else, or nothing, counts as untrusted. */
export const LEVELS = Object.freeze(['untrusted', 'trusted', 'secure']);
/** The kinds of work. What an AI says that it is doing is only kept for History. The app works out the kind itself. */
export const JOBS = Object.freeze(['research', 'write', 'tables', 'finance', 'upkeep', 'private']);
/** From least to most. */
export const ANSWERS = Object.freeze(['no', 'ask', 'yes']);

const freezeAll = (table) =>
  Object.freeze(Object.fromEntries(Object.entries(table).map(([k, v]) => [k, Object.freeze(v)])));

/** The most that a level can ever be given. No setting goes above it. */
export const CEILINGS = freezeAll({
  // The app starts this one itself, on this Mac, without a network. It is never a connection from outside.
  secure: { research: 'yes', write: 'ask', tables: 'ask', finance: 'yes', upkeep: 'no', private: 'yes' },
  trusted: { research: 'yes', write: 'yes', tables: 'yes', finance: 'yes', upkeep: 'yes', private: 'no' },
  // Research here is only the topics that the user picked for it, which the scope of the connection checks.
  untrusted: { research: 'yes', write: 'ask', tables: 'no', finance: 'no', upkeep: 'no', private: 'no' },
});

/** What an AI starts with, until the user changes it. */
export const STARTING_JOBS = freezeAll({
  secure: { research: 'yes', write: 'no', tables: 'no', finance: 'ask', upkeep: 'no', private: 'no' },
  trusted: { research: 'yes', write: 'yes', tables: 'yes', finance: 'ask', upkeep: 'ask', private: 'no' },
  untrusted: { research: 'yes', write: 'ask', tables: 'no', finance: 'no', upkeep: 'no', private: 'no' },
});

/** The one kind that must be part of every change. Finance or research alone never lets an AI change something. */
const CHANGES = Object.freeze(['write', 'tables', 'upkeep']);

/** The level that counts. An AI that connects from outside, over MCP, is never secure, because the app didn't start it. */
export function levelOf(stored, origin) {
  if (origin === 'app' && LEVELS.includes(stored)) return stored;
  return origin === 'connection' && stored === 'trusted' ? 'trusted' : 'untrusted';
}

const isSettings = (jobs) =>
  jobs === undefined ||
  (jobs !== null &&
    typeof jobs === 'object' &&
    Object.entries(jobs).every(([job, answer]) => JOBS.includes(job) && ANSWERS.includes(answer)));
const own = (jobs, job) => (jobs && Object.hasOwn(jobs, job) ? jobs[job] : undefined);
const least = (answers) => ANSWERS[Math.min(...answers.map((answer) => ANSWERS.indexOf(answer)))];

/** The answer for each kind of work in the request, or null when it is refused whatever the settings say. */
function answersFor(ai, request, space) {
  const { jobs, action, seenPrivate } = request ?? {};
  const level = levelOf(ai?.level, ai?.origin);
  if (!Array.isArray(space?.levels) || !space.levels.includes(level)) return null;
  // A setting with a name or a value that isn't known may have been meant to forbid something.
  if (!isSettings(ai?.jobs) || !isSettings(space.jobs)) return null;
  if (!Array.isArray(jobs) || jobs.length === 0 || !jobs.every((job) => JOBS.includes(job))) return null;
  if (action === 'change') {
    if (!jobs.some((job) => CHANGES.includes(job))) return null;
    // Private notes are read and never changed. What was seen there must not end up in a note outside them.
    if (jobs.includes('private') || seenPrivate === true) return null;
    if (level === 'secure' && seenPrivate !== false) return null;
  } else if (action !== 'read') return null;
  return new Map(
    jobs.map((job) => [
      job,
      least([CEILINGS[level][job], own(ai?.jobs, job) ?? STARTING_JOBS[level][job], own(space.jobs, job) ?? 'yes']),
    ]),
  );
}

/**
 * May this AI do this? The answer is 'yes', 'ask' (the user decides) or 'no'.
 *
 * @param ai `origin`: 'app' for a model that the app started, 'connection' for one that connects from outside. `level` and
 *   `jobs` as stored. A job that isn't set gets the starting value of the level.
 * @param request `jobs`: every kind of work that the request touches, as the app worked it out. `action`: 'read' or
 *   'change'. `seenPrivate`: whether anything private was in the conversation. A secure AI has to say.
 * @param space What the workspace allows: the `levels` it accepts, and `jobs` where it is stricter. It has to be there.
 */
export function mayDo(ai, request, space) {
  const answers = answersFor(ai, request, space);
  return answers ? least([...answers.values()]) : 'no';
}

/** The kinds of work that the user has to be asked about. Empty when the answer is yes or no. */
export function jobsToAsk(ai, request, space) {
  if (mayDo(ai, request, space) !== 'ask') return [];
  return [...answersFor(ai, request, space)].filter(([, answer]) => answer === 'ask').map(([job]) => job);
}
