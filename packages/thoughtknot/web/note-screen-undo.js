// Undo and redo on the note screen (#3359): the keys, two rows in the menu, the button in each message, and the list of
// recent changes. What can be undone is read from the change log, so it is still there after closing the app.

import { holdPlaces } from './note-screen-glide.js';
import { barButton, menuRow, mk, renderElsewhere } from './note-screen-menus.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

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
export function createDoors({ api, userApi }) {
  const device = deviceName();
  let step = null;
  let wrote = false;
  let last = Promise.resolve();
  const isChange = (opts) => Boolean(opts?.method) && opts.method !== 'GET';
  const named = (url, opts, given = null) => {
    if (isChange(opts) && !given) wrote = true;
    const mine = given ?? step;
    const marks = `by=${device}${mine && isChange(opts) ? `&step=${mine}` : ''}`;
    return `${url}${url.includes('?') ? '&' : '?'}${marks}`;
  };
  const user = () => {
    const door = userApi();
    return door && ((url, opts) => door(named(url, opts), opts));
  };
  const door = () => user() ?? ((url, opts) => api(named(url, opts), opts));
  /** Resolves once the action that is being saved has finished. */
  const settled = () => (step && wrote ? Promise.race([last, pause(WAIT_MS)]) : Promise.resolve());
  return {
    userApi: user,
    api: (url, opts) => (isChange(opts) ? door() : api)(url, opts),
    newStep: newName,
    /** For changes that go on for a while, such as typing: they share a step, and nothing else has to wait for them. */
    inOwnStep: (name) => (url, opts) => userApi()(named(url, opts, name), opts),
    async asStep(fn) {
      // Another action that is still going finishes first, so that each has a step of its own. One that never ends, or
      // that has nothing to save yet, is not waited for.
      while (step) {
        const held = step;
        await Promise.race([last, pause(START_MS)]);
        if (wrote) await settled();
        if (step === held) step = null;
      }
      const mine = newName();
      [step, wrote] = [mine, false];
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
      ctx.steps = await door()(`${ctx.coreBase()}/steps${step ? `?step=${step}` : ''}`).catch(() => ({}));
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

async function refresh(ctx) {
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
async function takeStep(ctx, kind, { step, after = null, ...more }) {
  const { doc, hostEl } = ctx;
  const door = ctx.userApi() || ctx.api;
  const out = await door(`${ctx.coreBase()}/steps/${kind}`, { method: 'POST', body: { step, ...more } });
  if (out.status === 'changed') return void askWhich(ctx, kind, { ...out, step, after });
  await refresh(ctx);
  if (out.status === 'done') after?.();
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
function go(ctx, kind, given = null) {
  const run = async () => {
    try {
      // Strokes and moves are saved one after the other, and the last one is the one to take back.
      await ctx.local.ink?.queue;
      await ctx.local.ink?.saving;
      await ctx.local.arranging;
      await ctx.settled();
      if (!given) await ctx.readSteps(ctx);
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
function askWhich(ctx, kind, { label, parts, seen, step, after }) {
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
  const choose = (pick) => () => screen.run(() => go(ctx, kind, { step, pick, seen, after }));
  body.append(
    menuRow(doc, { key: 'pick-now', label: 'Keep what is there now', run: choose('now') }),
    menuRow(doc, { key: 'pick-earlier', label: 'Use the earlier version', run: choose('earlier') }),
  );
  screen.panels.open('pick', screen.moreButton());
}

const when = (iso) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const WHO = { here: 'You', elsewhere: 'You, on another device or screen', ai: 'An AI tool' };

async function openChanges(ctx) {
  const { doc, screen } = ctx;
  const body = screen.body.changes;
  const again = screen.panels.current() === 'changes';
  if (!again) body.textContent = '';
  if (!ctx.userApi()) {
    const text = 'Only you can see this, so it opens in ThoughtKnot and not beside an assistant.';
    renderElsewhere(doc, body, { text, url: ctx.checkUrl(ctx.local.activeContainerId), key: 'changes-open' });
    return void screen.panels.open('changes', screen.moreButton());
  }
  if (!again) {
    body.append(mk(doc, 'p', 'tk-nm-note', 'Getting the list.'));
    screen.panels.open('changes', screen.moreButton());
  }
  const parts = [];
  try {
    const { changes } = await ctx.userApi()(`${ctx.coreBase()}/steps/changes`);
    const list = mk(doc, 'ul', 'tk-bin-list');
    for (const [i, one] of changes.entries()) {
      const row = mk(doc, 'li', 'tk-bin-row');
      const words = mk(doc, 'div', 'tk-bin-words');
      const hint = `${WHO[one.by]}, ${when(one.at)}.${one.undone ? ' Undone.' : ''}`;
      words.append(mk(doc, 'span', 'tk-bin-title', one.label), mk(doc, 'span', 'tk-bin-hint', hint));
      row.append(words);
      const kind = one.undone ? 'redo' : 'undo';
      const text = one.undone ? 'Redo this' : 'Undo this';
      const press = async () => {
        await go(ctx, kind, { step: one.step });
        if (screen.panels.current() === 'changes') await openChanges(ctx);
      };
      if (one.can) {
        row.append(
          barButton(doc, { key: `change-${i}`, label: `${text}: ${one.label}`, text, run: () => void press() }),
        );
      }
      list.append(row);
    }
    const intro = changes.length > 0 ? 'The latest changes, by you and by AI tools.' : 'No changes yet.';
    parts.push(mk(doc, 'p', 'tk-nm-note', intro), list);
  } catch (err) {
    parts.push(mk(doc, 'p', 'tk-nm-note', `The list could not be opened: ${err.message}`));
  }
  body.textContent = '';
  body.append(...parts);
  screen.panels.holdFocus();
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
  body.appendChild(menuRow(doc, { key: 'more-changes', label: 'Recent changes', run: () => void openChanges(ctx) }));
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
