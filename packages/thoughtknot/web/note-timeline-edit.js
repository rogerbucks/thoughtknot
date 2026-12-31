// The strip of a timeline where it is edited in three steps: pick a time, pick an item, and pick what it does (#3345). A
// chosen moment or change of look shows its own settings here.

import { takesIn } from './ink-effect.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { effectsIn, endOf } from './note-timeline-data.js';
import {
  EFFECTS,
  PACES,
  TINTS,
  clock,
  describeLook,
  lookAt,
  makeEffect,
  makeLook,
  nameOfEffect,
} from './note-timeline-fx.js';
import { renderInkEffect } from './note-ink-effect-edit.js';
import { choose, countLines, drawingsHere, drawingsOn, keepInSight, titleOf } from './note-timeline-ink.js';
import { moveCues, moveMoment } from './note-timeline-rows.js';

const NUDGE = 100;
/** The least that one run of an ink effect takes. */
const LEAST_RUN = 100;

/** The items of the open note itself, for choosing one from a list. */
function itemsHere({ local }) {
  const byId = new Map(local.nodes.map((n) => [n.id, n]));
  return local.placements
    .filter((p) => !p.deleted_at && p.parent_id === local.activeContainerId)
    .sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0))
    .map((p) => byId.get(p.child_id))
    .filter((n) => n && n.kind !== 'ink');
}

function select(doc, { key, label, options, value, change }) {
  const el = mk(doc, 'select', 'tk-tl-select');
  el.dataset.k = key;
  el.setAttribute('aria-label', label);
  for (const [id, text] of options) {
    const option = mk(doc, 'option', '', text);
    option.value = id;
    el.append(option);
  }
  el.value = value;
  el.onchange = () => change(el.value);
  return el;
}

const row = (doc, ...parts) => {
  const el = mk(doc, 'div', 'tk-tl-part');
  el.append(...parts.filter(Boolean));
  return el;
};

/** Everything that is in the note at some depth. */
function insideOf({ local }) {
  const found = new Set([local.activeContainerId]);
  for (const id of found) {
    for (const p of local.placements) if (!p.deleted_at && p.parent_id === id) found.add(p.child_id);
  }
  for (const id of drawingsOn({ local }, found)) found.add(id);
  return found;
}

/** Effects whose item was deleted or taken out. They play again once it is back. */
export function countWaiting(ctx, { track, cues }) {
  const here = insideOf(ctx);
  const out = effectsIn(cues.filter((c) => !here.has(c.target_node_id))).length;
  return (track.waiting ?? 0) + out;
}

function waitingNote(ctx, tl) {
  const n = countWaiting(ctx, tl.data);
  if (n === 0) return null;
  const words =
    n === 1 ? '1 effect waiting for its item to come back' : `${n} effects waiting for their items to come back`;
  return mk(ctx.doc, 'span', 'tk-tl-hint', words);
}

function renderSteps(ctx, tl) {
  const { doc } = ctx;
  const steps = mk(doc, 'ol', 'tk-tl-steps3');
  for (const words of ['Drag the playhead to a time', 'Press an item on the page', 'Choose what it does'])
    steps.append(mk(doc, 'li', '', words));
  // Where the user's own tools can't be used, a drawing can't be picked.
  const drawings = ctx.userApi() ? drawingsHere(ctx) : [];
  const items = [...itemsHere(ctx), ...drawings.map((id) => ({ id, title: titleOf(ctx, id) }))];
  const list = select(doc, {
    key: 'tl-pick',
    label: 'Or pick an item from a list',
    options: [['', 'Or pick from a list'], ...items.map((n) => [n.id, n.title || 'Untitled'])],
    value: '',
    change: (id) => {
      if (!id) return;
      ctx.local.bringIntoView = id;
      choose(ctx, id);
    },
  });
  return [row(doc, steps, items.length > 0 && list, waitingNote(ctx, tl))];
}

/** Buttons for a little earlier and a little later, for people who can't drag. */
const nudges = (doc, key, move) =>
  [
    ['earlier', 'Earlier', -NUDGE],
    ['later', 'Later', NUDGE],
  ].map(([id, text, by]) =>
    barButton(doc, { key: `${key}-${id}`, label: `${text} by a tenth of a second`, text, run: () => void move(by) }),
  );

