// Shows the effects on ink at a time (#3402). The line itself stays in the page as it is and is only hidden, because the
// pen's tools read it. What shows in its place is a copy: whole, a piece of it, or whole under a mask when its edge is soft.

import { readInkEffect } from './ink-effect.js';
import { edgesOf, openEdge, shutEdge } from './ink-edges.js';
import { copyLine, fillFor, fillOn, penOn } from './ink-line.js';
import { asDrawn } from './ink-order.js';
import { groupBox, linesOf, shifted } from './group-boxes.js';
import { boxRound } from './ink-under.js';
import { cellsOf, planMorphs, shapeNow } from './ink-morphs.js';
import { moveAt, planMoves } from './ink-moves.js';
import { isJointed, swung } from './ink-joints.js';
import { between, poseAt } from './ink-frames.js';
import { boxAround, clearPoses, posesOf } from './note-ink-poses.js';
import { withoutJumps } from './ink-rings.js';
import { CELLS, MOTION, planPasses, showingAt, stretchesOf, styleAt } from './ink-passes.js';
import { colourOf } from './ink-style.js';
import { parseCueProps } from './timeline-engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ITEM = '[data-node-id]';
const NONE = 0.004;
/** Even a dot has a turn. */
const DOT = 1e-3;
/** A grain is a tile of one colour, so its colour changes in steps and few tiles are made. */
const GRAIN_STEP = 24;

const readPoints = (text) =>
  text
    .trim()
    .split(/\s+/)
    .map((one) => one.split(',').map(Number));
const farIn = (points) => points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));

/** A piece of a line by its length, `from` and `to` being from 0 to 1. Dashes can't do this in a stretched picture. */
export function pieceOf(text, from, to) {
  const points = readPoints(text);
  const far = farIn(points);
  const all = far.reduce((sum, n) => sum + n, 0);
  if (all === 0) return text;
  const [begin, end] = [from * all, to * all];
  const between = (i, by) => [0, 1].map((n) => points[i][n] + (points[i + 1][n] - points[i][n]) * by);
  const kept = [];
  let done = 0;
  for (const [i, long] of far.entries()) {
    const next = done + long;
    if (long > 0 && next > begin && done < end) {
      if (kept.length === 0) kept.push(between(i, Math.max(0, begin - done) / long));
      kept.push(next > end ? between(i, (end - done) / long) : points[i + 1]);
    }
    done = next;
  }
  return kept.map((at) => at.join(',')).join(' ');
}

/** The lines that an effect is on, for each place on the page where its item is: on the item, or the lines of a drawing. */
export function linesOn(root, target) {
  const all = asDrawn([...(root.querySelectorAll?.('polyline') ?? [])].filter((line) => line.dataset.drawing));
  const groups = new Map();
  for (const line of all) {
    const item = line.closest(ITEM);
    if (line.dataset.drawing !== target && item?.dataset.nodeId !== target) continue;
    groups.set(item, [...(groups.get(item) ?? []), line]);
  }
  return [...groups.values()];
}

/** The effects on ink among the changes of a timeline. */
const effectsOn = (cues) =>
  cues
    .map((cue) => ({ cue, ink: readInkEffect(parseCueProps(cue.props_json).ink) }))
    .filter(({ ink, cue }) => ink && ink.kind !== MOTION && !ink.item && !cue.target_stroke_id && !cue.target_span_id)
    .map(({ ink, cue }) => ({
      ...ink,
      id: cue.id,
      target: cue.target_node_id,
      at: cue.at_ms,
      length: cue.duration_ms,
    }));

/** What an effect is about of the lines on its target: all of them, or those of its part. */
const only = (lines, part, parts) =>
  part ? lines.filter((line) => parts?.get(part)?.lines.includes(line.dataset.line)) : lines;

/** The strokes of an effect, and their order when that is the user's own. */
function strokesOf({ part, order }, lines, parts) {
  if (order !== 'mine') return { strokes: lines };
  const nth = (line) => parts?.get(part)?.lines.indexOf(line.dataset.limb ?? line.dataset.line) ?? -1;
  return { strokes: lines, order: part ? [...lines].sort((a, b) => nth(a) - nth(b)) : 'drawn' };
}

