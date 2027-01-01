// Tidy in the full view of a drawing (#3400): six ways to make it neat, how much, a look at the first drawing, and the way
// back to it. What is tried shows at once, and is saved as one step when the user goes on to something else.

import { firstNow, readFirsts } from './ink-first.js';
import { TIDY, tidy } from './ink-tidy.js';
import { draw, picked } from './note-screen-ink-full-view.js';
import { commit, flush, ready, swap } from './note-screen-ink-full-work.js';
import { barButton, menuHeading, menuRow, mk, panelButton } from './note-screen-menus.js';
import { refill, slider } from './note-pens.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('tidy', {
  tidy: 'Tidy',
  open: 'Tidy: make it neat',
  drawing: 'The whole drawing',
  line: 'One line',
  lines: 'The lines that are picked',
  smooth: 'Smooth',
  straighten: 'Straighten',
  shape: 'Make a shape',
  join: 'Join up',
  lineUp: 'Line up',
  evenPen: 'Even pen',
  'about-smooth': 'takes out the wobble',
  'about-straighten': 'straight sides',
  'about-shape': 'circle, box or triangle',
  'about-join': 'closes small gaps',
  'about-lineUp': 'same height, even gaps',
  'about-evenPen': 'one thickness',
  amount: 'How much',
  keep: 'Keep it',
  keepShort: 'Keep',
  compare: 'Show the first drawing over it',
  compareShort: 'Compare',
  back: 'Bring back my first drawing',
  backShort: 'My drawing',
  noBack: 'Your first drawing could not be read just now. Try again in a moment.',
  isBack: 'Your first drawing is back.',
  done: 'Drawing tidied.',
  nothing: 'There is nothing to change here with that.',
});
const PANEL = 'neat';
const AT_ONCE = 1000;
/** These two make lines the same as each other. */
const SEVERAL = ['lineUp', 'evenPen'];
const again = (f) => f.ctx.screen.panels.current() === PANEL && fillTidy(f.ctx);

/** The first version of a line. One from before a part was rubbed out in an older app is not of this line any more. */
function keptOf(f, line) {
  const kept = f.firsts?.get(line.id);
  return kept?.tidied.points.length === line.points.length ? kept : undefined;
}

/** The line as it was first drawn, where it is now. Undefined for one that was never tidied. */
function firstOf(f, line) {
  const was = f.tidy?.all.find(({ id }) => id === line.id) ?? line;
  const kept = keptOf(f, was);
  if (kept) return { ...was, ...firstNow(kept, was) };
  return was === line ? undefined : was;
}
const firstsOf = (f) =>
  picked(f)
    .map((line) => firstOf(f, line))
    .filter(Boolean);

/** Shows the picked lines with the option that is chosen, and with how much of it. */
function show(f) {
  const { all, option, amount, isWide } = f.tidy;
  const its = f.picks.length > 0 ? all.filter(({ id }) => f.picks.includes(id)) : all;
  const was = new Map(its.map((line) => [line.id, line]));
  const now = tidy(option, its, { all, amount, isWide }).filter((line) => {
    const { points, width } = was.get(line.id);
    const isOff = (a, b) => Math.abs(a - b) > 0.01;
    return (
      isOff(width, line.width) || line.points.some(([x, y], i) => isOff(x, points[i][0]) || isOff(y, points[i][1]))
    );
  });
  swap(
    f,
    all,
    // What it was goes along, because both have to be stored by the size that the note has now.
    now.map((line) => ({ ...line, first: 'keep', was: was.get(line.id) })),
  );
  f.isMoved = now.length > 0;
  return f.isMoved;
}

/** Each option starts from what the last one made. */
async function choose(f, option, isWide = false) {
  await ready(f);
  if (f.ctx.local.ink.isSaving) return;
  f.tidy = { option, isWide, amount: TIDY[option], all: f.lines, message: say('done') };
  if (!show(f)) {
    f.tidy = null;
    f.ctx.setStatus(say('nothing'));
  }
  again(f);
}

async function goBack(f) {
  if (f.tidy) {
    const { all } = f.tidy;
    Object.assign(f, { tidy: null, isMoved: false });
    swap(f, all, []);
  }
  // What is being saved gets there first, because that is what these lines and their first versions are read from.
  await flush(f);
  if (f.ctx.local.ink.isSaving) return;
  if (!(await f.readFirst())) return void f.ctx.setStatus(say('noBack'));
  const back = picked(f).flatMap((line) => {
    const kept = keptOf(f, line);
    return kept ? [{ ...line, ...firstNow(kept, line), first: 'back' }] : [];
  });
  if (back.length > 0) {
    swap(f, f.lines, back);
    await commit(f, say('isBack'));
  }
  again(f);
}

