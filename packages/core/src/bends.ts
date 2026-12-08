// Bends: projections that bend whatever a view has drawn (editor spec §68, projections_all_on). Roger, 25 Oct 2026:
// "I want all views on". A bend lays nothing out. It moves each spot a view drew round a focus. So the same bend works
// on every view type and layout, flat and in space. A fisheye (projection_fisheye) enlarges the things round the focus.
// It shrinks those nearer its rim, so a person sees detail and the whole at once. What lies beyond its reach does not
// move at all, and nor does the focus: it is never disorienting (ethos principle 8). A hyperbolic bend
// (projection_hyperbolic) and a sphere (projection_sphere) reach the whole drawing. They lay it on a disc, a ball in
// space. Its middle is large, and everything else lies towards its edge. The hyperbolic disc is Lamping and Rao's
// (1995). The sphere is a globe seen from the front. Each is round the middle of the view: a drag brings a part there.
//
// A bend is radial: a point at a distance from the focus goes to another distance, the same way. So it bends and
// unbends alike in two dimensions and in three. A tap on a bent drawing is found where it was drawn. Host-free, pure.
//
// These were called lenses until 8 Dec 2026 (ES§77, bends_named_lens_saved). A lens now means only a saved question.
import { middleOf } from './space-view.ts';
import type { Block, SpaceMarks, Vec3 } from './space-view.ts';

/**
 * The bends a view may be seen through, the first being none. Semantic zoom bends nothing: it steps the detail drawn
 * as the person zooms (semantic-zoom.ts).
 */
export const BEND_KINDS = ['none', 'fisheye', 'hyperbolic', 'sphere', 'semantic'] as const;
/** One of the bends. */
export type Bend = (typeof BEND_KINDS)[number];

/** How strongly a fisheye bends: 2.5 spreads the things at its focus over twice as far apart (Sarkar and Brown, 1992). */
export const FISHEYE_BEND = 2.5;
/** How far a fisheye reaches on the screen, in pixels, round its focus, at most. */
export const FISHEYE_PX = 220;
/** How far it reaches on a small screen, as a share of the screen's shorter side. */
export const FISHEYE_SHARE = 0.3;

/**
 * A bend round its focus: where a point `r` from the focus goes, as a distance, and how much larger a thing is there. A
 * thing grows less than the room round it, so neighbours pushed apart never cover each other.
 */
export interface Radial {
  focus: readonly number[];
  /** How far it bends: from here out, nothing moves. */
  reach: number;
  out: (r: number) => number;
  times: (r: number) => number;
}

/** A fisheye round `focus`, reaching `reach`: continuous at its rim, where it gives way to the drawing as drawn. */
export function fisheye(focus: readonly number[], reach: number, bend = FISHEYE_BEND): Radial {
  const k0 = (Math.exp(bend) / (Math.exp(bend) - 1)) * reach,
    k1 = bend / reach;
  const out = (r: number) => (r >= reach ? r : k0 * (1 - Math.exp(-r * k1)) * 0.75 + 0.25 * r);
  const spread = (r: number) => (r >= reach ? 1 : r > 0 ? out(r) / r : k0 * k1 * 0.75 + 0.25);
  return { focus, reach, out, times: (r) => Math.sqrt(spread(r)) };
}

/** How strongly a hyperbolic bend bends: the middle is drawn about twice its size, the edge about a seventh. */
export const HYPERBOLIC_BEND = 2;
/** The smallest a thing is drawn near the edge of a disc, so none vanishes. */
const LEAST = 0.25;

/**
 * A bend that lays everything `reach` from `focus` on a disc by `out`, whose slope is `slope`. A thing grows less than
 * the room round it: by the square root of its least stretch, across or along. It is never below a quarter.
 */
function disc(
  focus: readonly number[],
  reach: number,
  out: (r: number) => number,
  slope: (r: number) => number,
): Radial {
  const inside = (r: number) => (r >= reach ? r : out(r));
  const stretch = (r: number) => (r >= reach ? 1 : r > 0 ? Math.min(slope(r), out(r) / r) : slope(0));
  return { focus, reach, out: inside, times: (r) => Math.max(LEAST, Math.sqrt(stretch(r))) };
}

/** A hyperbolic disc round `focus` (Lamping and Rao, 1995): `reach` away, at its edge, the drawing is as drawn. */
export function hyperbolic(focus: readonly number[], reach: number, bend = HYPERBOLIC_BEND): Radial {
  const t = Math.tanh(bend);
  const out = (r: number) => (reach * Math.tanh((bend * r) / reach)) / t,
    slope = (r: number) => (bend * (1 - Math.tanh((bend * r) / reach) ** 2)) / t;
  return disc(focus, reach, out, slope);
}

/** A globe round `focus`, seen from the front: the drawing `reach` across is wrapped on its near half. */
export function sphere(focus: readonly number[], reach: number): Radial {
  const angle = (r: number) => (r / reach) * (Math.PI / 2);
  return disc(
    focus,
    reach,
    (r) => reach * Math.sin(angle(r)),
    (r) => (Math.PI / 2) * Math.cos(angle(r)),
  );
}

