// Undo and redo on the note screen (#3359): the keys, two rows in the menu and the button in each message. What can be undone is read from the change log, so it is still there after closing the app.

import { takeAll } from './note-views-held.js';
import { holdPlaces } from './note-screen-glide.js';
import { menuRow, mk } from './note-screen-menus.js';
import { isScreen } from './app-screens.js';
import { isOthers } from './other-records.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenUndo', {
  left: 'You went to your other notes before this was saved.',
  keptNow: 'Kept as it is now.',
  redo: 'Redo',
  nothingUndo: 'Nothing to undo.',
  nothingRedo: 'Nothing to redo.',
  notSavedYet: 'Your last words are not saved yet, so nothing was undone.',
  hasChangedSince: 'This has changed since: {label}. Which version do you want?',
  earlier: 'Earlier',
  now: 'Now',
  empty: 'Empty',
  keepWhatThere: 'Keep what is there now',
  useEarlierVersion: 'Use the earlier version',
  undo: 'Undo',
  nothingYet: 'nothing yet',
  undone: 'Undone: {label}.',
  doneAgain: 'Done again: {label}.',
  waiting: {
    one: '{count} link will return with another deleted item.',
    other: '{count} links will return with another deleted item.',
  },
  stayed: { one: '{count} item stays where you put it.', other: '{count} items stay where you put them.' },
  unchecked: {
    one: '{count} item changed since the check, so it is not checked.',
    other: '{count} items changed since the check, so they are not checked.',
  },
  stuckUndo: '{label} can’t be undone. {why}',
  stuckRedo: '{label} can’t be done again. {why}',
  fromBin: 'You can put it back from the Bin.',
  undoFailed: 'That could not be undone: {message}',
  redoFailed: 'That could not be done again: {message}',
  'part-title': 'title',
  'part-words': 'words',
  'part-place': 'place',
  'part-style': 'style',
  'part-size': 'size',
  'part-slides': 'slides',
});

