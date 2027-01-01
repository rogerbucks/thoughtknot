// What speaks against a note and is not answered yet, and what it rests on that failed (#3573), at the top of its Evidence
// panel. These show also while the research steps are off, because a warning must not be hidden.

import { homeOf } from './note-research-private.js';
import { field } from './note-research-step.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { goToItem } from './note-screen-used.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('researchMarks', {
  challenged: 'Challenged',
  recheck: 'Look again',
  challengedTitle: 'This speaks against the note',
  recheckTitle: 'What this rests on changed',
  refuted: '“{title}” was refuted.',
  inconclusive: '“{title}” was inconclusive.',
  withdrawn: '“{title}” was withdrawn.',
  isChallenged: '“{title}” is challenged.',
  changed: '“{title}” says something else now.',
  deleted: '“{title}” was deleted.',
  gone: 'The note it came from is no longer here.',
  toCheck: 'Suggested. It does not count until you answer.',
  about: 'It was about: {statement}',
  settled: 'The result that answered this is not there any more.',
  statement: 'The note says something else since you answered.',
  evidence: 'The evidence changed since you answered.',
  decision: 'A new decision rests on this note.',
  day: 'This is the day that you wanted to look again.',
  noWhy: 'No reason was given.',
  answer: 'Answer',
  answerFor: 'Answer what {title} says',
  tests: 'Could this change a decision? Tick what fits.',
  flips: 'It could turn the decision around',
  size: 'It changes the rough size',
  undo: 'The decision is hard to undo',
  depends: 'Other things depend on it',
  what: 'What do you do?',
  keep: 'Keep the note as it is',
  later: 'Look at it later',
  laterHint: 'Or when it changes',
  cantWait: 'It could change a decision, so it can’t wait.',
  orChange: 'To change the note instead, go back and edit, settle or withdraw it.',
  until: 'Day to look again, if you want one',
  reason: 'The reason',
  keepIt: 'Keep the note as it is',
  whyKeep: 'Why does it still stand?',
  save: 'Save',
  back: 'Back',
  saved: 'Saved.',
  answered: 'Answered',
  keptOn: 'You kept the note, {day}',
  laterOn: 'You put it off, {day}',
  settledOn: 'You settled the note, {day}',
  again: 'Open it again',
  againFor: 'Open what {title} says again',
});
const TESTS = ['flips', 'size', 'undo', 'depends'];
const isOpen = (one) => one.state === 'open';

/** The words for the line under the title. */
export const markWords = ({ challenges, recheck }) => [
  ...(challenges.some(isOpen) ? [say('challenged')] : []),
  ...(recheck.length > 0 ? [say('recheck')] : []),
];

/** What is left to look at of one that an assistant raised, once its link is gone. The others show as links. */
const isWithoutLink = (found) => (one) => one.state === 'check' && !found.links.some((link) => link.id === one.id);

function acts(doc, body, go, back) {
  const row = mk(doc, 'div', 'tk-research-do');
  row.append(
    barButton(doc, { key: 'research-mark-save', label: say('save'), text: say('save'), cls: 'is-main', run: go }),
    barButton(doc, { key: 'research-mark-back', label: say('back'), text: say('back'), run: back }),
  );
  body.append(row);
  return row.children[0];
}

function askKeep(it, { causes: these, door }) {
  const { ctx, body, note } = it;
  const { drafts } = door;
  const { doc } = ctx;
  const key = ['recheck', note.id].join(' ');
  body.textContent = '';
  body.append(menuHeading(doc, say('keepIt')));
  const { label, box } = field(doc, say('whyKeep'), { value: drafts.get(key) ?? '', key: 'research-mark-why' });
  body.append(label);
  const send = async () => {
    const causes = these.map((one) => `${one.id} ${one.version}`);
    await door.post('recheck', { note: note.id, why: box.value.trim(), causes });
    drafts.delete(key);
  };
  const go = acts(doc, body, () => door.save(send, say('saved')), it.redraw);
  const sync = () => (go.disabled = !box.value.trim());
  box.addEventListener('input', () => {
    drafts.set(key, box.value);
    sync();
  });
  sync();
  box.focus?.();
}

