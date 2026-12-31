// The ways in to data tables for the app (#3542): the user on a device, the user's window in Antigravity, and nobody else.
import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_WINDOW } from '../src/core-revisions.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { start } from './folder-load-fixture.mjs';

const TABLE = [
  { op: 'create_table', as: 't', title: 'Prices', columns: [{ as: 'a', name: 'Item' }, { as: 'b', name: 'Cost', kind: 'number' }] }, // prettier-ignore
  { op: 'add_rows', table: '$t', columns: ['$a', '$b'], rows: [['rose', '4'], ['tulip', '2']] }, // prettier-ignore
];

test('the user makes, fills, reads and undoes a table, and empties its rows from the Bin', async (t) => {
  const app = await start(t);
  const made = await app.send('/data/change', { request_id: 'request-1', requests: TABLE });
  assert.equal(made.status, 200, made.error);
  const { table } = made.answers[0];
  const again = await app.send('/data/change', { request_id: 'request-1', requests: TABLE });
  assert.deepEqual([again.repeated, again.answers[0].table], [true, table]);
  const read = await app.send('/data/read', { table, sort: [{ column: 'c_2' }], totals: [{ column: 'c_2', total: 'sum' }] }); // prettier-ignore
  assert.deepEqual(read.rows.map((r) => r.c_1), ['tulip', 'rose']); // prettier-ignore
  await app.send('/data/change', { request_id: 'request-2', requests: [{ op: 'remove_rows', table, rows: [1] }] });
  const bin = await app.read('/bin');
  assert.deepEqual([bin.parts.length, bin.parts[0].count, bin.count], [1, 1, 0]);
  const emptied = await app.send('/bin/empty', { as_at: bin.as_at });
  assert.deepEqual([emptied.rows, emptied.emptying], [1, undefined]);
  assert.equal((await app.send('/data/read', { table })).all, 1);
  assert.equal((await app.send('/data/read', {})).status, 400);
  assert.equal((await app.send('/data/none', {})).status, 404);
});

test('a paste comes in parts, and the user sees and drops one that did not finish', async (t) => {
  const app = await start(t);
  const part = { paste: 'paste-0001', part: 1, parts: 2, rows: [['rose', '4']], about: 'Prices' };
  assert.deepEqual((await app.send('/data/pastes/hold', part)).parts, [1]);
  assert.match(JSON.stringify(await app.read('/data/pastes')), /paste-0001/);
  assert.equal((await app.send('/data/pastes/drop', { paste: 'paste-0001' })).status, 200);
  assert.doesNotMatch(JSON.stringify(await app.read('/data/pastes')), /paste-0001/);
});

test('the user’s window in Antigravity gets in, and an assistant does not, at the door and inside', async (t) => {
  const app = await start(t);
  const { coordinator } = app;
  const call = { method: 'POST', path: '/data/change', body: { request_id: 'request-1', requests: TABLE } };
  const own = (await dispatchMcpCoreRequest(1, call, { coordinator, isAppWindow: true })).result.structuredContent;
  assert.equal(own.ok, true, own.error);
  const { table } = own.data.answers[0];
  const count = () => coordinator.researchDb.db.prepare('SELECT COUNT(*) FROM revisions').pluck().get();
  const before = count();
  const asks = [
    ['POST', '/data/change', { request_id: 'request-2', requests: [{ op: 'remove_rows', table, rows: [1] }] }],
    ['POST', '/data/read', { table }],
    ['GET', '/data/pastes'],
    ['POST', '/data/pastes/hold', { paste: 'paste-0001', part: 1, rows: [['a']] }],
    ['POST', '/data/pastes/drop', { paste: 'paste-0001' }],
    ['GET', '/data'],
  ];
  for (const [method, path, body] of asks) {
    const { result } = await dispatchMcpCoreRequest(1, { method, path, body }, { coordinator });
    assert.equal(result.structuredContent.code, 'not_found', path);
    const url = new URL(`http://127.0.0.1/api/core/research${path}`);
    for (const name of ['mcp', 'grok', `not-${APP_WINDOW}`]) {
      const req = { headers: {}, _trustedActorKind: 'ai', _aiName: name };
      const inside = handleCoreRoutes({ req, res: {}, method, pathname: url.pathname, url, coordinator });
      await assert.rejects(inside, { code: 'forbidden' }, path);
    }
  }
  assert.equal(count(), before);
});
