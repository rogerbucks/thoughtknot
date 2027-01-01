// What a note is a step of in research (#3573), at the top of its Evidence panel: a hypothesis, a finding or a thesis, what
// the user makes of it, how likely it is, and how good the app finds the evidence.

import { renderMarkdownBody } from './markdown-body.js';
import { canBePrivate, drawPrivateStep, privateRow } from './note-research-private.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('researchStep', {
  changedSince: 'The saved words changed since you began typing: “{words}”. Saving replaces them.',
  noWords: '(no words)',
  hypothesis: 'Hypothesis',
  finding: 'Finding',
  thesis: 'Thesis',
  plain: 'Just a note',
  hypothesisHint: 'A statement to test',
  findingHint: 'What was seen or measured',
  thesisHint: 'What you hold, and why',
  plainHint: 'Its step is taken away',
  ask: 'What is this note?',
  change: 'Change what this note is',
  untested: 'Untested',
  testing: 'Testing',
  supported: 'Supported',
  refuted: 'Refuted',
  inconclusive: 'Inconclusive',
  not_checked: 'Not checked',
  checked: 'Checked',
  withdrawn: 'Withdrawn',
  draft: 'Draft',
  held: 'Held',
  very_unlikely: 'Very unlikely',
  unlikely: 'Unlikely',
  about_even: 'About even',
  likely: 'Likely',
  very_likely: 'Very likely',
  very_unlikelyHint: 'Under 20%',
  unlikelyHint: '20% to 44%',
  about_evenHint: '45% to 55%',
  likelyHint: '56% to 80%',
  very_likelyHint: 'Over 80%',
  on: '{state}, {day}',
  stale: 'The statement changed since. On {day} you said {state} of: {statement}',
  recheck: 'Look at it again, and say what you make of it now.',
  refute: 'What would refute it',
  refuteAsk: 'What would show that this is wrong?',
  addRefute: 'Say what would refute it',
  limits: 'Limitations',
  limitsAsk: 'What does this finding not cover?',
  addLimits: 'Say what it does not cover',
  likelihood: 'How likely it is',
  likelihoodAsk: 'How likely is it that this is true?',
  addLikelihood: 'Say how likely it is',
  whyLikely: 'Why, and what would change your mind?',
  settle: 'Settle this',
  settleAsk: 'What does the evidence show?',
  check: 'Mark as checked',
  hold: 'Hold this thesis',
  withdraw: 'Withdraw',
  withdrawAsk: 'Why do you withdraw it?',
  reopen: 'Open it again',
  suggestion: 'Suggested, and not yours until you take it over',
  suggestStep: 'Make it a {what}',
  suggestRefute: 'What would refute it: {what}',
  suggestResult: 'Result: {what}. {why}',
  suggestLikelihood: 'Likelihood: {what}. {why}',
  suggestMissing: 'Evidence still missing: {what}',
  takeOver: 'Use it',
  takeOverFor: 'Use it: {what}',
  drop: 'Dismiss',
  dropFor: 'Dismiss: {what}',
  changesResearch:
    'A private note speaks about this. These buttons change the research note, which assistants can read.',
  revise: 'Revise in a new note',
  reason: 'The reason',
  edit: 'Edit',
  editFor: 'Edit: {part}',
  save: 'Save',
  back: 'Back',
  saved: 'Saved.',
  revised:
    'The new draft is open, with your words and evidence. What an assistant added stays with the older one, which is held until you hold this one.',
  low: 'Confidence: low.',
  medium: 'Confidence: medium.',
  high: 'Confidence: high.',
  nothing: 'There is no evidence yet.',
  note: '“{title}” did not come out as supported or checked.',
  noteLess: '“{title}” is not checked by you.',
  whyReason: 'Not every reason in the note is confirmed.',
  against: 'Something contradicts it.',
  all: 'All that it rests on is checked.',
  earlier: 'Earlier',
});

