// proves: security_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import { ONLY_FOR_THE_WINDOW } from '../src/ai-tool-jobs.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { Refusal } from '../src/schema.mjs';
import {
  findConnection,
  openConnection,
  withJobs,
  withLevel,
  withLevelsOf,
  withNewConnection,
  withSpaceGiven,
  withSpaceTaken,
} from '../src/space-access.mjs';
import { createSpaceRouter } from '../src/space-router.mjs';
import { whoWrites } from '../src/who-writes.mjs';

const [FIRST, A, B] = ['firstfirst12', 'aaaaaaaaaaa1', 'bbbbbbbbbbb1'];
const NAMES = { [FIRST]: 'My notes', [A]: 'Client A', [B]: 'Client B' };

/** Three workspaces with made-up tools that say which workspace they are of, and keep what they were asked. */
function door({ canLeaveOut = ['finance'], find, world: given } = {}) {
  const entry = (code) => ({
    ...{ code, first: code === FIRST, state: 'ready', holds: ['research'], jobs: {} },
    levels: ['trusted', 'secure', ...(code === FIRST ? ['untrusted'] : [])],
  });
  const world = given ?? {
    list: { connections: [openConnection(FIRST, { isOn: true })], spaces: [FIRST, A, B].map(entry) },
    ran: [],
    read: 0,
  };
  const handle = createSpaceRouter({
    find,
    readList: () => {
      world.read += 1;
      if (world.fault) throw world.fault;
      return world.list;
    },
    nameOf: ({ code }) => NAMES[code],
    run: async ({ code }, fn) => {
      if (world.shut === code) throw new Refusal('needs_repair', 'It is damaged.');
      const wait = () => world.meanwhile?.();
      return fn({
        canLeaveOut,
        async handleRequest(msg, how) {
          if (msg.method === 'tools/list') {
            return { jsonrpc: '2.0', id: msg.id, result: { tools: structuredClone(THOUGHTKNOT_TOOLS) } };
          }
          world.ran.push({ code, params: msg.params, how, isChecked: whoWrites().isChecked === true });
          await wait();
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: `from ${code}` }], structuredContent: {} },
          };
        },
      });
    },
  });
  world.connect = (about, ...codes) => {
    const made = withNewConnection(world.list, {
      kind: 'plugin',
      name: 'Antigravity',
      level: 'trusted',
      scope: { topics: ['workspace-main'] },
      ...about,
    });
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
  const isOfWindow = ({ name, _meta }) => name === 'open_thoughtknot' || _meta?.ui?.visibility?.join() === 'app';
  for (const tool of tools.slice(1).filter((one) => !isOfWindow(one))) {
    assert.match(tool.name, /_in$/);
    assert.equal(tool.inputSchema.required[0], 'in', tool.name);
    assert.ok(!THOUGHTKNOT_TOOLS.some((old) => old.name === tool.name));
    for (const [name] of JSON.stringify([tool.description, tool.inputSchema]).matchAll(/thoughtknot_[a-z_]+/g))
      assert.match(name, /_in$|_workspaces$/);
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
  world.list = withSpaceGiven(withLevelsOf(world.list, A, ['trusted'], { research: 'no' }), id, A);
  assert.equal((await search()).isError, true);
  world.list = withLevelsOf(world.list, A, ['trusted'], {});
  assert.equal((await search()).isError, false);
  world.list = withSpaceTaken(world.list, id, A);
  assert.equal((await search()).isError, true);
  world.list = withSpaceTaken(world.list, id, B);
  assert.deepEqual(await world.tools(secret), []);
  assert.deepEqual(await world.tools(`tk_con_${'0'.repeat(48)}`), [], 'a wrong secret has nothing');
});

test('what one with several workspaces saves is checked by the user first', async () => {
  const world = door();
  const one = world.connect({}, A);
  await world.call(one.secret, 'thoughtknot_propose_note_in', { ...NOTE, in: A });
  world.list = withSpaceGiven(world.list, one.id, B);
  await world.call(one.secret, 'thoughtknot_propose_note_in', { ...NOTE, in: A });
  assert.deepEqual(
    world.ran.map(({ isChecked }) => isChecked),
    [false, true],
  );
});

test('one that was started for only one of its workspaces is still checked first', async () => {
  const world = door();
  const { secret } = world.connect({}, A, B);
  const find = (list, given) => {
    const one = findConnection(list, given);
    return one && { ...one, spaces: [A], hasOthers: true };
  };
  await door({ find, world }).call(secret, 'thoughtknot_propose_note_in', { ...NOTE, in: A });
  assert.equal(world.ran.at(-1).isChecked, true);
});

