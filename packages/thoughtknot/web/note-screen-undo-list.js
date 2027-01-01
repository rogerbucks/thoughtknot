// Undo and Redo of several changes at once in Notes (#3938). The list comes from the change log, and each change is taken
// back on its own, so everything that Undo checks for one is checked for each.
import { mk, menuHeading, menuRow } from './note-screen-menus.js';
import { describeDone, go, refresh } from './note-screen-undo.js';
import { drawSteps } from './undo-list.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteUndoList', {
  several: 'Undo or redo several',
  hint: 'see each change',
  undo: 'Undo',
  redo: 'Redo',
  loading: 'Getting your changes.',
  failed: 'Your changes could not be listed: {why}',
  none: 'Nothing to undo or redo yet.',
  changes: { one: '{count} change', other: '{count} changes' },
  stopped: 'It stopped at: {label}. {why}',
  asks: 'It stopped at a change that needs your choice.',
});
const SHOWN_MS = 10_000;
const KINDS = ['undo', 'redo'];

/** Takes them one after the other, and stops at the first that can't be taken. What was done until then stays done. */
async function takeSeveral(ctx, kind, lines) {
  const door = ctx.userApi() || ctx.api;
  // A step belongs to one vault, and so do the names in the message.
  const base = ctx.coreBase();
  const hasLeft = () => ctx.coreBase() !== base;
  const done = [];
  const sum = { waiting: 0, stayed: 0, unchecked: 0 };
  let canReturn = true;
  let stop = null;
  for (const line of lines) {
    const ask = { method: 'POST', body: { step: line.step } };
    const out = await door(`${base}/steps/${kind}`, ask).catch((err) => ({
      status: 'failed',
      why: err.message,
    }));
    if (hasLeft()) return;
    if (out.status !== 'done') {
      stop = { ...out, line };
      break;
    }
    done.push(line);
    canReturn &&= out.can_return !== false;
    for (const key of Object.keys(sum)) sum[key] += out[key] ?? 0;
  }
  await refresh(ctx);
  if (hasLeft()) return;
  const words = done.length > 0 ? [describeDone(kind, { ...sum, label: say('changes', { count: done.length }) })] : [];
  if (stop?.status === 'changed') words.push(say('asks'));
  else if (stop) words.push(say('stopped', { label: stop.line.label, why: stop.why }));
  const [back, label] = kind === 'undo' ? ['redo', say('redo')] : ['undo', say('undo')];
  const again = () => go(ctx, back, { take: () => takeSeveral(ctx, back, [...done].reverse()) });
  const more = done.length > 0 && canReturn ? [{ label, run: again }] : [];
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message: words.join(' '), durationMs: SHOWN_MS, more });
  // Both versions are shown as for a single Undo, once this one is over.
  if (stop?.status === 'changed') void go(ctx, kind, { step: stop.line.step });
}

function draw(ctx, body, found) {
  const { doc, screen } = ctx;
  body.textContent = '';
  for (const kind of KINDS) {
    const { lines = [], more } = found[kind] ?? {};
    if (lines.length === 0) continue;
    const run = (count) => {
      screen.panels.close();
      const taken = lines.slice(0, count);
      const given = count === 1 ? { step: taken[0].step } : { take: () => takeSeveral(ctx, kind, taken) };
      return go(ctx, kind, given);
    };
    body.append(menuHeading(doc, say(kind)), drawSteps(doc, { kind, lines, more, run }));
  }
  if (!body.children.length) body.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  if (screen.panels.current() === 'steps') body.querySelector?.('.tk-step')?.focus?.();
}

/** Opens the list. What is still being saved is waited for, so that the newest change is in it. */
export function openSteps(ctx) {
  const { doc, screen } = ctx;
  const body = screen.body.steps;
  const tell = (text) => {
    body.textContent = '';
    body.append(mk(doc, 'p', 'tk-nm-note', text));
  };
  tell(say('loading'));
  screen.panels.open('steps', screen.moreButton());
  const take = async () => {
    const base = ctx.coreBase();
    try {
      const found = await (ctx.userApi() || ctx.api)(`${base}/steps/list`);
      // The names of one vault are not shown in the other.
      if (base === ctx.coreBase()) draw(ctx, body, found);
      else screen.panels.close();
    } catch (err) {
      tell(say('failed', { why: err.message }));
    }
  };
  return go(ctx, 'undo', { take });
}

/** The row under Undo and Redo in the menu. */
export function undoListRow(ctx, body) {
  const isNone = !ctx.steps?.undo && !ctx.steps?.redo;
  const run = () => void openSteps(ctx);
  body.append(menuRow(ctx.doc, { key: 'more-steps', label: say('several'), hint: say('hint'), disabled: isNone, run }));
}