const STEPS = ['hypothesis', 'finding', 'thesis'];
const LIKELY = ['very_likely', 'likely', 'about_even', 'unlikely', 'very_unlikely'];
const SETTLED = ['supported', 'refuted', 'inconclusive'];
const LONGEST = 4000;
const dayOf = (at) => region().dayOfInstant(at);

/** The step and where it stands, for the line under the title. */
export const stepWords = ({ step }) => (step ? [say(step.step), say(step.state)] : []);

/** A box for some lines of text, with its name. */
export function field(doc, name, { value = '', key }) {
  const label = mk(doc, 'label', 'tk-why-field');
  const box = mk(doc, 'textarea', 'tk-nm-input');
  Object.assign(box, { value, rows: 4, maxLength: LONGEST });
  box.setAttribute('dir', 'auto');
  box.dataset.k = key;
  label.append(mk(doc, 'span', '', name), box);
  return { label, box };
}

/**
 * A form in the panel: one choice, when `choices` are given, and one text. `send` gets both. What was typed is there again
 * until it is saved.
 */
function form(it, { key, title, choices = null, text, was = {}, mayBePrivate = false, send }) {
  const { ctx, body, redraw } = it;
  const asks = mayBePrivate && canBePrivate(it);
  const { drafts } = asks ? it.private : it;
  const { doc } = ctx;
  const id = `${it.note.id} ${key}`;
  const draft = drafts.get(id);
  const given = { is: null, text: '', isPrivate: asks, from: was.text ?? '', ...was, ...draft };
  body.textContent = '';
  body.append(menuHeading(doc, title));
  const keep = () => {
    drafts.set(id, { ...given });
    go.disabled = !given.text.trim() || (choices !== null && !given.is);
  };
  if (choices) {
    const list = mk(doc, 'div', 'tk-research-choices');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', title);
    const drawChoices = () => {
      list.textContent = '';
      for (const one of choices) {
        const run = () => {
          given.is = one;
          drawChoices();
          keep();
          list.querySelector?.(`[data-k="research-is-${one}"]`)?.focus?.();
        };
        const hint = LIKELY.includes(one) ? say(`${one}Hint`) : null;
        list.append(menuRow(doc, { key: `research-is-${one}`, label: say(one), hint, checked: given.is === one, run }));
      }
    };
    drawChoices();
    body.append(list);
  }
  const { label, box } = field(doc, text, { value: given.text, key: 'research-text' });
  const press = async () => {
    if (go.disabled) return;
    const door = given.isPrivate ? it.private : it;
    await door.save(async () => {
      await send({ is: given.is, text: given.text.trim() }, door);
      drafts.delete(id);
    }, say('saved'));
  };
  const go = barButton(doc, { key: 'research-text-save', label: say('save'), text: say('save'), cls: 'is-main', run: press }); // prettier-ignore
  box.addEventListener('input', () => {
    given.text = box.value;
    keep();
  });
  go.disabled = !given.text.trim() || (choices !== null && !given.is);
  const row = mk(doc, 'div', 'tk-research-do');
  row.append(go, barButton(doc, { key: 'research-text-back', label: say('back'), text: say('back'), run: redraw }));
  const changed = changedSince(doc, draft, was.text ?? '');
  body.append(...changed, label, ...(asks ? [privateRow(doc, given, keep)] : []), row);
  (choices ? body.querySelector?.('.tk-research-choices button') : box)?.focus?.();
}

/**
 * A draft can be days old. When the saved words changed since it was begun, they are shown, so that saving it does not
 * replace them without a word.
 */
export function changedSince(doc, draft, saved) {
  if (draft?.from === undefined || draft.from === saved) return [];
  const words = mk(doc, 'p', 'tk-nm-note', say('changedSince', { words: saved || say('noWords') }));
  words.dir = 'auto';
  return [words];
}

function chooseStep(it) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  const set = (step) => () => it.save(() => it.change({ step }), say('saved'));
  const row = (one, step) =>
    menuRow(doc, { key: `research-step-${one}`, label: say(one), hint: say(`${one}Hint`), checked: found.step ? found.step.step === one : undefined, run: set(step) }); // prettier-ignore
  body.append(menuHeading(doc, say('ask')), ...STEPS.map((one) => row(one, one)));
  if (found.step) body.append(row('plain', null));
}

