// Undo and redo on the note screen (#3359): the keys, two rows in the menu and the button in each message. What can be undone is read from the change log, so it is still there after closing the app.

import { holdPlaces } from './note-screen-glide.js';
import { menuRow, mk } from './note-screen-menus.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const words = wordsFor('note-screen-undo', { left: 'You went to your other notes before this was saved.' });
const SHOWN_MS = 10_000;
const WAIT_MS = 8_000;
const START_MS = 250;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DEVICE_KEY = 'thoughtknot-device';
/** Told apart from every other one, on any page. It is only a name, so it does not have to be hard to guess. */
const newName = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`;
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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

/**
 * The ways to reach the server. A change goes through the user's own door where there is one, so the change log names
 * the user. Every change also names this device, and the ones made inside `asStep` are undone together.
 */
export function createDoors({ api, userApi, getZone = () => null }) {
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
    if (isChange(opts) && step && zone !== getZone()) throw new Error(words('left'));
    return door(named(url, opts), opts);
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
    newStep: newName,
    /** For changes that go on for a while, such as typing: they share a step, and nothing else has to wait for them. */
    inOwnStep: (name) => (url, opts) => userApi()(named(url, opts, name), opts),
    /** Whether an action is going on. */
    isSaving: () => step !== null,
    async asStep(fn) {
      const begunIn = getZone();
      // Another action that is still going finishes first, so that each has a step of its own. One that never ends, or
      // that has nothing to save yet, is not waited for.
      while (step) {
        const held = step;
        await Promise.race([last, pause(START_MS)]);
        if (wrote) await settled();
        if (step === held) step = null;
      }
      const mine = newName();
      [step, wrote, zone] = [mine, false, begunIn];
      const done = Promise.resolve().then(fn);
      last = done.catch(() => {});
      try {
        return await done;
      } finally {
        if (step === mine) step = null;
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

function describeDone(kind, out) {
  const words = [`${kind === 'undo' ? 'Undone' : 'Done again'}: ${out.label}.`];
  if (out.waiting > 0) words.push(`${some(out.waiting, 'link')} will return with another deleted item.`);
  if (out.stayed > 0)
    words.push(`${some(out.stayed, 'item')} ${out.stayed === 1 ? 'stays' : 'stay'} where you put it.`);
  if (out.unchecked > 0) {
    words.push(
      `${some(out.unchecked, 'item')} changed since the check, so ${out.unchecked === 1 ? 'it is' : 'they are'} not checked.`,
    );
  }
  return words.join(' ');
}

/** Reads everything again after a change that was made on the server. */
export async function refresh(ctx) {
  holdPlaces(ctx);
  await ctx.loadStage();
  // The rest of the app keeps its own copies, and saving an old one would bring the change back.
  await ctx.onChecked().catch(() => {});
  const { local } = ctx;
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
  const say = (message, extra = {}) => showUndoToast({ doc, hostEl, message, durationMs: SHOWN_MS, ...extra });
  if (out.status === 'kept') return void say('Kept as it is now.');
  const verb = kind === 'undo' ? 'undone' : 'done again';
  if (out.status === 'stuck') return void say(`${out.label} can’t be ${verb}. ${out.why}`);
  const back = { step };
  if (kind === 'redo') return void say(describeDone(kind, out), { onUndo: () => go(ctx, 'undo', back) });
  if (out.can_return === false) return void say(`${describeDone(kind, out)} You can put it back from the Bin.`);
  return void say(describeDone(kind, out), { more: [{ label: 'Redo', run: () => go(ctx, 'redo', back) }] });
}

/** One at a time, in the order they were pressed. Without a step it takes the next one, as the log is by then. */
export function go(ctx, kind, given = null) {
  const base = ctx.coreBase();
  const run = async () => {
    try {
      // Strokes and moves are saved one after the other, and the last one is the one to take back.
      await ctx.local.ink?.queue;
      await ctx.local.ink?.saving;
      await ctx.local.arranging;
      await ctx.local.optionsSaved;
      await ctx.settled();
      if (!given) await ctx.readSteps(ctx);
      // It was pressed for the notes of the other vault.
      if (base !== ctx.coreBase()) return;
      const input = given ?? (ctx.steps[kind] && { step: ctx.steps[kind].step });
      if (input) await takeStep(ctx, kind, input);
      else ctx.setStatus(kind === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.');
    } catch (err) {
      ctx.setStatus(`That could not be ${kind === 'undo' ? 'undone' : 'done again'}: ${err.message}`);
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
  [/^title$|^name$/, 'Title', true],
  [/\.(?:text|body|summary|description|why|blocks|markdown|content)\b/, 'Words', true],
  [/^(?:x|y|col|order_idx|tab_order)$/, 'Place', false],
  [/^properties_json\.style\b|^deltas_json\.(?:theme|roles)\b/, 'Style', false],
  [/^(?:w|h|col_span|row_span)$|^properties_json\.look\b/, 'Size', false],
  [/^properties_json\.slide\b/, 'Slides', false],
];
const lastName = (part) => part.split('.').at(-1).replaceAll('_', ' ');

/** Both versions of what changed since, side by side. Nothing is written until one is chosen. */
function askWhich(ctx, kind, { label, parts, seen, step, after, stuck }) {
  const { doc, screen } = ctx;
  // The question would lie under the full view of a drawing.
  ctx.local.ink?.full?.close();
  const body = screen.body.pick;
  body.textContent = '';
  body.append(mk(doc, 'p', 'tk-nm-note', `This has changed since: ${label}. Which version do you want?`));
  const shown = new Set();
  for (const { title, part, was, now } of parts) {
    const [, name, inWords] = PARTS.find(([re]) => re.test(part)) ?? [null, lastName(part), true];
    const head = `${title}: ${name.toLowerCase()}`;
    if (!inWords && shown.has(head)) continue;
    shown.add(head);
    body.append(mk(doc, 'h3', 'tk-nm-head', head));
    if (!inWords) continue;
    const pair = mk(doc, 'dl', 'tk-pick');
    for (const [term, text] of [
      ['Earlier', was],
      ['Now', now],
    ]) {
      const side = mk(doc, 'div', 'tk-pick-side');
      side.append(mk(doc, 'dt', 'tk-bin-hint', term), mk(doc, 'dd', '', text || 'Empty'));
      pair.append(side);
    }
    body.append(pair);
  }
  const choose = (pick) => () => screen.run(() => go(ctx, kind, { step, pick, seen, after, stuck }));
  body.append(
    menuRow(doc, { key: 'pick-now', label: 'Keep what is there now', run: choose('now') }),
    menuRow(doc, { key: 'pick-earlier', label: 'Use the earlier version', run: choose('earlier') }),
  );
  screen.panels.open('pick', screen.moreButton());
}

const onMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');

/** The rows at the top of the menu. Each says what it will undo or do again. */
export function renderUndoRows(ctx, body, run) {
  const { doc } = ctx;
  for (const [kind, label] of [
    ['undo', 'Undo'],
    ['redo', 'Redo'],
  ]) {
    const next = ctx.steps?.[kind];
    const row = menuRow(doc, {
      key: `more-${kind}`,
      label,
      hint: next?.label ?? 'nothing yet',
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
    const typing = /^(?:INPUT|TEXTAREA|SELECT)$/i.test(at?.tagName || '') || at?.isContentEditable;
    if (!kind || typing || !hostEl.getClientRects?.().length) return;
    if (isBehind(doc, hostEl)) return;
    ev.preventDefault();
    ev.stopPropagation();
    void go(ctx, kind);
  });
}
