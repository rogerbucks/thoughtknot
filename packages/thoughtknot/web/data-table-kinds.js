// What kind the values of a column are, and how its dates are read (#3542). A column is read one way from top to bottom, so
// that 5/6 and 5/13 in it never mean a day in June and a day in May.

import { toStore } from './data-table-save.js';
import { hasCode } from './new-table-paste.js';
import { fullYear, howRead, withPlainDigits } from './note-typed.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataKinds', {
  dmy: 'Dates are read as day, month, year.',
  mdy: 'Dates are read as month, day, year.',
  ymd: 'Dates are read as year, month, day.',
  dmyIn: 'Dates in {name} are read as day, month, year.',
  mdyIn: 'Dates in {name} are read as month, day, year.',
  ymdIn: 'Dates in {name} are read as year, month, day.',
  readAs: '“{typed}” was read as {day}.',
});

/** What there is to say about how dates are read: once when all columns are the same, and else for each of them. */
export function ordersSaid(orders) {
  if (new Set(orders.map(({ order }) => order)).size > 1)
    return orders.map(({ name, order }) => say(`${order}In`, { name })).join(' ');
  return orders.length > 0 ? say(orders[0].order) : '';
}

const SAMPLE = 1000;
/** So many of a sample must fit, so that one odd value doesn't turn a column of numbers into text. */
const FITTING = 0.9;
const FIGURES = /^\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2}|\d{4})\s*$/;
const partsIn = (text) => FIGURES.exec(withPlainDigits(text))?.slice(1) ?? null;
const isOurs = () => region().calendar === 'gregory';
/** Only where the year comes first can 26-03-05 start with it. */
export const isYearUsual = () => region().dateOrder === 'ymd' && isOurs();
/** The order of day and month in the user's region. A region with the year first says nothing about it. */
const usualOrder = () => (region().dateOrder === 'mdy' ? 'mdy' : 'dmy');

/** Reads a date whose parts are in a known order. One that can only be the other way round is read that way. */
function readDate(field, text, order) {
  const parts = partsIn(text);
  if (!parts) return toStore(field, text);
  const [a, b, c] = parts;
  const write = (year, month, day) =>
    toStore(field, [String(year).padStart(4, '0'), month.padStart(2, '0'), day.padStart(2, '0')].join('-'));
  if (c.length === 2 && !isOurs()) {
    // The years of another calendar are worked out where a date is typed, in the order of the user's region.
    const [day, month] = order === 'mdy' ? [b, a] : [a, b];
    const read = toStore(field, (usualOrder() === 'mdy' ? [month, day, c] : [day, month, c]).join('/'));
    return read.isMisfit ? toStore(field, text) : read;
  }
  const [year, day, month] = [fullYear(c), ...(order === 'mdy' ? [b, a] : [a, b])];
  const tries =
    c.length === 2 && order === 'ymd'
      ? [[fullYear(a), b, c]]
      : [[year, month, day], [year, day, month]]; // prettier-ignore
  for (const one of tries) {
    const read = write(...one);
    if (!read.isMisfit) return { value: read.value };
  }
  return { value: text.trim(), isMisfit: true };
}

/** Whether the year comes first in dates such as 26-03-05: null when nothing says so. It is the part that differs least. */
function isYearFirst(all) {
  const count = (test) => all.filter(test).length;
  const canBeDay = (part) => Number(part) >= 1 && Number(part) <= 31;
  const [first, last] = [count(([a]) => !canBeDay(a)), count(([, b, c]) => !canBeDay(c) || Number(b) > 12)];
  if (first !== last) return { is: first > last, isSure: first === 0 || last === 0 };
  const kinds = (at) => new Set(all.map((parts) => parts[at])).size;
  return { is: kinds(0) <= kinds(2), isSure: false };
}

/**
 * The order of the dates in a column. A day over 12 settles it, and else it is the order of the user's region. `isSure`
 * says that the values themselves tell, and none of them says something else. `isShort` is for years of two digits.
 */
export function dateOrderOf(texts) {
  const all = texts.map(partsIn).filter(Boolean);
  const hasAny = all.length > 0;
  const isShort = hasAny && all.every(([, , c]) => c.length === 2);
  let isYearSure = true;
  if (isYearUsual() && isShort) {
    const { is, isSure } = isYearFirst(all);
    if (is) return { order: 'ymd', isSure, isShort, hasAny };
    isYearSure = isSure;
  }
  const over = (at) => all.filter((parts) => Number(parts[at]) > 12).length;
  const [first, second] = [over(0), over(1)];
  if (first === second) return { order: usualOrder(), isSure: false, isMost: false, isShort, hasAny };
  const isSure = isYearSure && (first === 0 || second === 0);
  return { order: first > second ? 'dmy' : 'mdy', isSure, isMost: isYearSure, isShort, hasAny };
}

/**
 * Reads the values of one column. Its dates have the order that its own `texts` say, or else `order`. `said` is what the
 * user has to know when that isn't the order of the region.
 */
export function readerOf(field, { texts = [], order = null, isChosen = false } = {}) {
  if (field.kind !== 'date') return { read: (text) => toStore(field, text), said: '', order: null };
  const own = dateOrderOf(texts);
  const isOwn = own.isSure || order === null || (own.isMost && !isChosen) || (order === 'ymd' && !own.isShort);
  const now = isOwn ? own.order : order;
  // What the user chose needs no more words.
  const isClear = own.isSure || order !== null;
  const read = (text) => {
    const out = readDate(field, text, now);
    if (isClear || out.isMisfit || partsIn(text) === null) return out;
    const isSame = !isYearUsual() && now === usualOrder();
    const unsure = isSame ? howRead(field, text) : say('readAs', { typed: text.trim(), day: region().day(out.value, 'long') }); // prettier-ignore
    return { ...out, unsure };
  };
  const isUsual = now === (isYearUsual() ? 'ymd' : usualOrder());
  return { read, said: !isUsual && own.hasAny ? say(now) : '', order: own.hasAny ? now : null };
}

/** Some values from all over a column, because the first rows of a file are often not like the others. */
export function sampleOf(rows, x) {
  const step = Math.max(1, Math.floor(rows.length / SAMPLE));
  const found = [];
  for (let y = 0; y < rows.length; y += step) if ((rows[y][x] ?? '').trim()) found.push(rows[y][x]);
  return found;
}

const NEEDS = { money: /[^\s\d.,-]/, percent: /%\s*$/ };

function kindOfSome(texts, currency) {
  const needed = Math.ceil(texts.length * FITTING);
  const fits = (test) => texts.filter(test).length >= needed;
  for (const kind of ['number', 'percent', 'money', 'date', 'yesno']) {
    const field = { kind, choices: [], settings: { currency } };
    if (kind === 'date') {
      if (
        ['dmy', 'mdy', ...(isYearUsual() ? ['ymd'] : [])].some((order) =>
          fits((text) => !readDate(field, text, order).isMisfit),
        )
      )
        return kind;
    } else if (fits((text) => (NEEDS[kind] ?? /./).test(text) && !toStore(field, text).isMisfit)) return kind;
  }
  return 'text';
}

/** The kind that nearly all of a column fits. One code anywhere in it, such as 0412, makes it text, or it would lose its 0. */
export function kindOf(rows, x, currency) {
  const texts = sampleOf(rows, x);
  if (texts.length === 0 || hasCode(texts)) return 'text';
  const kind = kindOfSome(texts, currency);
  return kind !== 'text' && rows.some((row) => row[x] && hasCode([row[x]])) ? 'text' : kind;
}