/** The bends that reach the whole drawing, round the middle of the view: none of it lies beyond them. */
export const WHOLE_BENDS: ReadonlySet<Bend> = new Set(['hyperbolic', 'sphere']);

/**
 * `bend` round `focus`, reaching `reach`; none for a bend that bends nothing, or a reach of nothing. A bend that
 * reaches the whole drawing is given how far from its focus the drawing's farthest part lies.
 */
export function bendRound(bend: Bend | undefined, focus: readonly number[] | null, reach: number): Radial | null {
  if (!focus || !(reach > 0)) return null;
  if (bend === 'fisheye') return fisheye(focus, reach);
  if (bend === 'hyperbolic') return hyperbolic(focus, reach);
  if (bend === 'sphere') return sphere(focus, reach);
  return null;
}

/** Where `p` is seen through `bend`, and how much larger a thing there is drawn. */
export function bent(bend: Radial, p: readonly number[]): { at: number[]; times: number } {
  const d = p.map((v, i) => v - (bend.focus[i] ?? 0)),
    r = Math.hypot(...d);
  if (r === 0 || r >= bend.reach) return { at: [...p], times: bend.times(r) };
  const k = bend.out(r) / r;
  return { at: d.map((v, i) => (bend.focus[i] ?? 0) + v * k), times: bend.times(r) };
}

/** Where a point `q` seen through `bend` was drawn: each bend keeps the order of distances, so it is found by halves. */
export function unbent(bend: Radial, q: readonly number[]): number[] {
  const d = q.map((v, i) => v - (bend.focus[i] ?? 0)),
    seen = Math.hypot(...d);
  if (seen === 0 || seen >= bend.out(bend.reach)) return [...q];
  let [lo, hi] = [0, bend.reach];
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (bend.out(mid) < seen) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2 / seen;
  return d.map((v, i) => (bend.focus[i] ?? 0) + v * k);
}

/** Whether `c` may be part of a number as SVG writes one: a digit, a point, a sign or an exponent. */
const inNumber = (c: string) => (c >= '0' && c <= '9') || c === '.' || c === '-' || c === 'e';

/**
 * Each pair of numbers in an SVG path or a list of points, as Graphviz and our own engine write them: `x,y`. Read in
 * one pass, with no pattern to backtrack, so text of any length is read in time in proportion to it.
 */
function pairsIn(text: string): { at: number; end: number; x: number; y: number }[] {
  const out: { at: number; end: number; x: number; y: number }[] = [];
  let i = 0;
  while (i < text.length) {
    if (!inNumber(text[i] as string)) {
      i++;
      continue;
    }
    const at = i;
    while (i < text.length && inNumber(text[i] as string)) i++;
    if (text[i] !== ',') continue;
    const mid = i++;
    while (i < text.length && inNumber(text[i] as string)) i++;
    const x = Number(text.slice(at, mid)),
      y = Number(text.slice(mid + 1, i));
    if (i > mid + 1 && Number.isFinite(x) && Number.isFinite(y)) out.push({ at, end: i, x, y });
  }
  return out;
}

/** Rounds to two places, as the drawing is written. */
const two = (v: number) => String(Math.round(v * 100) / 100);

/** The box round each `x,y` of SVG path data or points, as its middle and half its size; none for none. */
export function pointsBox(text: string): HeldBox | null {
  const pairs = pairsIn(text);
  if (!pairs.length) return null;
  const xs = pairs.map((p) => p.x),
    ys = pairs.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { c: [(x0 + x1) / 2, (y0 + y1) / 2], half: [(x1 - x0) / 2, (y1 - y0) / 2] };
}

/** SVG path data or points, each `x,y` moved by `to`. */
export function bentPoints(text: string, to: (x: number, y: number) => readonly number[]): string {
  let out = '',
    from = 0;
  for (const { at, end, x, y } of pairsIn(text)) {
    const [bx = 0, by = 0] = to(x, y);
    out += `${text.slice(from, at)}${two(bx)},${two(by)}`;
    from = end;
  }
  return out + text.slice(from);
}

/** A box as drawn: its middle and half its size each way. */
export interface HeldBox {
  c: readonly number[];
  half: readonly number[];
}
/** How far past a box's edge a link's end or arrowhead may lie and still be held by it. */
const HOLD_SLACK = 2;

/**
 * Where `bend` sees each point of a link, held to `boxes` (links_attached_lensed). Roger, 2 Nov 2026, asked that
 * links stay joined under a fisheye. A box moves whole, to where the bend sees its middle, and
 * grows as the bend grows there. So a point on or in a box moves with it, and every other point is bent alone. A link
 * then still meets its box. `holder` says which box holds a point, -1 for none; `by` moves a point with that box.
 */
