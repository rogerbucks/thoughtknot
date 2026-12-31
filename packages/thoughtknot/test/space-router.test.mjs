// proves: security_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import { ONLY_FOR_THE_WINDOW } from '../src/ai-tool-jobs.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { Refusal } from '../src/schema.mjs';
import {
  openConnection,
  withJobs,
  withLevel,
  withLevelsOf,
  withNewConnection,
  withSpaceGiven,
  withSpaceTaken,
} from '../src/space-access.mjs';
import { createSpaceRouter } from '../src/space-router.mjs';

const [FIRST, A, B] = ['firstfirst12', 'aaaaaaaaaaa1', 'bbbbbbbbbbb1'];
const NAMES = { [FIRST]: 'My notes', [A]: 'Client A', [B]: 'Client B' };

/** Three workspaces with made-up tools that say which workspace they are of, and keep what they were asked. */
function door({ canLeaveOut = ['finance'] } = {}) {
  const entry = (code) => ({
    ...{ code, first: code === FIRST, state: 'ready', holds: ['research'], jobs: {} },
    levels: ['trusted', 'secure', ...(code === FIRST ? ['untrusted'] : [])],
  });
  const world = {
    list: { connections: [openConnection(FIRST, { isOn: true })], spaces: [FIRST, A, B].map(entry) },
    ran: [],
    read: 0,
  };
  const handle = createSpaceRouter({
    readList: () => {
      world.read += 1;
      if (world.fault) throw world.fault;
      return world.list;
    },
    nameOf: ({ code }) => NAMES[code],
    run: async ({ code }, fn) =>
      fn({
        canLeaveOut,
        async handleRequest(msg, how) {
          if (msg.method === 'tools/list') {
            return { jsonrpc: '2.0', id: msg.id, result: { tools: structuredClone(THOUGHTKNOT_TOOLS) } };
          }
          world.ran.push({ code, params: msg.params, how });
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `from ${code}` }] } };
        },
      }),
  });
  world.connect = (about, ...codes) => {
    const made = withNewConnection(world.list, { kind: 'plugin', name: 'Antigravity', level: 'trusted', ...about });
    world.list = codes.reduce((all, code) => withSpaceGiven(all, made.connection.id, code), made.list);
    return { id: made.connection.id, secret: made.secret };
  };
  world.send = (method, params, secret, more) => handle({ jsonrpc: '2.0', id: 1, method, params }, { secret, ...more });
  world.call = async (secret, name, args, more) => {
    const { result } = await world.send('tools/call', { name, arguments: args }, secret, more);
    return { isError: result.isError === true, text: result.content.map((part) => part.text).join('\n'), result };
  };
  world.tools = async (secret) => (await world.send('tools/list', {}, secret)).result.tools;
  return world;
}

const NOTE = { title: 'New', topic: 'workspace-main' };

test('with one workspace nothing changes, and a second one is not noticed', async () => {
  const world = door();
  const ask = async () => [
    await world.tools(null),
    await world.call(null, 'thoughtknot_search', { query: 'x' }),
    await world.call(null, 'thoughtknot_propose_note', NOTE),
    await world.call(null, 'thoughtknot_search', { query: 'x', in: A }),
    await world.call(null, 'thoughtknot_search_in', { query: 'x', in: A }),
    await world.call(null, 'thoughtknot_workspaces'),
    await world.send('nothing/known', {}, null),
  ];
  const { spaces } = world.list;
  world.list = { ...world.list, spaces: spaces.slice(0, 1) };
  const before = await ask();
  world.list = { ...world.list, spaces };
  assert.deepEqual(await ask(), before);
  assert.deepEqual(
    before[0].map((tool) => tool.name),
    THOUGHTKNOT_TOOLS.map((tool) => tool.name),
  );
  assert.ok(world.ran.every((one) => one.code === FIRST));
  assert.doesNotMatch(JSON.stringify(before), /Client|bbbb/);
});

test('with more, every tool needs a workspace, and older names are refused', async () => {
  const world = door();
  const { secret } = world.connect({}, FIRST, A);
  const tools = await world.tools(secret);
  assert.equal(tools[0].name, 'thoughtknot_workspaces');
  for (const tool of tools.slice(1)) {
    assert.match(tool.name, /_in$/);
    assert.equal(tool.inputSchema.required[0], 'in', tool.name);
    assert.ok(!THOUGHTKNOT_TOOLS.some((old) => old.name === tool.name));
    for (const [name] of tool.description.matchAll(/thoughtknot_[a-z_]+/g)) assert.match(name, /_in$|_workspaces$/);
  }
  const { result } = await world.call(secret, 'thoughtknot_workspaces');
  assert.deepEqual(result.structuredContent.workspaces, [
    { in: FIRST, name: 'My notes' },
    { in: A, name: 'Client A' },
  ]);

  assert.match((await world.call(secret, 'thoughtknot_search_in', { query: 'x', in: A })).text, new RegExp(A));
  assert.equal(
    (await world.call(secret, 'thoughtknot_propose_note_in', { ...NOTE, in: FIRST })).text.split('\n')[0],
    'Saved in My notes.',
  );
  assert.deepEqual(world.ran[0].params, { name: 'thoughtknot_search', arguments: { query: 'x' } });
  world.ran.length = 0;
  for (const [name, args] of [
    ['thoughtknot_search', { query: 'x' }],
    ['thoughtknot_search', { query: 'x', in: A }],
    ['thoughtknot_search_in', { query: 'x' }],
    ['thoughtknot_search_in', { query: 'x', in: [A] }],
    ['thoughtknot_search_in', { query: 'x', in: 'Client A' }],
  ]) {
    assert.equal((await world.call(secret, name, args)).isError, true);
  }
  const [other, none] = [B, 'nothere12345'].map((code) =>
    world.call(secret, 'thoughtknot_search_in', { query: 'x', in: code }),
  );
  assert.deepEqual(await other, await none);
  assert.deepEqual(world.ran, [], 'nothing was opened for any of them');
});