/** A line of the step with its name, and a way to change it, or only the way to add it. */
function part(it, { name, add, value, edit }) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  if (!value && !found.canChange) return;
  if (!value) return void body.append(menuRow(doc, { key: `research-${add}`, label: say(add), run: edit }));
  const box = mk(doc, 'div', 'tk-research-part');
  const text = mk(doc, 'p', '', value);
  text.dir = 'auto';
  box.append(mk(doc, 'span', 'tk-nm-note', say(name)), text);
  const label = say('editFor', { part: say(name) });
  if (found.canChange) box.append(barButton(doc, { key: `research-${add}`, label, text: say('edit'), run: edit }));
  body.append(box);
}

const withWhy = ({ is, why }) => [say(is), why].filter(Boolean).join('. ');

function drawLines(it) {
  const { step } = it.found;
  const write = (key, was) => () =>
    form(it, {
      ...{ key, title: say(key), text: say(`${key}Ask`), was: { text: was ?? '' } },
      send: ({ text }) => it.change({ [key]: text }),
    });
  if (step.step === 'hypothesis') {
    const edit = write('refute', step.refute?.text);
    part(it, { name: 'refute', add: 'addRefute', value: step.refute?.text, edit });
  }
  if (step.step === 'finding') part(it, { name: 'limits', add: 'addLimits', value: step.limits, edit: write('limits', step.limits) }); // prettier-ignore
  // Once it is settled or withdrawn, how likely it was is among the earlier ones.
  if (step.step === 'finding' || [...SETTLED, 'withdrawn'].includes(step.state)) return;
  const now = step.likelihood?.isOfNow ? step.likelihood : null;
  const edit = () =>
    form(it, {
      ...{ key: 'likelihood', title: say('likelihoodAsk'), choices: LIKELY, text: say('whyLikely') },
      was: { is: now?.is ?? null, text: now?.why ?? '' },
      mayBePrivate: true,
      send: ({ is, text }, door) => door.change({ likelihood: { is, why: text } }),
    });
  part(it, { name: 'likelihood', add: 'addLikelihood', value: now && withWhy(now), edit });
}

/** What the user can do next with the step. The first one is the usual way on. */
function drawNext(it) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  if (!found.canChange) return;
  const { step, state } = found.step;
  const row = mk(doc, 'div', 'tk-research-do');
  const add = (key, run, cls = '') => row.append(barButton(doc, { key: `research-${key}`, label: say(key), text: say(key), cls, run })); // prettier-ignore
  const result = (given) => it.change({ result: given });
  const plain = (is) => () => it.save(() => result({ is }), say('saved'));
  const isOpen = ['untested', 'testing', 'not_checked', 'draft'].includes(state);
  if (isOpen && step === 'hypothesis') {
    const send = ({ is, text }, door) => door.change({ result: { is, why: text } });
    add('settle', () => form(it, { key: 'settle', title: say('settleAsk'), choices: SETTLED, text: say('reason'), mayBePrivate: true, send }), 'is-main'); // prettier-ignore
  }
  if (isOpen && step === 'finding') add('check', plain('checked'), 'is-main');
  if (isOpen && step === 'thesis') add('hold', plain('held'), 'is-main');
  if (state === 'held') add('revise', () => it.revise(say('revised')));
  if (step !== 'hypothesis' && state !== 'withdrawn' && state !== 'draft') {
    const send = ({ text }, door) => door.change({ result: { is: 'withdrawn', why: text } });
    add('withdraw', () =>
      form(it, { key: 'withdraw', title: say('withdrawAsk'), text: say('reason'), mayBePrivate: true, send }),
    );
  }
  if (!isOpen) add('reopen', () => it.save(() => result(null), say('saved')));
  body.append(row);
  // These save in Research, with no question of whether the reason is private.
  if (canBePrivate(it) && (!isOpen || step !== 'hypothesis'))
    body.append(mk(doc, 'p', 'tk-nm-note', say('changesResearch')));
}