function renderMoment(ctx, tl, moment) {
  const { doc } = ctx;
  const save = (patch) =>
    tl.change(({ moments }) => ({
      set: { moments: moments.map((m) => (m.id === moment.id ? { ...m, ...patch } : m)) },
    }));
  const name = mk(doc, 'input', 'tk-tl-input');
  name.dataset.k = 'tl-moment-name';
  // The panel can be drawn again while the user types, and what was typed by then goes on in the new box.
  name.value = tl.typed?.id === moment.id ? tl.typed.name : moment.name;
  name.oninput = () => (tl.typed = { id: moment.id, name: name.value });
  let known = moment.name;
  const done = () => {
    if (tl.isDrawing || name.value === known) return;
    known = name.value;
    tl.typed = null;
    void save({ name: name.value.trim() || 'Moment' });
  };
  name.setAttribute('aria-label', 'Name of this moment');
  name.onchange = done;
  name.onblur = done;
  name.onkeydown = (ev) => {
    if (ev.key === 'Enter') name.blur();
  };
  const items = itemsHere(ctx);
  const see = select(doc, {
    key: 'tl-moment-see',
    label: 'Item to show at this moment',
    options: [['', 'the whole note'], ...items.map((n) => [n.id, n.title || 'Untitled'])],
    value: items.some((n) => n.id === moment.see) ? moment.see : '',
    change: (id) => void save({ see: id || null }),
  });
  const shows = mk(doc, 'label', 'tk-tl-label', 'Shows ');
  shows.append(see);
  const move = async (by) => {
    await moveMoment(tl, moment.id, by);
    const now = tl.data?.moments.find((m) => m.id === moment.id);
    if (now) tl.jump(now.at);
  };
  const remove = () => {
    tl.picked = null;
    void tl.change(
      ({ moments }) => ({ set: { moments: moments.filter((m) => m.id !== moment.id) } }),
      'Moment deleted.',
    );
  };
  return [
    row(
      doc,
      mk(doc, 'b', '', `Moment at ${clock(moment.at)}`),
      name,
      shows,
      ...nudges(doc, 'tl-moment', move),
      barButton(doc, {
        key: 'tl-moment-delete',
        label: 'Delete this moment',
        text: 'Delete',
        iconName: 'bin',
        run: remove,
      }),
      barButton(doc, {
        key: 'tl-moment-done',
        label: 'Done',
        text: 'Done',
        iconName: 'check',
        run: () => tl.pick(null),
      }),
    ),
  ];
}

/** Adds an effect to the chosen item at the playhead, and plays it once. */
async function addEffect(ctx, tl, item, name) {
  const lines = countLines(ctx, item.id);
  tl.halt();
  const at = Math.round(tl.now());
  let end = at;
  const make = (now) => {
    const create = makeEffect(now, name, item.id, at, lines);
    end = Math.max(...create.map(endOf));
    return { cues: { create } };
  };
  tl.picked = null;
  if (!(await tl.change(make, `"${item.title}" ${EFFECTS[name].does} at ${clock(at)}.`))) return;
  keepInSight(ctx);
  tl.jump(at);
  tl.play(end);
}

const removeEffect = (tl, effect) => {
  tl.picked = null;
  return tl.change(
    (now) => {
      const own = effectsIn(now.cues).find((e) => e.id === effect.id);
      return own && { cues: { delete: own.cues.map((c) => ({ id: c.id, expected_rev: c.rev })) } };
    },
    `${nameOfEffect(effect)} taken off.`,
  );
};

function renderChip(ctx, tl, effect) {
  const { doc } = ctx;
  const name = nameOfEffect(effect);
  const chip = mk(doc, 'span', 'tk-tl-chip');
  const isOn = effect.cues.some((c) => c.id === tl.picked?.id);
  const go = () => {
    tl.jump(effect.at);
    tl.pick(isOn ? null : { kind: 'cue', id: effect.cues.at(-1).id });
  };
  chip.append(
    barButton(doc, {
      key: `tl-chip-${effect.id}`,
      label: `${name} at ${clock(effect.at)}`,
      text: `${clock(effect.at)} ${name}`,
      pressed: isOn,
      run: go,
    }),
    barButton(doc, {
      key: `tl-off-${effect.id}`,
      label: `Take off ${name} at ${clock(effect.at)}`,
      iconName: 'close',
      run: () => void removeEffect(tl, effect),
    }),
  );
  return chip;
}

