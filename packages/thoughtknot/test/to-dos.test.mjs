// proves: storage_contract
// Requirements: container_layouts, storage_contract
// To-dos in the words of a note (#3452): what a tick does to the check of the note, and the list of what is still to do.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { toDosIn } from '../src/to-do-checks.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const TEXT = 'Before spring\n\n- [ ] prune\n- [x] water\n\n```\n- [ ] not one\n```';
const USER = { actorKind: 'human', actorId: 'human', source: 'http_core' };
const AI = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core' };

async function start(t, content = { note: TEXT }) {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: content });
  const { id, fingerprint } = withFingerprint(fx.repo.getNode('diary'));
  checkItems(fx.db, { noteId: 'garden', items: [{ id, fingerprint }] }, {});
  assert.equal(fx.repo.getNode('diary').trust_status, 'official');
  const save = (note, by = USER) => {
    const node = fx.repo.getNode('diary');
    return fx.repo.updateNode('diary', node.rev, { content_json: { ...JSON.parse(node.content_json), note } }, by);
  };
  return { ...fx, save };
}

test('a to-do is found where the page shows a box, and not in code', () => {
  const found = toDosIn(TEXT);
  assert.deepEqual(
    found.map(({ words, isDone }) => [words, isDone]),
    [
      ['prune', false],
      ['water', true],
    ],
  );
  assert.deepEqual(
    found.map(({ at }) => TEXT[at]),
    [' ', 'x'],
  );
});

test("the user's tick leaves the check, and any other change to the words takes it off", async (t) => {
  const { save } = await start(t);
  const ticked = save(TEXT.replace('[ ] prune', '[x] prune'));
  assert.equal(ticked.trust_status, 'official');
  assert.match(ticked.content_json, /\[x\] prune/);
  assert.ok(ticked.verified_at);
  assert.equal(save(TEXT).trust_status, 'official', 'and so does taking the tick off');
  assert.equal(save(TEXT.replace('[ ] not one', '[x] not one')).trust_status, 'not checked', 'code is not a to-do');
});

test('a tick together with other words is a change of the words', async (t) => {
  const { save } = await start(t);
  assert.equal(save(TEXT.replace('[ ] prune', '[x] prune it')).trust_status, 'not checked');
});

test('an assistant can not tick a to-do in a checked note, alone or with other changes', async (t) => {
  const { save, repo } = await start(t);
  const ticked = TEXT.replace('[ ] prune', '[x] prune');
  for (const text of [ticked, `${ticked}\n\nMore words.`, TEXT.replace('[x] water', '[ ] water')]) {
    assert.throws(() => save(text, AI), /only you can tick/);
  }
  assert.equal(repo.getNode('diary').trust_status, 'official');
  const node = repo.getNode('diary');
  const out = await dispatchMcpCoreRequest(
    1,
    {
      method: 'PATCH',
      path: '/nodes/diary',
      body: { expected_rev: node.rev, patch: { content_json: { note: ticked } } },
    },
    { coordinator: { researchRepo: repo, researchDb: repo.studioDb } },
  );
  assert.equal(out.result.structuredContent.ok, false);
  assert.match(out.result.structuredContent.error, /only you can tick/);
});

test('an assistant can tick a to-do in a note that is not checked', async (t) => {
  const { save } = await start(t);
  save(`${TEXT}\n\nMore words.`);
  assert.match(save(TEXT.replace('[ ] prune', '[x] prune'), AI).content_json, /\[x\] prune/);
});

test('Undo of a tick leaves the check too', async (t) => {
  const fx = await start(t);
  const by = 'by=device-of-the-mac';
  const { rev } = fx.repo.getNode('diary');
  const patch = { content_json: { note: TEXT.replace('[ ] prune', '[x] prune') } };
  await fx.api(`${HERE}/nodes/diary?${by}`, { method: 'PATCH', body: { expected_rev: rev, patch } });
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  await fx.api(`${HERE}/steps/undo?${by}`, { method: 'POST', body: { step: undo.step } });
  const node = fx.repo.getNode('diary');
  assert.match(node.content_json, /\[ \] prune/);
  assert.equal(node.trust_status, 'official');
});

