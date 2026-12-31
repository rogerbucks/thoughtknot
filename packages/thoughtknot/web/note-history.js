// The history of everything, or of one item (#3509): what changed, who did it, when and why. One change is open at a
// time, with one thing to do: put the old one back.

import { deviceHistory } from './device-history.js';
import { drawFiles } from './file-versions.js';
import { drawLook, saysLook } from './note-change-looks.js';
import { drawDataOf } from './note-data-bin.js';
import { inWords } from './note-fields-data.js';
import { barButton, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { go } from './note-screen-undo.js';
import { region } from './region.js';
import { drawTracked } from './track-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('history', {
  again: 'Do it again',
  all: 'All',
  app: 'ThoughtKnot',
  assistant: 'An assistant',
  assistants: 'Assistants',
  back: 'Put the old one back',
  beside: 'Someone else had changed the same words first. The other version is kept beside the note.',
  drawing: 'Drawings',
  device: 'On this device',
  elsewhere: 'Only you can see this, so it opens in ThoughtKnot and not beside an assistant.',
  failed: 'The history could not be opened: {why}',
  field: 'Fields',
  filter: 'Filter',
  find: 'Find a change',
  forJob: 'Part of: {job}',
  hint: 'who, when and why',
  isKept: 'It changed. For safety, its value is not kept here.',
  kind: 'What changed',
  label: 'History',
  layout: 'Layout',
  loading: 'Getting the history.',
  inWindow: 'In the Antigravity window',
  look: 'Only the look or the place changed.',
  me: 'You',
  named: '{who} (an assistant)',
  more: 'Show older changes',
  moreNotes: { one: 'And on {count} more note.', other: 'And on {count} more notes.' },
  moreParts: { one: 'And {count} more part.', other: 'And {count} more parts.' },
  movement: 'Movement',
  noReason: 'No reason was given.',
  noResult: 'no result',
  none: 'No changes yet.',
  notFound: 'No change fits that.',
  ofNote: 'History of {title}',
  ofThis: 'History of this',
  old: 'This is too old to put back from here. Open the note to change it.',
  open: 'Open {title}',
  table: 'Tables',
  today: 'Today',
  undone: 'Taken back.',
  setting: 'Settings',
  settingBack: 'The old setting is back.',
  settingBackSome: 'The old settings are back, except the ones whose value is not kept here.',
  settingLater: 'It was changed again since. Put the later change back first.',
  settingStuck: 'The setting was not put back. {why}',
  sameOther: { one: 'It stays the same on {count} note.', other: 'It stays the same on {count} notes.' },
  sameResult: 'The result stays the same: {value}',
  untitled: 'Untitled',
  uses: 'It is shown in {count} places.',
  who: 'Who changed it',
  why: 'Why: {why}',
  words: 'Words and notes',
});

const WAIT_MS = 300;

/** Who made a change. An assistant can pick its own name, so it always says that it is one. */
export function whoMade({ by, who }) {
  if (by === 'window') return say('inWindow');
  if (by === 'me' || by === 'app') return say(by);
  return who ? say('named', { who }) : say('assistant');
}

/** A value of a field the way the user writes it, such as money with its sign. */
const valueIn = (field, raw) => (raw === null || raw === undefined ? '' : inWords(field, raw));

/** What a rule comes to on each note, before and after. */
function drawResults(doc, field, { items, same, more }) {
  const out = items.flatMap(({ title, raw }) => {
    const [was, now] = [raw.was, raw.now].map((one) => valueIn(field, one) || say('noResult'));
    const name = mk(doc, 'p', 'tk-nm-note', title);
    name.dir = 'auto';
    return [name, drawTracked(doc, was, now, { isValue: true })];
  });
  if (more > 0) out.push(mk(doc, 'p', 'tk-nm-note', say('moreNotes', { count: more })));
  if (same > 0) out.push(mk(doc, 'p', 'tk-nm-note', say('sameOther', { count: same })));
  return out;
}