/** The settings of one change of look: how it moves, how long it takes, when it is, and a copy of it. */
function renderCue(ctx, tl, effect, cue) {
  const { doc } = ctx;
  const patch = (next) =>
    tl.change((now) => {
      const own = now.cues.find((c) => c.id === cue.id);
      return own && { cues: { update: [{ id: own.id, expected_rev: own.rev, patch: next(own) }] } };
    });
  const paces = mk(doc, 'div', 'tk-nm-seg');
  for (const [easing, label] of cue.duration_ms > 0 && !cue.props.ink ? PACES : []) {
    const run = () => void patch(() => ({ easing }));
    paces.append(menuRow(doc, { key: `tl-pace-${easing}`, label, checked: cue.easing === easing, run }));
  }
  const takes = (by) => void patch((own) => ({ duration_ms: Math.max(100, own.duration_ms + by) }));
  const move = async (by) => {
    await moveCues(tl, [cue.id], by);
    const now = tl.data?.cues.find((c) => c.id === cue.id);
    if (now) tl.jump(endOf(now));
  };
  const copy = () => {
    const at = Math.round(tl.now());
    const { track_id, target_node_id, duration_ms, easing, props } = cue;
    const { create } = makeLook({ track: { id: track_id }, cues: [] }, target_node_id, at, withoutName(props));
    // It is complete at the playhead. Ink can go several times, and `duration_ms` is one of those.
    const runs = duration_ms > 0 ? takesIn({ duration_ms }, props) / duration_ms : 1;
    const fits = Math.min(duration_ms, Math.floor(at / runs));
    const long = props.ink ? Math.max(LEAST_RUN, fits) : fits;
    const own = { ...create[0], easing, duration_ms: long, at_ms: Math.max(0, at - Math.round(long * runs)) };
    void tl.change(() => ({ cues: { create: [own] } }), `Copied to ${clock(at)}.`);
  };
  return row(
    doc,
    mk(doc, 'span', 'tk-tl-label', `${clock(endOf(cue))} ${describeLook(cue.props)}`),
    paces.children.length > 0 && paces,
    cue.duration_ms > 0 &&
      barButton(doc, { key: 'tl-shorter', label: 'Make it take less time', text: '−', run: () => takes(-NUDGE) }),
    cue.duration_ms > 0 && mk(doc, 'span', 'tk-tl-label', `takes ${Number((cue.duration_ms / 1000).toFixed(1))} s`),
    cue.duration_ms > 0 &&
      barButton(doc, { key: 'tl-longer', label: 'Make it take more time', text: '+', run: () => takes(NUDGE) }),
    ...nudges(doc, 'tl-cue', move),
    barButton(doc, { key: 'tl-copy', label: 'Copy this change to the playhead', text: 'Copy to playhead', run: copy }),
    effect.cues.length > 1 &&
      barButton(doc, {
        key: 'tl-cue-delete',
        label: 'Delete this change',
        text: 'Delete',
        iconName: 'bin',
        run: () => {
          tl.picked = null;
          void tl.change((now) => {
            const own = now.cues.find((c) => c.id === cue.id);
            return own && { cues: { delete: [{ id: own.id, expected_rev: own.rev }] } };
          }, 'Change deleted.');
        },
      }),
  );
}

const withoutName = ({ fx: _fx, ...look }) => look;

