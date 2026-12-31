// The requests that change the columns of a data table (#3542). A column is hidden, never dropped. Changing its kind changes
// no value, so one that doesn't fit is still there.
import { choiceFor, choiceNamed, firstChoices, liveChoices } from './core-data-choices.mjs';
import { needNames, settleLinks, targetId } from './core-data-links.mjs';
import { LIMITS, isEmptied, isShown, namingColumn } from './core-data-store.mjs';
import { entriesBack, getSetting, isByUser, isSame, itemsBack } from './core-data-log.mjs';
import { needAsAt, whose } from './core-data-rows.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { DATA_KINDS, isCurrency } from '../web/field-values.js';

const MAX_NAME = 200;
const MAX_CHOICES = 200;
/** Room for all choices at once, with the kind and the other settings of the column. */
const MAX_CHANGES = MAX_CHOICES + 10;
const MAX_EVER = 1000;

function readName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name) || !name.isWellFormed()) {
    throw new Refusal('schema', `A column needs a name of 1 to ${MAX_NAME} characters.`);
  }
  return name;
}

function readKind(raw) {
  if (typeof raw === 'string' && Object.hasOwn(DATA_KINDS, raw)) return raw;
  throw new Refusal('schema', `kind must be one of ${Object.keys(DATA_KINDS).join(', ')}.`);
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
  if (moving && isShown(moving) && (at === 0 || moving.place > low) && moving.place < shown[at].place)
    return moving.place;
  const place = (low + shown[at].place) / 2;
  if (place > low && place < shown[at].place) return place;
  // There is no number left in between, so all of them get a new one.
  shown.forEach((c, i) => work.setColumn(c, [['place', i + 1]], null));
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
  const list = firstChoices(choices);
  const table = kind === 'link' ? targetId(run, request.to_table) : null;
  const several = kind === 'link' && request.several === true;
  const input = { name: work.freeName(name), kind: readKind(kind), currency, table, several, choices: list };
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
  if (!column || isEmptied(column)) throw new Refusal('not_found', 'That column was removed for good.');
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

/** A choice in another place: before the one that is named, or last. */
function moveChoice(work, column, id, before) {
  const choice = choiceFor(column, id ?? null, '');
  const others = liveChoices(column).filter((c) => c !== choice);
  if (choice.gone) throw new Refusal('not_found', 'That choice is not there. Read the table again.');
  const at = before === null ? others.length : others.findIndex((c) => c.id === before);
  if (at < 0) throw new Refusal('not_found', 'That choice is not there. Read the table again.');
  const list = others.toSpliced(at, 0, choice);
  const low = list[at - 1]?.place ?? list[at + 1]?.place - 2;
  const high = list[at + 1]?.place ?? low + 2;
  const place = (low + high) / 2;
  if (choice.place > low && choice.place < high)
    return [`choice/${choice.id}`, getSetting(column, `choice/${choice.id}`)];
  if (place > low && place < high) return [`choice/${choice.id}`, { name: choice.name, place }];
  // There is no number left in between, so the others get a new one.
  const set = list.map((c, i) => [`choice/${c.id}`, { name: c.name, place: i + 1 }]);
  work.setColumn(column, set.filter((_, i) => i !== at), null); // prettier-ignore
  return set[at];
}

/**
 * Cells that say a choice in words, from when the column was text, get its id once it is renamed, so that they follow. Until
 * then they show the same. Without this, they would keep the old name, which is no choice any more.
 */
function followRename(work, column, id, was) {
  const { col } = column;
  const isIt = (text) => text !== null && text !== id && text.trim().toLowerCase() === was.toLowerCase();
  const all = work.db.prepare(`SELECT DISTINCT ${col} FROM ${work.table} WHERE hidden_by IS NULL`).pluck().all();
  const rowsWith = work.db.prepare(`SELECT row_id FROM ${work.table} WHERE ${col} = ? AND hidden_by IS NULL`).pluck();
  const done = new Set();
  for (const text of all.filter(isIt)) {
    for (const row of rowsWith.all(text)) {
      work.setCells(row, [[col, text, id]]);
      done.add(row);
    }
  }
  if (done.size > 0) work.edited(done, new Set([col]));
}

/** One thing to change, as a path and what it becomes. */
function readChange(run, work, column, change) {
  if (!isPlainObject(change)) throw new Refusal('schema', 'Each change says what, to and was.');
  const { what, to, id } = change;
  if (what === 'name') return ['name', readName(to)];
  if (what === 'kind') return ['kind', readKind(to)];
  if (what === 'names') {
    if (to === true) return ['names', true];
    throw new Refusal('schema', 'Pick another column to name the rows.');
  }
  if (what === 'several') {
    if (column.kind !== 'link') throw new Refusal('precondition', 'Only a column of links can have several in a cell.');
    return ['several', to === true ? true : null];
  }
  if (what === 'currency') {
    if (to !== null && !isCurrency(to)) throw new Refusal('schema', 'That is not a currency.');
    return ['currency', to];
  }
  if (what === 'place') return ['place', placeBefore(run, work, to, column)];
  if (what === 'choice_place') return moveChoice(work, column, id, to ?? null);
  if (what !== 'choice') {
    throw new Refusal('schema', 'what is one of name, kind, names, several, currency, place, choice and choice_place.');
  }
  if (to === null) return [`choice/${choiceFor(column, id ?? null, '').id}`, null];
  const [{ name }] = firstChoices([to]);
  const choice = choiceFor(column, id, name);
  const same = choiceNamed(column, name, choice.id);
  if (same) throw new Refusal('conflict', `There is a choice called "${same.name}" already.`);
  const isNew = !liveChoices(column).some((c) => c.id === choice.id);
  if (isNew && (liveChoices(column).length >= MAX_CHOICES || column.choices.length >= MAX_EVER)) {
    throw new Refusal('precondition', `A column can have ${MAX_CHOICES} choices, and ${MAX_EVER} ever made.`);
  }
  const place = choice.place ?? Math.max(0, ...column.choices.map((c) => c.place)) + 1;
  return [`choice/${choice.id}`, { name, place }];
}

/** What the caller says it started from. For a choice that is its name. */
const saysNow = (path, now, was) => {
  const now_ = path.startsWith('choice/') ? (now?.name ?? null) : now;
  return isSame(now_, was ?? null);
};

/** The table of a link goes with its kind. `to` is what the kind becomes, and the cells are made to fit it. */
function setKind(run, work, column, to, table) {
  const was = column.kind;
  const several = to === 'link' && was === 'link' ? getSetting(column, 'several') : null;
  work.setColumn(column, [['kind', to], ['table', table], ['several', several]]); // prettier-ignore
  if (to === 'link' || was === 'link') refit(run, work, column);
}

/** The cells are made to fit what the column is now. */
function refit(run, work, column) {
  const done = settleLinks(work, column, (cells, bytes, longest) => {
    run.changing(cells, bytes);
    if (longest > LIMITS.cell)
      throw new Refusal(
        'precondition',
        `A cell, here or in the Bin, would have more than ${LIMITS.cell} characters. Take some links out first.`,
      );
  });
  if (done.size > 0) work.edited(done, new Set([column.col]));
}

/** Only one column names the rows. */
function setNaming(work, column) {
  for (const c of work.columns) if (c !== column && c.settings.names) work.setColumn(c, [['names', null]], null);
  work.setColumn(column, [['names', true]]);
  needNames(work, column);
}

export function changeColumn(run, work, { column: ref, changes }) {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_CHANGES) {
    throw new Refusal('schema', 'changes must be a list of settings to change.');
  }
  const column = run.columnOf(work, ref);
  const answer = { column: column.col, changed: 0, clashes: [], choices: [] };
  for (const change of changes) {
    const [path, to] = readChange(run, work, column, change);
    const now = structuredClone(getSetting(column, path));
    const table = path === 'kind' && to === 'link' ? targetId(run, change.to_table) : null;
    if (path === 'names' && namingColumn(work.columns) === column) continue;
    if (isSame(now, to) && (path !== 'kind' || table === getSetting(column, 'table'))) continue;
    let result = 'done';
    // Where the user puts a column is where it goes, whatever place it had meanwhile.
    const isPlaced = ['place', 'names'].includes(change.what) && work.isUser;
    if (!isPlaced && !saysNow(path, now, path === 'several' ? change.was || null : change.was)) {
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
    if (path === 'kind') setKind(run, work, column, to, table);
    else if (path === 'names') setNaming(work, column);
    else if (path === 'several') {
      work.setColumn(column, [[path, to]]);
      if (to) refit(run, work, column);
    } else work.setColumn(column, [[path, to]]);
    if (path.startsWith('choice/') && column.kind === 'choice' && now && to && now.name !== to.name)
      followRename(work, column, path.slice(7), now.name);
    answer.changed += 1;
    // A new choice gets its id here, and the caller needs it to change it again.
    if (path.startsWith('choice/')) answer.choices.push(path.slice(7));
  }
  needCurrency(column);
  return { ...answer, kind_rev: column.kind_rev };
}