/** Where the answer goes: what a private note says is answered in Private. */
const doorOf = (it, one) => (one.isPrivate ? it.private : it);

function askAnswer(it, one) {
  const { ctx, body, note } = it;
  const door = doorOf(it, one);
  const { drafts } = door;
  const { doc } = ctx;
  const key = ['answer', note.id, one.id].join(' ');
  const given = drafts.get(key) ?? { tests: [], kind: null, why: '', until: '' };
  const again = (focus) => {
    drafts.set(key, given);
    askAnswer(it, one);
    body.querySelector?.(`[data-k="${focus}"]`)?.focus?.();
  };
  body.textContent = '';
  body.append(menuHeading(doc, say('tests')));
  for (const test of TESTS) {
    const run = () => {
      given.tests = given.tests.includes(test) ? given.tests.filter((it) => it !== test) : [...given.tests, test];
      if (given.tests.length > 0 && given.kind === 'later') given.kind = null;
      again(`research-test-${test}`);
    };
    const row = menuRow(doc, {
      key: `research-test-${test}`,
      label: say(test),
      checked: given.tests.includes(test),
      run,
    });
    row.setAttribute('role', 'checkbox');
    body.append(row);
  }
  body.append(menuHeading(doc, say('what')));
  const choose = (kind, hint = null) => {
    const run = () => {
      given.kind = kind;
      again(`research-do-${kind}`);
    };
    body.append(
      menuRow(doc, { key: `research-do-${kind}`, label: say(kind), hint, checked: given.kind === kind, run }),
    );
  };
  choose('keep');
  if (given.tests.length === 0) choose('later', say('laterHint'));
  else body.append(mk(doc, 'p', 'tk-nm-note', say('cantWait')));
  body.append(mk(doc, 'p', 'tk-nm-note', say('orChange')));
  const { label, box } = field(doc, say('reason'), { value: given.why, key: 'research-mark-why' });
  body.append(label);
  if (given.kind === 'later') {
    const day = mk(doc, 'label', 'tk-why-field');
    const input = mk(doc, 'input', 'tk-nm-input');
    Object.assign(input, { type: 'date', value: given.until });
    input.dataset.k = 'research-mark-day';
    input.addEventListener('change', () => {
      given.until = input.value;
      drafts.set(key, given);
    });
    day.append(mk(doc, 'span', '', say('until')), input);
    body.append(day);
  }
  const send = async () => {
    const { kind, why, tests, until } = given;
    await door.post('answer', {
      note: note.id,
      rev: it.found.rev,
      id: one.id,
      seen: one.rev,
      kind,
      why,
      tests,
      until: until || null,
    });
    drafts.delete(key);
  };
  const go = acts(doc, body, () => door.save(send, say('saved')), it.redraw);
  const sync = () => (go.disabled = !given.kind || (given.kind === 'keep' && !given.why.trim()));
  box.addEventListener('input', () => {
    given.why = box.value;
    drafts.set(key, given);
    sync();
  });
  sync();
}

/** One with the link that it came from. That says it all already, and has its own buttons. */
function drawWithLink(it, one, link) {
  const box = it.drawLink(link);
  const { doc } = it.ctx;
  for (const text of [one.back ? say(one.back) : null, one.statement === it.note.title ? null : say('about', one)]) {
    if (text) box.lastChild.before(mk(doc, 'p', 'tk-nm-note', text));
  }
  return box;
}

function drawOne(it, one) {
  const { ctx, note } = it;
  const { doc } = ctx;
  const box = mk(doc, 'div', `tk-why-one tk-research-one${isOpen(one) ? '' : ' is-waiting'}`);
  const line = (words, cls = 'tk-nm-note') => {
    const p = mk(doc, 'p', cls, words);
    p.dir = 'auto';
    box.append(p);
  };
  const home = homeOf(ctx, one);
  const name = mk(doc, one.from ? 'button' : 'p', 'tk-why-for', one.source);
  name.dir = 'auto';
  if (one.from) {
    name.type = 'button';
    name.dataset.k = `research-from-${one.id}`;
    name.onclick = () => {
      ctx.screen.panels.close({ refocus: false });
      if (home) home.go();
      else goToItem(ctx, one.from);
    };
  }
  box.append(name);
  if (home) line(home.words);
  line(one.why || say('noWhy'), '');
  if (!one.from) line(say('gone'));
  if (one.statement !== note.title) line(say('about', { statement: one.statement }));
  if (one.back) line(say(one.back));
  if (one.state === 'check') line(say('toCheck'));
  return box;
}