/** The exact look at this time. */
function renderFine(ctx, tl, item) {
  const { doc } = ctx;
  const now = lookAt(tl.data.cues, item.id, tl.now());
  const set = (look) =>
    void tl.change(
      (data) => ({ cues: makeLook(data, item.id, Math.round(tl.now()), look) }),
      `Saved at ${clock(tl.now())}.`,
    );
  const shows = mk(doc, 'div', 'tk-nm-seg');
  for (const [value, label] of [
    [1, 'Show'],
    [0.25, 'Dim'],
    [0, 'Hide'],
  ]) {
    const checked = Math.abs((now.opacity ?? 1) - value) < 0.05;
    shows.append(menuRow(doc, { key: `tl-show-${value}`, label, checked, run: () => set({ opacity: value }) }));
  }
  const size = now.scale ?? 1;
  const sized = (by) => () => set({ scale: Number(Math.min(3, Math.max(0.3, size + by)).toFixed(2)) });
  const tints = Object.entries(TINTS).map(([key, name]) => {
    const isOn = now.fill === key;
    const label = `${name} tint`;
    const b = barButton(doc, {
      key: `tl-tint-${key}`,
      label,
      pressed: isOn,
      run: () => set({ fill: isOn ? 'none' : key }),
    });
    const dot = mk(doc, 'span', 'tk-tl-tint');
    dot.dataset.tint = key;
    b.append(dot);
    return b;
  });
  const isLit = Number(now.highlight ?? 0) > 0.5;
  const line = () => set({ highlight: isLit ? 0 : 1 });
  return row(
    doc,
    shows,
    barButton(doc, { key: 'tl-smaller', label: 'Smaller', text: 'A−', run: sized(-0.1) }),
    barButton(doc, { key: 'tl-bigger', label: 'Bigger', text: 'A+', run: sized(0.1) }),
    ...tints,
    barButton(doc, { key: 'tl-outline', label: 'Outline', text: 'Outline', pressed: isLit, run: line }),
  );
}

function renderItem(ctx, tl, item) {
  const { doc } = ctx;
  const own = effectsIn(tl.data.cues).filter((e) => e.target === item.id);
  const ask = mk(doc, 'b', '', `At ${clock(tl.now())}, "${item.title}" should…`);
  ask.className = 'tk-tl-ask';
  const buttons = mk(doc, 'div', 'tk-tl-choices');
  const hasInk = countLines(ctx, item.id) > 0;
  for (const [name, effect] of Object.entries(EFFECTS)) {
    if (effect.needsInk ? !hasInk : item.isInk) continue;
    const run = () => void addEffect(ctx, tl, item, name);
    buttons.append(
      barButton(doc, { key: `tl-fx-${name}`, label: effect.name, text: effect.name, cls: 'tk-tl-fx', run }),
    );
  }
  const fine = () => {
    tl.isFine = !tl.isFine;
    tl.redraw();
  };
  const label = 'Set the exact look at this time';
  // A drawing has no box of its own, so what is for boxes is left out.
  const tune = { key: 'tl-fine', label, text: 'Fine-tune', iconName: 'options', pressed: tl.isFine, run: fine };
  if (!item.isInk) buttons.append(barButton(doc, tune));
  const parts = [row(doc, ask, buttons)];
  if (tl.isFine && !item.isInk) parts.push(renderFine(ctx, tl, item));
  if (own.length > 0) {
    const chips = mk(doc, 'div', 'tk-tl-choices');
    chips.append(mk(doc, 'span', 'tk-tl-label', 'So far'), ...own.map((effect) => renderChip(ctx, tl, effect)));
    const clear = () => {
      tl.picked = null;
      const rows = (now) => now.cues.filter((c) => c.target_node_id === item.id);
      void tl.change(
        (now) => ({ cues: { delete: rows(now).map((c) => ({ id: c.id, expected_rev: c.rev })) } }),
        `Every effect of "${item.title}" taken off.`,
      );
    };
    if (own.length > 1)
      chips.append(
        barButton(doc, { key: 'tl-clear', label: 'Take off every effect of this item', text: 'Clear all', run: clear }),
      );
    parts.push(row(doc, chips));
  }
  for (const effect of own) {
    const cue = effect.cues.find((c) => c.id === tl.picked?.id);
    if (cue) parts.push(renderCue(ctx, tl, effect, cue));
    if (cue?.props.ink) parts.push(renderInkEffect(ctx, tl, cue));
  }
  return parts;
}

/** What the strip is about: a moment, the chosen item, or how to begin. */
export function renderEdit(ctx, tl) {
  const strip = mk(ctx.doc, 'div', 'tk-tl-edit');
  const moment = tl.picked?.kind === 'moment' && tl.data.moments.find((m) => m.id === tl.picked.id);
  const item = moment ? null : tl.chosenItem();
  if (moment) strip.append(...renderMoment(ctx, tl, moment));
  else strip.append(...(item ? renderItem(ctx, tl, item) : renderSteps(ctx, tl)));
  return strip;
}