/** Three numbers for a colour, also for one of the theme. */
function numbersOf(host, css) {
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex) return [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16));
  const doc = host.ownerDocument;
  const probe = doc.createElement('span');
  probe.style.color = css;
  host.append(probe);
  const said = doc.defaultView?.getComputedStyle?.(probe).color ?? '';
  probe.remove();
  const [r = 100, g = 116, b = 139] = (said.match(/[\d.]+/g) ?? []).map(Number);
  return said.startsWith('color(') ? [r, g, b].map((n) => n * 255) : [r, g, b];
}

/** What one is in a drawing that is stretched over its item, in pixels. Others are drawn in pixels, and have none. */
export function unitOf(line) {
  const svg = line.closest('svg');
  return svg?.hasAttribute('viewBox') ? [svg.clientWidth || 1, svg.clientHeight || 1] : null;
}
const inPixels = (line, texts, units) => {
  const [w, h] = units.get(line) ?? [1, 1];
  return readPoints(texts.get(line)).map(([x, y]) => [x * w, y * h]);
};
const inkOf = (root, line) => numbersOf(root, colourOf(penOn(line), line.getAttribute('stroke')));

/** The lines that an effect turns ink into, in the same picture as the ink. */
function goalOf(root, { kind, shape, to }, lines, parts) {
  const ids = kind === 'morph' && shape === 'lines' ? (parts?.get(to)?.lines ?? []) : [];
  if (ids.length === 0) return [];
  const all = [...(lines[0].closest('svg')?.querySelectorAll('polyline') ?? [])].filter((line) => line.dataset.drawing);
  return ids.map((id) => all.find((line) => line.dataset.line === id && !lines.includes(line))).filter(Boolean);
}
/** Where a line goes, in pixels. */
export const placesOf = (line) =>
  inPixels(line, new Map([[line, line.getAttribute('points')]]), new Map([[line, unitOf(line)]]));
/** The same move for a drawing that is stretched. */
const stretch = ([a, b, c, d, e, f], [w, h]) => [a, (b * w) / h, (c * h) / w, d, e / w, f / h];

/** The box of a group for each of its lines, in the pixels of the picture that the line is in. */
const boxesFor = (spot, lines, keys) =>
  spot && new Map(lines.map((line) => [keys.get(line), shifted(spot.box, spot.origins.get(line.closest('svg')))]));