test('the list has every open to-do of notes that are there, and none from a private block', async (t) => {
  const { repo, api } = await start(t);
  const block = (text, more) => ({ type: 'rich_text', text, ...more });
  const add = (id, content, more) =>
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json: content, ...more });
  add('blocks', {});
  // Such a block can only have come from an older version of the app.
  const blocks = [block('- [ ] ask **Dana**'), block('- [ ] behind the lock', { privacy_tier: 'tier1_private' })];
  repo.studioDb.db
    .prepare("UPDATE nodes SET content_json = ? WHERE id = 'blocks'")
    .run(JSON.stringify({ text: '- [ ] behind the lock', blocks }));
  add('old', { note: '- [ ] archived' }, { lifecycle_status: 'archived' });
  add('done', { note: '- [x] done' });
  add('gone', { note: '- [ ] deleted' });
  repo.softDeleteNode('gone', USER);
  const { notes } = await api(`${HERE}/to-dos`);
  const found = Object.fromEntries(notes.map((one) => [one.id, one.to_dos.map(({ part, words }) => [part, words])]));
  assert.deepEqual(found, { diary: [['note', 'prune']], blocks: [['b0', 'ask Dana']] });
  const out = await dispatchMcpCoreRequest(
    1,
    { path: '/to-dos' },
    { coordinator: { researchRepo: repo, researchDb: repo.studioDb } },
  );
  assert.equal(out.result.structuredContent.ok, true);
  assert.doesNotMatch(JSON.stringify(out), /behind the lock/);
});

const plan = (fx, words, api = fx.api) => {
  const node = fx.repo.getNode('diary');
  const { at } = toDosIn(JSON.parse(node.content_json).note).find((one) => one.words === words);
  const body = { node_id: 'diary', expected_rev: node.rev, part: 'note', at, words };
  return api(`${HERE}/to-dos/plan`, { method: 'POST', body });
};
const statusOf = (fx, id) => JSON.parse(fx.repo.getNode(id).content_json).status;
const setStatus = (fx, id, status, by = USER) => {
  const node = fx.repo.getNode(id);
  return fx.repo.updateNode(id, node.rev, { content_json: { ...JSON.parse(node.content_json), status } }, by);
};

test('Plan this makes a Now record, and from then on a tick on either one is on both', async (t) => {
  const fx = await start(t);
  const before = fx.repo.getNode('diary');
  const { id } = await plan(fx, 'prune');
  assert.deepEqual(fx.repo.getNode('diary'), before, 'the note stays as it was, with its check');
  assert.deepEqual([fx.repo.getNode(id).title, statusOf(fx, id)], ['prune', 'open']);
  const { notes } = await fx.api(`${HERE}/to-dos`);
  assert.equal(notes[0].to_dos[0].is_planned, true);
  await assert.rejects(plan(fx, 'prune'), /in Now already/);
  fx.save(`New first line.\n\n${TEXT}`);
  fx.save(`New first line.\n\n${TEXT.replace('[ ] prune', '[x] prune')}`);
  assert.equal(statusOf(fx, id), 'done');
  setStatus(fx, id, 'in_progress');
  assert.match(fx.repo.getNode('diary').content_json, /\[ \] prune/);
  setStatus(fx, id, 'shipped');
  assert.match(fx.repo.getNode('diary').content_json, /\[x\] prune/);
  setStatus(fx, id, 'archived', AI);
  assert.match(fx.repo.getNode('diary').content_json, /\[x\] prune/, 'putting it away leaves the tick');
});

