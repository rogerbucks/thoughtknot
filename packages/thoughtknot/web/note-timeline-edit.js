// The strip of a timeline where it is edited in three steps: pick a time, pick an item, and pick what it does (#3345). A
// chosen moment or change of look shows its own settings here.

import { takesIn } from './ink-effect.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { groupDone, onGroup, renderGroup } from './note-ink-groups.js';
import { effectsIn, endOf, targetOf } from './note-timeline-data.js';
import {
  aboutPart,
  linesOfEffect,
  onPicked,
  pickedOf,
  pickLines,
  renderLines,
  renderName,
  lineIds,
} from './note-ink-parts.js';
import {
  EFFECTS,
  clock,
  describeLook,
  effectDone,
  effectName,
  makeEffect,
  makeLook,
  nameOfEffect,
  paceNames,
} from './note-timeline-fx.js';
import { isMoving } from './note-motion-time.js';
import { kindOfItem } from './note-item-effects.js';
import { renderInkBar } from './note-ink-bar.js';
import { bookOf, flipButton, flipFor, stretched } from './note-ink-flip.js';
import { renderInkEffect } from './note-ink-effect-edit.js';
import { choose, countLines, drawingsHere, drawingsOn, keepInSight, titleOf } from './note-timeline-ink.js';
import { moveCues, moveMoment } from './note-timeline-drag.js';
import { renderFine } from './note-timeline-fine.js';
import { renderInnerChoice } from './note-timeline-inner.js';
import { bindTyping } from './note-timeline-typed.js';
import { untitled } from './common-words.js';
import { parseCueProps } from './timeline-engine.js';
import { placesShown, showsOthers } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTimelineEdit', {
  waiting: {
    one: '{count} effect waiting for its item to come back',
    other: '{count} effects waiting for their items to come back',
  },
  dragPlayheadTime: 'Drag the playhead to a time',
  pressItemPage: 'Press an item on the page',
  chooseWhatDoes: 'Choose what it does',
  pickItemFrom: 'Or pick an item from a list',
  pickFromList: 'Or pick from a list',
  earlier: 'Earlier',
  later: 'Later',
  earlierBy: 'Earlier by a tenth of a second',
  laterBy: 'Later by a tenth of a second',
  nameMoment: 'Name of this moment',
  itemShowMoment: 'Item to show at this moment',
  wholeNote: 'the whole note',
  shows: 'Shows',
  momentDeleted: 'Moment deleted.',
  moment: 'Moment at {time}',
  deleteMoment: 'Delete this moment',
  delete: 'Delete',
  done: 'Done',
  takenOff: '{name} taken off.',
  nameAbout: '{name}, {about}',
  nameAt: '{name} at {time}',
  takeOff: 'Take off {name} at {time}',
  copied: 'Copied to {time}.',
  makeTakeLess: 'Make it take less time',
  takes: 'takes {seconds} s',
  makeTakeMore: 'Make it take more time',
  copyChangePlayhead: 'Copy this change to the playhead',
  copyPlayhead: 'Copy to playhead',
  deleteChange: 'Delete this change',
  changeDeleted: 'Change deleted.',
  should: 'At {time}, "{title}" should…',
  setExactLook: 'Set the exact look at this time',
  fineTune: 'Fine-tune',
  far: 'So far',
  everyEffectTaken: 'Every effect of "{title}" taken off.',
  takeOffEvery: 'Take off every effect of this item',
  clearAll: 'Clear all',
  ready: 'Ready-made',
  readyLong: 'Show ready-made effects for ink',
});

const NUDGE = 100;
/** The least that one run of an ink effect takes. */
const LEAST_RUN = 100;

/** The items of the open note itself, for choosing one from a list. None while it shows those of another note. */
function itemsHere({ local }) {
  if (showsOthers(local, local.activeContainerId)) return [];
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
  if (showsOthers(local, local.activeContainerId))
    for (const p of placesShown(local, local.activeContainerId)) found.add(p.child_id);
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
  return mk(ctx.doc, 'span', 'tk-tl-hint', say('waiting', { count: n }));
}

