// The reasons of a note (#3457): why it says what it says, kept inside the note itself. So a reason has the same history,
// the same baseline and the same privacy as its note, and it can't be left behind when the note goes somewhere.
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Refusal, isPlainObject } from './schema.mjs';
import { whoWrites } from './who-writes.mjs';

const PARTS = ['words', 'why', 'matters', 'from', 'quote', 'tag', 'affects', 'ruled_out'];
/** What an assistant may say of how sure it is. That something is confirmed, only the app can say. */
const TAGS = ['estimate', 'unknown', 'blocked'];
const MOST_LETTERS = 4000;
const MOST = 200;

export const REASONS_SCHEMA = Object.freeze({
  type: 'array',
  description:
    'Optional. How you got here, in your own words: one entry for each line that a reader may question. Add to them, and ' +
    'send an entry for the same words again to replace it. The user sees each one beside the line that it explains.',
  items: {
    type: 'object',
    required: ['why'],
    properties: {
      words: { type: 'string', description: 'The words of the note that this explains, copied exactly. Leave it out for the whole note.' }, // prettier-ignore
      why: { type: 'string', description: 'Why the note says this.' },
      matters: { type: 'string', description: 'Whether it matters, and to which decision.' },
      from: {
        type: 'string',
        description: 'Where it came from. Name the source, with a link: [name](https://…) or [title](tk:note/ID).',
      },
      quote: {
        type: 'string',
        description:
          'The words of that source which say it, copied exactly. The app looks for them in the saved note or reference ' +
          'that "from" links to, and only then shows Confirmed. So save a web page or a file first, and link to it.',
      },
      tag: {
        type: 'string',
        enum: TAGS,
        description:
          'Only when no source says it: "estimate" (say how in "why"), "unknown", or "blocked" (say in "why" what to try next).',
      },
      affects: { type: 'string', description: 'What else changes when this does.' },
      ruled_out: { type: 'string', description: 'What was looked at and left out, and why.' },
    },
  },
});

/** The same words of the same note always have the same id, so an entry that is sent again replaces the first. */
const idFor = (words) => `r-${crypto.createHash('sha256').update(words).digest('hex').slice(0, 16)}`;

function readReason(given) {
  if (!isPlainObject(given)) throw new Refusal('schema', 'Each of the reasons must be an object.');
  const out = {};
  for (const part of PARTS) {
    const text = given[part];
    if (text === undefined || text === null) continue;
    if (typeof text !== 'string') throw new Refusal('schema', `"${part}" of a reason must be text.`);
    if (text.length > MOST_LETTERS) {
      throw new Refusal('schema', `"${part}" of a reason can hold ${MOST_LETTERS} characters.`);
    }
    if (text.trim()) out[part] = text.trim();
  }
  if (out.tag && !TAGS.includes(out.tag)) {
    throw new Refusal('schema', `"tag" of a reason must be ${TAGS.join(', ')}. The app works out what is confirmed.`);
  }
  if (!out.why) throw new Refusal('schema', 'A reason must say why.');
  return out;
}

/** Whether a reason names something that the assistant who is writing can't read. Who can't be asked can't read it. */
function isKeptFrom(reason) {
  const text = JSON.stringify(reason ?? null);
  if (!/tk:/i.test(text)) return false;
  const { leaveOut } = whoWrites();
  return !leaveOut || JSON.stringify(leaveOut(reason)) !== text;
}

/** Where a reason that was sent goes. One that this assistant can't read stays, and the new one goes beside it. */
function placeFor(reasons, words) {
  let id = idFor(words);
  while (Object.hasOwn(reasons, id) && isKeptFrom(reasons[id])) id = idFor(`${id} ${words}`);
  return id;
}

/** The part of a note's record that holds its reasons, with those that an assistant sent added. */
export function withReasons(record, given) {
  if (given === undefined) return {};
  if (!Array.isArray(given)) throw new Refusal('schema', 'reasons must be a list.');
  const reasons = isPlainObject(record?.reasons) ? { ...record.reasons } : {};
  for (const one of given.map(readReason)) reasons[placeFor(reasons, one.words ?? '')] = one;
  if (Object.keys(reasons).length > MOST) throw new Refusal('schema', `A note can hold ${MOST} reasons.`);
  return { reasons };
}

/** A record as text, also with words before it. What can't be read as one, such as a text cut short, ends at its reasons. */
function textWithoutHidden(text) {
  const at = text.search(/\\*"(?:reasons|research|research_suggested)\\*"\s*:/);
  if (at < 0 || !/tk:hidden/i.test(text)) return text;
  const start = /(?:^|\n)\s*(?=[[{])/.exec(text);
  try {
    const from = start.index + start[0].length;
    return `${text.slice(0, from)}${JSON.stringify(leaveOutHidden(JSON.parse(text.slice(from))))}`;
  } catch {
    return `${text.slice(0, at)}…`;
  }
}

const isHidden = (one) => /tk:hidden/i.test(JSON.stringify(one ?? null));

/**
 * An answer to an assistant without the reasons, and the parts of a step, that name something it can't read. The rest could give
 * away what the source says, so all of it goes.
 */
export function leaveOutHidden(value) {
  if (Array.isArray(value)) return value.map(leaveOutHidden);
  if (typeof value === 'string') return textWithoutHidden(value);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => {
      if (!ABOUT.includes(key) || !isPlainObject(one)) return [key, leaveOutHidden(one)];
      return [key, Object.fromEntries(Object.entries(one).filter(([, reason]) => !isHidden(reason)))];
    }),
  );
}

const parse = (raw) => {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
};

/** The reasons that a note holds, by their ids. */
export function reasonsIn(raw) {
  const { reasons } = parse(raw) ?? {};
  return isPlainObject(reasons) ? reasons : {};
}

/** What is said about a note, kept inside it: its reasons, and its step in research with what anyone suggests for that. */
const ABOUT = ['reasons', 'research', 'research_suggested'];

/** The content of a note as text with only its own words, so without its reasons and its step in research. */
export function withoutReasons(raw) {
  const content = parse(raw);
  if (!content || !ABOUT.some((part) => Object.hasOwn(content, part))) return raw;
  return JSON.stringify(Object.fromEntries(Object.entries(content).filter(([part]) => !ABOUT.includes(part))));
}

/**
 * The reasons that a change takes out, or that it writes over while the assistant can't read them. One that it can read
 * may be sent again with another source than before.
 */
export function reasonsLost(before, after) {
  const [was, now] = [before, after].map(reasonsIn);
  const isSame = (id) => isDeepStrictEqual(was[id], now[id]);
  return Object.entries(was)
    .filter(([id, one]) => !Object.hasOwn(now, id) || (!isSame(id) && isKeptFrom(one)))
    .map(([, one]) => one);
}
