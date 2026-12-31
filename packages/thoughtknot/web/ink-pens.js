// Which pen each line of a drawing was drawn with (#3337). It is kept with the drawing: `pen` is the one that most of its
// lines have, and `pens` has the others, by the line. Colour and width are kept with the line itself, as they always were.

import { readPen } from './ink-style.js';

function read(raw) {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
  } catch {
    return {};
  }
}

/** The pen of one line, from what is stored with its drawing. The plain pen has nothing in it. */
export function penOf(properties, id) {
  const { pen, pens } = read(properties);
  return readPen(pens && Object.hasOwn(pens, id) ? pens[id] : pen);
}

/**
 * What to store with a drawing, when `changes` gives some of its lines another pen. `ids` are all of its lines. Nothing is
 * stored for a drawing with the plain pen only.
 */
export function withPens(properties, ids, changes) {
  const { pen: _pen, pens: was = {}, ...others } = read(properties);
  const now = new Map(ids.map((id) => [id, penOf(properties, id)]));
  for (const [id, pen] of Object.entries(changes)) now.set(id, readPen(pen));
  const counts = new Map();
  const keyOf = (pen) => JSON.stringify(Object.entries(pen).sort());
  for (const pen of now.values()) counts.set(keyOf(pen), (counts.get(keyOf(pen)) ?? 0) + 1);
  const [most] = [...counts].reduce((best, one) => (one[1] > best[1] ? one : best), ['[]', 0]);
  const rest = [...now].filter(([, pen]) => keyOf(pen) !== most);
  // Undo can bring back a line that was rubbed out, and that has its pen then.
  for (const [id, pen] of Object.entries(was)) if (!now.has(id)) rest.push([id, pen]);
  return {
    ...others,
    ...(most === '[]' ? {} : { pen: Object.fromEntries(JSON.parse(most)) }),
    ...(rest.length > 0 ? { pens: Object.fromEntries(rest) } : {}),
  };
}

/** The colour that a line shows in, when it is one of its own. */
export const ownColour = (line) => (line?.pen?.tone ? undefined : line?.color);

/** What makes a line another colour. One of its own takes the place of a colour of the theme. */
export const inColour = (color, pen) => ({ color, pen: { ...pen, tone: 'own' } });

/** The lines with their pens, for drawing them. */
export function givePens(strokes, nodes) {
  const styled = new Map();
  for (const { id, kind, properties_json: raw } of nodes) {
    const { pen, pens } = kind === 'ink' ? read(raw) : {};
    if (pen || pens) styled.set(id, { pen, pens });
  }
  if (styled.size === 0) return strokes;
  return strokes.map((one) => {
    const its = styled.get(one.ink_node_id);
    return its ? { ...one, pen: penOf(its, one.stroke_id) } : one;
  });
}