function renderSteps(ctx, tl) {
  const { doc } = ctx;
  const steps = mk(doc, 'ol', 'tk-tl-steps3');
  for (const words of [say('dragPlayheadTime'), say('pressItemPage'), say('chooseWhatDoes')])
    steps.append(mk(doc, 'li', '', words));
  // Where the user's own tools can't be used, a drawing can't be picked.
  const drawings = ctx.userApi() ? drawingsHere(ctx) : [];
  const items = [...itemsHere(ctx), ...drawings.map((id) => ({ id, title: titleOf(ctx, id) }))];
  const list = select(doc, {
    key: 'tl-pick',
    label: say('pickItemFrom'),
    options: [['', say('pickFromList')], ...items.map((n) => [n.id, n.title || untitled()])],
    value: '',
    change: (id) => {
      if (!id) return;
      ctx.local.bringIntoView = id;
      choose(ctx, id, { isExact: false });
    },
  });
  return [row(doc, steps, items.length > 0 && list, waitingNote(ctx, tl))];
}

/** Buttons for a little earlier and a little later, for people who can't drag. */
const nudges = (doc, key, move) =>
  [
    ['earlier', 'earlierBy', -NUDGE],
    ['later', 'laterBy', NUDGE],
  ].map(([id, about, by]) =>
    barButton(doc, { key: `${key}-${id}`, label: say(about), text: say(id), run: () => void move(by) }),
  );

function renderMoment(ctx, tl, moment) {
  const { doc } = ctx;
  const save = (patch) =>
    tl.change(({ moments }) => ({
      set: { moments: moments.map((m) => (m.id === moment.id ? { ...m, ...patch } : m)) },
    }));
  const name = mk(doc, 'input', 'tk-tl-input');
  name.dataset.k = 'tl-moment-name';
  bindTyping(ctx, tl, name, { what: 'moment', id: moment.id, saved: moment.name });
  name.setAttribute('aria-label', say('nameMoment'));
  name.onkeydown = (ev) => {
    if (ev.key === 'Enter') name.blur();
  };
  const items = itemsHere(ctx);
  const see = select(doc, {
    key: 'tl-moment-see',
    label: say('itemShowMoment'),
    options: [['', say('wholeNote')], ...items.map((n) => [n.id, n.title || untitled()])],
    value: items.some((n) => n.id === moment.see) ? moment.see : '',
    change: (id) => void save({ see: id || null }),
  });
  const shows = mk(doc, 'label', 'tk-tl-label', `${say('shows')} `);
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
      say('momentDeleted'),
    );
  };
  return [
    row(
      doc,
      mk(doc, 'b', '', say('moment', { time: clock(moment.at) })),
      name,
      shows,
      ...nudges(doc, 'tl-moment', move),
      barButton(doc, {
        key: 'tl-moment-delete',
        label: say('deleteMoment'),
        text: say('delete'),
        iconName: 'bin',
        run: remove,
      }),
      barButton(doc, {
        key: 'tl-moment-done',
        label: say('done'),
        text: say('done'),
        iconName: 'check',
        run: () => tl.pick(null),
      }),
    ),
  ];
}

/** Adds an effect to the chosen item at the playhead, and plays it once. */
async function addEffect(ctx, tl, item, name) {
  const its = item.isInk ? pickedOf(ctx, item.id) : [];
  const lines = its.length || countLines(ctx, item.id);
  tl.halt();
  const at = Math.round(tl.now());
  let end = at;
  const make = (now) => {
    const book = EFFECTS[name].hasFrames ? bookOf(ctx, item.id) : null;
    const made = makeEffect(now, name, item.id, at, lines, book && flipFor(book));
    // What moves of an item is its box, and the lines on it.
    if (EFFECTS[name].needsMotion && !item.isInk && !item.isGroup)
      for (const one of made) one.props_json.ink.item = true;
    // The frames say themselves which lines they are of.
    const { create, ...more } = item.isGroup
      ? onGroup(tl, item.id, made)
      : onPicked(now, made, book ? [] : its, lineIds(ctx, item.id));
    end = Math.max(...create.map(endOf));
    return { cues: { create }, ...more };
  };
  tl.picked = null;
  const done = item.isGroup ? groupDone : effectDone;
  if (!(await tl.change(make, done(name, { title: item.title, time: clock(at) })))) return;
  keepInSight(ctx);
  tl.jump(at);
  tl.play(end);
}

