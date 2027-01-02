// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { addComment } from '../src/core-repo-comments.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { updatePlacement } from '../src/core-repo-crud.mjs';
import { deleteNode } from '../src/core-repo-bin.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { bringIn } from '../src/core-repo-bring-in.mjs';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { freezeContainerSnapshot } from '../src/core-repo-snapshots.mjs';
import { createViewOverrideRecord } from '../src/core-repo-entities.mjs';
import { changeFrames } from '../src/core-repo-frames.mjs';
import { createField, listFields } from '../src/core-repo-fields.mjs';
import { challengesOf } from '../src/research-challenges.mjs';
import { joinSteps } from '../src/research-links.mjs';
import { setResearch, setSteps, stepOf } from '../src/research-steps.mjs';
import { createStudioServer } from '../src/server.mjs';
import { addFinanceTopics, readFinanceTopics } from '../src/finance-topics.mjs';
import { financeAmong } from '../src/leave-out-views.mjs';
import { withoutChoices } from '../src/space-copy-fields.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { createSpace } from '../src/spaces.mjs';
import { readStoredFile } from '../src/stored-files.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { readFrame } from '../web/ink-frames.js';

const ACCESS_CODE = crypto.randomUUID();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/** The web app with today's notes and two workspaces, A and B. B holds private notes too. */
async function start(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-copy-'));
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  const { server, spaces } = createStudioServer({
    vaultRoot: path.join(home, 'vault'),
    configDir,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: app,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  let headers = { 'content-type': 'application/json' };
  const ask = async (url, body, { method = body === undefined ? 'GET' : 'POST', raw, token } = {}) => {
    const own = token ? { ...headers, 'x-thoughtknot-csrf': token } : headers;
    const res = await fetch(base + url, { method, headers: own, body: raw ?? (body && JSON.stringify(body)) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ secret: ACCESS_CODE }),
  });
  const { csrf } = await res.json();
  headers = { ...headers, cookie: res.headers.get('set-cookie').split(';')[0], 'x-thoughtknot-csrf': csrf };
  const first = spaces.firstCode;
  const a = createSpace({ ...app, name: 'Client A', kind: 'client' }).code;
  const b = createSpace({ ...app, name: 'Home B', kind: 'personal' }).code;
  /** The tools of the app itself on the notes of one workspace, as its own routes have them. */
  const inside = (code, fn, zone = 'research') =>
    spaces.run(code, (parts) => {
      const repo = new CoreRepository(parts.coordinator[`${zone}Db`]);
      return fn({ repo, db: repo.studioDb.db, studioDb: repo.studioDb, store: parts.store });
    });
  const live = (code, zone) =>
    inside(code, ({ db }) => db.prepare('SELECT * FROM nodes WHERE deleted_at IS NULL ORDER BY title').all(), zone);
  const copies = (code, action, body) => ask(`/api/host/spaces/${code}/copies${action}`, body);
  const copy = (code, what, to, copyId = crypto.randomUUID()) => copies(code, '', { copyId, to, ...what });
  return { app, spaces, first, a, b, ask, inside, live, copies, copy };
}

const note = (repo, title, more = {}) =>
  repo.createNode({ role: 'element', kind: 'note', title, topic: 'workspace-main', ...more });
const words = (row) => JSON.parse(row.content_json).body;

/** A note with an item, a drawing, a picture, a tag, a field, a frozen copy, and links to a note that stays. */
function fill({ repo, db, studioDb }) {
  const cost = createField(studioDb, { name: 'Cost', kind: 'money', settings: { currency: 'AUD' } });
  const stage = createField(studioDb, { name: 'Stage', kind: 'choice', choices: ['Open', 'Done'] });
  const stays = note(repo, 'Stays here');
  const item = note(repo, 'Item', { properties_json: { [cost.key]: 12, [stage.key]: 'Done' } });
  const main = note(repo, 'Main', {
    role: 'container',
    default_layout: 'flow',
    content_json: {
      body: [
        `Inside: [Shown here: card](tk:note/${item.id}?as=card)`,
        `[Shown here: card](tk:note/${stays.id}?as=card)`,
        `See [the item](/app?note=${item.id}) and [the other](/app?note=${stays.id}).`,
      ].join('\n\n'),
    },
  });
  const place = repo.createPlacement({ parent_id: main.id, child_id: item.id, order_idx: 1 });
  repo.createEdge({ from_id: main.id, to_id: stays.id, kind: 'relates' });
  repo.createEdge({ from_id: stays.id, to_id: main.id, kind: 'contradicts' });
  repo.createEdge({ from_id: main.id, to_id: item.id, kind: 'relates', properties_json: { why: 'within' } });
  db.prepare('INSERT INTO node_tags (node_id, tag, created_at) VALUES (?, ?, ?)').run(
    item.id,
    'steel',
    '2027-01-01T00:00:00Z',
  );
  return { stays, item, main, place, cost, stage };
}

test('a note goes with its items, fields and links, and what stays is words', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { stays, item, main, stage } = await inside(first, fill);
  await inside(a, ({ studioDb }) => createField(studioDb, { name: 'stage', kind: 'choice', choices: ['Open'] }));
  const look = await copies(first, '/look', { ids: [main.id] });
  assert.deepEqual(look.json.goes, { notes: 1, items: 1, files: 0 });
  assert.deepEqual([look.json.stays.links, look.json.stays.against], [2, 1]);

  const made = await copy(first, { ids: [main.id] }, { code: a });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const there = await live(a);
  assert.deepEqual(
    there.map((row) => row.title),
    ['Item', 'Main'],
  );
  assert.deepEqual(
    there.map((row) => row.id),
    [item.id, main.id],
    'ids that are free are kept',
  );
  const text = words(there[1]);
  assert.match(text, new RegExp(`tk:note/${item.id}\\?as=card`));
  assert.match(text, new RegExp(`\\[the item\\]\\(/s/${a}/app\\?note=${item.id}\\)`));
  assert.match(text, /and the other\./);
  assert.equal(text.includes(stays.id), false, 'nothing names the note that stays');
  await inside(a, ({ db }) => {
    const [field] = listFields(db).filter(({ kind }) => kind === 'choice');
    assert.equal(field.name, 'stage');
    assert.deepEqual(
      field.choices.map(({ name }) => name),
      ['Open', 'Done'],
      'a choice that was missing is added',
    );
    const props = JSON.parse(there[0].properties_json);
    assert.equal(props[field.key], 'Done');
    if (field.key !== stage.key) assert.equal(props[stage.key], undefined);
    assert.equal(db.prepare('SELECT tag FROM node_tags').pluck().get(), 'steel');
    assert.equal(db.prepare('SELECT COUNT(*) FROM edges').pluck().get(), 1);
    assert.equal(
      db.prepare("SELECT COUNT(*) FROM revisions WHERE diff_json LIKE '%' || ? || '%'").pluck().get(first),
      0,
    );
  });
  assert.equal((await live(first)).length, 3, 'a copy leaves the original');
});

