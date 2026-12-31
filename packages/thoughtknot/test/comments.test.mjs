// proves: storage_contract
// Requirements: container_layouts, storage_contract
// Comments on a note or on its words (#3453): keeping, answering, resolving, who may do what, and how private they are.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { addComment, listComments } from '../src/core-repo-comments.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { openPrivateDb } from '../src/sqlite-engine.mjs';
import { holdersIn } from '../web/whats-listed.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const TEXT = 'Turn the soil.\nWater the soil twice.';
const USER = { actorKind: 'human', actorId: 'human', source: 'http_core' };

async function start(t) {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  const list = async (ask = fx.api) => (await ask(`${HERE}/comments`)).comments;
  const add = async (body, ask = fx.api) =>
    (await ask(`${HERE}/comments`, { method: 'POST', body: { node_id: 'diary', ...body } })).comment;
  const change = async (id, body, ask = fx.api) =>
    (await ask(`${HERE}/comments/${id}`, { method: 'PATCH', body })).comment;
  const places = async () => (await fx.api(`${HERE}/marks`)).comments;
  return { ...fx, list, add, change, places };
}
const on = (words, text = TEXT, from = 0) => {
  const at = text.indexOf(words, from);
  return { part: 'note', start: at, end: at + words.length, words };
};

test('a comment on some words is beside the note, and leaves its words, version and check alone', async (t) => {
  const { repo, db, add, list, places } = await start(t);
  const { id, fingerprint } = withFingerprint(repo.getNode('diary'));
  checkItems(db, { noteId: 'garden', items: [{ id, fingerprint }] }, {});
  const before = repo.getNode('diary');
  assert.equal(before.trust_status, 'official');
  const made = await add({ body: ' How deep? ', place: on('soil') });
  assert.deepEqual(repo.getNode('diary'), before);
  assert.deepEqual([made.body, made.by, made.is_open, made.quote], ['How deep?', 'you', true, 'soil']);
  assert.deepEqual(await list(), [made]);
  const [place] = await places();
  assert.deepEqual([place.comment, place.place, place.words], [made.id, { part: 'note', start: 9, end: 13 }, 'soil']);
});

test('it can be answered, resolved, opened again, reworded and made a to-do', async (t) => {
  const { add, change, list, api } = await start(t);
  const first = await add({ body: 'How deep?' });
  const reply = await add({ body: 'A spade deep.', reply_to: first.id });
  assert.equal(reply.reply_to, first.id);
  await assert.rejects(add({ body: 'No', reply_to: reply.id }), /no longer there/);
  assert.equal((await change(first.id, { is_open: false })).is_open, false);
  assert.equal((await change(first.id, { is_open: true, is_to_do: true })).is_open, true);
  await change(first.id, { body: 'How deep is it?' });
  assert.deepEqual(
    (await list()).map(({ body, is_to_do }) => [body, is_to_do]),
    [
      ['How deep is it?', true],
      ['A spade deep.', false],
    ],
  );
  const toDos = async () => (await api(`${HERE}/to-dos`)).notes.flatMap((one) => one.to_dos.map(({ words }) => words));
  assert.deepEqual(await toDos(), ['How deep is it?']);
  await change(first.id, { is_open: false });
  assert.deepEqual(await toDos(), []);
  await assert.rejects(change(first.id, { is_open: true, expected_rev: 1 }), /changed since/);
  await assert.rejects(add({ body: '  ' }), /needs words/);
});

test('its words can move, and when they are deleted it stays with the note and shows the old ones', async (t) => {
  const { repo, add, api, list, places } = await start(t);
  await add({ body: 'How often?', place: on('twice') });
  const save = async (note, more = {}) => {
    const { rev } = repo.getNode('diary');
    await api(`${HERE}/marks`, {
      method: 'POST',
      body: { node_id: 'diary', expected_rev: rev, content_json: { note }, ...more },
    });
  };
  const next = `First.\n${TEXT}`;
  let [{ id, seen }] = await places();
  await save(next, { change: [{ id, seen, ...on('twice', next) }] });
  [{ id, seen }] = await places();
  assert.equal((await places())[0].place.start, next.indexOf('twice'));
  await save('Turn the soil.', { remove: [{ id, seen }] });
  assert.deepEqual(await places(), []);
  assert.deepEqual(
    (await list()).map(({ body, quote }) => [body, quote]),
    [['How often?', 'twice']],
  );
});

test("an assistant's comment is marked as theirs, and the user's words stay the user's", async (t) => {
  const { add, change, assistant, api, list } = await start(t);
  const mine = await add({ body: 'How deep?' });
  const theirs = await add({ body: 'About 20 cm.', reply_to: mine.id }, assistant);
  assert.equal(theirs.by, 'assistant');
  assert.equal((await change(mine.id, { is_open: false }, assistant)).is_open, false);
  await assert.rejects(change(mine.id, { body: 'Other words' }, assistant), /Only you/);
  await assert.rejects(assistant(`${HERE}/comments/${mine.id}`, { method: 'DELETE' }), /Privileged/);
  await api(`${HERE}/comments/${mine.id}`, { method: 'DELETE' });
  assert.deepEqual(await list(), [], 'the reply goes with it');
});

test('comments go to the Bin with the note, and come back with it', async (t) => {
  const { repo, add, list, places } = await start(t);
  const first = await add({ body: 'How deep?', place: on('soil') });
  await add({ body: 'A spade.', reply_to: first.id });
  repo.softDeleteNode('diary', USER);
  assert.deepEqual([await list(), await places()], [[], []]);
  assert.equal(repo.getNode(first.id), null, 'nobody can read it on its own either');
  putBackNode(repo.studioDb, 'diary');
  assert.deepEqual([(await list()).length, (await places()).length], [2, 1]);
});

