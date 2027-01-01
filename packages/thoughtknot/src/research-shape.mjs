// What `research` in a note can hold (#3573). What belongs together is a list of one, which Undo takes as a whole: a
// likelihood never stays without the reason that it was given.
import { Refusal, isPlainObject } from './schema.mjs';

/** The steps, each with how it starts, what the user can make of it, and which of those need no reason. */
export const STEPS = Object.freeze({
  hypothesis: { open: 'untested', results: ['supported', 'refuted', 'inconclusive'], isPlain: [] },
  finding: { open: 'not_checked', results: ['checked', 'withdrawn'], isPlain: ['checked'] },
  thesis: { open: 'draft', results: ['held', 'withdrawn'], isPlain: ['held'] },
});
export const LIKELIHOODS = Object.freeze(['very_unlikely', 'unlikely', 'about_even', 'likely', 'very_likely']);

const MOST_LETTERS = 4000;
const bad = (why) => new Refusal('schema', why);

function needText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw bad(`${name} must be text.`);
  if (value.length > MOST_LETTERS) throw bad(`${name} can hold ${MOST_LETTERS} characters.`);
}

function needOne(value, name, parts) {
  if (!Array.isArray(value) || value.length !== 1 || !isPlainObject(value[0])) throw bad(`${name} is not complete.`);
  const other = Object.keys(value[0]).find((key) => !parts.includes(key));
  if (other) throw bad(`${name} has no "${other}".`);
  if (Number.isNaN(Date.parse(value[0].at))) throw bad(`${name} needs its date.`);
  return value[0];
}

function needVerdict(value, name, { allowed, isPlain = [] }) {
  const one = needOne(value, name, ['is', 'why', 'statement', 'at']);
  if (!allowed.includes(one.is)) throw bad(`${name} must be one of: ${allowed.join(', ')}.`);
  if (typeof one.statement !== 'string') throw bad(`${name} needs the statement that it is about.`);
  if (one.why !== undefined || !isPlain.includes(one.is)) needText(one.why, 'The reason');
}

/** Refuses what is not whole. */
export function needResearch(research) {
  if (!isPlainObject(research) || typeof research.step !== 'string' || !Object.hasOwn(STEPS, research.step)) {
    throw bad(`A step must be one of: ${Object.keys(STEPS).join(', ')}.`);
  }
  const { step, refute, limits, result, likelihood, ...more } = research;
  if (Object.keys(more).length > 0) throw bad(`A step has no "${Object.keys(more)[0]}".`);
  if (refute !== undefined) {
    if (step !== 'hypothesis') throw bad('Only a hypothesis says what would refute it.');
    needText(needOne(refute, '"What would refute it"', ['text', 'at']).text, '"What would refute it"');
  }
  if (limits !== undefined) {
    if (step !== 'finding') throw bad('Only a finding has limitations.');
    needText(limits, 'The limitations');
  }
  const { results, isPlain } = STEPS[step];
  if (result !== undefined) needVerdict(result, 'The result', { allowed: results, isPlain });
  if (likelihood === undefined) return;
  if (step === 'finding') throw bad('A finding has no likelihood.');
  needVerdict(likelihood, 'The likelihood', { allowed: LIKELIHOODS });
}

/** Where an assistant puts what it suggests, and the most notes that can hold a suggestion at one time. */
export const SUGGESTED = 'research_suggested';
export const MOST_SUGGESTED = 50;
/** The parts that can be suggested, in the order in which they are taken over. */
export const SUGGESTABLE = Object.freeze(['step', 'refute', 'result', 'likelihood', 'missing']);

const isText = (value) => typeof value === 'string' && value.trim() !== '' && value.length <= MOST_LETTERS;
const isVerdict = (value, allowed) => isPlainObject(value) && allowed.includes(value.is) && isText(value.why);
const VERDICTS = Object.values(STEPS).flatMap(({ results }) => results);

/** The parts of a suggestion that can be read, or null when there is none. */
export function readSuggestion(given) {
  if (!isPlainObject(given)) return null;
  const fits = {
    step: (value) => typeof value === 'string' && Object.hasOwn(STEPS, value),
    refute: isText,
    result: (value) => isVerdict(value, VERDICTS),
    likelihood: (value) => isVerdict(value, LIKELIHOODS),
    missing: isText,
  };
  const parts = SUGGESTABLE.filter((part) => Object.hasOwn(given, part) && fits[part](given[part]));
  const plain = (value) => (isPlainObject(value) ? { is: value.is, why: value.why } : value);
  return parts.length > 0 ? Object.fromEntries(parts.map((part) => [part, plain(given[part])])) : null;
}

/** Whether all of a suggestion can be read, so that the user sees each part and can take it away. */
export function isWholeSuggestion(given) {
  const read = readSuggestion(given);
  return read !== null && Object.keys(given).every((part) => Object.hasOwn(read, part));
}

/** For a copy in another workspace: the step and its lines, and nothing that the user judged there. */
export function startedAgain({ result: _result, likelihood: _likelihood, ...rest }) {
  return rest;
}