test('asking again makes no second copy, and a second copy gets ids of its own', async (t) => {
  const { first, a, inside, live, copy } = await start(t);
  const { item, main } = await inside(first, fill);
  const id = crypto.randomUUID();
  const [one, two] = [
    await copy(first, { ids: [main.id] }, { code: a }, id),
    await copy(first, { ids: [main.id] }, { code: a }, id),
  ];
  assert.deepEqual(one.json, two.json);
  assert.equal((await live(a)).length, 2);
  // The app stopped before the original knew of it.
  await inside(first, ({ db }) => db.prepare("DELETE FROM vault_meta WHERE key LIKE 'copied/%'").run());
  assert.deepEqual((await copy(first, { ids: [main.id] }, { code: a }, id)).json, one.json);
  assert.equal((await live(a)).length, 2);

  await copy(first, { ids: [main.id] }, { code: a });
  const rows = await live(a);
  assert.equal(rows.length, 4);
  const other = rows.find((row) => row.title === 'Main' && row.id !== main.id);
  const inner = rows.find((row) => row.title === 'Item' && row.id !== item.id);
  assert.match(words(other), new RegExp(`tk:note/${inner.id}\\?as=card`));
  assert.equal(other.content_json.includes(item.id), false);
});

test('a field that needs a number there gets it once, and the next copy uses it', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const { main } = await inside(first, fill);
  await inside(a, ({ studioDb }) => createField(studioDb, { name: 'Stage', kind: 'text' }));
  for (let turn = 0; turn < 3; turn += 1) await copy(first, { ids: [main.id] }, { code: a });
  const names = await inside(a, ({ db }) => listFields(db).map(({ name }) => name));
  assert.deepEqual(names.sort(), ['Cost', 'Stage', 'Stage (2)']);
});

test('two fields of a note stay two, also when one is named as a numbered copy of the other', async (t) => {
  const { first, a, inside, live, copy } = await start(t);
  const main = await inside(first, ({ studioDb, repo }) => {
    const one = createField(studioDb, { name: 'Stage', kind: 'text' });
    const two = createField(studioDb, { name: 'Stage (2)', kind: 'text' });
    return note(repo, 'Main', { properties_json: { [one.key]: 'alpha', [two.key]: 'beta' } });
  });
  await inside(a, ({ studioDb }) => {
    createField(studioDb, { name: 'Stage', kind: 'number' });
    createField(studioDb, { name: 'Stage (2)', kind: 'text' });
  });
  await copy(first, { ids: [main.id] }, { code: a });
  await copy(first, { ids: [main.id] }, { code: a });
  const [one, two] = (await live(a)).map((row) => JSON.parse(row.properties_json));
  assert.deepEqual(Object.values(one).sort(), ['alpha', 'beta']);
  assert.deepEqual(two, one, 'the second copy fills the same fields');
});

test('a field with a year in its name is not taken for a numbered copy', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const main = await inside(first, ({ studioDb, repo }) => {
    const cost = createField(studioDb, { name: 'Cost', kind: 'number' });
    return note(repo, 'Main', { properties_json: { [cost.key]: 12 } });
  });
  await inside(a, ({ studioDb }) => createField(studioDb, { name: 'Cost (2024)', kind: 'number' }));
  await copy(first, { ids: [main.id] }, { code: a });
  const names = await inside(a, ({ db }) => listFields(db).map(({ name }) => name));
  assert.deepEqual(names.sort(), ['Cost', 'Cost (2024)']);
});

test('a move bins the original only while both are as they were, and Undo brings it back', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { item, main } = await inside(first, fill);
  const titles = async (code) => (await live(code)).map((row) => row.title);
  const change = (code, id, title) => inside(code, ({ repo }) => repo.updateNode(id, repo.getNode(id).rev, { title }));

  const one = (await copy(first, { ids: [main.id] }, { code: a })).json;
  await change(a, one.openId, 'Main, changed there');
  assert.equal((await copies(first, '/bin', { copyId: one.copyId })).status, 409);
  assert.deepEqual(await titles(first), ['Item', 'Main', 'Stays here']);
  assert.deepEqual((await copies(first, '/undo', { copyId: one.copyId })).json, { asks: 'changed' });
  assert.equal((await titles(a)).length, 2);
  assert.equal((await copies(first, '/undo', { copyId: one.copyId, isSure: true })).json.isUndone, true);
  assert.deepEqual(await titles(a), []);

  const two = (await copy(first, { ids: [main.id] }, { code: a })).json;
  await change(first, item.id, 'Item, changed here');
  assert.equal(
    (await copies(first, '/bin', { copyId: two.copyId })).status,
    409,
    'the newer words are not in the copy',
  );
  await change(first, item.id, 'Item');

  const three = (await copy(first, { ids: [main.id] }, { code: a })).json;
  const before = await inside(first, ({ db }) => db.prepare('SELECT * FROM placements WHERE deleted_at IS NULL').all());
  const binned = await copies(first, '/bin', { copyId: three.copyId });
  assert.equal(binned.json.isBinned, true, JSON.stringify(binned.json));
  assert.deepEqual(await titles(first), ['Stays here']);
  const undone = await copies(first, '/undo', { copyId: three.copyId });
  assert.equal(undone.json.isUndone, true, JSON.stringify(undone.json));
  assert.deepEqual(await titles(first), ['Item', 'Main', 'Stays here']);
  const after = await inside(first, ({ db }) => db.prepare('SELECT * FROM placements WHERE deleted_at IS NULL').all());
  assert.deepEqual(
    after.map(({ rev: _rev, ...row }) => row),
    before.map(({ rev: _rev, ...row }) => row),
  );
});

test('an item that is also in a note that stays is copied and stays', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { main } = await inside(first, (tools) => {
    const made = fill(tools);
    const other = note(tools.repo, 'Other', { role: 'container', default_layout: 'flow' });
    tools.repo.createPlacement({ parent_id: other.id, child_id: made.item.id });
    return made;
  });
  const { copyId } = (await copy(first, { ids: [main.id] }, { code: a })).json;
  assert.equal((await copies(first, '/bin', { copyId })).json.stayed, 1);
  assert.deepEqual(
    (await live(first)).map((row) => row.title),
    ['Item', 'Other', 'Stays here'],
  );
  assert.equal((await live(a)).length, 2);
});