const SHOWN_MS = 10_000;
const WAIT_MS = 8_000;
const START_MS = 250;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DEVICE_KEY = 'thoughtknot-device';
/** Told apart from every other one, on any page. It is only a name, so it does not have to be hard to guess. */
const newName = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`;

/** A made-up name for this browser, so Undo steps back through what was done here. It says nothing about the person. */
function deviceName() {
  try {
    const kept = globalThis.localStorage?.getItem(DEVICE_KEY);
    if (kept) return kept;
    const made = newName();
    globalThis.localStorage?.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    // A window that may not keep anything has a name until it closes.
    return newName();
  }
}

const ON_ITS_WAY = 'on-its-way';
const askFirst = (ev) => ev.preventDefault();

/**
 * The ways to reach the server. A change goes through the user's own door where there is one, so the change log names
 * the user. Every change also names this device, and the ones made inside `asStep` are undone together.
 */
export function createDoors({ api, userApi, getZone = () => null, saving = null }) {
  let begun = 0;
  let hasFailed = false;
  /** A change is on its way: the sign says so, and closing the page asks first. Gives what says that it has arrived. */
  const begin = () => {
    begun += 1;
    if (begun === 1) {
      saving?.typed(ON_ITS_WAY);
      globalThis.window?.addEventListener?.('beforeunload', askFirst);
    }
    return ({ failed = false } = {}) => {
      begun -= 1;
      hasFailed ||= failed;
      if (begun > 0) return;
      // A change that was lost doesn't count as saved, or it would be tried again too often while offline.
      saving?.[hasFailed ? 'gone' : 'saved'](ON_ITS_WAY);
      hasFailed = false;
      globalThis.window?.removeEventListener?.('beforeunload', askFirst);
    };
  };
  /** For the action that is going on: from its first change to its last, with what it reads in between. */
  let stepBegins = null;
  const device = deviceName();
  let step = null;
  let wrote = false;
  let zone = null;
  let last = Promise.resolve();
  const isChange = (opts) => Boolean(opts?.method) && opts.method !== 'GET';
  const named = (url, opts, given = null) => {
    if (isChange(opts) && !given) wrote = true;
    const mine = given ?? step;
    const marks = `by=${device}${mine && isChange(opts) ? `&step=${mine}` : ''}`;
    return `${url}${url.includes('?') ? '&' : '?'}${marks}`;
  };
  /** What was begun in one vault is never written in the other, whatever it waited for. */
  const checked = (door) => async (url, opts) => {
    if (isChange(opts) && step && zone !== getZone()) throw new Error(say('left'));
    if (!isChange(opts)) return door(named(url, opts), opts);
    stepBegins?.();
    const isThere = begin();
    try {
      const out = await door(named(url, opts), opts);
      isThere();
      return out;
    } catch (err) {
      isThere({ failed: true });
      throw err;
    }
  };
  const user = () => {
    const door = userApi();
    return door && checked(door);
  };
  const door = () => user() ?? checked(api);
  /** Resolves once the action that is being saved has finished. */
  const settled = () => (step && wrote ? Promise.race([last, pause(WAIT_MS)]) : Promise.resolve());
  return {
    userApi: user,
    api: (url, opts) => (isChange(opts) ? door() : api)(url, opts),
    /** Asks for something that takes more words than an address can hold. It changes no note, so it is no step. */
    ask: (url, body) => (userApi() ?? api)(`${url}?by=${device}`, { method: 'POST', body }),
    newStep: newName,
    device,
    /** For changes that go on for a while, such as typing: they share a step, and nothing else has to wait for them. */
    inOwnStep: (name) => (url, opts) => userApi()(named(url, opts, name), opts),
    /** Whether an action is going on. */
    isSaving: () => step !== null,
    async asStep(fn) {
      const begunIn = getZone();
      let isOver = null;
      const begins = () => void (isOver ??= begin());
      // It waits for one that is being saved, so it is not saved yet itself.
      if (step && wrote) begins();
      // Another action that is still going finishes first, so that each has a step of its own. One that never ends, or
      // that has nothing to save yet, is not waited for.
      while (step) {
        const held = step;
        await Promise.race([last, pause(START_MS)]);
        if (wrote) await settled();
        if (step === held) step = null;
      }
      const mine = newName();
      [step, wrote, zone, stepBegins] = [mine, false, begunIn, begins];
      const done = Promise.resolve().then(fn);
      last = done.catch(() => {});
      try {
        return await done;
      } finally {
        if (step === mine) [step, stepBegins] = [null, null];
        isOver?.();
      }
    },
    settled,
    /** Reads what can be undone and redone here. A failure only means that nothing is offered. */
    async readSteps(ctx) {
      const base = ctx.coreBase();
      const steps = await door()(`${base}/steps${step ? `?step=${step}` : ''}`).catch(() => ({}));
      if (base === ctx.coreBase()) ctx.steps = steps;
    },
  };
}

/** What Undo or Redo did, for the message after it. */
export function describeDone(kind, out) {
  const words = [say(kind === 'undo' ? 'undone' : 'doneAgain', { label: out.label })];
  if (out.waiting > 0) words.push(say('waiting', { count: out.waiting }));
  if (out.stayed > 0) words.push(say('stayed', { count: out.stayed }));
  if (out.unchecked > 0) words.push(say('unchecked', { count: out.unchecked }));
  return words.join(' ');
}

/** Reads everything again after a change that was made on the server. */
export async function refresh(ctx) {
  holdPlaces(ctx);
  takeAll(ctx);
  // Where it only moved something back, only that is drawn (#3962).
  await ctx.loadStage({ moved: true });
  // The rest of the app keeps its own copies, and saving an old one would bring the change back.
  await ctx.onChecked().catch(() => {});
  const { local } = ctx;
  // The list of other records is not stored, and it closes by itself when nothing is left in it. A screen of the app always stays.
  if (isOthers(local.activeContainerId) || isScreen(local.activeContainerId)) return;
  if (local.activeContainerId && !local.nodes.some((n) => n.id === local.activeContainerId)) {
    ctx.openNote(ctx.backTo()?.id || local.rootNodeId, { back: true });
  }
}

/** Undoes or redoes one change, then says what happened. `after` runs once it is done. */
async function takeStep(ctx, kind, { step, after = null, stuck = null, ...more }) {
  const { doc, hostEl } = ctx;
  const door = ctx.userApi() || ctx.api;
  const out = await door(`${ctx.coreBase()}/steps/${kind}`, { method: 'POST', body: { step, ...more } });
  if (out.status === 'changed') return void askWhich(ctx, kind, { ...out, step, after, stuck });
  await refresh(ctx);
  if (out.status === 'done') await after?.();
  else await stuck?.();
  const tell = (message, extra = {}) => showUndoToast({ doc, hostEl, message, durationMs: SHOWN_MS, ...extra });
  if (out.status === 'kept') return void tell(say('keptNow'));
  if (out.status === 'stuck') {
    return void tell(say(kind === 'undo' ? 'stuckUndo' : 'stuckRedo', { label: out.label, why: out.why }));
  }
  const back = { step };
  if (kind === 'redo') return void tell(describeDone(kind, out), { onUndo: () => go(ctx, 'undo', back) });
  if (out.can_return === false) return void tell(`${describeDone(kind, out)} ${say('fromBin')}`);
  return void tell(describeDone(kind, out), { more: [{ label: say('redo'), run: () => go(ctx, 'redo', back) }] });
}

/**
 * One at a time, in the order they were pressed. Without a step it takes the next one, as the log is by then. `take` is a
 * job of its own that waits its turn here (#3938).
 */
export function go(ctx, kind, given = null) {
  const base = ctx.coreBase();
  const run = async () => {
    try {
      // Strokes and moves are saved one after the other, and the last one is the one to take back.
      await ctx.local.ink?.queue;
      await ctx.local.ink?.saving;
      await ctx.local.arranging;
      await ctx.local.optionsSaved;
      // Words that were just left are the last change, and they have to be saved before they can be taken back.
      const isSaved = (await ctx.local.closing?.closed) ?? true;
      if (!isSaved && !given && kind === 'undo') return void ctx.setStatus(say('notSavedYet'));
      await ctx.settled();
      if (!given) await ctx.readSteps(ctx);
      // It was pressed for the notes of the other vault.
      if (base !== ctx.coreBase()) return;
      if (given?.take) return void (await given.take());
      const input = given ?? (ctx.steps[kind] && { step: ctx.steps[kind].step });
      if (input) await takeStep(ctx, kind, input);
      else ctx.setStatus(kind === 'undo' ? say('nothingUndo') : say('nothingRedo'));
    } catch (err) {
      ctx.setStatus(say(kind === 'undo' ? 'undoFailed' : 'redoFailed', { message: err.message }));
      // Another device may have been first, so what the menu offers is read again.
      await ctx.loadStage();
    }
  };
  ctx.undoing = (ctx.undoing ?? Promise.resolve()).then(run);
  return ctx.undoing;
}

/**
 * For the message about a change that was just made: undoes that one, whatever else is done here or in another tab.
 * `entry` is for a change that the server gave a name of its own. An action that changed nothing has nothing to undo.
 */
export function undoThis(ctx, { entry = null, after = null } = {}) {
  const step = entry ?? ctx.steps?.made;
  return step ? () => go(ctx, 'undo', { step, after }) : null;
}

const PARTS = [
  [/^title$|^name$/, 'part-title', true],
  [/\.(?:text|body|summary|description|why|blocks|markdown|content)\b/, 'part-words', true],
  [/^(?:x|y|col|order_idx|tab_order)$/, 'part-place', false],
  [/^properties_json\.style\b|^deltas_json\.(?:theme|roles|ground|tones)\b/, 'part-style', false],
  [/^(?:w|h|col_span|row_span)$|^properties_json\.look\b/, 'part-size', false],
  [/^properties_json\.slide\b/, 'part-slides', false],
];
const lastName = (part) => part.split('.').at(-1).replaceAll('_', ' ');

/** Both versions of what changed since, side by side. Nothing is written until one is chosen. */
function askWhich(ctx, kind, { label, parts, seen, step, after, stuck }) {
  const { doc, screen } = ctx;
  // The question would lie under the full view of a drawing.
  ctx.local.ink?.full?.close();
  const body = screen.body.pick;
  body.textContent = '';
  body.append(mk(doc, 'p', 'tk-nm-note', say('hasChangedSince', { label })));
  const shown = new Set();
  for (const { title, part, was, now } of parts) {
    const [, name, inWords] = PARTS.find(([re]) => re.test(part)) ?? [null, null, true];
    const head = `${title}: ${name ? say(name) : lastName(part)}`;
    if (!inWords && shown.has(head)) continue;
    shown.add(head);
    body.append(mk(doc, 'h3', 'tk-nm-head', head));
    if (!inWords) continue;
    const pair = mk(doc, 'dl', 'tk-pick');
    for (const [term, text] of [
      [say('earlier'), was],
      [say('now'), now],
    ]) {
      const side = mk(doc, 'div', 'tk-pick-side');
      side.append(mk(doc, 'dt', 'tk-bin-hint', term), mk(doc, 'dd', '', text || say('empty')));
      pair.append(side);
    }
    body.append(pair);
  }
  const choose = (pick) => () => screen.run(() => go(ctx, kind, { step, pick, seen, after, stuck }));
  body.append(
    menuRow(doc, { key: 'pick-now', label: say('keepWhatThere'), run: choose('now') }),
    menuRow(doc, { key: 'pick-earlier', label: say('useEarlierVersion'), run: choose('earlier') }),
  );
  screen.panels.open('pick', screen.moreButton());
}

const onMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');

/** The rows at the top of the menu. Each says what it will undo or do again. */
export function renderUndoRows(ctx, body, run) {
  const { doc } = ctx;
  for (const [kind, label] of [
    ['undo', say('undo')],
    ['redo', say('redo')],
  ]) {
    const next = ctx.steps?.[kind];
    const row = menuRow(doc, {
      key: `more-${kind}`,
      label,
      hint: next?.label ?? say('nothingYet'),
      disabled: !next,
      run: () => run(() => go(ctx, kind, { step: next.step })),
    });
    row.title = { undo: ['Ctrl+Z', '⌘Z'], redo: ['Ctrl+Y', '⇧⌘Z'] }[kind][Number(onMac())];
    body.appendChild(row);
  }
}

/** Which of the two a key press means, or null. */
export function readUndoKey(ev) {
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey) return null;
  const key = String(ev.key).toLowerCase();
  if (key === 'z') return ev.shiftKey ? 'redo' : 'undo';
  return key === 'y' && ev.ctrlKey && !ev.shiftKey ? 'redo' : null;
}

/** Whether a window is open on top of the note screen. */
export function isBehind(doc, hostEl) {
  // Any of them, because the page doesn't say which one was opened last.
  return [...(doc.querySelectorAll?.('dialog[open]') || [])].some((one) => !one.contains(hostEl));
}

/** The keys work while the note screen shows. While typing they belong to the words. */
export function bindUndoKeys(ctx) {
  const { doc, hostEl } = ctx;
  doc.addEventListener?.('keydown', (ev) => {
    const kind = readUndoKey(ev);
    const at = doc.activeElement;
    // Nothing is typed in a box that is only ticked, so there the keys are for the tick (#3452).
    const isTick = /^(?:checkbox|radio)$/.test(at?.type ?? '');
    const isField = /^(?:INPUT|TEXTAREA|SELECT)$/i.test(at?.tagName || '') && !isTick;
    const typing = isField || at?.isContentEditable;
    if (!kind || typing || !hostEl.getClientRects?.().length) return;
    if (isBehind(doc, hostEl)) return;
    ev.preventDefault();
    ev.stopPropagation();
    void go(ctx, kind);
  });
}