test('a to-do and its record stay joined through every tick, on the last line and beside one with the same words', async (t) => {
  for (const text of ['- [ ] prune', 'Days\n\n## Mon\n- [ ] prune\n## Tue\n- [ ] prune']) {
    const fx = await start(t);
    fx.save(text);
    const { notes } = await fx.api(`${HERE}/to-dos`);
    const node = fx.repo.getNode('diary');
    const body = { node_id: 'diary', expected_rev: node.rev, ...notes[0].to_dos.at(-1) };
    const { id } = await fx.api(`${HERE}/to-dos/plan`, { method: 'POST', body });
    const words = () => JSON.parse(fx.repo.getNode('diary').content_json).note;
    const ticked = text.slice(0, text.lastIndexOf('[ ]')) + text.slice(text.lastIndexOf('[ ]')).replace('[ ]', '[x]');
    for (let i = 0; i < 2; i += 1) {
      setStatus(fx, id, 'done');
      assert.equal(words(), ticked);
      setStatus(fx, id, 'open');
      assert.equal(words(), text);
      fx.save(ticked);
      assert.equal(statusOf(fx, id), 'done');
      assert.equal(words(), ticked, 'and no other one with the same words is ticked');
      fx.save(text);
      assert.equal(statusOf(fx, id), 'open');
    }
  }
});

test('a card that was moved on the board goes along with the tick, and the tick with the card', async (t) => {
  const fx = await start(t);
  const { id } = await plan(fx, 'prune');
  const card = () => JSON.parse(fx.repo.getNode(id).content_json);
  const move = (status, lane) => {
    const { rev } = fx.repo.getNode(id);
    fx.repo.updateNode(id, rev, { content_json: { ...card(), status, kanban_lane: lane } }, USER);
  };
  move('in_progress', 'in_progress');
  fx.save(TEXT.replace('[ ] prune', '[x] prune'));
  assert.deepEqual([card().status, card().kanban_lane], ['done', 'done']);
  fx.save(TEXT);
  assert.deepEqual([card().status, card().kanban_lane], ['open', 'ready']);
  move('done', 'done');
  assert.match(fx.repo.getNode('diary').content_json, /\[x\] prune/);
  setStatus(fx, id, 'open');
  assert.match(fx.repo.getNode('diary').content_json, /\[ \] prune/);
  assert.equal(card().kanban_lane, 'ready', 'the column goes along too');
});

test('a record that is finished leaves the check of the note, and an assistant can not finish it', async (t) => {
  const fx = await start(t);
  const { id } = await plan(fx, 'prune');
  assert.throws(() => setStatus(fx, id, 'done', AI), /only you can tick/);
  assert.equal(statusOf(fx, id), 'open', 'nothing of it was saved');
  setStatus(fx, id, 'done');
  assert.equal(fx.repo.getNode('diary').trust_status, 'official');
  await assert.rejects(plan(fx, 'water', fx.assistant), /Privileged/);
});

test('one step of Undo takes a tick off the to-do and its record', async (t) => {
  const fx = await start(t);
  const by = 'by=device-of-the-mac';
  const { id } = await plan(fx, 'prune');
  const patch = { content_json: { note: TEXT.replace('[ ] prune', '[x] prune') } };
  const body = { expected_rev: fx.repo.getNode('diary').rev, patch };
  await fx.api(`${HERE}/nodes/diary?${by}`, { method: 'PATCH', body });
  assert.equal(statusOf(fx, id), 'done');
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  await fx.api(`${HERE}/steps/undo?${by}`, { method: 'POST', body: { step: undo.step } });
  assert.match(fx.repo.getNode('diary').content_json, /\[ \] prune/);
  assert.equal(statusOf(fx, id), 'open');
});

test('a Now record that is dropped leaves its to-do open, because nothing was done', async (t) => {
  const fx = await start(t);
  const { id } = await plan(fx, 'prune');
  setStatus(fx, id, 'dismissed');
  assert.match(fx.repo.getNode('diary').content_json, /\[ \] prune/);
});

test('the room around a box for a finger never lies over the box of the next line', () => {
  const css = fs.readFileSync(new URL('../web/note-screen.css', import.meta.url), 'utf8');
  for (const box of ['.tk-md-check.is-open', '.tk-w-tick']) {
    const rule = css.split(`\n${box}::after {`)[1].split('}')[0];
    const [, over] = /inset-block: -([\d.]+)em;/.exec(rule) ?? [];
    // More than this reaches into the next line, and then its box takes the press.
    assert.ok(Number(over) <= 0.2, box);
    assert.doesNotMatch(rule, /\binset:|\btop:|\bbottom:|\bheight:/, box);
  }
  assert.match(css, /\.tk-md-task:has\(> \.is-open\) \{\s*position: relative;/, 'it is as high as its own line');
});
