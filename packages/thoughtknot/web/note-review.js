// The review (#3457): what others changed in notes that the user ticked, one change at a time. The user keeps it or takes
// it back, and the next one opens by itself. Everything else is behind one button.

import { renderMarkdownBody } from './markdown-body.js';
import { drawParts, focusKey, openHistory, whoMade } from './note-history.js';
import { drawConfidence, drawEvidence, drawNoTrace } from './note-evidence.js';
import { canLink, copyLink, reviewSpot } from './note-link.js';
import { writerLine } from './note-reasons-view.js';
import { nameOfPart, reasonsFor, reasonsOf } from './note-reasons.js';
import { barButton, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { openResearch } from './note-research.js';
import { go, refresh } from './note-screen-undo.js';
import { region } from './region.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('review', {
  answer: 'Look at both sides',
  lookAt: 'Look at it',
  takeInNote: 'You take it over or dismiss it in the note. It counts for nothing until then.',
  answerIt: 'You answer this in the note, where the evidence for and against it is.',
  aboutGone: 'The note this was about is gone from Research. In your private note you can take the link away.',
  openPrivate: 'Open the private note',
  all: 'See everything that waits',
  allDone: 'Nothing is waiting for you.',
  also: { one: 'Also changes {count} other note.', other: 'Also changes {count} other notes.' },
  asked: 'This is part of: {job}',
  button: { one: 'Review {count} change', other: 'Review {count} changes' },
  buttonName: { one: '{count} change waits for you', other: '{count} changes wait for you' },
  changed: 'It changed while you were reading. Look again before you decide.',
  elsewhere: 'Only you can decide this, so it opens in ThoughtKnot and not beside an assistant.',
  failed: 'The review could not be opened: {why}',
  history: 'History of this note',
  how: 'What an assistant changed, and still waits for you, is here.',
  keep: 'Keep',
  keepAll: 'Keep them all',
  kept: { one: 'Kept.', other: 'Kept {count} changes.' },
  label: 'Review changes',
  link: 'Copy link to this change',
  later: 'Decide later',
  listed: 'Everything that waits, the most important first.',
  loading: 'Getting what waits.',
  look: 'Look at them',
  menu: 'More choices',
  moved: '{title} is now your baseline.',
  no: 'Undo it',
  noReason: 'No reason was given.',
  nowThere: 'In the note now',
  of: '{at} of {count}',
  open: 'Open the note',
  other: 'The other version',
  otherUsed: 'The other version is in the note now.',
  small: { one: '{count} change only looks different', other: '{count} changes only look different' },
  smallWhy: 'No words or numbers changed.',
  two: 'Two assistants changed the same words in “{title}”. Which do you want?',
  undoKeep: 'Undo',
  until: 'Until you decide, other places show the note as it was before.',
  useOther: 'Use this one',
  waiting: { one: '{count} waiting', other: '{count} waiting' },
  noneWaiting: 'nothing waiting',
  whole: 'These changes came from an older version of the app, so they are shown together.',
  who: '{who}, {when}',
  why: 'Why: {why}',
});

const post = (ctx, at, body) => ctx.userApi()(`${ctx.coreBase()}/review/${at}`, { method: 'POST', body });
const DECIDES = new Set(['review-keep', 'review-undo', 'review-other']);
/** More than this would hide the change itself. */
const MOST_KNOWN = 3;
const given = ({ id, seen }) => ({ id, seen });

function tell(ctx, message, onUndo = null) {
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, durationMs: 10_000, ...(onUndo ? { onUndo } : {}) });
}

async function reopen(ctx, state) {
  if (ctx.screen.panels.current() === 'review') await load(ctx, state);
}

/** Runs one decision. While it runs, a second press does nothing. */
async function decide(ctx, state, fn) {
  if (state.isBusy) return;
  state.isBusy = true;
  try {
    await fn();
  } catch (err) {
    ctx.setStatus(err.code === 'conflict' || err.status === 409 ? say('changed') : say('failed', { why: err.message }));
  } finally {
    state.isBusy = false;
  }
  await reopen(ctx, state);
}

function keep(ctx, state, list) {
  return decide(ctx, state, async () => {
    const out = await post(ctx, 'keep', { changes: list.map(given) });
    await refresh(ctx);
    const [set] = out.set.map((id) => list.map((one) => one.note).find((note) => note.id === id)).filter(Boolean);
    const words = [say('kept', { count: list.length }), set ? say('moved', { title: set.title }) : ''];
    const back = async () => {
      for (const { id } of list) await post(ctx, 'open', { id }).catch(() => {});
      await refresh(ctx);
      await reopen(ctx, state);
    };
    tell(ctx, words.filter(Boolean).join(' '), back);
  });
}

