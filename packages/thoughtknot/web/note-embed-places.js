// What each place in the words of a note may show (#3459, #3457). A place follows the version of the original that the user
// stands behind, or is frozen on a dated copy of it. The server says which, for all the places of a screen at once.

import { cellOf } from './field-cells.js';
import { openBook } from './field-answers.js';
import { formulaOf } from './field-values.js';
import { propsOf } from './note-fields-data.js';

const MOST_AT_ONCE = 200;
const keyOf = ({ id, kept }) => `${id}|${kept ?? ''}`;

/** Asks for these places. Only the user can: an assistant's window shows the notes as they are. */
async function read(ctx, places, inside = ctx.local.activeContainerId) {
  const found = new Map();
  for (let at = 0; at < Math.max(1, places.length); at += MOST_AT_ONCE) {
    const some = places.slice(at, at + MOST_AT_ONCE);
    const body = { inside, places: some.map(({ id, kept }) => ({ note: id, kept: kept ?? null })) };
    const answer = await ctx.userApi()(`${ctx.coreBase()}/places/show`, { method: 'POST', body });
    found.starts = answer.starts;
    for (const [i, one] of answer.places.entries()) found.set(keyOf(some[i]), one);
  }
  return found;
}

/** What is known of the places that were drawn last, read again together with the notes. */
export async function readPlacesAgain(ctx) {
  const wanted = [...(ctx.local.placesDrawn ?? new Map()).values()];
  if (wanted.length === 0 || !ctx.userApi()) return { places: new Map() };
  // Each place asks for itself again when this fails, and says why.
  return { places: await read(ctx, wanted).catch(() => new Map()) };
}

/** A place that is about to be put on the screen. */
export const expectPlace = ({ local }, place) => void local.placesDrawn.set(keyOf(place), place);

/** What a place shows: the answer, or a promise of it while it is not known. Those of one screen are asked for together. */
export function placeShows(ctx, place) {
  const { local } = ctx;
  const key = keyOf(place);
  local.placesDrawn.set(key, place);
  const { places } = local;
  if (places.has(key)) return places.get(key);
  local.placesWanted ??= new Map();
  local.placesWanted.set(key, place);
  local.placesAsked ??= Promise.resolve().then(async () => {
    const wanted = [...local.placesWanted.values()];
    Object.assign(local, { placesWanted: null, placesAsked: null });
    const got = await read(ctx, wanted).catch(
      (err) => new Map(wanted.map((one) => [keyOf(one), { why: err.message }])),
    );
    for (const [at, one] of got) places.set(at, one);
  });
  return local.placesAsked.then(() => places.get(key));
}

/** Reads places that are not on the screen, for a copy of the note. A failure is for the one who asked. */
export async function learnPlaces(ctx, places) {
  const got = await read(ctx, places);
  for (const [key, one] of got) ctx.local.places.set(key, one);
}

/** What is known now of a place that is shown somewhere, for a copy of the note. */
export const placeNow = ({ local }, place) => local.places?.get(keyOf(place)) ?? null;

/** Whether what it shows is the note as it is now, so that it can be changed right there. */
export const isLive = (got) => got.state === 'follows' && !got.is_waiting;

/** A version that the user checked says when, and not that it is checked. */
const asChecked = (node) => ({ trust_status: node.verified_at ? 'official' : 'not checked', ...node });

/**
 * The screen as this place sees it: its own version of the note and of what is in it. Nothing drawn with it can be changed,
 * because a change would be made on words that are not shown.
 */
export function screenOf(ctx, got) {
  const { local } = ctx;
  const root = got.node.id;
  const versions = new Map([got, ...got.items].map(({ node }) => [node.id, asChecked(node)]));
  const nodes = [...local.nodes.filter((n) => !versions.has(n.id)), ...versions.values()];
  const placements = [
    ...local.placements.filter((p) => p.parent_id !== root),
    ...got.items.map(({ place }) => ({ ...place, parent_id: root, deleted_at: null })),
  ];
  const strokes = new Map([got, ...got.items].filter((one) => one.strokes).map((one) => [one.node.id, one.strokes]));
  const inkStrokes = [
    ...(local.inkStrokes ?? []).filter((one) => !strokes.has(one.ink_node_id)),
    ...[...strokes.values()].flat(),
  ];
  // A field knows the answers of its formula, so these are fields of their own.
  const fields = local.fields.map((field) => ({ ...field }));
  openAnswers(fields, versions, got.answers ?? {}, { nodes, placements });
  // What is looked up by note is about the notes as they are now, so an older one keeps its own.
  const ownMaps = { itemsIn: new Map(), datesIn: new Map(), treeItems: new Map(), fieldDrafts: new Map() };
  const own = { nodes, placements, inkStrokes, fields, isCut: null, ...ownMaps };
  const selectItem = () => ctx.selectItem(root);
  return { ...ctx, local: { ...local, ...own, cellEdit: null }, canEditWords: () => false, selectItem };
}

/** The answers come with the place. They are not worked out again, because this screen may not have all that is in them. */
function openAnswers(fields, versions, answers, { nodes, placements }) {
  const known = new Map();
  for (const [id, node] of versions) {
    const props = propsOf(node);
    for (const field of fields) {
      const cell = cellOf(props, field);
      if (formulaOf(field)) known.set(`${id}|${field.id}`, answers[id]?.[field.id] ?? null);
      else if (cell.formula !== null) known.set(`${id}|${field.id}`, cell.value);
    }
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const insideOf = ({ id }) =>
    placements
      .filter((p) => p.parent_id === id && !p.deleted_at && byId.has(p.child_id))
      .map((p) => byId.get(p.child_id));
  openBook({ fields, readProps: propsOf, insideOf, answers: known });
}

/**
 * Makes a dated copy of what a place shows now, and gives its id. A copy is never taken back, so it has a step of its own,
 * and Undo is only about the line that names it. `seen` is what the user looked at, when they chose this from a list.
 */
export const freeze = async (ctx, id, seen = null) => (await keepCopy(ctx, id, seen)).kept;

/** The same, with its date: `{ kept, frozen_at }`. With `open` it is of the note as it is open, and those that it lists. */
export const keepCopy = (ctx, id, seen = null, open = null) =>
  ctx.inOwnStep(ctx.newStep())(`${ctx.coreBase()}/places/freeze`, { method: 'POST', body: { note: id, seen, open } });

/** How a new place in this note starts: `follows` or `frozen`. What a decision shows stays as it was. */
export const startIn = async (ctx, noteId) => (await read(ctx, [], noteId)).starts;

/** The copy that a new place in this note starts on, or null where it follows. */
export const startsOn = async (ctx, noteId, id) => ((await startIn(ctx, noteId)) === 'frozen' ? freeze(ctx, id) : null);