/** Works the effects out again when they, or the lines they are on, are not the ones from before. */
function planFor(root, state, { cues, parts, groups, poses, isCalm }) {
  if (state.cues !== cues || state.parts !== parts || state.groups !== groups || state.posed !== poses) {
    Object.assign(state, { cues, parts, groups, posed: poses, effects: effectsOn(cues), plan: null });
  }
  if (state.effects.length === 0) return null;
  const groupOf = ({ group }) => groups?.get(group) ?? { of: [] };
  const strokes = state.effects.map(({ target, part, group }, i) =>
    // The lines of a group take their turns together, wherever they are.
    (group ? [asDrawn(linesOf(root, groupOf(state.effects[i])))] : linesOn(root, target))
      .map((lines) => only(lines, part, parts))
      .filter((lines) => lines.length > 0),
  );
  // What ink turns into isn't drawn twice, so it is hidden, unless it changes itself.
  const goals = state.effects.map((one, i) => strokes[i].map((lines) => goalOf(root, one, lines, parts)));
  // The later frames of a flip-book have lines of their own, with the same effects as the frame that is always there.
  const frames = posesOf(state, strokes);
  const texts = new Map(
    [...strokes.flat(2), ...goals.flat(2), ...frames.sets.flatMap(({ lines }) => lines)].map((line) => [
      line,
      line.getAttribute('points'),
    ]),
  );
  const units = new Map([...texts.keys()].map((line) => [line, unitOf(line)]));
  const spots = new Map();
  for (const one of state.effects) {
    if (!one.group || spots.has(one.group)) continue;
    spots.set(one.group, groupBox(root, groupOf(one), placesOf));
  }
  const spotKey = JSON.stringify([...spots.values()].map((one) => one && [one.box, [...one.origins.values()]]));
  const isSame =
    state.plan &&
    state.spotKey === spotKey &&
    state.isCalm === isCalm &&
    texts.size === state.texts.size &&
    [...texts].every(([line, text]) => state.texts.get(line) === text) &&
    [...units].every(([line, unit]) => String(state.units.get(line)) === String(unit));
  if (isSame) return state.plan;
  // A line that shows more than once on an item, such as on words that wrap, has one turn there.
  const keys = new Map();
  for (const lines of [...strokes.flat(), ...goals.flat(), ...frames.sets.map((one) => one.lines)]) {
    for (const line of lines) {
      const { line: id } = line.dataset;
      keys.set(line, (id && lines.find((one) => one.dataset.line === id)) || line);
    }
  }
  const lengths = new Map();
  for (const [line, text] of texts) {
    lengths.set(
      line,
      Math.max(
        DOT,
        farIn(readPoints(text)).reduce((sum, n) => sum + n, 0),
      ),
    );
  }
  const color = (tone) => (tone && tone !== 'own' ? numbersOf(root, colourOf({ tone }, '')) : (tone ?? null));
  const effects = state.effects.flatMap((one, i) => [
    ...strokes[i].map((lines, place) => ({
      ...one,
      ...(one.color !== undefined && { color: color(one.color) }),
      goal: goals[i][place].map((line) => ({ points: inPixels(line, texts, units), color: inkOf(root, line) })),
      group: one.group ?? JSON.stringify([one.target, one.part ?? null, place]),
      about: one.group ? boxesFor(spots.get(one.group), lines, keys) : null,
      holds: groupOf(one).of.length,
      ...strokesOf(one, [...new Set(lines.map((line) => keys.get(line)))], parts),
    })),
    // A frame goes round the same middle as the first one, or it would shake.
    ...frames.sets
      .filter(({ nth }) => nth === i)
      .map(({ lines, base, place, at }) => {
        const box = one.group
          ? boxesFor(spots.get(one.group), base.slice(0, 1), keys)?.values().next().value
          : boxAround(base.flatMap((line) => inPixels(line, texts, units)));
        return {
          ...one,
          ...(one.color !== undefined && { color: color(one.color) }),
          goal: [],
          group: JSON.stringify([one.group ?? one.target, one.part ?? null, place, at]),
          about: new Map(lines.map((line) => [line, box])),
          holds: groupOf(one).of.length,
          ...strokesOf(one, lines, parts),
        };
      }),
  ]);
  const points = new Map();
  const boxes = new Map();
  for (const line of texts.keys()) {
    const key = keys.get(line);
    const its = inPixels(line, texts, units);
    if (key === line) points.set(key, its);
    boxes.set(key, [...(boxes.get(key) ?? []), ...its]);
  }
  for (const [key, its] of boxes) {
    const { left, top, right, bottom } = boxRound(its);
    boxes.set(key, [left, top, right, bottom]);
  }
  const own = new Set(strokes.flat(2));
  const plan = {
    ...planPasses(effects, lengths, { isCalm }),
    moves: planMoves(effects, lengths, boxes),
    morphs: planMorphs(effects, lengths, points),
    frames: frames.of,
    hidden: new Set(goals.flat(2).filter((line) => !own.has(line))),
  };
  Object.assign(state, { isCalm, spotKey, texts, units, keys, plan, frames: frames.of, own: new Map(), limbs: null });
  return plan;
}

const isNear = (a, b, by) => Math.abs(a - b) <= by;
const isSameLook = (a, b) =>
  isNear(a.width, b.width, 0.01) && a.color.every((n, i) => isNear(n, b.color[i], 1)) && a.isOwn === b.isOwn;

/** The pieces that an edge without a soft side leaves. It can be inside a cell, next to the side that shows. */
export function sharpStretches(shows) {
  const isPart = (n) => n > NONE && n < 1 - NONE;
  if (shows.some((n, i) => isPart(n) && isPart(shows[i + 1] ?? 0))) return null;
  const out = [];
  shows.forEach((much, i) => {
    if (much <= NONE) return;
    const [from, to] = [i / CELLS, (i + 1) / CELLS];
    const [before, after] = [shows[i - 1] ?? (shows[i + 1] > much ? 0 : 1), shows[i + 1] ?? 0];
    const long = isPart(much) ? much / CELLS : to - from;
    const next = before >= after ? [from, from + long] : [to - long, to];
    const last = out.at(-1);
    if (last && isNear(last[1], next[0], 1e-9)) last[1] = next[1];
    else out.push(next);
  });
  return out;
}

