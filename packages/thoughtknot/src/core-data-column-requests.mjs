// The requests that change the columns of a data table (#3542). A column is hidden, never dropped. Changing its kind changes
// no value, so one that doesn't fit is still there.
import { LIMITS, isShown } from './core-data-store.mjs';
import { entriesBack, getSetting, isByUser, isSame, itemsBack } from './core-data-log.mjs';
import { needAsAt, whose } from './core-data-rows.mjs';
import { readChoices } from './core-repo-fields.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { FIELD_KINDS, isCurrency } from '../web/field-values.js';

const MAX_NAME = 200;
const MAX_CHOICES = 200;

function readName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name) || !name.isWellFormed()) {
    throw new Refusal('schema', `A column needs a name of 1 to ${MAX_NAME} characters.`);
  }
  return name;
}

function readKind(raw) {
  if (typeof raw === 'string' && Object.hasOwn(FIELD_KINDS, raw)) return raw;
  throw new Refusal('schema', `kind must be one of ${Object.keys(FIELD_KINDS).join(', ')}.`);
}

function needCurrency(column) {
  if (column.currency && !isCurrency(column.currency)) throw new Refusal('schema', 'That is not a currency.');
  if (column.kind === 'money' && !isCurrency(column.currency ?? column.settings?.currency)) {
    throw new Refusal('schema', 'Money needs a currency, such as AUD.');
  }
}

/** A place before the column that is named, or after the last one. */
function placeBefore(run, work, before, moving = null) {
  const shown = work.columns.filter((c) => isShown(c) && c !== moving).sort((a, b) => a.place - b.place);
  const last = shown.at(-1)?.place ?? 0;
  if (before === undefined || before === null) return moving && moving.place > last ? moving.place : last + 1;
  const at = shown.indexOf(run.columnOf(work, before));
  if (at < 0) throw new Refusal('schema', 'A column can not go before itself.');
  const low = at > 0 ? shown[at - 1].place : shown[at].place - 1;
  if (moving && isShown(moving) && moving.place > low && moving.place < shown[at].place) return moving.place;
  const place = (low + shown[at].place) / 2;
  if (place > low && place < shown[at].place) return place;
  // There is no number left in between, so all of them get a new one.
  shown.forEach((c, i) => work.setColumn(c, [['place', i + 1]]));
  return at + 0.5;
}

export function addColumn(run, work, request) {
  const { as, kind = 'text', currency = null, choices = [], before, same_name: same = 'ask' } = request;
  const name = readName(request.name);
  const there = work.named(name);
  if (there && (same === 'use' || !work.isUser)) {
    run.nameColumn(work, as, there);
    return { column: there.col, was_there: true };
  }
  if (there && same !== 'number') {
    throw new Refusal('conflict', `There is a column called "${there.header}" already. Use that, or another name.`);
  }
  const list = readChoices(choices).map((one, i) => ({ ...one, place: i + 1 }));
  const input = { name: work.freeName(name), kind: readKind(kind), currency, choices: list };
  needCurrency(input);
  const column = work.makeColumn({ ...input, place: placeBefore(run, work, before) });
  run.nameColumn(work, as, column);
  return { column: column.col, was_there: false };
}

export function removeColumn(run, work, { column: ref, as_at: asAt }) {
  needAsAt(work, asAt);
  const column = run.columnOf(work, ref);
  // Rows that the user added since can have a value in it.
  const isTheirs = (item) => item.t === 'add' || (item.col === column.col && ['cells', 'col'].includes(item.t));
  const changed =
    !work.isUser &&
    entriesBack(work.db, work.id, { after: asAt }).some(
      (entry) => isByUser(entry.actor_kind, entry.actor_id) && itemsBack(work.db, work.id, entry.rev_id).some(isTheirs),
    );
  if (!changed) work.setColumn(column, [['hidden_by', work.revId]], 'columns_removed');
  return { column: column.col, removed: !changed };
}