export function fillTidy(ctx) {
  const f = ctx.local.ink.full;
  if (!f) return ctx.screen.panels.close({ refocus: false });
  const { doc } = ctx;
  const its = picked(f);
  refill(ctx, PANEL, (body) => {
    body.append(menuHeading(doc, say(f.picks.length > 1 ? 'lines' : f.picks.length > 0 ? 'line' : 'drawing')));
    const options = mk(doc, 'div', 'tk-tidy-options');
    for (const option of Object.keys(TIDY)) {
      const isOn = f.tidy?.option === option;
      const row = menuRow(doc, {
        ...{ key: `neat-${option}`, label: say(option), hint: say(`about-${option}`), checked: isOn },
        run: () => void choose(f, option),
      });
      row.disabled = SEVERAL.includes(option) && its.length < 2;
      options.append(row);
    }
    body.append(options);
    if (f.tidy) {
      const set = (n) => {
        // It was saved with the slider at 0, so there is nothing to change any more.
        if (!f.tidy) return again(f);
        f.tidy.amount = n / 100;
        show(f);
      };
      body.append(
        slider(doc, {
          ...{ key: 'neat-amount', label: say('amount'), least: 0, most: 100, value: Math.round(f.tidy.amount * 100) },
          ...{ shown: (n) => region().percent(n / 100), run: set, live: set },
        }),
      );
    }
    const foot = mk(doc, 'div', 'tk-pen-foot');
    const act = (key, run, more = {}) =>
      barButton(doc, { key: `neat-${key}`, label: say(key), text: say(`${key}Short`), run, ...more });
    if (f.tidy) foot.append(act('keep', () => void Promise.resolve(flush(f)).then(() => again(f)), { cls: 'is-main' }));
    if (firstsOf(f).length > 0 || f.tidy) {
      const compare = () => {
        f.isComparing = !f.isComparing;
        draw(f);
        again(f);
      };
      foot.append(
        act('compare', compare, { pressed: Boolean(f.isComparing) }),
        act('back', () => void goBack(f)),
      );
    }
    if (foot.children.length > 0) body.append(foot);
  });
  f.makeRoom(ctx.screen.body[PANEL]);
}

/** Gets the first versions of the lines, which are kept beside the drawing. When that fails, the ones from before stay. */
async function readFirst(f) {
  const { ctx } = f;
  const drawing = ctx.local.ink.picked;
  const of = `owner_id=app:drawing&target_container_id=${encodeURIComponent(drawing)}&limit=${AT_ONCE}`;
  const rows = [];
  let some;
  const nothing = () => ({ view_overrides: null });
  do {
    const at = `${ctx.coreBase()}/view-overrides?${of}&offset=${rows.length}`;
    ({ view_overrides: some } = await ctx.api(at).catch(nothing));
    if (!some) return false;
    rows.push(...some);
  } while (some.length === AT_ONCE);
  if (ctx.local.ink.full !== f || ctx.local.ink.picked !== drawing) return false;
  f.firsts = readFirsts(rows);
  if (f.isComparing) draw(f);
  again(f);
  return true;
}

/** Tidy for a full view that opens. */
export function bindTidy(f) {
  const { ctx } = f;
  f.firsts = new Map();
  f.ghosts = () => (f.isComparing ? firstsOf(f) : []);
  f.readFirst = () => readFirst(f);
  ctx.screen.fill[PANEL] = () => fillTidy(ctx);
  // What was tried is kept when the panel goes, as every other change is.
  ctx.screen.onClosed = () => {
    f.makeRoom(null);
    if (ctx.local.ink.full === f && f.tidy) void flush(f);
    if (f.isComparing && ctx.local.ink.full === f) {
      f.isComparing = false;
      draw(f);
    }
  };
}

export const tidyButton = (ctx, more = {}) =>
  panelButton(ctx.screen, ctx.doc, 'full-tidy', PANEL, {
    ...{ label: say('open'), text: say('tidy'), iconName: 'tidy' },
    ...more,
  });

/**
 * Opens the panel in the full view, with one of the options chosen if there is one. It is kept as any other. `isWide` is
 * for Join up, to close a larger gap than it does by itself. With a `line` it is for that one, which is selected.
 */
export async function openTidy(ctx, openFull, { option = null, isWide = false, line = null } = {}) {
  if (!ctx.local.ink.full) await openFull(ctx);
  const { full } = ctx.local.ink;
  if (!full) return;
  if (line) {
    full.picks = [line];
    draw(full);
    full.tools();
  }
  ctx.screen.panels.open(PANEL, full.foot.querySelector('[data-k="full-tidy"]'));
  if (option) await choose(full, option, isWide);
}

/** The button beside a selected drawing. It opens the full view with the panel. */
export const tidyFirst = (ctx, openFull) =>
  barButton(ctx.doc, {
    ...{ key: 'ink-tidy', label: say('open'), iconName: 'tidy' },
    run: () => openTidy(ctx, openFull),
  });