export function heldBy(bend: Radial, boxes: readonly HeldBox[]) {
  const seen = boxes.map((b) => ({ ...b, ...bent(bend, b.c) }));
  // cells as big as the biggest box, so a box lies in the cells of its corners and a point looks only in its own
  const cell = Math.max(1, ...boxes.flatMap((b) => b.half.map((h) => 2 * (h + HOLD_SLACK))));
  const key = (p: readonly number[]) => p.map((v) => Math.floor(v / cell)).join(',');
  const grid = new Map<string, number[]>();
  seen.forEach((b, i) => {
    const corners = new Set<string>();
    for (let m = 0; m < 1 << b.c.length; m++)
      corners.add(key(b.c.map((v, d) => v + ((m >> d) & 1 ? 1 : -1) * ((b.half[d] ?? 0) + HOLD_SLACK))));
    for (const k of corners) (grid.get(k) ?? grid.set(k, []).get(k))?.push(i);
  });
  const holder = (p: readonly number[]): number =>
    (grid.get(key(p)) ?? []).find((i) =>
      p.every((v, d) => Math.abs(v - (seen[i]?.c[d] ?? 0)) <= (seen[i]?.half[d] ?? 0) + HOLD_SLACK),
    ) ?? -1;
  const by = (i: number, p: readonly number[]): number[] => {
    const b = seen[i];
    return b ? p.map((v, d) => (b.at[d] ?? 0) + (v - (b.c[d] ?? 0)) * b.times) : bent(bend, p).at;
  };
  return { holder, by, to: (p: readonly number[]): number[] => by(holder(p), p) };
}

/**
 * `space` seen through `bend`: each thing's middle, each link's points, each name and each arrowhead moved. A thing,
 * its name and an arrowhead are as much larger as the bend enlarges where they are. The box round it all stays, so the
 * camera and the mini-map see the whole drawing as laid out.
 */
export function bentSpace(space: SpaceMarks, bend: Radial | null): SpaceMarks {
  if (!bend) return space;
  const at = (p: readonly number[]) => bent(bend, p).at as Vec3;
  const blocks = space.blocks.map((b) => {
    const {
      at: [x = 0, y = 0, z = 0],
      times: t,
    } = bent(bend, [b.x + b.width / 2, b.y + b.depth / 2, b.floor + b.tall / 2]);
    const [width, depth, tall] = [b.width * t, b.depth * t, b.tall * t];
    const card = b.card && { width: b.card.width * t, height: b.card.height * t };
    return {
      ...b,
      x: x - width / 2,
      y: y - depth / 2,
      floor: z - tall / 2,
      width,
      depth,
      tall,
      ...(card ? { card } : {}),
    };
  });
  // a link's ends and arrowheads move with the blocks they meet, so each link stays joined (links_attached_lensed)
  const held = heldBy(
    bend,
    space.blocks.map((b) => ({
      c: [b.x + b.width / 2, b.y + b.depth / 2, b.floor + b.tall / 2],
      half: [b.width / 2, b.depth / 2, b.tall / 2],
    })),
  );
  const lines = space.lines.map((l) => ({ ...l, points: l.points.map((p) => held.to(p) as Vec3) }));
  const labels = space.labels.map((l) => {
    const seen = bent(bend, l.at);
    return { ...l, at: seen.at as Vec3, size: l.size * seen.times };
  });
  const arrows = space.arrows.map((a) => {
    const tip = bent(bend, a.tip),
      by = held.holder(a.tip);
    if (by >= 0)
      return { ...a, tip: held.by(by, a.tip) as Vec3, back: held.by(by, a.back) as Vec3, size: a.size * tip.times };
    return { ...a, tip: tip.at as Vec3, back: at(a.back), size: a.size * tip.times };
  });
  return { ...space, blocks, lines, labels, arrows };
}

/** How far a disc reaches past the farthest thing from its focus, as a share of that distance: all sit inside its edge. */
export const DISC_ROOM = 1.15;

/** How far a bend reaches in space, as a share of the drawing's size across. */
const SPACE_REACH = 1 / 3;

/**
 * `space` seen through `bend` round `picked`, the thing picked in it; as laid out, with no bend. A fisheye with nothing
 * picked is round `facing`, what the camera looks at, else the drawing's middle: flat, it follows the pointer. A bend
 * that reaches the whole drawing makes a ball of it, round the picked thing, else round the drawing's middle.
 */
export function spaceSeen(space: SpaceMarks, bend: Bend | undefined, picked: Block | null, facing?: Vec3): SpaceMarks {
  const across = Math.hypot(...[0, 1, 2].map((i) => (space.most[i] ?? 0) - (space.least[i] ?? 0)));
  const middle: Vec3 = [0, 1, 2].map((i) => ((space.most[i] ?? 0) + (space.least[i] ?? 0)) / 2) as Vec3;
  if (bend && WHOLE_BENDS.has(bend)) {
    const focus = picked ? middleOf(picked) : middle;
    const far = Math.max(0, ...space.blocks.map((b) => Math.hypot(...middleOf(b).map((v, i) => v - (focus[i] ?? 0)))));
    return bentSpace(space, bendRound(bend, focus, far * DISC_ROOM));
  }
  return bentSpace(space, bendRound(bend, picked ? middleOf(picked) : (facing ?? middle), across * SPACE_REACH));
}