/** The words of one part, with what a rule in it comes to. */
function drawPart(ctx, part) {
  const { doc } = ctx;
  if (part.isHidden) return [mk(doc, 'p', 'tk-nm-note', say('isKept'))];
  if (part.file) return drawFiles(ctx, part.file);
  if (part.isLook) return drawLook(ctx, part);
  const { was, now, field, raw, results, same, isValue = false } = part;
  const words = raw ? [raw.was, raw.now].map((one) => valueIn(field, one)) : [was, now];
  const out = [drawTracked(doc, ...words, { isValue: isValue || (Boolean(raw) && field.kind !== 'text') })];
  if (results) out.push(...drawResults(doc, field, results));
  if (same) {
    const value = same.raw ? valueIn(same.field, same.raw.now) : same.now;
    out.push(mk(doc, 'p', 'tk-nm-note', say('sameResult', { value })));
  }
  return out;
}

/** What changed, part by part. The name of a part shows when there are more, or when it is not the words. */
export function drawParts(ctx, { parts, more, uses = 0 }) {
  const { doc } = ctx;
  const out = [];
  const isLook = parts.length > 0 && parts.every((one) => one.isLook && !saysLook(one));
  if (isLook) return [mk(doc, 'p', 'tk-nm-note', say('look'))];
  for (const part of parts) {
    const { name, title, was, now } = part;
    if (!was && !now && !part.file && !part.isHidden && !saysLook(part)) continue;
    const names = [title && parts.some((one) => one.title !== title) ? title : null, name].filter(Boolean);
    if (parts.length > 1 || name !== 'Words') out.push(mk(doc, 'h3', 'tk-nm-head', names.join(': ')));
    out.push(...drawPart(ctx, part));
  }
  // One look can show in many places.
  if (uses > 1) out.push(mk(doc, 'p', 'tk-nm-note', say('uses', { count: uses })));
  if (more > 0) out.push(mk(doc, 'p', 'tk-nm-note', say('moreParts', { count: more })));
  return out;
}

// `by` is taken: each request to the server names the screen that it comes from with it.
const urlOf = (ctx, { note, words, by, kind }, before) => {
  const given = Object.entries({ note, words, who: by, kind, before }).filter(([, value]) => value);
  return `${ctx.coreBase()}/history?${new URLSearchParams(given)}`;
};

/** That is a change of its own, so it is in the history too. Dates and numbers show the new way at once. */
async function putSettingBack(ctx, { step, isDevice }) {
  if (isDevice) {
    const isDone = deviceHistory.putBack(step);
    return void ctx.setStatus(isDone ? say('settingBack') : say('settingStuck', { why: say('settingLater') }));
  }
  let out;
  try {
    out = await ctx.userApi()(`${ctx.coreBase()}/history/setting`, { method: 'POST', body: { step } });
  } catch (err) {
    return void ctx.setStatus(say('settingStuck', { why: err.message }));
  }
  ctx.setStatus(say(out.left ? 'settingBackSome' : 'settingBack'));
  await globalThis.__TK_LANGUAGE__?.refresh?.();
}

function drawOpened(ctx, state, one) {
  const { doc, screen } = ctx;
  const box = mk(doc, 'div', 'tk-hist-more');
  box.id = `tk-hist-${state.open.replace(/[^a-z0-9]/gi, '-')}`;
  box.append(...drawParts(ctx, one));
  if (one.tables) box.append(drawDataOf(ctx, one.step));
  box.append(mk(doc, 'p', 'tk-nm-note', one.why ? say('why', one) : say('noReason')));
  if (['me', 'window'].includes(one.by) && !one.why) box.lastChild.remove();
  if (one.beside) box.append(mk(doc, 'p', 'tk-nm-note', say('beside')));
  if (one.job) box.append(mk(doc, 'p', 'tk-nm-note', say('forJob', one)));
  const kind = one.undone ? 'redo' : 'undo';
  const again = () => (screen.panels.current() === 'history' ? load(ctx, state) : null);
  const press = () =>
    one.setting ? putSettingBack(ctx, one).then(again) : go(ctx, kind, { step: one.step }).then(again);
  const row = mk(doc, 'div', 'tk-rev-acts');
  // Nothing in the note changed, so there is nothing to put back.
  const isNothing = one.beside && one.parts.length === 0;
  const can = one.setting ? one.setting.can : one.can;
  if (can && !isNothing) {
    const text = say(one.undone ? 'again' : 'back');
    row.append(
      barButton(doc, { key: 'history-back', label: `${text}: ${one.label}`, text, cls: 'is-main', run: press }),
    );
  } else if (!isNothing && !one.setting) box.append(mk(doc, 'p', 'tk-nm-note', say('old')));
  if (one.note) {
    const text = say('open', { title: one.note.title || say('untitled') });
    const open = () => screen.run(() => ctx.openNote(one.note.id));
    row.append(barButton(doc, { key: 'history-note', label: text, text, run: open }));
  }
  box.append(row);
  return box;
}