test('each kind of work is checked, in a new workspace too', async () => {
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
  assert.equal((await call('thoughtknot_propose_note', NOTE, A)).isError, false);
  assert.match((await call('thoughtknot_made_up', {})).text, /can't do that/);

  world.list = withLevel(world.list, id, 'untrusted');
  assert.deepEqual(await world.tools(secret), [], 'without topics of its own it would read everything');
  const reader = world.connect({ kind: 'token', level: 'untrusted' }, FIRST);
  const names = (await world.tools(reader.secret)).map((tool) => tool.name);
  assert.ok(names.includes('thoughtknot_search'));
  assert.ok(!names.includes('thoughtknot_app_save'));
  assert.ok(!names.includes('thoughtknot_run_watcher') && !names.includes('thoughtknot_make_table'));
});

test('finance that comes along is left out, and tools that can not leave it out are not used', async () => {
  const world = door();
  const { id, secret } = world.connect({}, FIRST, A, B);
  const search = (where = world) => where.call(secret, 'thoughtknot_search_in', { query: 'x', in: A });
  await search();
  assert.deepEqual(world.ran.at(-1).how, { givenName: 'Antigravity', leaveOut: ['finance'] });
  world.list = withJobs(world.list, id, { finance: 'yes' });
  await search();
  assert.deepEqual(world.ran.at(-1).how.leaveOut, []);

  // "contracts" in a note or a search is only a word. A finance record that has it is still left out.
  world.list = withJobs(world.list, id, { finance: 'no' });
  for (const args of [
    { path: '/search?q=contracts' },
    { method: 'PATCH', path: '/nodes/n1', body: { patch: { title: 'Sign the contracts' } } },
  ]) {
    const { isError, text } = await world.call(secret, 'thoughtknot_core_request_in', { ...args, in: FIRST });
    assert.equal(isError, false, text);
    assert.deepEqual(world.ran.at(-1).how.leaveOut, ['finance']);
  }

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
    const { text } = await world.call(null, name, { window_pass: 'good' }, { isWindow });
    const isUpkeep = /test_connection|change_fastmail_key/.test(name);
    assert.match(text, isUpkeep ? /needs the user's OK/ : /^from /, name);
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

test('a token never gets the page of the app, and its pass gives it nothing', async () => {
  const world = door();
  const isWindow = () => true;
  for (const [code, level] of [
    [FIRST, 'untrusted'],
    [FIRST, 'trusted'],
    [A, 'trusted'],
  ]) {
    const { secret } = world.connect({ kind: 'token', name: 'Grok', level }, code);
    world.ran.length = 0;
    const page = await world.send('resources/read', { uri: 'ui://page' }, secret);
    assert.equal(page.error.code, -32601);
    for (const name of ONLY_FOR_THE_WINDOW) {
      assert.equal((await world.call(secret, name, { window_pass: 'x' }, { isWindow })).isError, true, name);
    }
    const contracts = await world.call(secret, 'thoughtknot_list', { collection: 'contracts' }, { isWindow });
    assert.equal(contracts.isError, true);
    assert.deepEqual(world.ran, []);

    assert.equal((await world.call(secret, 'thoughtknot_search', { query: 'x' })).text, `from ${code}`);
    const names = (await world.tools(secret)).map((tool) => tool.name);
    assert.ok(names.includes('thoughtknot_search') && !names.some((name) => ONLY_FOR_THE_WINDOW.includes(name)));
    assert.ok(names.includes('thoughtknot_propose_note'));
  }
});

test('the pass of the window gives nothing that the user said no to', async () => {
  const world = door();
  const { id } = world.list.connections[0];
  const click = (name, args) => world.call(null, name, { ...args, window_pass: 'x' }, { isWindow: () => true });
  assert.match((await click('thoughtknot_run_watcher')).text, /needs the user's OK/, 'the assistant can have the pass');
  assert.equal((await click('thoughtknot_backup_now')).isError, false, 'a backup changes nothing in the notes');
  assert.match((await click('thoughtknot_list', { collection: 'contracts' })).text, /needs the user's OK/);
  const note = { method: 'POST', path: '/nodes', body: { title: 'Look at the contracts' } };
  assert.equal((await click('thoughtknot_core_request', note)).isError, false, 'a word in a note is not finance');
  assert.deepEqual(world.ran.at(-1).how.leaveOut, ['finance']);
  await click('thoughtknot_app_snapshot');
  assert.deepEqual(world.ran.at(-1).how.leaveOut, ['finance']);
  world.list = withJobs(world.list, id, { write: 'no', upkeep: 'no', finance: 'yes' });
  for (const name of ['thoughtknot_app_save', 'thoughtknot_run_watcher', 'thoughtknot_list_action']) {
    assert.equal((await click(name)).isError, true, name);
  }
  await click('thoughtknot_app_snapshot');
  assert.deepEqual(world.ran.at(-1).how.leaveOut, []);
  world.list = withJobs(world.list, id, { upkeep: 'no' });
  assert.equal((await click('thoughtknot_list_action', { action: 'refresh' })).isError, true, 'it fetches lists');
  assert.equal((await click('thoughtknot_list_action', { action: 'save' })).isError, false, 'it makes a note');
  assert.equal((await click('thoughtknot_app_save', { collection: 'items' })).isError, false);
  for (const name of ['thoughtknot_app_save', 'thoughtknot_app_delete']) {
    assert.match((await click(name, { collection: 'contracts' })).text, /needs the user's OK/);
  }
  const odd = [
    ['thoughtknot_get', { collection: 'nope', id: 'x' }],
    ['thoughtknot_get_derived', { section: 'nope' }],
    ['thoughtknot_made_up', {}],
  ];
  for (const [name, args] of odd) assert.equal((await click(name, args)).isError, true, `${name} is not known`);
  const routes = [
    { method: 'GET', path: '/nodes/a%20b' },
    { method: 'POST', path: '/fields/a%20b' },
    { method: 'GET', path: '/bin' },
  ];
  for (const job of ['research', 'write', 'tables', 'upkeep']) {
    world.list = withJobs(world.list, id, { [job]: 'no' });
    for (const route of routes) {
      assert.equal((await click('thoughtknot_core_request', route)).isError, true, `${job} ${route.path}`);
    }
  }
  world.list = withJobs(world.list, id, {});
  assert.equal((await click('thoughtknot_core_request', routes[2])).isError, false, 'the Bin works as today');
  world.list = withLevel(world.list, id, 'untrusted');
  assert.equal((await click('thoughtknot_app_snapshot')).isError, true);
  assert.ok((await world.send('resources/read', {}, null)).error);
});

test("the app's window beside an assistant with several workspaces shows one of them, and says which", async () => {
  const world = door();
  const isWindow = ({ window_pass: pass }) => pass === 'good';
  const { id, secret } = world.connect({}, A, B);
  const names = async () => (await world.tools(secret)).map((tool) => tool.name);
  const shown = await world.tools(secret);
  const save = shown.find(({ name }) => name === 'thoughtknot_core_request');
  assert.deepEqual(save._meta.ui.visibility, ['app'], 'the assistant is only shown the one with "in"');
  assert.ok(shown.some(({ name }) => name === 'open_thoughtknot'));
  const click = (name, pass = 'good') => world.call(secret, name, { window_pass: pass }, { isWindow });
  assert.equal((await click('thoughtknot_app_save', 'bad')).isError, true);
  assert.equal((await click('thoughtknot_core_request', 'bad')).isError, true);
  const { result } = await click('thoughtknot_app_snapshot');
  assert.deepEqual([world.ran.at(-1).code, result.structuredContent.workspace.name], [A, 'Client A']);
  assert.equal((await world.call(secret, 'open_thoughtknot', {})).isError, false);
  assert.equal((await click('thoughtknot_app_save')).text, `from ${A}`);
  assert.ok(!(await world.send('resources/read', { uri: 'ui://page' }, secret)).error);
  // The first workspace is the one it had before there were more.
  world.list = withSpaceGiven(world.list, id, FIRST);
  await click('thoughtknot_app_snapshot');
  assert.equal(world.ran.at(-1).code, FIRST);
  world.list = withSpaceTaken(withLevel(world.list, id, 'untrusted'), id, A);
  assert.ok(!(await names()).some((name) => ONLY_FOR_THE_WINDOW.includes(name)));
  assert.equal((await click('thoughtknot_app_snapshot')).isError, true);
});

test('one workspace that can not be opened does not hide the tools of the others', async () => {
  const world = door();
  const { secret } = world.connect({}, A, B);
  const before = await world.tools(secret);
  world.shut = A;
  assert.deepEqual(await world.tools(secret), before);
  assert.ok(before.some((tool) => tool.name === 'thoughtknot_propose_note_in'));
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

test('what was read is not given to one that lost its access meanwhile, and a shut workspace has no name', async () => {
  const world = door();
  const { id, secret } = world.connect({}, A, B);
  const get = () => world.call(secret, 'thoughtknot_get_in', { in: A, collection: 'items', id: 'one' });
  assert.match((await get()).text, new RegExp(A));
  const before = world.list;
  for (const change of [
    (list) => withSpaceTaken(list, id, A),
    (list) => withLevel(list, id, 'untrusted'),
    (list) => ({ ...list, connections: [] }),
  ]) {
    world.list = before;
    world.meanwhile = () => (world.list = change(world.list));
    const answer = await get();
    assert.equal(answer.isError, true);
    assert.doesNotMatch(answer.text, new RegExp(A));
  }
  world.meanwhile = null;
  world.list = before;
  world.shut = A;
  const { text } = await world.call(secret, 'thoughtknot_workspaces');
  assert.equal(text, `Client B: ${B}`);
});

test('finance that was allowed at the start and not at the end is not given', async () => {
  const world = door();
  const { id, secret } = world.connect({}, FIRST);
  world.list = withJobs(world.list, id, { finance: 'yes' });
  const search = () => world.call(secret, 'thoughtknot_search', { query: 'rent' });
  assert.equal((await search()).isError, false);
  world.meanwhile = () => (world.list = withJobs(world.list, id, {}));
  assert.equal((await search()).isError, true);
});