test('a change of access counts for the next message', async () => {
  const world = door();
  const { id, secret } = world.connect({}, A, B);
  const search = () => world.call(secret, 'thoughtknot_search_in', { query: 'x', in: A });
  assert.equal((await search()).isError, false);
  world.list = withLevelsOf(world.list, A, ['secure']);
  assert.equal((await search()).isError, true);
  world.list = withLevelsOf(world.list, A, ['trusted'], { research: 'no' });
  assert.equal((await search()).isError, true);
  world.list = withLevelsOf(world.list, A, ['trusted']);
  assert.equal((await search()).isError, false);
  world.list = withSpaceTaken(world.list, id, A);
  assert.equal((await search()).isError, true);
  world.list = withSpaceTaken(world.list, id, B);
  assert.deepEqual(await world.tools(secret), []);
  assert.deepEqual(await world.tools(`tk_con_${'0'.repeat(48)}`), [], 'a wrong secret has nothing');
});

test('each kind of work is checked, and a new workspace can only be read', async () => {
  const world = door();
  const { id, secret } = world.connect({}, FIRST, A);
  const call = (name, args, code = FIRST) => world.call(secret, `${name}_in`, { ...args, in: code });
  const finance = () => call('thoughtknot_list', { collection: 'contracts' });
  assert.match((await finance()).text, /needs the user's OK/);
  world.list = withJobs(world.list, id, { finance: 'yes' });
  assert.equal((await finance()).isError, false);
  world.list = withJobs(world.list, id, { write: 'no' });
  assert.match((await call('thoughtknot_propose_note', NOTE)).text, /can't do that/);
  world.list = withJobs(world.list, id, {});
  assert.equal((await call('thoughtknot_propose_note', NOTE)).isError, false);
  assert.match((await call('thoughtknot_propose_note', NOTE, A)).text, /only be read/);
  assert.match((await call('thoughtknot_made_up', {})).text, /can't do that/);

  world.list = withLevel(withSpaceTaken(world.list, id, A), id, 'untrusted');
  const names = (await world.tools(secret)).map((tool) => tool.name);
  assert.ok(names.includes('thoughtknot_search'));
  assert.ok(!names.includes('thoughtknot_run_watcher') && !names.includes('thoughtknot_make_table'));
});

test('finance that comes along is left out, and tools that can not leave it out are not used', async () => {
  const world = door();
  const { id, secret } = world.connect({}, A, B);
  const search = (where = world) => where.call(secret, 'thoughtknot_search_in', { query: 'x', in: A });
  await search();
  assert.deepEqual(world.ran.at(-1).how, { givenName: 'Antigravity', leaveOut: ['finance'] });
  world.list = withJobs(world.list, id, { finance: 'yes' });
  await search();
  assert.deepEqual(world.ran.at(-1).how.leaveOut, []);

  const old = door({ canLeaveOut: null });
  const other = old.connect({}, A, B);
  assert.equal((await old.call(other.secret, 'thoughtknot_search_in', { query: 'x', in: A })).isError, true);
  assert.deepEqual(old.ran, []);
});

test("the window's own tools need its pass, and work only where nothing changed", async () => {
  const world = door();
  const isWindow = ({ window_pass: pass }) => pass === 'good';
  for (const name of ONLY_FOR_THE_WINDOW) {
    assert.equal((await world.call(null, name, { window_pass: 'bad' }, { isWindow })).isError, true, name);
    assert.equal((await world.call(null, name, { window_pass: 'good' }, { isWindow })).isError, false, name);
  }
  const { secret } = world.connect({}, FIRST, A);
  world.ran.length = 0;
  const saved = await world.call(secret, 'thoughtknot_app_save_in', { in: A, window_pass: 'good' }, { isWindow });
  assert.equal(saved.isError, true);
  await world.call(secret, 'thoughtknot_search_in', { in: A, query: 'x', window_pass: 'good' }, { isWindow });
  assert.deepEqual(
    world.ran.map((one) => one.params.arguments),
    [{ query: 'x' }],
    'the pass goes no further',
  );
});

test('an assistant is not told what is wrong with the list', async () => {
  const world = door();
  const { secret } = world.connect({}, A);
  world.fault = Object.assign(new Refusal('needs_repair', 'The list of Client A is damaged.'), { part: 'list' });
  for (const answer of [await world.send('tools/list', {}, secret), await world.send('initialize', {}, null)]) {
    assert.match(JSON.stringify(answer), /not available now/);
    assert.doesNotMatch(JSON.stringify(answer), /Client A/);
  }
  assert.equal(await world.send('tools/call', {}, secret).then((one) => one.result.isError), true);
});