/**
 * What to draw for a line: its `pieces`, each with its look, how strong all of it is, and a `mask` with how much each
 * stretch shows when that is not the same everywhere. Nothing when the line is as it always is.
 */
export function drawingOf(shows, looks) {
  const [look] = looks;
  const isOne = looks.length === 1;
  const isEven = shows.every((n) => isNear(n, shows[0], NONE));
  if (isEven && shows[0] <= NONE) return { pieces: [], strength: 1, mask: null };
  if (isOne && isEven) {
    if (shows[0] > 1 - NONE && look.isOwn && look.width === 1 && look.strength === 1) return null;
    return { pieces: [[0, 1, look]], strength: look.strength * shows[0], mask: null };
  }
  const sharp = isOne ? sharpStretches(shows) : null;
  if (sharp) return { pieces: sharp.map((at) => [...at, look]), strength: look.strength, mask: null };
  const mask = stretchesOf(shows.map((n, i) => n * (looks[i] ?? look).strength));
  if (isOne) return { pieces: [[0, 1, look]], strength: 1, mask };
  const pieces = [];
  for (const [i, one] of looks.entries()) {
    const last = pieces.at(-1);
    if (last && isSameLook(last[2], one)) last[1] = (i + 1) / CELLS;
    else pieces.push([i / CELLS, (i + 1) / CELLS, one]);
  }
  return { pieces, strength: 1, mask };
}

let last = 0;

/** A mask that lets through as much of each stretch as shows. It is wider than the line, so it cuts only across it. */
function maskFor(doc, line, text, mask, widest) {
  const el = doc.createElementNS(SVG_NS, 'mask');
  last += 1;
  const id = `tk-ink-mask-${last}`;
  const everywhere = { x: '-100%', y: '-100%', width: '300%', height: '300%' };
  for (const [name, value] of Object.entries({ id, maskUnits: 'userSpaceOnUse', ...everywhere })) {
    el.setAttribute(name, value);
  }
  const width = Number(line.getAttribute('stroke-width')) * widest * 1.6;
  for (const [from, to, much] of mask) {
    const part = doc.createElementNS(SVG_NS, 'polyline');
    const grey = Math.round(much * 255);
    part.setAttribute('points', pieceOf(text, from, to));
    part.setAttribute('fill', 'none');
    part.setAttribute('stroke', `rgb(${grey} ${grey} ${grey})`);
    part.setAttribute('stroke-width', String(width));
    if (line.getAttribute('vector-effect')) part.setAttribute('vector-effect', line.getAttribute('vector-effect'));
    // The ends of the line are round, and an edge inside it is straight.
    part.style.strokeLinecap = from === 0 || to === 1 ? 'round' : 'butt';
    el.appendChild(part);
  }
  return { el, id };
}

const cssOf = ([r, g, b]) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
const inSteps = (color) => color.map((n) => Math.min(255, Math.round(n / GRAIN_STEP) * GRAIN_STEP));

/** A fill comes over the last part of a line that is drawn, and is the first to go. */
const FILLS_FROM = 0.6;

const short = (n) => Number(n.toFixed(4));

function showDrawing(line, { pieces, strength, mask, share, faint, points = null, unit = null }) {
  const doc = line.ownerDocument;
  const group = doc.createElementNS(SVG_NS, 'g');
  group.setAttribute('class', 'is-ink-effect');
  const fill = fillOn(line, points);
  const much = !fill ? 0 : fill.isAlone ? share : (share - FILLS_FROM) / (1 - FILLS_FROM);
  if (much > NONE) group.appendChild(fillFor(line, Math.min(1, much) * faint, points));
  if (fill?.isAlone) return group;
  const [w, h] = unit ?? [1, 1];
  const text = points
    ? points.map(([x, y]) => `${short(x / w)},${short(y / h)}`).join(' ')
    : line.getAttribute('points');
  const hasGrain = Boolean(penOn(line).grain);
  const copies = doc.createElementNS(SVG_NS, 'g');
  if (strength < 1) copies.setAttribute('opacity', String(Number(strength.toFixed(3))));
  if (mask) {
    const { el, id } = maskFor(doc, line, text, mask, Math.max(...pieces.map(([, , { width }]) => width)));
    copies.setAttribute('mask', `url(#${id})`);
    group.appendChild(el);
  }
  group.appendChild(copies);
  const isWhole = ([from, to]) => from === 0 && to === 1;
  const jumps = penOn(line).inside && !pieces.every(isWhole) ? withoutJumps(readPoints(text)) : null;
  for (const [from, to, { color, isOwn, width }] of jumps ? pieces.flatMap(jumps) : pieces) {
    copyLine(line, 'is-tl-part', {
      points: from === 0 && to === 1 ? text : pieceOf(text, from, to),
      color: isOwn ? null : cssOf(hasGrain ? inSteps(color) : color),
      width,
      into: copies,
      hasFill: false,
    });
  }
  return group;
}

