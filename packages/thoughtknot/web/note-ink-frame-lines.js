// Which frame of a flip-book is on the paper of the full view (#3402), and how its lines are saved. Frame 1 is the lines of
// the drawing, so that is saved as any other change of it, but only for that pose. A later frame is saved as a whole.

import { booksOn, newId } from './note-timeline-data.js';
import { carrier } from './ink-frames.js';
import { save } from './note-screen-ink-pick.js';

/** Frame 2 or later is on the paper. */
export const isLater = (f) => Boolean(f.book && f.book.at > 0);
/** The id of a line through all the frames. */
export const limbOf = ({ limb, id }) => limb ?? id;
export const noteOf = (f) => f.ctx.timeline.noteId;

/** The flip-books of the drawing that is open. */
export const booksFor = (f) =>
  [...(booksOn(f.ctx, noteOf(f))?.values() ?? [])].filter((one) => one.drawing === f.ctx.local.ink.picked);
export const bookNow = (f) => booksFor(f).find(({ id }) => id === f.book?.part) ?? null;

const pointsBy = (lines) => new Map(lines.map(({ id, points }) => [id, points]));

/** Where the lines of a frame are on the paper. `first` are the lines of the drawing there. */
function onPaper(posed, first, at) {
  const own = first.filter(({ id }) => posed.lines.includes(id));
  if (at === 0) return own;
  const to = carrier(posed.stored, pointsBy(own));
  const frame = posed.frames[at - 1];
  if (!to || !frame) return [];
  const wide = own[0].width / posed.widths.get(own[0].id) || 1;
  return frame.lines.map((one) => ({
    ...{ drawing: own[0].drawing, from: own[0].from, el: own[0].el, scale: 1, rev: frame.rev },
    ...{ id: one.id, limb: one.limb, color: one.color, pen: one.pen ?? {}, width: one.width * wide },
    points: one.points.map((spot) => to(spot).slice(0, 2)),
  }));
}

export const frameLines = (f, at) => onPaper(bookNow(f), f.first, at);

/** Puts the lines of the frame that is chosen in place of those of the drawing, which were just read. */
export function takeFrame(f) {
  f.first = f.lines;
  f.behind = [];
  const posed = f.book && bookNow(f);
  if (!posed) {
    // Undo can take the frames away, and another drawing has none open. Its tool for joints goes with them.
    f.book = null;
    if (f.mode === 'joints') f.mode = 'select';
    return;
  }
  const { book } = f;
  book.count = posed.frames.length + 1;
  book.at = Math.min(book.at, book.count - 1);
  book.lines = posed.lines;
  book.joints = posed.joints;
  book.frame = posed.frames[book.at - 1] ?? null;
  if (book.at > 0) {
    f.lines = frameLines(f, book.at);
    f.behind = f.first.filter(({ id }) => !posed.lines.includes(id));
  }
  if (!book.isNear) return;
  const near = [book.at - 1, book.at + 1].filter((at) => at >= 0 && at < book.count);
  f.behind = [...near.flatMap((at) => frameLines(f, at).map((line) => ({ ...line, isNear: true }))), ...f.behind];
}

/** Asks for a change of the frames, as one step. */
export function changeFrames(f, body, message) {
  const { ctx } = f;
  const all = { note: noteOf(f), drawing: ctx.local.ink.picked, part: f.book?.part, ...body };
  return save(ctx, all, message, '/ink/frames');
}

/** Saves the later frame that is on the paper. */
export function saveFrame(f, message) {
  const posed = bookNow(f);
  const own = f.first.filter(({ id }) => posed.lines.includes(id));
  const back = carrier(pointsBy(own), posed.stored);
  const wide = own[0].width / posed.widths.get(own[0].id) || 1;
  const lines = f.lines.map(({ id, limb, points, width, color, pen }) => ({
    ...{ id, limb, color, pen: pen && Object.keys(pen).length > 0 ? pen : null },
    ...{ points: points.map((at) => back(at).slice(0, 2)), width: Math.min(200, width / wide) },
  }));
  const { id: frame, rev } = f.book.frame;
  return changeFrames(f, { do: 'save', frame, rev, lines }, message);
}

/** Changes how some lines of a later frame look. A pen has only what changes, and null is the plain one. */
export function dressFrame(f, ids, { pen, ...how }, message) {
  const penFor = (was) => (pen === undefined ? was : pen && { ...was, ...pen });
  f.lines = f.lines.map((line) => (ids.includes(line.id) ? { ...line, ...how, pen: penFor(line.pen) } : line));
  return saveFrame(f, message);
}

/** Each piece of a line is a line of its own. The first one stays the limb that it was. */
export function apart(lines) {
  const had = new Set();
  return lines.map((line) => {
    if (!had.has(line.id)) return (had.add(line.id), line);
    const id = newId('line');
    return { ...line, id, limb: id };
  });
}

export function addToFrame(f, line, message) {
  const id = newId('line');
  f.lines = [...f.lines, { ...f.first[0], ...line, id, limb: id }];
  return saveFrame(f, message);
}

/** Whether frame 1 would have nothing left. Without its lines there is no flip-book. */
export const isFirstGone = (f, left) => f.book?.at === 0 && !left.some(({ id }) => f.book.lines.includes(id));