test('a whole topic goes with its record, and a file is sealed with the key there', async (t) => {
  const { first, b, ask, inside, live, copies, copy } = await start(t);
  const saved = await inside(first, ({ store }) =>
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 'client-x-2027',
      record: { id: 'client-x-2027', name: 'Client X' },
    }),
  );
  assert.ok(saved);
  await inside(first, ({ repo }) => {
    const { id } = note(repo, 'In X', { topic: 'client-x-2027' });
    addComment(repo, { node_id: id, body: 'Said about it' }, {});
  });
  const { csrf: token } = (await ask(`/s/${first}/api/status`)).json;
  const url = `/s/${first}/api/core/research/files?topic=client-x-2027`;
  const picture = await ask(url, undefined, { method: 'POST', raw: PNG, token });
  assert.equal(picture.status, 201, JSON.stringify(picture.json));
  // A reference keeps the words of its file in another one. This one is from before files had a key.
  await inside(first, ({ store, db }) => {
    fs.mkdirSync(path.join(store.zoneDir('research'), 'notes'), { recursive: true });
    fs.writeFileSync(path.join(store.zoneDir('research'), 'notes', 'old.txt'), 'Its words');
    db.prepare(
      "UPDATE nodes SET representations = json_set(representations, '$.text', 'notes/old.txt') WHERE kind = 'media'",
    ).run();
  });
  assert.equal((await copies(first, '/look', { topic: 'client-x-2027' })).json.stays.alsoUsedHere, 0);
  const made = await copy(first, { topic: 'client-x-2027' }, { code: b });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const rows = await live(b);
  assert.ok(
    rows.every((row) => row.topic === 'client-x-2027'),
    JSON.stringify(rows.map((row) => row.topic)),
  );
  assert.ok(rows.some((row) => row.kind === 'topics' && row.title === 'Client X'));
  await inside(b, ({ store }) => {
    const { original, text } = JSON.parse(rows.find((row) => row.kind === 'media').representations);
    assert.notEqual(text, 'notes/old.txt');
    assert.equal(readStoredFile(store, 'research', text).toString(), 'Its words');
    assert.ok(readStoredFile(store, 'research', original).equals(PNG));
    assert.equal(fs.readFileSync(path.join(store.zoneDir('research'), original)).includes(PNG), false);
  });
  assert.equal((await copies(b, '/topics', {})).json.topics.length, 2);
  assert.equal((await copies(first, '/bin', { copyId: made.json.copyId })).json.isBinned, true);
  const left = (await live(first)).filter(({ kind }) => kind !== 'comments');
  assert.deepEqual(left, [], 'a comment keeps no topic behind');
});

test('a copy is filed under the topic where it goes, and no topic of the other workspace comes along', async (t) => {
  const { first, a, inside, live, copy } = await start(t);
  const made = await inside(first, ({ repo }) => {
    const classification = { topics: ['finance', 'tax'], status: 'reference' };
    return note(repo, 'Filed', { content_json: { body: 'x', classification }, properties_json: { classification } });
  });
  assert.equal((await copy(first, { ids: [made.id] }, { code: a })).status, 201);
  const [row] = await live(a);
  for (const text of [row.content_json, row.properties_json]) {
    assert.deepEqual(JSON.parse(text).classification, { topics: ['workspace-main'], status: 'reference' });
  }
});

test('General goes without its own record, because every workspace has one', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const id = 'workspace-main';
  for (const code of [first, a]) {
    await inside(code, ({ store }) =>
      store.save({ zone: 'research', collection: 'topics', id, record: { id, name: 'General' } }),
    );
  }
  await inside(first, ({ repo }) => note(repo, 'In General'));
  const { copyId } = (await copy(first, { topic: id }, { code: a })).json;
  assert.equal((await copies(first, '/bin', { copyId })).json.isBinned, true);
  const titles = async (code) => (await live(code)).map(({ title }) => title);
  assert.deepEqual([await titles(first), await titles(a)], [['General'], ['General', 'In General']]);
});

test('private notes take a copy in while they are open, and never give one out', async (t) => {
  const { first, b, inside, live, copy, spaces } = await start(t);
  const { main } = await inside(first, fill);
  const to = { code: b, zone: 'private' };
  assert.equal((await copy(first, { ids: [main.id] }, to)).json.code, 'locked');
  await spaces.run(b, ({ store }) => store.keyRing.initAsync('made-up-passphrase-for-a-test'));
  const made = await copy(first, { ids: [main.id] }, to);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const rows = await live(b, 'private');
  assert.ok(rows.length === 2 && rows.every((row) => row.privacy_tier === 'tier1_private'));
  assert.equal(words(rows[1]).includes('/app?note='), false, 'a private note has no address');
  assert.equal((await live(b)).length, 0);
});

test('a hypothesis starts again in the other workspace, also in a frozen copy', async (t) => {
  const { first, a, inside, copies, copy } = await start(t);
  const made = await inside(first, (tools) => {
    const { repo, studioDb } = tools;
    const all = fill(tools);
    writingAs({ kind: 'owner' }, () => {
      setSteps(studioDb, true);
      const set = (change) => {
        const { rev } = repo.getNode(all.item.id);
        setResearch(repo, { id: all.item.id, rev, change }, { actorKind: 'human' });
      };
      set({ step: 'hypothesis', refute: 'A dry June' });
      set({ result: { is: 'supported', why: 'It rained' } });
    });
    freezeContainerSnapshot(studioDb, {
      ...{ rootNodeId: all.item.id, placementId: all.place.id, expectedPlacementRev: 1 },
      updatePlacementFn: updatePlacement,
    });
    // As an older app lets someone else write one, and change a link that the user stood behind.
    const theirs = '{"research":{"step":"thesis"}}';
    const edge = repo.createEdge({ from_id: all.item.id, to_id: all.main.id, kind: 'supports' }, { actorKind: 'ai' });
    writingAs({ kind: 'copy' }, () => {
      const { content_json: was } = repo.getNode(all.main.id);
      const after = JSON.stringify({ ...JSON.parse(was), ...JSON.parse(theirs) });
      tools.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(after, all.main.id);
      tools.db.prepare('UPDATE edges SET properties_json = ? WHERE id = ?').run('{"why":"x","research":{}}', edge.id);
    });
    return all;
  });
  const look = await copies(first, '/look', { ids: [made.main.id] });
  assert.equal(look.json.stays.judged, 1, 'the screen can say that the result stays behind');
  const { openId } = (await copy(first, { ids: [made.main.id] }, { code: a })).json;
  await inside(a, ({ db, repo, studioDb }) => {
    const place = db.prepare('SELECT * FROM placements WHERE parent_id = ?').get(openId);
    const { state, refute, result } = stepOf(studioDb, repo.getNode(place.child_id));
    assert.deepEqual([state, refute.text, result], ['untested', 'A dry June', null]);
    const frozen = db.prepare('SELECT payload_json FROM snapshots WHERE id = ?').pluck().get(place.frozen_snapshot_id);
    assert.match(frozen, /A dry June/);
    assert.doesNotMatch(frozen, /It rained|supported/);
    assert.equal(JSON.parse(repo.getNode(openId).content_json).research, undefined, 'the user did not write that one');
    const link = db.prepare("SELECT properties_json FROM edges WHERE kind = 'supports'").pluck().get();
    assert.deepEqual(JSON.parse(link), { why: 'x' });
  });
});

