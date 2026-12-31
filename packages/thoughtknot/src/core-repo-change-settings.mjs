// The settings of a note, an item or a timeline that a change touched, in words that the user knows (#3457). Only the ones
// that have words here say their values. Everything else, such as what a newer app keeps, only says that the look changed.
import { ROLES, THEMES, lookName } from '../web/note-theme-values.js';
import { leaves, parse } from './core-repo-change-values.mjs';
import { listFields } from './core-repo-fields.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { isPlainObject } from './schema.mjs';

/** What a rule can go by that is no field. */
const NO_FIELDS = { name: 'Name', checked: 'Checked', tags: 'Tags', place: 'Place' };
const WAYS = { ltr: 'Left to right', rtl: 'Right to left' };
const UNITS = { sec: 'Seconds', click: 'Clicks', date: 'Real dates' };
const STARTS = { bar: 'From the timeline', press: 'On a click' };

const isText = (value) => typeof value === 'string' && value !== '';
const listOf = (value) => (Array.isArray(value) ? value : []);
const joined = (names) => names.filter(Boolean).join(', ');
const onOff = (value) => (typeof value === 'boolean' ? (value ? 'On' : 'Off') : '');
const oneOf = (names) => (value) => (isText(value) && Object.hasOwn(names, value) ? names[value] : '');
const plus = (from) => (value) => (Number.isInteger(value) ? String(value + from) : '');

const byField = (value, name) => joined(listOf(value).map((one) => name(one?.field)));
/** What a setting is called, and how its value reads. `name` gives the name of a field by its id. */
const SETTINGS = {
  columns: ['Columns', (value, name) => (value ? joined(listOf(value).map(name)) : '')],
  sort: [
    'Sorted by',
    (value, name) =>
      joined(listOf(value).map((one) => `${name(one?.field)}${one?.down === true ? ', last first' : ''}`)),
  ],
  group: ['Grouped by', (value, name) => name(value?.field)],
  lanes: ['Lanes', (value, name) => name(value)],
  filter: ['Filtered by', (value, name) => byField(value?.rules, name)],
  colours: ['Coloured by', byField],
  dates: ['Dates', (value, name) => joined([value?.start, value?.end].map(name))],
  pivot: ['Summed up by', (value, name) => joined([value?.down, value?.across, value?.of].map(name))],
  space: ['Space between items', (value) => (Number.isFinite(value) ? `${Math.round(value * 100)}%` : '')],
  magnets: ['Magnets', onOff],
  hasNumbers: ['Numbers', onOff],
  way: ['Reading direction', oneOf(WAYS)],
  theme: ['Theme', (value) => (isText(value) && Object.hasOwn(THEMES, value) ? lookName(value) : '')],
  unit: ['Runs on', oneOf(UNITS)],
  starts: ['Starts', oneOf(STARTS)],
  moments: ['Moments', (value) => joined(listOf(value).map((one) => (isText(one?.name) ? one.name : '')))],
};
/** The columns of the rows themselves. */
const COLUMNS = {
  // One that was never moved is in the first column.
  col: ['Column', (value) => plus(1)(value ?? 0)],
  col_span: ['Columns wide', plus(0)],
  row_span: ['Rows high', plus(0)],
  name: ['Name', (value) => (isText(value) ? value : '')],
};

const part = (name, was, now, more = {}) => ({ name, was, now, isLook: true, ...more });
const plain = () => part('Look', '', '');

/** The names of fields by their id. One that is gone for good has none. */
function namesIn(db) {
  let byId = null;
  return (id) => {
    if (!isText(id)) return '';
    if (Object.hasOwn(NO_FIELDS, id)) return NO_FIELDS[id];
    byId ??= new Map(
      [...db.prepare('SELECT id, name FROM fields').all(), ...listFields(db)].map((one) => [one.id, one.name]),
    );
    return byId.get(id) ?? '';
  };
}

/** One setting, by its name. When both sides read the same, the words would not help. */
function read(names, [name, words], was, now) {
  const [a, b] = [was, now].map((one) => words(one ?? null, names));
  return a === b ? plain() : part(name, a, b);
}

/** The colours, sizes and boxes that were chosen for a note or for one item. */
function roleParts(was, now) {
  const found = [];
  leaves(isPlainObject(was) ? was : {}, isPlainObject(now) ? now : {}, [], found);
  return found.map(({ path, was: a, now: b }) => {
    const [role, key] = path.length === 1 ? path[0].split('.') : [];
    const set = Object.hasOwn(ROLES, role ?? '') && Object.hasOwn(ROLES[role].sets, key) ? ROLES[role].sets[key] : null;
    if (!set) return plain();
    const [name, choices] = set;
    const nameOf = (value) => {
      const choice = choices.find(([one]) => one === value);
      return choice ? lookName(choice[1]) : '';
    };
    const [from, to] = [nameOf(a), nameOf(b)];
    if (from === to) return plain();
    const isColour = key === 'color';
    const look = isColour ? { look: { kind: 'colour', was: from ? a : null, now: to ? b : null } } : {};
    return part(`${lookName(role)}: ${lookName(name)}`, from, to, look);
  });
}

const widthParts = (names, was, now) => {
  const [a, b] = [was, now].map((one) => (isPlainObject(one) ? one : {}));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((id) => a[id] !== b[id])
    .map((id) => {
      const [from, to] = [a[id], b[id]].map((one) => (Number.isFinite(one) ? String(Math.round(one)) : ''));
      return names(id) && from !== to ? part(`Width of ${names(id)}`, from, to) : plain();
    });
};

/** The settings that differ between two versions of a row, and of the JSON that it keeps them in. */
export function settingParts(db, was, now) {
  const names = namesIn(db);
  const out = [];
  const each = (a, b, more) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (canonicalJson(a[key] ?? null) !== canonicalJson(b[key] ?? null)) out.push(...more(key, a[key], b[key]));
    }
  };
  each(was.row, now.row, (key, a, b) => [Object.hasOwn(COLUMNS, key) ? read(names, COLUMNS[key], a, b) : plain()]);
  const [a, b] = [was.json, now.json].map((one) => {
    const value = parse(one || '{}');
    return isPlainObject(value) ? value : {};
  });
  each(a, b, (key, from, to) => {
    if (key === 'v') return [];
    if (key === 'roles' || key === 'style') return roleParts(from, to);
    if (key === 'widths') return widthParts(names, from, to);
    return [Object.hasOwn(SETTINGS, key) ? read(names, SETTINGS[key], from, to) : plain()];
  });
  return out;
}
