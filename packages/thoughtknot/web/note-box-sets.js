// The boxes of two layouts (#3637), as groups of the note, like the lanes of a board. In Named boxes the user says which
// box an item is in, for this note only. In a matrix two fields of the item say it.

import { canHaveFields, isKnownAs } from './field-values.js';
import { overlapBy, overlapText, readOverlap } from './note-overlap-tags.js';
import { keyFor } from './note-rules.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-box-sets', {
  none: 'Not placed yet',
  boxes: 'Boxes',
  matrix: 'Matrix',
  swot: 'SWOT',
  strengths: 'Strengths',
  weaknesses: 'Weaknesses',
  opportunities: 'Opportunities',
  threats: 'Threats',
  pros: 'Pros and cons',
  for: 'For',
  against: 'Against',
  business: 'Business model',
  partners: 'Partners',
  activities: 'Activities',
  resources: 'Resources',
  offer: 'What we offer',
  relationships: 'Relationships',
  channels: 'Channels',
  customers: 'Customers',
  costs: 'Costs',
  income: 'Income',
  fishbone: 'Cause and effect',
  causes: 'Causes',
  people: 'People',
  tools: 'Tools',
  place: 'Place',
  materials: 'Materials',
  money: 'Money',
  time: 'Time',
  plan: 'Now, next, later',
  now: 'Now',
  next: 'Next',
  later: 'Later',
  own: 'My own',
  risk: 'Risk',
  priority: 'Priority',
  fields: 'My own two fields',
  likelihood: 'Likelihood',
  impact: 'Impact',
  effort: 'Effort',
  value: 'Value',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  first: 'Do first',
  planned: 'Plan',
  spare: 'If there is time',
  skip: 'Skip',
  cell: '{y}: {up}, {x}: {across}',
  rated: '{rate}. {name}',
  isBoxes: 'Boxes: {name}',
  isMatrix: '{y} and {x}',
});
export const nameOfSet = (set) => say(set);

const SETS = Object.freeze({
  swot: ['strengths', 'weaknesses', 'opportunities', 'threats'],
  pros: ['for', 'against'],
  business: [
    'partners',
    'activities',
    'resources',
    'offer',
    'relationships',
    'channels',
    'customers',
    'costs',
    'income',
  ],
  plan: ['now', 'next', 'later'],
});
export const BOX_SETS = Object.freeze([...Object.keys(SETS), 'own']);
export const MATRICES = Object.freeze(['risk', 'priority', 'fields']);
/** So many boxes of their own at most, so that each still has room. */
export const MOST_BOXES = 24;
export const MOST_CAUSES = 12;
const CAUSES = ['people', 'tools', 'place', 'materials', 'money', 'time'];

const isText = (one) => typeof one === 'string' && one !== '';
const isObject = (one) => Boolean(one) && typeof one === 'object' && !Array.isArray(one);
const textsOf = (raw) => Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).filter(([, box]) => isText(box)));

/** What a note keeps about its boxes, without what makes no sense. Each set has its own places. */
export function readBoxes(raw) {
  const named = (list, most) =>
    (Array.isArray(list) ? list : [])
      .filter((box) => isText(box?.id) && typeof box.name === 'string')
      .slice(0, most)
      .map(({ id, name }) => ({ id, name }));
  return {
    set: BOX_SETS.includes(raw?.set) ? raw.set : 'swot',
    own: named(raw?.own, MOST_BOXES),
    // Null while these are the usual ones.
    causes: Array.isArray(raw?.causes) ? named(raw.causes, MOST_CAUSES) : null,
    in: Object.fromEntries(Object.entries(isObject(raw?.in) ? raw.in : {}).map(([set, its]) => [set, textsOf(its)])),
  };
}

export const readMatrix = (raw) => ({
  kind: MATRICES.includes(raw?.kind) ? raw.kind : null,
  x: isText(raw?.x) ? raw.x : null,
  y: isText(raw?.y) ? raw.y : null,
});

/** The boxes of a set, in order. */
export function boxesIn({ own, causes }, set) {
  if (set === 'own') return own;
  return (set === 'causes' && causes) || (SETS[set] ?? CAUSES).map((id) => ({ id, name: say(id) }));
}

function boxesBy(layout, boxes, set) {
  const all = boxesIn(boxes, set).map(({ id, name }, at) => ({ key: id, name, at }));
  const byKey = new Map(all.map((box) => [box.key, box]));
  const its = boxes.in[set] ?? {};
  return {
    ...{ layout, set },
    field: { id: `boxes:${set}`, name: say(set) },
    part: null,
    every: all,
    none: say('none'),
    placesOf: (node) => [byKey.get(its[node.id])].filter(Boolean),
  };
}

const NAMES = Object.freeze({ risk: ['likelihood', 'impact'], priority: ['effort', 'value'] });
const LEVELS = Object.freeze(['low', 'medium', 'high']);
/** The fields that can be one side of a matrix. */
export const sidesFor = (fields) => fields.filter((f) => f.kind === 'choice' && f.choices.length > 1);