function rowOf(ctx, state, one) {
  const { doc } = ctx;
  const li = mk(doc, 'li', 'tk-hist-row');
  const isOpen = state.open === one.step;
  const hint = `${whoMade(one)}, ${region().time(one.at)}.${one.isDevice ? ` ${say('device')}.` : ''}${one.undone ? ` ${say('undone')}` : ''}`;
  const b = mk(doc, 'button', 'tk-nm-row tk-hist-head');
  b.type = 'button';
  b.dataset.k = `history-${one.step}`;
  b.setAttribute('aria-expanded', String(isOpen));
  const words = mk(doc, 'span', 'tk-bin-words');
  words.append(mk(doc, 'span', 'tk-bin-title', one.label), mk(doc, 'span', 'tk-bin-hint', hint));
  b.append(words);
  b.onclick = () => {
    state.open = isOpen ? null : one.step;
    draw(ctx, state);
  };
  li.append(b);
  if (isOpen) li.append(drawOpened(ctx, state, one));
  return li;
}

function choices(ctx, state, { title, field, options }) {
  const { doc } = ctx;
  const seg = mk(doc, 'div', 'tk-nm-seg tk-hist-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', title);
  for (const [value, label] of options) {
    const run = () => {
      state[field] = value;
      void load(ctx, state);
    };
    const at = value ?? 'all';
    seg.append(menuRow(doc, { key: `history-${field}-${at}`, label, checked: state[field] === value, run }));
  }
  return [mk(doc, 'h3', 'tk-nm-head', title), seg];
}

const WHO = [
  [null, 'all'],
  ['me', 'me'],
  ['window', 'inWindow'],
  ['assistant', 'assistants'],
];
const KINDS = [
  [null, 'all'],
  ...['words', 'layout', 'drawing', 'field', 'table', 'movement', 'setting'].map((one) => [one, one]),
];

/** The search box stays the same one while the list under it changes, so typing goes on. */
function drawTop(ctx, state) {
  const { doc } = ctx;
  const find = mk(doc, 'input', 'tk-nm-input');
  find.type = 'search';
  find.placeholder = say('find');
  find.setAttribute('aria-label', say('find'));
  find.dataset.k = 'history-find';
  find.oninput = () => {
    clearTimeout(state.timer);
    state.words = find.value.trim();
    state.timer = setTimeout(() => void load(ctx, state), WAIT_MS);
  };
  const filter = mk(doc, 'div', 'tk-hist-filter');
  const isOn = () => state.by !== null || state.kind !== null;
  const fill = () => {
    filter.textContent = '';
    const flip = () => {
      state.isFiltering = !state.isFiltering;
      fill();
      filter.querySelector?.('[data-k="history-filter"]')?.focus?.();
    };
    const button = menuRow(doc, { key: 'history-filter', label: say('filter'), checked: isOn(), run: flip });
    button.removeAttribute('aria-pressed');
    button.setAttribute('aria-expanded', String(Boolean(state.isFiltering)));
    filter.append(button);
    if (!state.isFiltering) return;
    const named = (list) => list.map(([value, key]) => [value, say(key)]);
    filter.append(
      ...choices(ctx, state, { title: say('who'), field: 'by', options: named(WHO) }),
      ...choices(ctx, state, { title: say('kind'), field: 'kind', options: named(KINDS) }),
    );
  };
  state.fillFilter = fill;
  fill();
  return [find, filter];
}

