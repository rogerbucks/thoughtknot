// Several changes of the links of a note, one after the other, while the first is still being saved (#3542).
import assert from 'node:assert/strict';
import test from 'node:test';
import { changeOf, rowsOf, saveField } from '../web/note-row-links-save.js';

const row = (n) => ({ ref: `tk-row:firms:${n}`, name: `Firm ${n}` });
const refs = (rows) => rows.map(({ ref }) => Number(ref.split(':').at(-1)));

test('three quick changes are sent as what the user did, and shown at once', async () => {
  const field = { field: 'f', table: 'firms', name: 'Supplier' };
  const server = new Set([1, 2]);
  const waits = [];
  const sent = [];
  let steps = 0;
  const links = () => Object.fromEntries([...server].map((n) => [row(n).ref, { name: row(n).name }]));
  const ctx = {
    ...{ local: {}, coreBase: () => '/core', newStep: () => `s${(steps += 1)}`, asStep: (fn) => fn() },
    ...{ loadStage: async () => {}, setStatus: () => {}, hostEl: null, doc: null },
    ask: async () => ({ fields: [{ ...field, links: Object.keys(links()) }], known: [], links: links() }),
    api: async (_url, { body }) => {
      await new Promise((resolve) => waits.push(resolve));
      const [{ set, was }] = body.requests;
      sent.push([refs(set.map((ref) => ({ ref }))), refs(was.map((ref) => ({ ref })))]);
      for (const ref of was) server.delete(refs([{ ref }])[0]);
      for (const ref of set) server.add(refs([{ ref }])[0]);
      return { answers: [{ field: 'f' }], entry: 'e', changed: true };
    },
  };
  const known = { base: '/core', key: 'k', id: 'gate', fields: [{ ...field, links: [row(1).ref, row(2).ref] }] };
  Object.assign(known, { links: new Map([1, 2].map((n) => [row(n).ref, { name: row(n).name }])), jobs: new Map() });
  const change = (now) => {
    const { put, out } = changeOf(rowsOf(known, field), now.map(row));
    const requests = function () {
      return [{ set: this.put.map(({ ref }) => ref), was: this.out.map(({ ref }) => ref) }];
    };
    return saveField(ctx, known, { field, put, out, requests, said: () => '' }).catch(() => {});
  };
  const first = change([2, 3]);
  void change([2, 3, 4]);
  void change([1, 3, 4]);
  assert.deepEqual(refs(rowsOf(known, field)).sort(), [1, 3, 4]);
  // Somebody else adds one meanwhile.
  server.add(9);
  await new Promise((resolve) => setTimeout(resolve, 5));
  waits.shift()();
  await new Promise((resolve) => setTimeout(resolve, 5));
  waits.shift()();
  await first;
  assert.deepEqual([...server].sort(), [1, 3, 4, 9]);
  assert.deepEqual(sent, [[[3], [1]], [[4, 1], [2]]]); // prettier-ignore
});