test('what speaks against a note does so in the other workspace too', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const ids = await inside(first, (tools) => {
    const { repo, studioDb } = tools;
    const { item, main } = fill(tools);
    writingAs({ kind: 'owner' }, () => {
      setSteps(studioDb, true);
      joinSteps(repo, { kind: 'contradicts', from: item.id, to: main.id, why: 'It was dry' }, { actorKind: 'human' });
    });
    return [main.id];
  });
  await inside(a, ({ studioDb }) => writingAs({ kind: 'owner' }, () => setSteps(studioDb, true)));
  const { openId } = (await copy(first, { ids }, { code: a })).json;
  await inside(a, ({ db }) => {
    assert.deepEqual(
      challengesOf(db, openId).map(({ state, why }) => [state, why]),
      [['open', 'It was dry']],
    );
  });
});

test('drawings, frozen copies, timelines and ticks go along, and a tick never covers what an assistant changed since', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const made = await inside(first, (tools) => {
    const { repo, studioDb, db } = tools;
    const all = fill(tools);
    const ink = note(repo, 'Drawing', { kind: 'ink' });
    const box = { min_x: 0, min_y: 0, max_x: 1, max_y: 1 };
    repo.createInkStrokes([
      {
        stroke_id: 'stroke-made-up-0001',
        ink_node_id: ink.id,
        seq: 0,
        ...box,
        path_json: '[[0,0],[1,1]]',
        color: '#000',
      },
    ]);
    repo.createEdge({ from_id: ink.id, to_id: all.main.id, kind: 'annotates', anchor_space: 'container' });
    const lines = ['stroke-made-up-0001'];
    changeFrames(repo, { note: all.main.id, drawing: ink.id, do: 'start', lines }, { actorKind: 'human' });
    const first = { target_container_id: ink.id, owner_id: 'app:drawing', name: lines[0], persistence: 'saved' };
    createViewOverrideRecord(studioDb, first, { actorKind: 'human', now: '2027-01-01T00:00:00.000Z' }, { isWithInk: true }); // prettier-ignore
    const { snapshot } = freezeContainerSnapshot(studioDb, {
      ...{ rootNodeId: all.item.id, placementId: all.place.id, expectedPlacementRev: 1 },
      updatePlacementFn: updatePlacement,
    });
    const track = repo.createTimelineTrack({ container_id: all.main.id, name: 'Talk' });
    repo.createTimelineCue({ track_id: track.id, target_node_id: ink.id, target_stroke_id: 'stroke-made-up-0001' });
    for (const one of [repo.getNode(all.main.id), repo.getNode(ink.id)]) {
      const by = { actorKind: 'human', confirmDigest: computeConfirmDigest(one) };
      writingAs({ kind: 'owner' }, () => repo.updateNode(one.id, one.rev, { trust_status: 'official' }, by));
    }
    // As a change by a tool looks: the note keeps what the user ticked, and what is new waits.
    writingAs({ kind: 'assistant', name: 'Robin' }, () =>
      db
        .prepare("UPDATE nodes SET title = 'Drawing by Robin', updated_by_kind = 'ai', rev = rev + 1 WHERE id = ?")
        .run(ink.id),
    );
    assert.ok(snapshot.id);
    return { ...all, ink };
  });
  // Twice, so that the second one needs an id of its own for each row.
  for (const turn of [0, 1]) {
    const { openId } = (await copy(first, { ids: [made.main.id] }, { code: a })).json;
    await inside(a, ({ db }) => {
      const [place] = db.prepare('SELECT * FROM placements WHERE parent_id = ?').all(openId);
      const frozen = db.prepare('SELECT * FROM snapshots WHERE id = ?').get(place.frozen_snapshot_id);
      assert.equal(frozen.root_node_id, place.child_id);
      assert.equal(frozen.payload_json.includes(made.item.id), turn === 0);
      const drawing = db
        .prepare("SELECT from_id FROM edges WHERE to_id = ? AND kind = 'annotates'")
        .pluck()
        .get(openId);
      const strokes = db.prepare('SELECT * FROM ink_strokes WHERE ink_node_id = ?').all(drawing);
      assert.deepEqual(
        strokes.map(({ path_json: line }) => line),
        ['[[0,0],[1,1]]'],
      );
      const cue = db
        .prepare('SELECT c.* FROM timeline_cues c JOIN timeline_tracks t ON t.id = c.track_id WHERE t.container_id = ?')
        .get(openId);
      assert.deepEqual([cue.target_node_id, cue.target_stroke_id], [drawing, strokes[0].stroke_id]);
      // A flip-book finds its own lines and frames there, and a tidied line its first version.
      const views = (id) => db.prepare('SELECT * FROM view_overrides WHERE target_container_id = ? ORDER BY name').all(id); // prettier-ignore
      const [part] = JSON.parse(views(openId)[0].deltas_json).parts;
      const frame = views(drawing).find(readFrame);
      const tidied = views(drawing).find((one) => one.id !== frame.id);
      assert.deepEqual([part.lines, tidied.name], [[strokes[0].stroke_id], strokes[0].stroke_id]);
      assert.deepEqual([part.frames, readFrame(frame).lines[0].limb], [[readFrame(frame).id], strokes[0].stroke_id]);
      const tickOf = (id) => db.prepare('SELECT trust_status FROM nodes WHERE id = ?').pluck().get(id);
      assert.deepEqual([tickOf(openId), tickOf(drawing)], ['official', 'not checked']);
      const kept = db
        .prepare('SELECT kind, waiting_since FROM baselines WHERE node_id = ? AND is_current = 1')
        .all(openId);
      assert.deepEqual(kept, [{ kind: 'user', waiting_since: null }], 'the tick has its version there');
      assert.deepEqual(db.pragma('foreign_key_check'), []);
    });
  }
});

