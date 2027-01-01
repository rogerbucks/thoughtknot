// What the user changed about an assistant, in the history of each workspace that it is about (#3584): who, from what to
// what, and when. A workspace only hears of its own, so nothing here says that there are others. Only the user reads it.
import { CEILINGS, JOBS, STARTING_JOBS } from './ai-levels.mjs';
import { logChoices } from './settings-log.mjs';

const ORDER = ['no', 'ask', 'yes'];
/** The kinds of work that a connection from outside can ever get, except to read, which is what giving it means. */
export const SETTINGS = JOBS.filter((job) => job !== 'private' && job !== 'research');
const SAID = { no: 'No', ask: 'Ask me', yes: 'Yes' };
const LEVEL = { trusted: 'Trusted', untrusted: 'Not trusted' };
const WORK = {
  write: 'write notes',
  tables: 'make tables',
  finance: 'use finance',
  upkeep: 'run watchers, mail, backups',
};
const LINES = { open: 'Other assistants on this Mac', outside: 'Outside assistants from before' };

/** What a connection may do now, and the most that it can get. */
export const jobsOf = ({ level, jobs }) =>
  Object.fromEntries(
    SETTINGS.map((job) => {
      const most = CEILINGS[level][job];
      const now = jobs[job] ?? STARTING_JOBS[level][job];
      return [job, { now: ORDER[Math.min(ORDER.indexOf(now), ORDER.indexOf(most))], most }];
    }),
  );

const hasIt = (one, code) => Boolean(one?.isOn && one.spaces.includes(code));
const yesNo = (is) => SAID[is ? 'yes' : 'no'];

function changesOfOne(was, now, code) {
  const { id, kind, name } = now ?? was;
  const who = LINES[kind] ?? name;
  const line = (key, what, before, after) => ({ path: `/${id}/${key}`, name: `${who}: ${what}`, before, after });
  const [had, has] = [hasIt(was, code), hasIt(now, code)];
  if (!had && !has) return [];
  const out = [line('access', 'can use this workspace', yesNo(had), yesNo(has))];
  if (!has) return had ? out : [];
  const [jobs, before] = [jobsOf(now), was ? jobsOf(was) : null];
  const level = (one) => (one ? LEVEL[one.level] : '');
  out.push(line('level', 'how far you trust it', level(was), level(now)));
  for (const job of SETTINGS) {
    const since = had ? SAID[before[job].now] : '';
    out.push(line(job, WORK[job], since, SAID[jobs[job].now]));
  }
  const known = (was?.okays ?? []).map((okay) => JSON.stringify(okay));
  for (const okay of (now.okays ?? []).filter((each) => each.code === code && !known.includes(JSON.stringify(each)))) {
    for (const job of okay.jobs) out.push(line(`okay-${job}`, WORK[job] ?? 'read', SAID.ask, 'Yes, for one hour'));
  }
  if (kind === 'outside' && was && was.before.length > now.before.length) {
    out.push(line('before', 'one of them can suggest notes without asking', SAID.yes, SAID.no));
  }
  return out.filter((one) => one.before !== one.after);
}

/** What changed for the workspace with this code between two versions of the sealed list. */
export function accessChanges(before, after, code) {
  const ids = [...new Set([...before.connections, ...after.connections].map(({ id }) => id))];
  const find = (list, id) => list.connections.find((one) => one.id === id);
  const takes = (list) => Boolean(list.spaces.find((one) => one.code === code)?.levels.includes('untrusted'));
  const isOpen = { path: '/strangers', name: "Takes assistants that you don't trust" };
  return [
    ...(takes(before) === takes(after)
      ? []
      : [{ ...isOpen, before: yesNo(takes(before)), after: yesNo(takes(after)) }]),
    ...ids.flatMap((id) => changesOfOne(find(before, id), find(after, id), code)),
  ];
}

/** A key from before that was ended is not in the sealed list, so what that changed is said here. */
export async function logEnded({ run, onFault = () => {} }, code, { id, name }) {
  const line = { path: `/${id}/access`, name: `${name}: can use this workspace`, before: SAID.yes, after: SAID.no };
  try {
    await run(code, (db) => db.writeImmediate((raw) => logChoices(raw, 'assistants', [line])));
  } catch (err) {
    onFault(err);
  }
}

/** Call it after the change is saved. A workspace that can't be opened now has no line of it, and the change counts. */
export async function logAccess({ run, onFault = () => {} }, before, after) {
  for (const { code } of after.spaces) {
    const changes = accessChanges(before, after, code);
    if (changes.length === 0) continue;
    try {
      await run(code, (db) => db.writeImmediate((raw) => logChoices(raw, 'assistants', changes)));
    } catch (err) {
      onFault(err);
    }
  }
}
