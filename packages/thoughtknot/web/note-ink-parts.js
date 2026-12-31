// Picking single lines of a drawing for an effect (#3402). With the timeline open, the first press picks the drawing, and
// a press on one of its lines picks that line. More presses add lines, in the order that the effect can use. The same
// can be done with the numbered buttons in the panel. Without any of this an effect is about the whole drawing.

import { MOST_LINES, partFor, partsInUse, partsNamed } from './ink-parts.js';
import { linesOn } from './note-ink-effects.js';
import { barButton, mk } from './note-screen-menus.js';
import { newId } from './note-timeline-data.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-parts', {
  about: 'Lines',
  all: 'All',
  allLong: 'All lines of the drawing',
  one: 'Line {number}',
  hint: 'Press lines on the page, or their numbers, in the order you want.',
  count: { one: '{count} line', other: '{count} lines' },
  gone: 'its lines are gone',
  into: 'Into lines',
  intoOne: 'Turn into line {number}',
});

/** The ids of the lines of a drawing, in the order they were drawn. */
export const lineIds = ({ ui }, drawing) => [
  ...new Set((linesOn(ui.stageBody, drawing)[0] ?? []).map((line) => line.dataset.line).filter(Boolean)),
];

/** The lines that are picked of this drawing, in the order the user picked them. None stands for all of it. */
export function pickedOf(ctx, drawing) {
  const { lines } = ctx.timeline;
  if (!drawing || lines?.drawing !== drawing) return [];
  const all = lineIds(ctx, drawing);
  return lines.ids.filter((id) => all.includes(id));
}

export function pickLines(ctx, drawing, ids) {
  const { timeline: tl } = ctx;
  tl.lines = ids.length > 0 ? { drawing, ids } : null;
  tl.paint();
  tl.redraw();
}

function toggle(ctx, drawing, id) {
  const now = pickedOf(ctx, drawing);
  ctx.timeline.picked = null;
  pickLines(ctx, drawing, now.includes(id) ? now.filter((one) => one !== id) : [...now, id].slice(0, MOST_LINES));
}

/** A press on a line of the drawing that is picked. True when it was for this. */
export function pressLine(ctx, found) {
  const { local, timeline: tl } = ctx;
  const { ink } = local;
  const isIt = found && found.drawing === ink.picked && !ink.also.length && !ink.draft && !ink.isSaving && !ink.full;
  if (!isIt || !local.timelineOpen || !tl?.data || lineIds(ctx, found.drawing).length < 2) return false;
  toggle(ctx, found.drawing, found.id);
  return true;
}

/** Shows which lines are picked, by making the others faint. */
export function showPicked(ctx, isShown) {
  const { local, ui } = ctx;
  const ids = isShown ? pickedOf(ctx, local.ink.picked) : [];
  for (const line of ui.stageBody.querySelectorAll?.('.is-tl-other, .is-tl-mine') ?? []) {
    line.classList.remove('is-tl-other', 'is-tl-mine');
  }
  if (ids.length === 0) return;
  for (const line of linesOn(ui.stageBody, local.ink.picked).flat()) {
    line.classList.add(ids.includes(line.dataset.line) ? 'is-tl-mine' : 'is-tl-other');
  }
}

/** The numbered lines of a drawing in the panel. Nothing for one with a single line. */
export function renderLines(ctx, drawing) {
  const { doc } = ctx;
  const all = lineIds(ctx, drawing);
  if (all.length < 2) return null;
  const now = pickedOf(ctx, drawing);
  const box = mk(doc, 'div', 'tk-tl-choices tk-tl-lines');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('about'));
  const button = (key, text, label, pressed, run) => barButton(doc, { key, text, label, pressed, run });
  box.append(
    mk(doc, 'span', 'tk-tl-label', say('about')),
    button('tl-line-all', say('all'), say('allLong'), now.length === 0, () => pickLines(ctx, drawing, [])),
    ...all.map((id, i) => {
      const words = say('one', { number: i + 1 });
      return button(`tl-line-${i + 1}`, String(i + 1), words, now.includes(id), () => toggle(ctx, drawing, id));
    }),
  );
  if (now.length === 0) box.append(mk(doc, 'span', 'tk-tl-hint', say('hint')));
  return box;
}

/** The id of the part with these lines, and what else to save when it is a new one. */
function partOf(data, lines) {
  const { id, parts } = partFor(data.deltas.parts, lines, newId);
  if (!parts) return { id };
  // Also those of effects on the time of a group, whichever timeline is open.
  const used = partsNamed([{ part: id }, ...(data.all ?? data.cues).map((cue) => parseCueProps(cue.props_json).ink)]);
  return { id, set: { parts: partsInUse(parts, used) } };
}

/** Puts new effects on the lines that are picked. Gives what else to save for that. */
export function onPicked(data, create, lines) {
  if (lines.length === 0) return { create };
  const { id, set } = partOf(data, lines);
  const on = ({ props_json, ...cue }) => ({
    ...cue,
    props_json: { ...props_json, ink: { ...props_json.ink, part: id } },
  });
  return { create: create.map(on), ...(set && { set }) };
}

const linesOf = (ctx, part) => ctx.timeline.data.parts.get(part)?.lines ?? [];

/** The other lines of its drawing that ink could turn into. None when it is all of the drawing, or on an item. */
export function othersOf(ctx, cue) {
  const { part } = cue.props.ink;
  if (!part || ctx.local.ink.picked !== cue.target_node_id) return [];
  const own = linesOf(ctx, part);
  return lineIds(ctx, cue.target_node_id).filter((id) => !own.includes(id));
}

/** Buttons for the lines that ink turns into. */
export function renderInto(ctx, cue) {
  const { doc, timeline: tl } = ctx;
  const all = lineIds(ctx, cue.target_node_id);
  const now = linesOf(ctx, cue.props.ink.to);
  const run = (id) => {
    const lines = now.includes(id) ? now.filter((one) => one !== id) : [...now, id];
    void tl.change((data) => {
      const own = data.cues.find((one) => one.id === cue.id);
      if (!own) return null;
      const { ink, ...props } = parseCueProps(own.props_json);
      const { to: _to, ...rest } = ink;
      const part = lines.length > 0 ? partOf(data, lines) : null;
      const props_json = { ...props, ink: part ? { ...rest, to: part.id } : rest };
      const update = [{ id: own.id, expected_rev: own.rev, patch: { props_json } }];
      return { cues: { update }, ...(part?.set && { set: part.set }) };
    });
  };
  const box = mk(doc, 'div', 'tk-tl-choices tk-tl-lines');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('into'));
  box.append(
    mk(doc, 'span', 'tk-tl-label', say('into')),
    ...othersOf(ctx, cue).map((id) => {
      const number = all.indexOf(id) + 1;
      const words = { label: say('intoOne', { number }), text: String(number) };
      return barButton(doc, { key: `tl-into-${number}`, ...words, pressed: now.includes(id), run: () => run(id) });
    }),
  );
  return box;
}

/** What an effect is about, for its button: nothing for the whole drawing. */
export function aboutPart(ctx, effect) {
  const ids = linesOfEffect(ctx, effect);
  if (!ids) return '';
  return ids.length > 0 ? say('count', { count: ids.length }) : say('gone');
}

/** The lines of an effect on a part that are still there, or null when it is about the whole drawing. */
export function linesOfEffect(ctx, effect) {
  const part = effect.cues.at(-1).props.ink?.part;
  if (!part) return null;
  const all = lineIds(ctx, effect.target);
  return (ctx.timeline.data.parts.get(part)?.lines ?? []).filter((id) => all.includes(id));
}