test('an original that is gone for good can not come back, and then the copy stays', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { main } = await inside(first, fill);
  const { copyId } = (await copy(first, { ids: [main.id] }, { code: a })).json;
  await copies(first, '/bin', { copyId });
  await inside(first, ({ studioDb, store }) => {
    const { at } = studioDb.db.prepare('SELECT MAX(rev_id) AS at FROM revisions').get();
    emptyBin(studioDb, {
      asAt: at,
      zoneDir: store.zoneDir('research'),
      blobsDir: path.join(store.zoneDir('research'), 'blobs'),
    });
  });
  const undone = await copies(first, '/undo', { copyId });
  assert.equal(undone.status, 404, JSON.stringify(undone.json));
  assert.equal((await live(a)).length, 2);
});

test('an assistant of the other workspace can not tell that a note is a copy', async (t) => {
  const { first, a, ask, inside, copy } = await start(t);
  const { main, stays } = await inside(first, fill);
  await copy(first, { ids: [main.id] }, { code: a });
  const { csrf: token } = (await ask(`/s/${a}/api/status`)).json;
  const tool = (name, args = {}) =>
    ask(`/s/${a}/api/thoughtknot/rpc`, { name: `thoughtknot_${name}`, arguments: args }, { token });
  const answers = [
    await tool('search', { query: 'Main' }),
    await tool('app_snapshot'),
    await tool('core_request', { method: 'GET', path: '/revisions' }),
    await tool('core_request', { method: 'GET', path: `/nodes/${main.id}` }),
  ];
  const said = JSON.stringify(answers);
  assert.match(said, /Main/);
  for (const hidden of [first, stays.id, 'copied/']) assert.equal(said.includes(hidden), false, hidden);
});

test('rows come in only for the user, for the right vault, and never over a note that is there', async (t) => {
  const { first, inside } = await start(t);
  const { main } = await inside(first, fill);
  await inside(first, ({ db }) => {
    const row = db.prepare('SELECT * FROM nodes WHERE id = ?').get(main.id);
    const none = ['snapshots', 'placements', 'edges', 'node_tags', 'node_goals', 'spans', 'ink_strokes'];
    const rest = [...none, 'timeline_tracks', 'timeline_cues', 'view_overrides'].map((table) => [table, []]);
    const bring = (more, kind = 'copy') =>
      writingAs({ kind }, () => {
        const nodes = [{ ...row, id: 'note-new', ...more }];
        const log = { tier: row.privacy_tier, actorKind: 'human', actorId: 'human' };
        db.transaction(() => bringIn(db, { ...Object.fromEntries(rest), nodes }, log))();
      });
    assert.throws(() => bring({}, 'assistant'), { code: 'forbidden' });
    assert.throws(() => bring({ privacy_tier: 'other' }), { code: 'schema' });
    assert.throws(() => bring({ 'id) --': 1 }), { code: 'schema' });
    assert.throws(() => bring({ id: main.id }), /UNIQUE/);
    assert.equal(db.prepare("SELECT COUNT(*) FROM nodes WHERE id = 'note-new'").pluck().get(), 0);
    bring({});
    assert.equal(db.prepare("SELECT COUNT(*) FROM revisions WHERE record_id = 'note-new'").pluck().get(), 1);
  });
});

/** A note with one picture, whose file is in the folder of the first workspace. */
async function withPicture({ first, ask, inside, live }) {
  await inside(first, ({ store }) =>
    store.save({ zone: 'research', collection: 'topics', id: 'pics', record: { id: 'pics', name: 'Pics' } }),
  );
  const { csrf: token } = (await ask(`/s/${first}/api/status`)).json;
  await ask(`/s/${first}/api/core/research/files?topic=pics`, undefined, { method: 'POST', raw: PNG, token });
  const rel = JSON.parse((await live(first)).find((row) => row.kind === 'media').representations).original;
  const file = await inside(first, ({ store }) => path.join(store.zoneDir('research'), rel));
  return fs.existsSync(file) ? file : `${file}.sealed.json`;
}

test('Undo of a copy keeps the copy when the original is not there any more', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { item, main } = await inside(first, fill);
  const { copyId } = (await copy(first, { ids: [main.id] }, { code: a })).json;
  await inside(first, ({ studioDb }) =>
    deleteNode(studioDb, item.id, { actorKind: 'human', now: '2027-01-02T00:00:00Z' }),
  );
  for (const isSure of [false, true]) {
    assert.equal((await copies(first, '/undo', { copyId, isSure })).status, 409);
    assert.equal((await live(a)).length, 2);
  }
});

test('a file that is damaged is counted, and one that can not be read now stops the copy', async (t) => {
  const tools = await start(t);
  const { first, a, live, copies, copy } = tools;
  const file = await withPicture(tools);
  const whole = fs.readFileSync(file);
  // A folder in its place gives an error of the disk, as a drive that is away does.
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.ok((await copy(first, { topic: 'pics' }, { code: a })).status >= 400);
  assert.equal((await live(a)).length, 0);
  fs.rmdirSync(file);

  fs.writeFileSync(file, 'not a sealed file');
  const { copyId, missingFiles } = (await copy(first, { topic: 'pics' }, { code: a })).json;
  assert.equal(missingFiles, 1);
  const asked = await copies(first, '/bin', { copyId });
  assert.deepEqual([asked.json.asks, asked.json.isBinned], ['files', false]);
  assert.equal((await live(first)).length, 2);
  assert.equal((await copies(first, '/bin', { copyId, isSure: true })).json.isBinned, true);

  await copies(first, '/undo', { copyId });
  fs.writeFileSync(file, whole);
  const next = (await copy(first, { topic: 'pics' }, { code: a })).json;
  // The copy of the file goes before the original does.
  const [picture] = (await live(a)).filter((row) => row.kind === 'media');
  await tools.inside(a, ({ store }) =>
    fs.rmSync(path.join(store.zoneDir('research'), JSON.parse(picture.representations).original)),
  );
  assert.equal((await copies(first, '/bin', { copyId: next.copyId })).status, 409);
  assert.equal((await live(first)).length, 2);
});