test('a comment on a private note is in the private vault, and nothing of it reaches an assistant', async (t) => {
  const { repo, db } = await start(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-comments-'));
  fs.mkdirSync(path.join(dir, 'private'), { mode: 0o700 });
  const keyRing = new PrivateKeyRing(path.join(dir, 'private'), { autoLockMs: 0 });
  keyRing.init('made-up-passphrase-14');
  const priv = openPrivateDb({ dbPath: path.join(dir, 'private.sqlite'), keyRing, ownerRole: 'server' });
  t.after(() => {
    priv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const privRepo = new CoreRepository(priv);
  privRepo.createNode({
    id: 'secret',
    role: 'element',
    kind: 'note',
    title: 'x',
    topic: 'priv',
    content_json: { note: TEXT },
  });
  const made = addComment(privRepo, { node_id: 'secret', body: 'behind the lock', place: on('soil') }, USER);
  assert.equal(privRepo.getNode(made.id).privacy_tier, 'tier1_private');
  assert.deepEqual(listComments(db).comments, []);
  assert.throws(() => addComment(repo, { node_id: 'secret', body: 'behind the lock' }, USER), /no longer there/);
  const coordinator = { researchRepo: repo, researchDb: db, privateRepo: privRepo, privateDb: priv };
  for (const args of [
    { path: '/comments' },
    { path: '/comments', zone: 'private' },
    { path: `/nodes/${made.id}` },
    { path: '/to-dos' },
    { path: '/marks' },
  ]) {
    const out = await dispatchMcpCoreRequest(1, args, { coordinator });
    assert.doesNotMatch(JSON.stringify(out), /behind the lock/, JSON.stringify(args));
  }
});

test('words behind a lock in a research note can not be commented on', async (t) => {
  const { db, add } = await start(t);
  const blocks = [{ type: 'rich_text', text: TEXT, privacy_tier: 'private' }];
  db.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'diary'").run(JSON.stringify({ blocks }));
  await assert.rejects(add({ body: 'How deep?', place: { ...on('soil'), part: 'b0' } }), /no longer in the note/);
});

test('search finds a comment through the note that it is on, in the list of the server and of the screen', async (t) => {
  const { add, api, repo } = await start(t);
  const { id } = await add({ body: 'How deep are the marigolds?' });
  const { results = [], nodes = results } = await api(`${HERE}/search?q=marigolds`);
  assert.deepEqual(
    nodes.map((node) => node.id),
    ['diary'],
  );
  const all = ['diary', id].map((one) => repo.getNode(one));
  assert.deepEqual(
    holdersIn({ nodes: all })(id).map((node) => node.id),
    ['diary'],
  );
});

test("an assistant can not reword or delete the user's comment by asking for it as a record either", async (t) => {
  const { add, api, assistant, repo } = await start(t);
  const { id } = await add({ body: 'How deep?' });
  const node = repo.getNode(id);
  const patch = (next) =>
    assistant(`${HERE}/nodes/${id}`, { method: 'PATCH', body: { expected_rev: repo.getNode(id).rev, patch: next } });
  await assert.rejects(patch({ title: 'Other' }), /Only you/);
  await assert.rejects(patch({ content_json: { ...JSON.parse(node.content_json), body: 'Other' } }), /Only you/);
  await assert.rejects(assistant(`${HERE}/nodes/${id}`, { method: 'DELETE' }), /Only you/);
  assert.deepEqual(repo.getNode(id), node);
  await patch({ content_json: { ...JSON.parse(node.content_json), status: 'resolved' } });
  const theirs = await add({ body: 'About 20 cm.' }, assistant);
  const reply = await add({ body: 'Make it 30.', reply_to: theirs.id });
  await assert.rejects(assistant(`${HERE}/nodes/${theirs.id}`, { method: 'DELETE' }), /You replied/);
  await api(`${HERE}/comments/${reply.id}`, { method: 'DELETE' });
  await assistant(`${HERE}/nodes/${theirs.id}`, { method: 'DELETE' });
});

test('the words of a comment go behind a lock with their block, and an assistant gets none that were taken out', async (t) => {
  const { db, repo, add, list, assistant } = await start(t);
  const { id } = await add({ body: 'How deep?', place: on('soil') });
  assert.doesNotMatch(repo.getNode(id).content_json, /soil/);
  assert.equal((await list(assistant))[0].quote, 'soil');
  const put = (content) =>
    db.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'diary'").run(JSON.stringify(content));
  put({ note: 'Nothing.' });
  assert.deepEqual([(await list())[0].quote, (await list(assistant))[0].quote], ['soil', null]);
  put({ blocks: [{ type: 'rich_text', text: TEXT, privacy_tier: 'private' }] });
  assert.deepEqual([(await list())[0].quote, (await list(assistant))[0].quote], [null, null]);
});

test("an assistant can't take the user's reply away by undoing its own comment", async (t) => {
  const { add, repo, list } = await start(t);
  const AI = { actorKind: 'ai', actorId: 'mcp', source: 'mcp' };
  const made = (txId, body) => addComment(repo, { node_id: 'diary', ...body }, { ...AI, txId }).id;
  const undo = (step) => undoStep(repo.studioDb, { step }, AI);
  made('ai-step/first', { body: 'Too dry?' });
  assert.equal(undo('ai-step/first').status, 'done');
  const id = made('ai-step/second', { body: 'About 20 cm.' });
  await add({ body: 'Make it 30.', reply_to: id });
  assert.equal(undo('ai-step/second').status, 'stuck');
  assert.equal((await list()).length, 2);
});
