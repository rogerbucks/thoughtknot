// Which fields of the items of a note say when (#3488). It takes what the note keeps about that, so the options can use it.

import { canHaveFields, dayOf, formulaOf } from './field-values.js';
import { fieldsFor, rawOf } from './note-fields-data.js';

export const isLength = ({ kind }) => kind === 'duration';
export const canEnd = ({ kind }) => kind === 'date' || kind === 'duration';

/** The dates that a duration links: start, end and how long. */
const linksOf = (fields) =>
  fields.flatMap((length) => {
    if (!isLength(length)) return [];
    const [start, end] = [length.settings?.start, length.settings?.end].map((id) => fields.find((f) => f.id === id));
    return start?.kind === 'date' && end?.kind === 'date' ? [{ start, end, length }] : [];
  });

export const dayIn = (node, field) => (field && canHaveFields(node) ? dayOf(rawOf(node, field)) : null);

/**
 * The fields that say when: `start`, and `end` for a schedule, which is a date or how many days it takes. Without a
 * choice it is the date that most of the items have, or the start that belongs to it. `start` is null where there is none.
 * `plan` is the day that an item was meant to end on (#3840), and only there when it was chosen.
 */
export function pickDates(ctx, kept, nodes) {
  const { fields } = ctx.local;
  const dates = fields.filter((f) => f.kind === 'date');
  const links = linksOf(fields);
  const usual = () => {
    const own = nodes.filter(canHaveFields);
    const count = (field) => own.filter((node) => dayIn(node, field) !== null).length;
    const used = fieldsFor(ctx, own).filter((f) => f.kind === 'date');
    used.sort((a, b) => count(b) - count(a));
    // One that a formula works out can't be changed by dragging, so it is only taken where there is no other.
    const isTyped = (f) => !formulaOf(f);
    const first = used.find(isTyped) ?? used[0] ?? dates.find(isTyped) ?? dates[0];
    return links.find((link) => link.end === first)?.start ?? first ?? null;
  };
  const start = dates.find((f) => f.id === kept.start) ?? usual();
  const link = links.find((one) => one.start === start) ?? null;
  const own = fields.find((f) => f.id === kept.end && canEnd(f) && f !== start);
  const plan = dates.find((f) => f.id === kept.plan) ?? null;
  return { start, end: own ?? link?.end ?? null, link, ...(plan && { plan }) };
}

/** The places of a note from the first date to the last, with those without one at the end. */
export function byDay(places, nodesById, field) {
  const dayFor = (place) => {
    const node = nodesById.get(place.child_id);
    return (node && dayIn(node, field)) ?? Infinity;
  };
  const inOrder = [...places].sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));
  const dayOfPlace = new Map(inOrder.map((place) => [place, dayFor(place)]));
  const later = (a, b) => (dayOfPlace.get(a) === dayOfPlace.get(b) ? 0 : dayOfPlace.get(a) - dayOfPlace.get(b));
  return inOrder.sort(later).map((place, i) => ({ ...place, order_idx: i }));
}