test('Undo asks when something new uses the copy, and never takes that along', async (t) => {
  const tools = await start(t);
  const { first, a, inside, live, copies, copy } = tools;
  await withPicture(tools);
  const one = (await copy(first, { topic: 'pics' }, { code: a })).json;
  await inside(a, ({ repo }) => note(repo, 'New there', { topic: 'pics' }));
  assert.deepEqual((await copies(first, '/undo', { copyId: one.copyId })).json, { asks: 'changed' });
  assert.equal((await copies(first, '/undo', { copyId: one.copyId, isSure: true })).json.stayed, 1);
  assert.deepEqual(
    (await live(a)).map((row) => row.title),
    ['New there', 'Pics'],
    'the new note still has its topic',
  );

  const { main, item } = await inside(first, fill);
  const two = (await copy(first, { ids: [main.id] }, { code: a })).json;
  await inside(a, ({ repo }) => {
    const other = note(repo, 'Other there', { role: 'container', default_layout: 'flow' });
    repo.createPlacement({ parent_id: other.id, child_id: item.id });
  });
  assert.deepEqual((await copies(first, '/undo', { copyId: two.copyId })).json, { asks: 'changed' });
  assert.equal((await copies(first, '/undo', { copyId: two.copyId, isSure: true })).json.stayed, 1);
  const left = (await live(a)).map((row) => row.title);
  assert.deepEqual(left, ['Item', 'New there', 'Other there', 'Pics']);
});

test('the same copy asked for twice at once is made once', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const { main } = await inside(first, fill);
  const id = crypto.randomUUID();
  const answers = await Promise.all([1, 2, 3].map(() => copy(first, { ids: [main.id] }, { code: a }, id)));
  for (const { status, json } of answers) assert.deepEqual([status, json], [201, answers[0].json]);
  assert.equal((await live(a)).length, 2);
  await copies(first, '/bin', { copyId: id });
  assert.equal((await copy(first, { ids: [main.id] }, { code: a }, id)).json.isBinned, true);
});

test('only what is used goes along: no other choice, no id of a note that stays, no address of this workspace', async (t) => {
  const { first, a, inside, live, copy } = await start(t);
  const main = await inside(first, ({ repo, studioDb, store }) => {
    const names = ['Client Q', 'Client Z', 'Client Y', 'acme'];
    const who = createField(studioDb, { name: 'Client', kind: 'choice', choices: names });
    const from = createField(studioDb, { name: 'From', kind: 'date' });
    const until = createField(studioDb, { name: 'Until', kind: 'date' });
    const settings = { start: from.id, end: until.id };
    const long = createField(studioDb, { name: 'Length', kind: 'duration', settings });
    store.save({ zone: 'research', collection: 'topics', id: 'client-z', record: { id: 'client-z', name: 'Z' } });
    const secret = note(repo, 'Stays', { id: 'client-z-plan-2027' });
    const words = [
      'See [it](/app?note=100%) and [the board](/s/CODE/board?x=client-z) or http://localhost:1/s/CODE/.',
      'And /s/CODEX/app stays.',
    ];
    const main = note(repo, 'Main', {
      role: 'container',
      default_layout: 'flow',
      content_json: {
        body: words.join(' ').replaceAll('CODE', first),
        source: { topic: 'client-z', item_id: secret.id, [secret.id]: 1 },
      },
      properties_json: { [who.key]: 'Client Q', [from.key]: '2027-01-01', [until.key]: '2027-01-03', [long.key]: 2 },
    });
    const rules = ['acme', 'Client Z', 'Client Q'].map((value) => ({ field: who.id, ask: 'is', value }));
    const deltas = { filter: { any: true, rules }, looks: { [who.id]: { acme: 'red' } } };
    repo.createViewOverride({
      owner_id: 'user',
      target_container_id: main.id,
      persistence: 'saved',
      deltas_json: deltas,
    });
    return main;
  });
  await inside(a, ({ studioDb }) => createField(studioDb, { name: 'Length', kind: 'duration' }));
  const made = await copy(first, { ids: [main.id] }, { code: a });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const [row] = await live(a);
  assert.match(words(row), /^See \[it\]\(\/app\?note=100%\) and the board or \(a link to a note in another place\)/);
  assert.match(words(row), new RegExp(`And /s/${first}X/app stays`));
  await inside(a, ({ db }) => {
    const fields = listFields(db);
    const said = JSON.stringify([row, fields]);
    const [view] = db.prepare('SELECT deltas_json FROM view_overrides').pluck().all();
    const who = fields.find((field) => field.name === 'Client').id;
    assert.deepEqual(JSON.parse(view), {
      filter: { any: true, rules: [{ field: who, ask: 'is', value: 'Client Q' }] },
      looks: { [who]: {} },
    });
    for (const other of ['Client Z', 'Client Y', 'acme', 'client-z']) assert.equal(said.includes(other), false, other);
    const long = fields.filter(({ kind }) => kind === 'duration').map(({ name, settings }) => [name, settings]);
    const idOf = (name) => fields.find((field) => field.name === name).id;
    assert.deepEqual(
      long.find(([name]) => name !== 'Length'),
      ['Length (2)', { start: idOf('From'), end: idOf('Until') }],
    );
  });
});

test('a moved topic leaves behind what a note of another topic still shows', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  await inside(first, ({ repo }) => {
    const shared = note(repo, 'Shared', { topic: 'trees' });
    const ink = note(repo, 'Its drawing', { kind: 'ink', topic: 'trees' });
    repo.createEdge({ from_id: ink.id, to_id: shared.id, kind: 'annotates', anchor_space: 'container' });
    note(repo, 'Alone', { topic: 'trees' });
    const other = note(repo, 'Other topic', { role: 'container', default_layout: 'flow' });
    repo.createPlacement({ parent_id: other.id, child_id: shared.id });
  });
  const what = { topic: 'trees' };
  assert.equal((await copies(first, '/look', what)).json.stays.alsoUsedHere, 2);
  const { copyId } = (await copy(first, what, { code: a })).json;
  await copies(first, '/bin', { copyId });
  const titles = async (code) => (await live(code)).map(({ title }) => title);
  assert.deepEqual(await titles(first), ['Its drawing', 'Other topic', 'Shared']);
  assert.deepEqual(await titles(a), ['Alone', 'Its drawing', 'Shared']);

  // The copy was changed, and the user keeps it: then the original comes back, and nothing goes.
  await inside(a, ({ repo, db }) => {
    const { id, rev } = db.prepare("SELECT id, rev FROM nodes WHERE title = 'Alone'").get();
    repo.updateNode(id, rev, { title: 'Alone, changed' });
  });
  assert.equal((await copies(first, '/undo', { copyId })).json.asks, 'changed');
  assert.equal((await copies(first, '/undo', { copyId, keepCopy: true })).json.isCopyKept, true);
  assert.deepEqual(await titles(first), ['Alone', 'Its drawing', 'Other topic', 'Shared']);
  assert.deepEqual(await titles(a), ['Alone, changed', 'Its drawing', 'Shared']);
});