function takeBack(ctx, state, one) {
  return decide(ctx, state, async () => {
    const after = async () => {
      await post(ctx, 'finish', {});
      await refresh(ctx);
      await reopen(ctx, state);
    };
    await go(ctx, 'undo', { step: one.id, after, stuck: () => reopen(ctx, state) });
  });
}

function useOther(ctx, state, one) {
  return decide(ctx, state, async () => {
    const { step } = await post(ctx, 'other', given(one));
    await refresh(ctx);
    tell(ctx, say('otherUsed'), () => go(ctx, 'undo', { step, after: () => reopen(ctx, state) }));
  });
}

const button = (doc, key, text, run, cls = '') => barButton(doc, { key: `review-${key}`, label: text, text, run, cls });

function drawMore(ctx, state, one) {
  const { doc, screen } = ctx;
  const box = mk(doc, 'div', 'tk-rev-more');
  const row = (key, label, run) => box.append(menuRow(doc, { key: `review-${key}`, label, run }));
  const flip = (field) => () => {
    state[field] = !state[field];
    draw(ctx, state);
  };
  const head = menuRow(doc, { key: 'review-menu', label: say('menu'), run: flip('isMore') });
  head.setAttribute('aria-expanded', String(Boolean(state.isMore)));
  box.append(head);
  if (!state.isMore) return box;
  row('open', say('open'), () => screen.run(() => ctx.openNote(one.note.id)));
  if (canLink(ctx)) row('link', say('link'), () => void copyLink(ctx, one.note.id, reviewSpot(one)));
  row('history', say('history'), () => void openHistory(ctx, { node: one.note }));
  if (state.changes.length > 1) {
    row('later', say('later'), () => {
      state.later.add(one.id);
      state.isMore = false;
      draw(ctx, state);
    });
    row('all', say('all'), () => {
      Object.assign(state, { isList: true, isMore: false });
      draw(ctx, state);
    });
  }
  return box;
}

const madeBy = (one) => say('who', { who: whoMade({ by: 'assistant', who: one.who }), when: region().moment(one.at) });

function drawWhy(doc, one, isKnown = false) {
  const lines = [
    one.why ? say('why', one) : isKnown ? null : say('noReason'),
    one.job ? say('asked', one) : null,
    madeBy(one),
  ];
  if (one.kind === 'note') lines.splice(0, 1, say('whole'));
  return lines.filter(Boolean).map((text) => mk(doc, 'p', 'tk-nm-note', text));
}

function drawClash(ctx, state, one) {
  const { doc } = ctx;
  const pair = mk(doc, 'div', 'tk-pick');
  for (const [name, text, key, label, run] of [
    [say('nowThere'), one.versions.stands, 'keep', say('keep'), () => void keep(ctx, state, [one])],
    [say('other'), one.versions.other, 'other', say('useOther'), () => void useOther(ctx, state, one)],
  ]) {
    const side = mk(doc, 'section', 'tk-pick-side');
    side.setAttribute('aria-label', name);
    const words = mk(doc, 'p', 'tk-track', text);
    words.dir = 'auto';
    side.append(mk(doc, 'h3', 'tk-bin-hint', name), words, button(doc, key, label, run));
    pair.append(side);
  }
  return [mk(doc, 'p', 'tk-rev-title', say('two', { title: one.note.title })), pair, ...drawWhy(doc, one)];
}

/** The parts of a reason that stand in the review. The last two show as what the app found, and in the change itself. */
const KNOWN_PARTS = ['why', 'from', 'quote', 'tag', 'words'];

/**
 * What the note says of how it got to these words. `isOld`: only of the words that were there before. The app looked up
 * the source of those, so what it found says nothing of the new ones.
 */
function knownOf(one) {
  // The note may not be on the screen, so its reasons come with the change.
  const node = { id: one.note.id, content_json: { reasons: one.note.reasons ?? {} } };
  const parts = one.parts ?? [];
  const cameWith = new Set(parts.map(({ reason }) => reason?.id));
  const ofNew = new Set(
    reasonsFor(
      node,
      parts.map(({ now }) => ({ now })),
    ).map(({ id }) => id),
  );
  const says = (reason) => KNOWN_PARTS.slice(0, 4).some((part) => reason[part]);
  const all = reasonsOf(node).filter(says);
  const isNew = ({ id }) => ofNew.has(id) || cameWith.has(id);
  const known = all.filter(isNew);
  const isOld = known.length === 0;
  const reasons = isOld ? reasonsFor(node, parts).filter(says) : known;
  const ofAll = all.filter((reason) => !reason.words);
  return { reasons, isOld, ofNew, ofAll, shown: reasons.slice(0, MOST_KNOWN) };
}