/** Puts focus back on the control that had it. The name of a change has signs that a selector can't have. */
export function focusKey(root, key) {
  const found = key && [...(root.querySelectorAll?.('[data-k]') ?? [])].find((one) => one.dataset.k === key);
  found?.focus?.();
  return Boolean(found);
}

/** The changes to show: those of the notes, with those of this device in their place between them. */
function allOf({ changes, next, note, by, kind, words }) {
  if (note || (by && by !== 'me') || (kind && kind !== 'setting')) return changes;
  // Older ones come with the older changes of the notes.
  const from = next ? (changes.at(-1)?.at ?? '') : '';
  const own = deviceHistory.list({ words }).filter(({ at }) => at >= from);
  return [...changes, ...own].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

function draw(ctx, state) {
  const { doc, screen } = ctx;
  const { list, next } = state;
  const changes = allOf(state);
  const focused = doc.activeElement?.dataset?.k;
  list.textContent = '';
  const isAny = state.words || state.by || state.kind;
  if (changes.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say(isAny ? 'notFound' : 'none')));
  let day = null;
  let ul = null;
  for (const one of changes) {
    const its = region().dayOfInstant(one.at);
    if (its !== day) {
      day = its;
      ul = mk(doc, 'ul', 'tk-bin-list');
      const isToday = its === region().dayOfInstant(new Date());
      list.append(mk(doc, 'h3', 'tk-nm-head', isToday ? say('today') : its), ul);
    }
    ul.append(rowOf(ctx, state, one));
  }
  if (next)
    list.append(menuRow(doc, { key: 'history-more', label: say('more'), run: () => void load(ctx, state, next) }));
  focusKey(list, focused);
  screen.panels.holdFocus();
}

async function load(ctx, state, before = null) {
  const { doc } = ctx;
  const turn = (state.turn = (state.turn ?? 0) + 1);
  state.fillFilter?.();
  try {
    const out = await ctx.userApi()(urlOf(ctx, state, before));
    // Something else was typed or chosen since.
    if (turn !== state.turn) return;
    state.changes = before ? [...state.changes, ...out.changes] : out.changes;
    state.next = out.next;
    draw(ctx, state);
  } catch (err) {
    if (turn !== state.turn) return;
    state.list.textContent = '';
    state.list.append(mk(doc, 'p', 'tk-nm-note', say('failed', { why: err.message })));
  }
}

/** Opens the history of everything, or of one item. `open` is the change to start at. */
export async function openHistory(ctx, { node = null, open = null } = {}) {
  const { doc, screen } = ctx;
  const body = screen.body.history;
  body.textContent = '';
  if (!ctx.userApi()) {
    const url = ctx.checkUrl(ctx.local.activeContainerId);
    renderElsewhere(doc, body, { text: say('elsewhere'), url, key: 'history-open' });
    return void screen.panels.open('history', screen.moreButton());
  }
  const list = mk(doc, 'div', 'tk-hist-list');
  list.append(mk(doc, 'p', 'tk-nm-note', say('loading')));
  const state = { note: node?.id ?? null, words: '', by: null, kind: null, open, changes: [], next: null, list };
  if (node) body.append(mk(doc, 'p', 'tk-nm-note', say('ofNote', { title: node.title || say('untitled') })));
  body.append(...drawTop(ctx, state), list);
  screen.panels.open('history', screen.moreButton());
  await load(ctx, state);
}

/** The row that opens it, in the menu of the app or of one item. */
export function historyRow(ctx, body, { key, node = null }) {
  if (node?._virtual) return;
  const label = say(node ? 'ofThis' : 'label');
  const hint = node ? null : say('hint');
  body.appendChild(menuRow(ctx.doc, { key, label, hint, run: () => void openHistory(ctx, { node }) }));
}