/** One side: its field, or what it will be once the first item is placed. `taken` is another field with that name. */
function sideNamed(fields, word) {
  const name = say(word);
  const found = fields.filter((f) => [name.toLowerCase(), word].includes(f.name.toLowerCase()));
  // With none of that name, it is the one that was made for this side, whatever the user calls it now.
  const field = sidesFor(found)[0] ?? sidesFor(fields).find((f) => isKnownAs(f, word)) ?? null;
  const isLevel = (choice, level) => [say(level).toLowerCase(), level].includes(choice.name.trim().toLowerCase());
  // A field of the user's can go from High to Low, and a side always goes up.
  const isDown = Boolean(field) && isLevel(field.choices[0], 'high') && !isLevel(field.choices.at(-1), 'high');
  const own = isDown ? field.choices.toReversed() : field?.choices;
  const choices = own ?? LEVELS.map((level) => ({ id: level, name: say(level) }));
  return { word, name: field?.name ?? name, field, choices, taken: field ? null : (found[0] ?? null) };
}
const sideOf = (field) => ({ name: field.name, field, choices: field.choices, taken: null });

/** Which matrix a note has. One that none was chosen for goes by the fields that there are. */
export function matrixOf({ matrix }, fields) {
  const sides = sidesFor(fields);
  const has = (kind) => NAMES[kind].every((word) => sideNamed(fields, word).field);
  const kind = matrix.kind ?? Object.keys(NAMES).find(has) ?? (sides.length > 1 ? 'fields' : 'risk');
  if (kind !== 'fields' || sides.length < 2) {
    const named = kind === 'fields' ? 'risk' : kind;
    const [x, y] = NAMES[named].map((word) => sideNamed(fields, word));
    return { kind: named, x, y };
  }
  const x = sides.find((f) => f.id === matrix.x) ?? sides.find((f) => f.id !== matrix.y);
  const y = sides.find((f) => f.id === matrix.y && f !== x) ?? sides.find((f) => f !== x);
  return { kind, x: sideOf(x), y: sideOf(y) };
}

/** What a cell stands for: how bad a risk is, or what to do first. Two fields of the user's own have no such word. */
function rateOf(kind, [across, wide], [up, high]) {
  if (kind === 'risk') {
    const part = (across / (wide - 1) + up / (high - 1)) / 2;
    return part >= 0.74 ? 'high' : part >= 0.45 ? 'medium' : 'low';
  }
  if (kind !== 'priority') return null;
  const [isMuchWork, isWorthIt] = [across >= wide / 2, up >= high / 2];
  if (isWorthIt) return isMuchWork ? 'planned' : 'first';
  return isMuchWork ? 'skip' : 'spare';
}

function matrixBy(options, fields) {
  const { kind, x, y } = matrixOf(options, fields);
  const [wide, high] = [x.choices.length, y.choices.length];
  const cells = y.choices.flatMap((up, j) =>
    x.choices.map((across, i) => {
      const name = say('cell', { y: y.name, up: up.name, x: x.name, across: across.name });
      const rate = rateOf(kind, [i, wide], [j, high]);
      const words = rate ? say('rated', { rate: say(rate), name }) : name;
      return { key: `${i}|${j}`, name: words, cell: [i, j], rate, rated: rate && say(rate) };
    }),
  );
  // The highest come first, for a list and for reading aloud. With priorities that is much value for little effort.
  const weight = ({ cell: [i, j] }) => (kind === 'priority' ? j - i : i + j);
  cells.sort((a, b) => weight(b) - weight(a) || b.cell[1] - a.cell[1]);
  const all = cells.map((cell, at) => ({ ...cell, at }));
  const byKey = new Map(all.map((cell) => [cell.key, cell]));
  const nth = (node, { field, choices }) => {
    const { rank, value } = field ? keyFor(node, field) : { rank: 2 };
    return rank === 0 ? choices.indexOf(field.choices[value]) : -1;
  };
  const sidesOf = (node) => (canHaveFields(node) ? [nth(node, x), nth(node, y)] : [-1, -1]);
  return {
    layout: 'matrix',
    field: { id: 'matrix', name: say('matrix') },
    part: null,
    ...{ kind, x, y, every: all, none: say('none') },
    /** Which choice an item has on each side, by number, and -1 for none. */
    sidesOf,
    placesOf: (node) => [byKey.get(sidesOf(node).join('|'))].filter(Boolean),
  };
}

/** What the chip above the items says. */
export function boxesText(by) {
  const { layout, field, x, y } = by;
  if (layout === 'overlap') return overlapText(by);
  if (layout === 'matrix') return { label: say('matrix'), text: say('isMatrix', { x: x.name, y: y.name }) };
  if (layout === 'fishbone') return { label: say('fishbone'), text: field.name };
  return { label: say('boxes'), text: say('isBoxes', { name: field.name }) };
}

/** What these layouts keep in the options of a note. */
export const readOwnBoxes = (raw) => ({
  boxes: readBoxes(raw.boxes),
  matrix: readMatrix(raw.matrix),
  isFunnel: raw.isFunnel === true,
  overlap: readOverlap(raw.overlap),
});

/** The groups that a layout has by itself, or null. */
export function ownGroups(layout, options, fields, nodes) {
  if (layout === 'boxes') return boxesBy(layout, options.boxes, options.boxes.set);
  if (layout === 'fishbone') return boxesBy(layout, options.boxes, 'causes');
  if (layout === 'overlap') return overlapBy(options, nodes);
  return layout === 'matrix' ? matrixBy(options, fields) : null;
}