test('what the user typed stays as it is, and any form of a link to a note that stays is taken out', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const main = await inside(first, ({ repo, studioDb }) => {
    const about = createField(studioDb, { name: 'About', kind: 'text' });
    const who = createField(studioDb, { name: 'Client', kind: 'choice', choices: ['Client Q', 'Client Z'] });
    const settings = { formula: `=IF([${who.id}]="Client Z",2,1)` };
    const rate = createField(studioDb, { name: 'Rate', kind: 'number', settings });
    const { id } = note(repo, 'Stays', { id: 'spring-plan-2027' });
    return note(repo, `spring-plan-2027 and tk:note/${id}`, {
      content_json: {
        body: `He said "Client Z". [a [b]](tk:note/${id}) /app?x=1&note=${id} tk:note/${id}: more`,
        title: id,
      },
      properties_json: { [about.key]: id, [who.key]: 'Client Q', columns: [rate.id] },
    });
  });
  const look = (await copies(first, '/look', { ids: [main.id] })).json;
  assert.deepEqual(look.formulaWords, ['Client Z'], 'the screen shows them before anything is copied');
  assert.equal((await copy(first, { ids: [main.id] }, { code: a })).status, 201);
  const [row] = await live(a);
  const gone = '(a link to a note in another place)';
  assert.equal(row.title, `spring-plan-2027 and ${gone}`);
  assert.equal(words(row), `He said "Client Z". [a [b]](${gone}) ${gone} ${gone}: more`);
  assert.equal(JSON.parse(row.content_json).title, 'spring-plan-2027');
  assert.ok(Object.values(JSON.parse(row.properties_json)).includes('spring-plan-2027'));
});

test('a saved view that shows another note shows the copy of it in the other workspace (#3841)', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const ids = await inside(first, ({ repo }) => {
    const [main, bills] = ['Main', 'Bills'].map((title) => note(repo, title, { role: 'container' }));
    const view = { target_container_id: main.id, owner_id: 'app:view', persistence: 'saved' };
    repo.createViewOverride(
      { ...view, deltas_json: { v: 1, from: bills.id } },
      { actorKind: 'human', actorId: 'human' },
    );
    return [main.id, bills.id];
  });
  // The second time the first ones are there, and it gets ids of its own.
  for (let nth = 0; nth < 2; nth += 1) assert.equal((await copy(first, { ids }, { code: a })).status, 201);
  await inside(a, ({ db }) => {
    const shown = db.prepare("SELECT json_extract(deltas_json, '$.from') FROM view_overrides").pluck().all();
    const bills = db.prepare("SELECT id FROM nodes WHERE title = 'Bills'").pluck().all();
    assert.equal(new Set(bills).size, 2);
    assert.deepEqual(shown.sort(), bills.sort());
  });
});

test('a view that fills itself goes along without its filter, and one of a topic stays (#3930)', async (t) => {
  const { first, a, inside, copy } = await start(t);
  const id = await inside(first, ({ repo }) => {
    const main = note(repo, 'Main', { role: 'container' });
    const filter = { any: false, rules: [{ id: 'r', field: 'name', op: 'has', value: 'Tapir' }] };
    for (const from of ['*live:risks', '*live:risks@garden'])
      repo.createViewOverride(
        {
          ...{ target_container_id: main.id, owner_id: 'app:view', persistence: 'saved', name: from },
          deltas_json: {
            ...{ v: 1, layout: 'table', from: '*live:risks', filter, group: { field: '*fact:status', part: null } },
            colours: [{ id: 'c', field: '*fact:owner', op: 'is', value: 'Tapir', tone: 'red' }],
            looks: { '*fact:owner': { Tapir: 'red' } },
            totals: { '*fact:owner': '="Tapir"' },
          },
        },
        { actorKind: 'human', actorId: 'human' },
      );
    return main.id;
  });
  // The topic is not there in this small vault, so the view of it is written in by hand.
  await inside(first, ({ db }) =>
    db
      .prepare(
        "UPDATE view_overrides SET deltas_json = json_set(deltas_json, '$.from', name) WHERE name LIKE '*live:%@%'",
      )
      .run(),
  );
  assert.equal((await copy(first, { ids: [id] }, { code: a })).status, 201);
  await inside(a, ({ db }) => {
    const all = db.prepare("SELECT deltas_json FROM view_overrides WHERE owner_id = 'app:view'").pluck().all();
    assert.deepEqual(
      all.map((one) => JSON.parse(one)),
      [{ v: 1, layout: 'table', from: '*live:risks', group: { field: '*fact:status', part: null } }],
    );
  });
});

test('a saved view keeps no rule that names a choice that stays behind', () => {
  const view = {
    filters: [
      { field: 'f', value: 'Q' },
      { field: 'f', value: 'Z' },
      { field: 'g', value: 'Z' },
    ],
    f: { Z: 'red', table: 'blue', Q: 'green' },
    order: ['Q', 'Z'],
    layout: 'table',
    size: 2,
  };
  const of = new Map([
    ['f', new Set(['Z', 'table'])],
    ['g', new Set()],
  ]);
  assert.deepEqual(withoutChoices(view, { of, any: new Set(['Z', 'table']) }), {
    filters: [
      { field: 'f', value: 'Q' },
      { field: 'g', value: 'Z' },
    ],
    f: { Q: 'green' },
    order: ['Q'],
    layout: 'table',
    size: 2,
  });
});

