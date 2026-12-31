// How good the evidence of a note is, on the screen (#3457). The app looked for the exact words in the saved source. What
// it found stands beside each reason, and the weakest one says how sure the whole is.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('evidence', {
  blocked: 'Blocked. The reason says what to try next.',
  confirmed: 'Confirmed. The exact words are in {title}, which you checked.',
  count: 'Confidence: {level}. {count} of {all} confirmed.',
  cut: 'Not sure. Only the start of {title} can be searched.',
  estimate: 'An estimate.',
  found: 'Found in {title}, which you have not checked yet.',
  gone: 'The source is no longer here.',
  high: 'high',
  low: 'low',
  medium: 'medium',
  missing: 'Not found. {title} does not have these words now.',
  none: 'No source was given.',
  nothing: 'Confidence: low. No source was given for these words.',
  outside: 'The source is not saved here, so the app can not check it.',
  unknown: 'Unknown. It needs more research.',
  unquoted: 'It names {title}, but not the exact words.',
});

const LEVELS = ['low', 'medium', 'high'];
const SIGNS = { high: '✓', medium: '~', low: '?' };

function line(doc, level, text) {
  const out = mk(doc, 'p', `tk-ev is-${level}`);
  const sign = mk(doc, 'span', 'tk-ev-sign', SIGNS[level]);
  sign.setAttribute('aria-hidden', 'true');
  const words = mk(doc, 'span', '', text);
  words.dir = 'auto';
  out.append(sign, words);
  return out;
}

/** What the app found for one reason. */
export function drawEvidence(doc, found) {
  if (!found || !LEVELS.includes(found.sure)) return [];
  return [line(doc, found.sure, say(found.state, { title: found.source?.title ?? '' }))];
}

/** How sure these reasons make it: as sure as the weakest one. */
export function drawConfidence(doc, list) {
  const known = list.filter(Boolean);
  if (known.length === 0) return [];
  const level = LEVELS.find((one) => known.some(({ sure }) => sure === one)) ?? LEVELS[0];
  const number = (n) => region().number(n);
  const count = known.filter(({ state }) => state === 'confirmed').length;
  return [line(doc, level, say('count', { level: say(level), count: number(count), all: number(known.length) }))];
}

/** A change of words that came with no source at all. */
export const drawNoTrace = (doc) => line(doc, 'low', say('nothing'));

/** Reads what the app finds for these notes, when it wasn't read since the notes were. Then it draws them again. */
export async function askEvidence(ctx, ids, again) {
  const { why, nodes } = ctx.local;
  const key = [...ids].sort().join(' ');
  if (!ctx.userApi() || ids.length === 0 || (why.askedOf === nodes && why.askedFor === key)) return;
  Object.assign(why, { askedOf: nodes, askedFor: key });
  const body = { notes: ids.slice(0, 200) };
  const found = await ctx
    .userApi()(`${ctx.coreBase()}/places/evidence`, { method: 'POST', body })
    .catch(() => null);
  // The next time that the note is drawn it asks again.
  if (!found && why.askedFor === key) why.askedOf = null;
  if (!found || ctx.local.nodes !== nodes || why.askedFor !== key) return;
  if (JSON.stringify(found.notes) === JSON.stringify(why.evidence)) return;
  why.evidence = found.notes;
  again();
}