/** What shows for a line: one drawing of it, or one for each stretch while its shape changes. */
function showAll(line, now) {
  if (now?.stretches) {
    const group = line.ownerDocument.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'is-ink-effect');
    for (const one of now.stretches) if (one.pieces.length > 0) group.appendChild(showDrawing(line, one));
    return group;
  }
  return now?.pieces.length > 0 ? showDrawing(line, now) : null;
}

/** Lets ink go over the edge of its item for as long as it moves. */
function openFor(root, state, moving) {
  const was = state.open ?? new Map();
  state.open = new Map(
    moving.map((line) => [line, was.get(line) ?? edgesOf(line.closest('svg')?.parentElement, root)]),
  );
  for (const [line, edges] of was) if (!state.open.has(line)) for (const el of edges) shutEdge(el, line);
  for (const [line, edges] of state.open) if (!was.has(line)) for (const el of edges) openEdge(el, line);
}

/**
 * Puts the effects on the page as they are at a time, or at the time of each clock. `state` is kept from one time to the next. Without `cues` the lines
 * are as they always are, and so are those of the drawing `wholeId`. What is hidden of `faintId` shows faintly, so that
 * it can be found and pressed. Gives the lines that have effects.
 */
export function showInk(
  root,
  state,
  {
    cues = null,
    parts = null,
    groups = null,
    poses = null,
    ms = 0,
    isCalm = false,
    wholeId = null,
    faintId = null,
  } = {},
) {
  state.shown ??= new Map();
  const plan = cues && planFor(root, state, { cues, parts, groups, poses, isCalm });
  if (!plan) clearPoses(state);
  const lines = plan ? [...state.texts.keys()] : [];
  for (const [line, { group }] of state.shown) {
    if (lines.includes(line) && line.isConnected !== false) continue;
    group?.remove();
    for (const name of ['is-tl-undrawn', 'is-tl-faint']) line.classList.toggle(name, false);
    state.shown.delete(line);
  }
  const looks = new Map(
    lines.map((line) => [line, (line.dataset.drawing !== wholeId && lookNow(root, state, line, ms)) || {}]),
  );
  openFor(
    root,
    state,
    lines.filter((line) => looks.get(line).at),
  );
  for (const line of lines) {
    const { at = null, ...look } = looks.get(line);
    const now = look.pieces || look.stretches ? look : null;
    const key = JSON.stringify(now);
    const was = state.shown.get(line);
    if (was?.key !== key) {
      was?.group?.remove();
      const group = showAll(line, now);
      const next = line.nextElementSibling;
      if (group) (next?.classList.contains('tk-ink-look') ? next : line).after(group);
      state.shown.set(line, { key, group });
    }
    const { group } = state.shown.get(line);
    const unit = state.units.get(line);
    if (at) group?.setAttribute('transform', `matrix(${(unit ? stretch(at, unit) : at).join(' ')})`);
    else group?.removeAttribute('transform');
    const isFaint = now !== null && line.dataset.drawing === faintId;
    line.classList.toggle('is-tl-undrawn', now !== null && !isFaint);
    line.classList.toggle('is-tl-faint', isFaint);
  }
  return new Set(lines);
}

const limbOf = (line) => line.dataset.limb ?? line.dataset.line;
const middleOf = (all) => all.reduce((sum, n) => sum + n, 0) / all.length;
const mixedTo = (from, tints) => tints.reduce((was, [color, by]) => was.map((n, k) => n + (color[k] - n) * by), from);