/** Puts the frames of the chosen drawing on the timeline, unless they are on it already. */
export function playFrames(ctx, tl) {
  const item = tl.chosenItem();
  const book = item?.isInk && bookOf(ctx, item.id);
  if (!book) return null;
  const isOn = tl.data.cues.some(({ props_json: raw }) => {
    const { ink } = parseCueProps(raw);
    return ink?.kind === 'flip' && ink.part === book.id;
  });
  return isOn ? tl.redraw() : addEffect(ctx, tl, item, 'flip');
}

const removeEffect = (tl, effect) => {
  tl.picked = null;
  return tl.change(
    (now) => {
      const own = effectsIn(now.all ?? now.cues).find((e) => e.id === effect.id);
      return own && { cues: { delete: own.cues.map((c) => ({ id: c.id, expected_rev: c.rev })) } };
    },
    say('takenOff', { name: nameOfEffect(effect) }),
  );
};

function renderChip(ctx, tl, effect) {
  const { doc } = ctx;
  const about = aboutPart(ctx, effect);
  const its = nameOfEffect(effect);
  const name = about ? say('nameAbout', { name: its, about }) : its;
  const chip = mk(doc, 'span', 'tk-tl-chip');
  const isOn = effect.cues.some((c) => c.id === tl.picked?.id);
  const go = () => {
    tl.jump(effect.at);
    tl.pick(isOn ? null : { kind: 'cue', id: effect.cues.at(-1).id });
    // Its own lines show, so that another effect can go on the same ones.
    if (ctx.local.ink.picked === effect.target) pickLines(ctx, effect.target, linesOfEffect(ctx, effect) ?? []);
  };
  chip.append(
    barButton(doc, {
      key: `tl-chip-${effect.id}`,
      label: say('nameAt', { name, time: clock(effect.at) }),
      text: `${clock(effect.at)} ${name}`,
      pressed: isOn,
      run: go,
    }),
    barButton(doc, {
      key: `tl-off-${effect.id}`,
      label: say('takeOff', { name, time: clock(effect.at) }),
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
  for (const [easing, label] of cue.duration_ms > 0 && !cue.props.ink ? paceNames() : []) {
    const run = () => void patch(() => ({ easing }));
    paces.append(menuRow(doc, { key: `tl-pace-${easing}`, label, checked: cue.easing === easing, run }));
  }
  const takes = (by) => void patch((own) => stretched(own, by) ?? { duration_ms: Math.max(100, own.duration_ms + by) });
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
    void tl.change(() => ({ cues: { create: [own] } }), say('copied', { time: clock(at) }));
  };
  return row(
    doc,
    mk(doc, 'span', 'tk-tl-label', `${clock(endOf(cue))} ${describeLook(cue.props)}`),
    paces.children.length > 0 && paces,
    cue.duration_ms > 0 &&
      barButton(doc, { key: 'tl-shorter', label: say('makeTakeLess'), text: '−', run: () => takes(-NUDGE) }),
    cue.duration_ms > 0 &&
      mk(doc, 'span', 'tk-tl-label', say('takes', { seconds: Number((cue.duration_ms / 1000).toFixed(1)) })),
    cue.duration_ms > 0 &&
      barButton(doc, { key: 'tl-longer', label: say('makeTakeMore'), text: '+', run: () => takes(NUDGE) }),
    ...nudges(doc, 'tl-cue', move),
    barButton(doc, { key: 'tl-copy', label: say('copyChangePlayhead'), text: say('copyPlayhead'), run: copy }),
    effect.cues.length > 1 &&
      barButton(doc, {
        key: 'tl-cue-delete',
        label: say('deleteChange'),
        text: say('delete'),
        iconName: 'bin',
        run: () => {
          tl.picked = null;
          void tl.change((now) => {
            const own = now.cues.find((c) => c.id === cue.id);
            return own && { cues: { delete: [{ id: own.id, expected_rev: own.rev }] } };
          }, say('changeDeleted'));
        },
      }),
  );
}

const withoutName = ({ fx: _fx, ...look }) => look;

function renderItem(ctx, tl, item) {
  const { doc } = ctx;
  const own = effectsIn([...tl.data.cues, ...(tl.data.lost ?? [])]).filter((e) => e.target === item.id);
  const ask = mk(doc, 'b', '', say('should', { time: clock(tl.now()), title: item.title }));
  ask.className = 'tk-tl-ask';
  const buttons = mk(doc, 'div', 'tk-tl-choices');
  const hasInk = countLines(ctx, item.id) > 0;
  const its = item.isInk || item.isGroup ? null : kindOfItem(ctx.ui.treeHost, item.id);
  const ready = mk(doc, 'div', 'tk-tl-choices');
  const book = item.isInk ? bookOf(ctx, item.id) : null;
  const canMove = isMoving(ctx.ui.stageBody, item, tl.data.groups);
  for (const [name, effect] of Object.entries(EFFECTS)) {
    if (effect.needsMotion && !canMove) continue;
    if (item.isGroup && !effect.needsMotion && (!effect.needsInk || effect.hasShape || effect.hasFrames)) continue;
    // What has frames has no other shapes, and the frames of what has none can't play.
    if (book ? effect.hasShape : effect.hasFrames) continue;
    if (
      effect.needsInk ? !hasInk : (!effect.needsMotion && item.isInk) || (effect.isFor && !effect.isFor.includes(its))
    )
      continue;
    const run = () => void addEffect(ctx, tl, item, name);
    (effect.isReady ? ready : buttons).append(
      barButton(doc, { key: `tl-fx-${name}`, label: effectName(name), text: effectName(name), cls: 'tk-tl-fx', run }),
    );
  }
  if (item.isInk && ctx.userApi()) buttons.append(flipButton(ctx, item));
  if (hasInk) {
    const run = () => {
      tl.isReady = !tl.isReady;
      tl.redraw();
    };
    const words = { label: say('readyLong'), text: say('ready') };
    buttons.append(barButton(doc, { key: 'tl-ready', ...words, pressed: Boolean(tl.isReady), run }));
  }
  const fine = () => {
    tl.isFine = !tl.isFine;
    tl.redraw();
  };
  const label = say('setExactLook');
  // A drawing has no box of its own, so what is for boxes is left out.
  const tune = { key: 'tl-fine', label, text: say('fineTune'), iconName: 'options', pressed: tl.isFine, run: fine };
  if (!item.isInk && !item.isGroup) buttons.append(barButton(doc, tune));
  const lines = item.isInk && renderLines(ctx, item.id);
  const name = lines && renderName(ctx, item.id);
  const more = hasInk && tl.isReady ? [row(doc, ready)] : [];
  const parts = [
    row(doc, ask, buttons),
    ...more,
    ...(lines ? [row(doc, lines)] : []),
    ...(name ? [row(doc, name)] : []),
    ...renderGroup(ctx, tl, item, buttons),
    ...renderInnerChoice(ctx, tl, item),
  ];
  if (tl.isFine && !item.isInk && !item.isGroup) parts.push(renderFine(ctx, tl, item));
  if (own.length > 0) {
    const chips = mk(doc, 'div', 'tk-tl-choices');
    chips.append(mk(doc, 'span', 'tk-tl-label', say('far')), ...own.map((effect) => renderChip(ctx, tl, effect)));
    const clear = () => {
      tl.picked = null;
      const rows = (now) => now.cues.filter((c) => targetOf(c) === item.id);
      void tl.change(
        (now) => ({ cues: { delete: rows(now).map((c) => ({ id: c.id, expected_rev: c.rev })) } }),
        say('everyEffectTaken', { title: item.title }),
      );
    };
    if (own.length > 1)
      chips.append(barButton(doc, { key: 'tl-clear', label: say('takeOffEvery'), text: say('clearAll'), run: clear }));
    parts.push(row(doc, chips));
  }
  for (const effect of own) {
    const cue = effect.cues.find((c) => c.id === tl.picked?.id);
    const [what, tools] = cue?.props.ink ? renderInkBar(ctx, tl, effect, cue) : [];
    // With one effect in it there is nothing to choose, so its settings come first.
    const isSeveral = effect.cues.length > 1;
    if (what && isSeveral) parts.push(what);
    if (cue) parts.push(renderCue(ctx, tl, effect, cue));
    if (cue?.props.ink) parts.push(renderInkEffect(ctx, tl, cue));
    if (what) parts.push(...(isSeveral ? [tools] : [what, tools]));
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