/** Why, where from, and what the app found there. The rest is beside the note. */
export function drawKnown(ctx, one, { reasons, isOld, ofNew, shown } = knownOf(one)) {
  const { doc } = ctx;
  const foundFor = ({ id }) => (isOld ? undefined : one.note.evidence?.[id]);
  const boxes = shown.map((reason) => {
    const box = mk(doc, 'section', 'tk-rev-reason');
    const by = one.note.writers?.[reason.id] ?? { by: 'unknown' };
    box.append(writerLine(doc, by, { isAll: true }));
    // With one reason about what changed it is plain which words it is about.
    const isPlain = shown.length === 1 && (isOld || ofNew.has(reason.id));
    const names = [...(isPlain ? [] : ['words']), 'why', 'from', 'quote'];
    for (const part of names.filter((key) => reason[key])) {
      const line = mk(doc, 'div', 'tk-rev-known');
      line.append(
        mk(doc, 'span', 'tk-bin-hint', nameOfPart(part)),
        renderMarkdownBody(doc, reason[part], 'tk-why-words'),
      );
      box.append(line);
    }
    box.append(...drawEvidence(doc, foundFor(reason)));
    return box;
  });
  return [...boxes, ...(reasons.length > 1 ? drawConfidence(doc, reasons.map(foundFor)) : [])];
}

/** These are answered in the note, and not here. */
const IN_NOTE = new Set(['challenge', 'recheck', 'suggestion']);
function drawInNote(ctx, one) {
  const { doc, screen, local } = ctx;
  const acts = mk(doc, 'div', 'tk-rev-acts');
  const { about } = one.note;
  const open = async () => {
    if (about?.isGone) {
      local.wantResearch = about.from;
      return ctx.openNote(about.from);
    }
    if (about) {
      return ctx.screen.host.privateNotes?.openIn(about.id, 'research', { isEvidence: true });
    }
    if (local.activeContainerId === one.note.id) return openResearch(ctx, one.note, screen.moreButton());
    local.wantResearch = one.note.id;
    return ctx.openNote(one.note.id);
  };
  const isSuggestion = one.kind === 'suggestion';
  const word = isSuggestion ? 'lookAt' : about?.isGone ? 'openPrivate' : 'answer';
  acts.append(button(doc, 'answer', say(word), () => void screen.run(open), 'is-main'));
  const note = (text) => mk(doc, 'p', 'tk-nm-note', text);
  const lines = one.causes ? one.causes.map(note) : [one.why, one.who && madeBy(one)].filter(Boolean).map(note);
  const where = isSuggestion ? 'takeInNote' : about?.isGone ? 'aboutGone' : 'answerIt';
  const how = mk(doc, 'p', 'tk-nm-note', say(where));
  return [mk(doc, 'p', 'tk-rev-title', one.label), ...lines, how, acts];
}

function drawChange(ctx, state, one) {
  const { doc } = ctx;
  if (one.kind === 'clash') return drawClash(ctx, state, one);
  if (IN_NOTE.has(one.kind)) return drawInNote(ctx, one);
  const acts = mk(doc, 'div', 'tk-rev-acts tk-since-acts');
  acts.append(button(doc, 'keep', say('keep'), () => void keep(ctx, state, [one]), 'is-main'));
  if (one.can_undo) acts.append(button(doc, 'undo', say('no'), () => void takeBack(ctx, state, one)));
  const also = one.others?.length > 0 ? [mk(doc, 'p', 'tk-nm-note', say('also', { count: one.others.length }))] : [];
  const about = knownOf(one);
  const known = drawKnown(ctx, one, about);
  // What stands below with what the app found is not said twice. All else of a new reason stays here.
  const below = new Set(about.shown.map(({ id }) => id));
  const isBelow = ({ was, reason }) => reason && !was && below.has(reason.id) && KNOWN_PARTS.includes(reason.part);
  const parts = one.parts.filter((part) => !isBelow(part));
  const isUntraced = about.isOld && about.ofAll.length === 0 && parts.some((part) => part.name === 'Words' && part.now);
  return [
    mk(doc, 'p', 'tk-rev-title', one.label),
    ...drawParts(ctx, { ...one, parts }),
    ...also,
    ...drawWhy(doc, one, known.length > 0),
    ...known,
    ...(isUntraced ? [drawNoTrace(doc)] : []),
    acts,
  ];
}

/** Changes that only look different come last, and together. */
function drawSmall(ctx, state, list) {
  const { doc } = ctx;
  const acts = mk(doc, 'div', 'tk-rev-acts');
  const look = () => {
    state.isLooking = true;
    draw(ctx, state);
  };
  acts.append(
    button(doc, 'keep', say('keepAll'), () => void keep(ctx, state, list), 'is-main'),
    button(doc, 'look', say('look'), look),
  );
  return [
    mk(doc, 'p', 'tk-rev-title', say('small', { count: list.length })),
    mk(doc, 'p', 'tk-nm-note', say('smallWhy')),
    acts,
  ];
}