/** Before the buttons that are there already. */
function button(it, holder, { key, id, title, run }) {
  const { ctx, found } = it;
  if (!found.canChange) return;
  const label = say(`${key}For`, { title });
  const box =
    holder.lastChild?.className === 'tk-research-do' ? holder.lastChild : mk(ctx.doc, 'div', 'tk-research-do');
  if (box !== holder.lastChild) holder.append(box);
  const isMain = key === 'answer';
  box.prepend(
    barButton(ctx.doc, { key: `research-${key}-${id}`, label, text: say(key), cls: isMain ? 'is-main' : '', run }),
  );
}

/** What is open, before all else in the panel. */
export function drawMarks(it) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  const open = [...found.challenges.filter(isOpen), ...found.challenges.filter(isWithoutLink(found))];
  if (open.length > 0) body.append(menuHeading(doc, say('challengedTitle')));
  for (const one of open) {
    const link = found.links.find(({ id }) => id === one.id);
    const box = link ? drawWithLink(it, one, link) : drawOne(it, one);
    button(it, box, {
      key: 'answer',
      id: one.id,
      title: one.source,
      run: () => askAnswer(it, one),
    });
    body.append(box);
  }
  const isPrivate = (one) => Boolean(one.isPrivate);
  drawRecheck(it, { causes: found.recheck.filter((one) => !isPrivate(one)), door: it, key: 'keep-it' });
  drawRecheck(it, { causes: found.recheck.filter(isPrivate), door: it.private, key: 'keep-private' });
}

function drawRecheck(it, { causes, door, key }) {
  const { ctx, body, found } = it;
  const { doc } = ctx;
  if (causes.length === 0) return;
  body.append(menuHeading(doc, say('recheckTitle')));
  for (const { title, why, isPrivate } of causes) {
    const line = mk(doc, 'p', 'tk-research-state', say(why === 'challenged' ? 'isChallenged' : why, { title }));
    line.dir = 'auto';
    body.append(line);
    if (isPrivate) body.append(mk(doc, 'p', 'tk-nm-note', homeOf(ctx, { isPrivate }).words));
  }
  if (!found.canChange) return;
  const row = mk(doc, 'div', 'tk-research-do');
  row.append(
    barButton(doc, {
      key: `research-${key}`,
      label: say('keepIt'),
      text: say('keepIt'),
      run: () => askKeep(it, { causes, door }),
    }),
  );
  body.append(row);
}

/** What was answered, at the end, folded. */
export function drawAnswered(it) {
  const { ctx, body, found, note } = it;
  const { doc } = ctx;
  const done = found.challenges.filter((one) => one.state === 'answered');
  if (done.length === 0) return;
  const more = mk(doc, 'details', 'tk-why-more');
  const top = mk(doc, 'summary', '', say('answered'));
  top.dataset.k = 'research-answered';
  more.append(top);
  for (const one of done) {
    const box = drawOne(it, one);
    const { kind, why, at } = one.answer;
    const said = [say(`${kind === 'keep' ? 'kept' : kind}On`, { day: region().dayOfInstant(at) }), why];
    const line = mk(doc, 'p', 'tk-nm-note', said.filter(Boolean).join('. '));
    line.dir = 'auto';
    box.append(line);
    const door = doorOf(it, one);
    const run = () =>
      door.save(
        () => door.post('answer', { note: note.id, rev: it.found.rev, id: one.id, seen: one.rev, kind: 'again' }),
        say('saved'),
      );
    button(it, box, { key: 'again', id: one.id, title: one.source, run });
    more.append(box);
  }
  body.append(more);
}
