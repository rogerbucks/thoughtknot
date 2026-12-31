// A vault with a data table, and short ways to ask for changes as different callers (#3542).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rowsAfter } from '../src/core-data-log.mjs';
import { changeData } from '../src/core-data-requests.mjs';
import { dataTable } from '../src/core-data-store.mjs';
import { redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

export const MAC = { actorKind: 'human', actorId: 'device-mac' };
export const PHONE = { actorKind: 'human', actorId: 'device-phone' };
export const GROK = { actorKind: 'ai', actorId: 'grok' };
export const SARA = { actorKind: 'ai', actorId: 'sara' };

export function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-data-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const open = (name = 'research') => openResearchDb({ dbPath: path.join(dir, `${name}.sqlite`), keyProvider });
  const db = open();
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  let n = 0;
  const fx = { db, repo, dir, open, keyProvider };
  /** Sends one call, as any caller. The routes keep assistants out; the rules for them are here already. */
  fx.send = (requests, who = MAC, id = `request-${(n += 1)}`) =>
    changeData(repo, { request_id: id, requests: [requests].flat() }, repo._ctx(who));
  fx.one = (request, who, id) => fx.send(request, who, id).answers[0];
  fx.make = (names = ['Item', 'Cost'], rows = [], who = MAC) => {
    const columns = names.map((name, i) => ({ as: `c${i}`, name }));
    const make = { op: 'create_table', as: 't', title: 'Prices', columns };
    const fill = { op: 'add_rows', table: '$t', columns: names.map((_, i) => `$c${i}`), rows };
    const { entry, answers } = fx.send(rows.length > 0 ? [make, fill] : make, who);
    fx.id = answers[0].table;
    return entry;
  };
  fx.read = () => repo.readData(fx.id, { limit: 1000 }, MAC);
  fx.rows = () => fx.read().rows.map(({ row, ...values }) => [row, ...Object.values(values)]);
  fx.names = () => fx.read().columns.map((c) => c.name);
  fx.col = (id) => {
    const { kind_rev } = dataTable(db.db, fx.id).columns.find((c) => c.col === id);
    return { id, kind_rev };
  };
  /** The id that the app gave a choice. */
  fx.choice = (col, name) =>
    dataTable(db.db, fx.id).columns.find((c) => c.col === col).choices.find((c) => c.name === name).id; // prettier-ignore
  fx.add = (rows, who) =>
    fx.send({ op: 'add_rows', table: fx.id, columns: fx.read().columns.map(({ id }) => fx.col(id)), rows }, who);
  fx.set = (row, col, was, to, who) =>
    fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col(col)], rows: [{ row, set: [to], was: [was] }] }, who);
  fx.remove = (rows, who, more = {}) => fx.send({ op: 'remove_rows', table: fx.id, rows, ...more }, who);
  fx.undo = (step, more = {}, who = MAC) => undoStep(db, { step, ...more }, repo._ctx(who));
  fx.redo = (step, more = {}, who = MAC) => redoStep(db, { step, ...more }, repo._ctx(who));
  /** The whole table as it is, or as it was after an entry: its rows and what hides them. */
  fx.whole = (rev = fx.last()) =>
    JSON.stringify([...rowsAfter(db.db, dataTable(db.db, fx.id), rev)].map((r) => ({ ...r, values: { ...r.values } })));
  fx.last = () => db.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  fx.entries = () => db.db.prepare("SELECT COUNT(*) FROM revisions WHERE table_name = 'datasets'").pluck().get();
  return fx;
}