function drawList(ctx, state) {
  const { doc } = ctx;
  const list = mk(doc, 'ul', 'tk-bin-list');
  for (const one of state.changes) {
    const li = mk(doc, 'li', '');
    const run = () => {
      Object.assign(state, { isList: false, at: one.id, isLooking: true });
      draw(ctx, state);
    };
    li.append(menuRow(doc, { key: `review-at-${one.id}`, label: one.label, hint: one.note.title, run }));
    list.append(li);
  }
  return [mk(doc, 'p', 'tk-nm-note', say('listed')), list];
}

/** The change to show: the one that was asked for, else the first that was not put off. */
function nextOf(state) {
  const asked = state.changes.find((one) => one.id === state.at);
  if (asked) return asked;
  const open = state.changes.filter((one) => !state.later.has(one.id));
  if (open.length > 0) return open[0];
  state.later.clear();
  return state.changes[0];
}

function draw(ctx, state) {
  const { doc, screen } = ctx;
  const body = screen.body.review;
  const focused = doc.activeElement?.dataset?.k;
  body.textContent = '';
  const { changes, count } = state;
  if (changes.length === 0) {
    body.append(mk(doc, 'p', 'tk-rev-title', say('allDone')), mk(doc, 'p', 'tk-nm-note', say('how')));
  } else if (state.isList) {
    body.append(...drawList(ctx, state));
  } else {
    const one = nextOf(state);
    const small = changes.filter((it) => it.is_small);
    const isTogether = one.is_small && small.length > 1 && !state.isLooking;
    const at = changes.indexOf(one) + 1;
    if (count > 1 && !isTogether) body.append(mk(doc, 'p', 'tk-rev-count', say('of', { at, count })));
    body.append(...(isTogether ? drawSmall(ctx, state, small) : drawChange(ctx, state, one)));
    if (one.kind !== 'clash' && !IN_NOTE.has(one.kind)) body.append(mk(doc, 'p', 'tk-nm-note', say('until')));
    body.append(drawMore(ctx, state, one));
  }
  body.scrollTop = 0;
  // After a decision the next change is read out first. A key that is held down or pressed twice would decide it unseen.
  const title = body.querySelector?.('.tk-rev-title');
  if (title && DECIDES.has(focused)) {
    title.tabIndex = -1;
    title.focus();
  } else if (!focusKey(body, focused)) screen.panels.holdFocus();
}

async function load(ctx, state) {
  const { doc, screen } = ctx;
  try {
    const base = ctx.coreBase();
    const { changes, count } = await ctx.userApi()(`${base}/review`);
    if (base !== ctx.coreBase()) return;
    if (state.at && !changes.some((one) => one.id === state.at)) state.at = null;
    Object.assign(state, { changes, count });
    draw(ctx, state);
  } catch (err) {
    screen.body.review.textContent = '';
    screen.body.review.append(mk(doc, 'p', 'tk-nm-note', say('failed', { why: err.message })));
  }
}

/** Opens the review, at one change when `at` names it. */
export async function openReview(ctx, { at = null } = {}) {
  const { doc, screen } = ctx;
  const body = screen.body.review;
  body.textContent = '';
  if (!ctx.userApi()) {
    const url = ctx.checkUrl(ctx.local.activeContainerId);
    renderElsewhere(doc, body, { text: say('elsewhere'), url, key: 'review-elsewhere' });
    return void screen.panels.open('review', screen.moreButton());
  }
  body.append(mk(doc, 'p', 'tk-nm-note', say('loading')));
  screen.panels.open('review', screen.moreButton());
  await load(ctx, { at, later: new Set(), changes: [], count: 0 });
}

export function reviewRow(ctx, body) {
  const count = ctx.steps?.waiting ?? 0;
  const hint = ctx.userApi() ? (count > 0 ? say('waiting', { count }) : say('noneWaiting')) : null;
  body.appendChild(
    menuRow(ctx.doc, { key: 'more-review', label: say('label'), hint, run: () => void openReview(ctx) }),
  );
}

/** Beside the title, and only while something waits. */
export function reviewButton(ctx) {
  const count = ctx.steps?.waiting ?? 0;
  if (count === 0) return null;
  const run = () => void openReview(ctx);
  const names = { label: say('buttonName', { count }), text: say('button', { count }), iconName: 'check' };
  const b = barButton(ctx.doc, { key: 'review', cls: 'tk-rev-open', menu: true, run, ...names });
  b.dataset.panel = 'review';
  return b;
}