export function putBackColumn(run, work, { column: id }) {
  if (!work.isUser) throw new Refusal('forbidden', 'Only the user puts removed things back.');
  const column = work.column(id);
  if (!column) throw new Refusal('not_found', `Column not found: ${String(id)}`);
  if (isShown(column)) return { column: column.col, put_back: false, name: column.header };
  if (work.columns.filter(isShown).length >= LIMITS.shown_columns) {
    throw new Refusal('precondition', `A table can show ${LIMITS.shown_columns} columns at most.`);
  }
  work.setColumn(column, [
    ['name', work.freeName(column.header, column)],
    ['hidden_by', null],
  ], 'columns_back'); // prettier-ignore
  return { column: column.col, put_back: true, name: column.header };
}

function freeId(column, id) {
  const ids = new Set(column.choices.map((c) => c.id.toLowerCase()));
  let free = id;
  for (let n = 2; ids.has(free.toLowerCase()); n += 1) free = `${id}~${n}`;
  return free;
}

/** One thing to change, as a path and what it becomes. */
function readChange(run, work, column, change) {
  if (!isPlainObject(change)) throw new Refusal('schema', 'Each change says what, to and was.');
  const { what, to, id } = change;
  if (what === 'name') return ['name', readName(to)];
  if (what === 'kind') return ['kind', readKind(to)];
  if (what === 'currency') {
    if (to !== null && !isCurrency(to)) throw new Refusal('schema', 'That is not a currency.');
    return ['currency', to];
  }
  if (what === 'place') return ['place', placeBefore(run, work, to, column)];
  if (what !== 'choice') throw new Refusal('schema', 'what is one of name, kind, currency, place and choice.');
  if (to === null) return [`choice/${String(id)}`, null];
  const called = (name) => column.choices.find((c) => c.name.toLowerCase() === name.toLowerCase());
  const [choice] = readChoices([{ id: id ?? to, name: to }]);
  if (id === undefined) {
    // Two who add the same choice add one. An id can belong to a choice that was renamed, and then a new one is needed.
    if (called(choice.name)) choice.id = called(choice.name).id;
    else choice.id = freeId(column, choice.id);
  }
  const same = called(choice.name);
  if (same && same.id !== choice.id) throw new Refusal('conflict', `There is a choice called "${same.name}" already.`);
  const was = column.choices.find((c) => c.id === choice.id);
  if (!was && column.choices.length >= MAX_CHOICES) {
    throw new Refusal('precondition', `A column can have ${MAX_CHOICES} choices.`);
  }
  const place = was?.place ?? Math.max(0, ...column.choices.map((c) => c.place)) + 1;
  return [`choice/${choice.id}`, { name: choice.name, place }];
}

/** What the caller says it started from. For a choice that is its name. */
const saysNow = (path, now, was) => {
  const now_ = path.startsWith('choice/') ? (now?.name ?? null) : now;
  return isSame(now_, was ?? null);
};

export function changeColumn(run, work, { column: ref, changes }) {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_CHOICES) {
    throw new Refusal('schema', 'changes must be a list of settings to change.');
  }
  const column = run.columnOf(work, ref);
  const answer = { column: column.col, changed: 0, clashes: [] };
  for (const change of changes) {
    const [path, to] = readChange(run, work, column, change);
    const now = structuredClone(getSetting(column, path));
    if (isSame(now, to)) continue;
    let result = 'done';
    if (!saysNow(path, now, change.was)) {
      const writer = work.isUser ? work.writerOf(`${column.col}/${path}`) : null;
      result = writer && !writer.isUser ? 'yours' : work.isUser ? 'ask' : 'theirs';
      const wins = result === 'yours';
      const base = change.was ?? null;
      work.clash({ col: column.col, path, stands: wins ? to : now, other: wins ? now : to, base });
      answer.clashes.push({ column: column.col, what: path, result, by: whose(work, writer), now: wins ? to : now });
    }
    if (result === 'ask' || result === 'theirs') continue;
    if (path === 'name' && work.named(to, column)) {
      throw new Refusal('conflict', `There is a column called "${to}" already. Use another name.`);
    }
    work.setColumn(column, [[path, to]]);
    answer.changed += 1;
  }
  needCurrency(column);
  return { ...answer, kind_rev: column.kind_rev };
}