/** Where the limbs of a frame are, in pixels. They are read once for each plan. */
function limbsAt(state, book, at) {
  state.limbs ??= new Map();
  if (!state.limbs.has(book)) state.limbs.set(book, new Map());
  const known = state.limbs.get(book);
  const all = () => new Map(book.all[at].map((line) => [limbOf(line), inPixels(line, state.texts, state.units)]));
  if (!known.has(at)) known.set(at, all());
  return known.get(at);
}

/** A line on its way to the next pose. One with joints swings there. */
function onTheWay(state, book, line, next, { at, by, next: to }) {
  const id = limbOf(line);
  if (isJointed(book.joints, id)) return swung(book.joints, limbsAt(state, book, at), limbsAt(state, book, to), id, by);
  return between(...[line, next].map((one) => inPixels(one, state.texts, state.units)), by);
}

function lookNow(root, state, line, ms) {
  const { plan, own } = state;
  const none = { pieces: [], strength: 1, mask: null };
  if (plan.hidden.has(line)) return none;
  const pose = state.frames.get(line);
  const now = pose && poseAt(pose.book.flips, pose.book.all.length, ms, plan.isCalm);
  if (pose && now.at !== pose.at) return none;
  const key = state.keys.get(line);
  const next = now?.by > 0 && pose.book.all[now.next].find((one) => limbOf(one) === limbOf(line));
  const shape = next
    ? [{ points: onTheWay(state, pose.book, line, next, now), tints: [], from: 0, to: 1 }]
    : shapeNow(plan.morphs, key, ms, plan.isCalm);
  const hasStyle = plan.passes.get(key).some(({ effect }) => effect.kind === 'style');
  if ((hasStyle || shape) && !own.get(line)) own.set(line, inkOf(root, line));
  const color = own.get(line) ?? [0, 0, 0];
  const shows = showingAt(plan, key, ms);
  const at = moveAt(plan.moves, key, ms, plan.isCalm);
  const look = (from, tints, its) => {
    const looks = styleAt(plan, key, ms, from).map((one) => ({
      ...one,
      isOwn: tints.length === 0 && one.color === from,
    }));
    const mine = its ? cellsOf(looks, its) : looks;
    const much = its ? cellsOf(shows, its) : shows;
    // One that goes somewhere is a copy too, also when it looks as it always does.
    const drawing =
      drawingOf(much, mine) ?? ((at || its || pose?.at > 0) && { pieces: [[0, 1, mine[0]]], strength: 1, mask: null });
    // A fill has no start and no end, so it goes with the middle of what its line has.
    return drawing && { ...drawing, share: middleOf(much), faint: middleOf(mine.map((one) => one.strength)) };
  };
  if (!shape) {
    const drawing = look(color, []);
    return drawing && { ...drawing, at };
  }
  const unit = state.units.get(line);
  const stretches = shape.map((its) => ({
    ...look(its.tints.length > 0 ? mixedTo(color, its.tints) : color, its.tints, its),
    ...{ points: its.points, unit },
  }));
  return { stretches, at };
}

/** When each line is done with each of its effects, for stopping there. One that runs again is done at its end. */
export function lineEnds({ plan }) {
  if (!plan) return [];
  const turns = [...plan.moves.flatMap(({ effects }) => effects), ...new Set([...plan.morphs.values()].flat().flatMap(({ steps }) => steps.map(({ one }) => one)))]; // prettier-ignore
  // What is on the time of a group has no end on this one.
  const flips = [...new Set([...plan.frames.values()].flatMap(({ book }) => book.flips))];
  const isOnce = ({ repeat = 1, isBack = false, wave = false, clock }) => repeat === 1 && !isBack && !wave && !clock;
  return [
    ...[...plan.passes.values()]
      .flat()
      .filter(({ effect, cells }) => isOnce(effect) && cells.size > 0)
      .map(
        ({ effect, cells }) => effect.at + Math.max(...[...cells.values()].map(({ start, takes }) => start + takes)),
      ),
    ...flips.filter(isOnce).map(({ at, length }) => at + length),
    ...turns
      .filter(({ effect }) => isOnce(effect))
      .flatMap(({ effect, turns: its }) => [...its.values()].map(({ start, takes }) => effect.at + start + takes)),
  ];
}