test('a frozen copy leaves out what was taken out of the note, and a tick never covers a change inside it', async (t) => {
  const { first, a, inside, live, copies, copy } = await start(t);
  const main = await inside(first, ({ repo, studioDb, db }) => {
    const cost = createField(studioDb, { name: 'Cost', kind: 'money', settings: { currency: 'AUD' } });
    const left = note(repo, 'Of another client');
    const item = note(repo, 'Item', { properties_json: { [cost.key]: 12 } });
    const box = note(repo, 'Box', { role: 'container', default_layout: 'flow' });
    const place = repo.createPlacement({ parent_id: box.id, child_id: left.id });
    repo.createPlacement({ parent_id: box.id, child_id: item.id });
    const { snapshot } = freezeContainerSnapshot(studioDb, { rootNodeId: box.id }, { actorKind: 'human' });
    db.prepare("UPDATE placements SET deleted_at = '2027-01-02T00:00:00Z' WHERE id = ?").run(place.id);
    repo.updateNode(box.id, repo.getNode(box.id).rev, {
      content_json: { body: `[Shown here: card](tk:note/${box.id}?as=card&kept=${snapshot.id})` },
    });
    const now = repo.getNode(box.id);
    const by = { actorKind: 'human', confirmDigest: computeConfirmDigest(now) };
    writingAs({ kind: 'owner' }, () => repo.updateNode(box.id, now.rev, { trust_status: 'official' }, by));
    writingAs({ kind: 'assistant', name: 'Robin' }, () =>
      db
        .prepare("UPDATE nodes SET title = 'Item by Robin', updated_by_kind = 'ai', rev = rev + 1 WHERE id = ?")
        .run(item.id),
    );
    return box;
  });
  assert.equal((await copies(first, '/look', { ids: [main.id] })).json.notChecked, 1);
  await inside(a, ({ studioDb }) =>
    createField(studioDb, { name: 'Cost', kind: 'money', settings: { currency: 'USD' } }),
  );
  assert.equal((await copy(first, { ids: [main.id] }, { code: a })).status, 201);
  await inside(a, ({ db }) => {
    const payloads = db.prepare('SELECT payload_json FROM snapshots').pluck().all();
    assert.equal(payloads.length, 1);
    assert.doesNotMatch(payloads[0], /Of another client/);
    const item = JSON.parse(payloads[0]).nodes.find(({ title }) => title === 'Item');
    const { key } = listFields(db).find(({ settings }) => settings.currency === 'AUD');
    const values = typeof item.properties_json === 'string' ? JSON.parse(item.properties_json) : item.properties_json;
    assert.deepEqual(
      [key === 'Cost', values[key], values.Cost],
      [false, 12, undefined],
      'the other field keeps its name',
    );
  });
  assert.equal((await live(a)).find(({ title }) => title === 'Box').trust_status, 'not checked');
});

const COPIED = {
  accepted: { trust_status: 'my link' },
  dismissed: { content_json: { properties: { review: { state: 'dismissed' } } } },
};
for (const [name, decision] of Object.entries(COPIED))
  test(`what a copied note that was ${name} cites is not new in the other workspace, and a later one is`, async (t) => {
    const { first, a, inside, copy } = await start(t);
    const main = await inside(first, ({ repo }) => {
      const page = note(repo, 'Page');
      const made = note(repo, 'Main', { role: 'container', default_layout: 'flow', ...decision });
      repo.createEdge({ from_id: made.id, to_id: page.id, kind: 'cites' });
      repo.createPlacement({ parent_id: made.id, child_id: page.id, order_idx: 1 });
      return made;
    });
    assert.equal((await copy(first, { ids: [main.id] }, { code: a })).status, 201);
    const seen = ({ store }) => store.list('research', 'relations').map((one) => one.seen_by_user ?? null);
    await inside(a, (there) => {
      assert.deepEqual(seen(there), ['decided']);
      const page = there.db.prepare("SELECT id FROM nodes WHERE title = 'Page'").pluck().get();
      const record = {
        id: 'later',
        topic: 'workspace-main',
        from: `items/${main.id}`,
        to: `sources/${page}`,
        kind: 'cites',
      };
      there.store.save({ zone: 'research', collection: 'relations', id: 'later', record, source: 'ai' });
      assert.equal(there.store.list('research', 'relations').find(({ id }) => id === 'later').seen_by_user, undefined);
    });
  });

test('sources that the user saw with a note are not new after a move was taken back', async (t) => {
  const { first, a, inside, copies, copy } = await start(t);
  const main = await inside(first, ({ repo }) => {
    const [made, page] = ['Main', 'Page'].map((title) => note(repo, title, { role: 'container' }));
    const byAi = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core' };
    repo.createEdge({ from_id: made.id, to_id: page.id, kind: 'cites' }, byAi);
    repo.createPlacement({ parent_id: made.id, child_id: page.id, order_idx: 1 });
    const byUser = { actorKind: 'human', actorId: 'user', source: 'http_core' };
    repo.updateNode(made.id, repo.getNode(made.id).rev, { trust_status: 'my link' }, byUser);
    return made;
  });
  const seen = () =>
    inside(first, ({ store }) => store.list('research', 'relations').map((one) => one.seen_by_user ?? null));
  assert.deepEqual(await seen(), ['decided']);
  const { copyId } = (await copy(first, { ids: [main.id] }, { code: a })).json;
  assert.equal((await copies(first, '/bin', { copyId, isSure: true })).json.isBinned, true);
  assert.deepEqual(await seen(), []);
  assert.equal((await copies(first, '/undo', { copyId })).json.isUndone, true);
  assert.deepEqual(await seen(), ['decided']);
});

test('what is in a Finance topic is not copied to where its mark would be lost (#3584)', async (t) => {
  const { a, b, inside, live, copy } = await start(t);
  const ids = await inside(a, ({ repo, db }) => {
    const topic = repo.createNode({ id: 'money', role: 'container', kind: 'topics', title: 'Money', topic: 'money' });
    const pay = note(repo, 'Salary', { topic: 'money' });
    addFinanceTopics(db, [topic.id]);
    return [pay.id];
  });
  const loose = await copy(a, { ids }, { code: b });
  assert.equal(loose.status, 428, JSON.stringify(loose.json));
  assert.match(loose.json.error, /counts as finance/);
  assert.deepEqual(await live(b), []);

  const whole = await copy(a, { topic: 'money' }, { code: b });
  assert.equal(whole.status, 201, JSON.stringify(whole.json));
  await inside(b, ({ db }) => {
    const pay = db.prepare("SELECT id, topic FROM nodes WHERE title = 'Salary'").get();
    assert.deepEqual(readFinanceTopics({ db }), [pay.topic]);
    assert.deepEqual(financeAmong(db, [pay.id]), [pay.id]);
  });
});

test('what is only inside a finance record is not copied out of it (#3584)', async (t) => {
  const { a, b, inside, live, copy } = await start(t);
  const ids = await inside(a, ({ repo }) => {
    repo.createNode({ id: 'lease', role: 'container', kind: 'contracts', title: 'Lease', topic: 'workspace-main' });
    const pay = note(repo, 'Rent terms');
    repo.createPlacement({ id: 'in-lease', parent_id: 'lease', child_id: pay.id, order_idx: 1 });
    return [pay.id];
  });
  const loose = await copy(a, { ids }, { code: b });
  assert.equal(loose.status, 428, JSON.stringify(loose.json));
  assert.match(loose.json.error, /counts as finance/);
  assert.deepEqual(await live(b), []);

  const whole = await copy(a, { ids: ['lease'] }, { code: b });
  assert.equal(whole.status, 201, JSON.stringify(whole.json));
  await inside(b, ({ db }) => {
    const there = db.prepare('SELECT id FROM nodes WHERE deleted_at IS NULL').pluck().all();
    assert.equal(there.length, 2);
    assert.deepEqual(financeAmong(db, there).sort(), there.sort());
  });
});