function drawEarlier({ ctx, body, found }) {
  const { doc } = ctx;
  if (found.earlier.length === 0) return;
  const box = mk(doc, 'details', 'tk-why-more');
  const top = mk(doc, 'summary', '', say('earlier'));
  top.dataset.k = 'research-earlier';
  const list = mk(doc, 'ul', 'tk-research-earlier');
  for (const one of found.earlier) {
    const state = say(one.part === 'refute' ? 'refute' : one.is);
    const line = mk(doc, 'li', '', say('on', { state, day: dayOf(one.at) }));
    line.dir = 'auto';
    const words = one.why ?? one.text;
    if (words) line.append(renderMarkdownBody(doc, words, 'tk-why-words'));
    list.append(line);
  }
  box.append(top, list);
  body.append(box);
}

const WHYS = { nothing: 'nothing', reason: 'whyReason', against: 'against', all: 'all' };
function confidenceWords({ level, why, title = '' }) {
  const because = why === 'note' ? say(level === 'low' ? 'note' : 'noteLess', { title }) : say(WHYS[why]);
  return `${say(level)} ${because}`;
}

/**
 * Draws the step of a note, or asks what the note is. `it` has the screen, the note, what was read of it, the panel's body,
 * and how to save, to change the step and to draw the panel again.
 */
const SUGGESTS = {
  step: (value) => say('suggestStep', { what: say(value) }),
  refute: (value) => say('suggestRefute', { what: value }),
  result: ({ is, why }) => say('suggestResult', { what: say(is), why }),
  likelihood: ({ is, why }) => say('suggestLikelihood', { what: say(is), why }),
  missing: (value) => say('suggestMissing', { what: value }),
};

/** What an assistant suggests, part by part, each with its own answer. */
function drawSuggested(it) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  if (!found.suggested) return;
  body.append(mk(doc, 'p', 'tk-nm-note', say('suggestion')));
  for (const [part, value] of Object.entries(found.suggested)) {
    const what = SUGGESTS[part](value);
    const box = mk(doc, 'div', 'tk-research-part');
    const line = mk(doc, 'p', '', what);
    line.dir = 'auto';
    const row = mk(doc, 'div', 'tk-research-do');
    const answer = (key, use) => {
      const run = () => it.save(() => it.suggested({ part, use }), say('saved'));
      const label = say(`${key}For`, { what });
      row.append(barButton(doc, { key: `research-${key}-${part}`, label, text: say(key), run }));
    };
    if (part !== 'missing') answer('takeOver', true);
    answer('drop', false);
    box.append(line, row);
    body.append(box);
  }
}

export function drawStep(it) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  const { step } = found;
  drawSuggested(it);
  if (!step) return found.canChange ? chooseStep(it) : undefined;
  const { result } = step;
  const isOfNow = result?.isOfNow;
  const state = isOfNow ? say('on', { state: say(step.state), day: dayOf(result.at) }) : say(step.state);
  body.append(mk(doc, 'p', 'tk-research-state', `${say(step.step)} · ${state}`));
  const text = (words, cls = '') => {
    const line = mk(doc, 'p', cls, words);
    line.dir = 'auto';
    body.append(line);
  };
  if (isOfNow && result.why) body.append(renderMarkdownBody(doc, result.why, 'tk-why-words'));
  if (result && !isOfNow) {
    text(say('stale', { day: dayOf(result.at), state: say(result.is), statement: result.statement }), 'tk-nm-note');
    text(say('recheck'), 'tk-nm-note');
  }
  text(confidenceWords(found.confidence), 'tk-nm-note');
  drawPrivateStep(it, say);
  drawLines(it);
  drawNext(it);
  drawEarlier(it);
  if (!found.canChange) return undefined;
  const run = () => {
    body.textContent = '';
    chooseStep(it);
    body.append(barButton(doc, { key: 'research-text-back', label: say('back'), text: say('back'), run: it.redraw }));
  };
  return void body.append(menuRow(doc, { key: 'research-change-step', label: say('change'), run }));
}
