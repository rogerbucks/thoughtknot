// A copy of everything as ordinary files (#3590), from the real server, and what comes back when it is loaded again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { asText } from '../web/table-text.js';
import { createRun } from '../web/folder-load-run.js';
import { createField, listFields } from '../src/core-repo-fields.mjs';
import { createTimelineTrack } from '../src/core-repo-timelines.mjs';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { readZipEntries } from '../src/zip-read.mjs';
import { createZip } from '../src/zip-write.mjs';
import { createNames, linkTo, safeName } from '../src/export-names.mjs';
import { maySay } from '../src/export-private.mjs';
import { dataTables } from '../src/export-lists.mjs';
import { start as openData } from './data-tables-fixture.mjs';
import { PASS, sha, start } from './folder-load-fixture.mjs';

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('made-up picture')]);
const HUMAN = { actorKind: 'human', actorId: 'human', now: '2027-01-01T00:00:00.000Z' };
const words = (text) => ({ blocks: [{ type: 'rich_text', text }] });

function readZip(app, buf) {
  const file = path.join(app.dir, 'copy.zip');
  fs.writeFileSync(file, buf);
  return new Map([...readZipEntries(file)].map(({ name, data }) => [name.slice(name.indexOf('/') + 1), data]));
}

async function copyOf(app, zone = 'research') {
  const { id, status } = await app.send('/exports/start', { passphrase: PASS }, zone);
  assert.equal(status, 201);
  const at = `/api/core/${zone}/exports/${id}`;
  const r = await app.ask(at);
  assert.equal(r.status, 200);
  const files = readZip(app, Buffer.from(await r.arrayBuffer()));
  const how = await (await app.ask(`${at}/state`)).json();
  assert.equal(how.state, 'done');
  return { files, how, name: r.headers.get('content-disposition'), at };
}

async function addFile(app, name, buf, zone = 'research') {
  const headers = { 'x-thoughtknot-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' };
  const r = await app.ask(`/api/core/${zone}/files?topic=garden`, { method: 'POST', headers, body: buf });
  return (await r.json()).node;
}

/** A vault with some of everything that a user can make. */
async function fill(app, zone = 'research') {
  const repo = zone === 'private' ? app.coordinator.privateRepo : app.coordinator.researchRepo;
  const record = { id: 'garden', name: 'Garden', role: 'container', rev: 1 };
  app.srv.store.save({ zone, collection: 'topics', id: 'garden', record, source: 'host', confirmedByHost: true });
  const add = (id, title, text, more = {}) =>
    repo.createNode(
      { id, title, topic: 'garden', role: 'element', kind: 'note', content_json: words(text), ...more },
      HUMAN,
    );
  const box = { role: 'container', kind: 'container' };
  let n = 0;
  const put = (parent_id, child_id) =>
    repo.createPlacement({ id: `p${n++}`, parent_id, child_id, order_idx: n }, HUMAN);
  add('beds', 'Beds: north/south', 'All the beds', box);
  add('jobs', 'Jobs', '', { ...box, content_json: {}, default_layout: 'table' });
  add(
    'rose',
    'Rose',
    'See [the jobs](tk:note/jobs), [Tulip?](tk:note/tulip) and [gone](tk:note/nothing).\n\n```\n[x](tk:note/tulip)\n```',
  );
  add('tulip', 'What is a "tulip"?', '---\nA line across comes first\n---\nback to [Rose](tk:note/rose)');
  add('plan1', 'Plan', 'One');
  add('plan2', 'plan', 'Two');
  add('job', 'Fix the gate', 'Bring tools', { properties_json: { tags: ['spring', 'fence'] } });
  add('old', 'Old idea', '', { content_json: { note: 'From before' } });
  const photo = await addFile(app, 'Gate photo.png', PNG, zone);
  add(
    'show',
    'Shows things',
    `Look:\n[Shown here: card](tk:note/${photo.id}?as=card)\n[Shown here: card](tk:note/rose?as=card)\nEnd`,
  );
  for (const id of ['beds', 'jobs', 'show']) put('garden', id);
  for (const id of ['rose', 'tulip', 'plan1', 'plan2', photo.id]) put('beds', id);
  put('jobs', 'job');
  // In two notes, and notes that hold each other.
  put('jobs', 'rose');
  add('a', 'Round A', 'a', box);
  add('b', 'Round B', 'b', box);
  put('a', 'b');
  put('b', 'a');
  const field = (name, kind, more = {}) => createField(repo.studioDb, { name, kind, ...more }, HUMAN);
  const cost = field('Cost', 'money', { settings: { currency: 'AUD' } });
  const owner = field('Owner', 'text');
  const set = { [(cost.field ?? cost).id]: 420.5, [(owner.field ?? owner).id]: '=Ann' };
  setFieldValues(repo, { changes: [{ node_id: 'job', expected_rev: repo.getNode('job').rev, set }] }, HUMAN);
  repo.createEdge(
    { id: 'e1', from_id: 'rose', to_id: 'job', kind: 'depends_on', properties_json: { why: 'because' } },
    HUMAN,
  );
  add('gone1', 'In the bin', 'Never in the copy');
  repo.softDeleteNode('gone1', HUMAN);
  return { photo, repo };
}

test('everything comes out as files, with links between them', async (t) => {
  const app = await start(t);
  const { photo, repo } = await fill(app);
  repo.createNode({ id: 'ink1', title: 'Drawing', topic: 'garden', role: 'element', kind: 'ink' }, HUMAN);
  repo.createEdge({ id: 'on1', from_id: 'ink1', to_id: 'rose', kind: 'annotates', anchor_space: 'element' }, HUMAN);
  const line = { stroke_id: 's1', ink_node_id: 'ink1', seq: 1, color: '"><script>', width: 2, ref_w: 200, ref_h: 100 };
  const box = { coord_unit: 'norm', min_x: 0, min_y: 0, max_x: 1, max_y: 1 };
  app.coordinator.researchDb.writeImmediate((db) => {
    const row = { ...line, ...box, path_json: '[[0,0],[0.5,1],[1,0.5]]', created_at: HUMAN.now };
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO ink_strokes (${keys}) VALUES (${keys.map(() => '?')})`).run(...Object.values(row));
  });
  const { files, how, name } = await copyOf(app);
  assert.match(decodeURIComponent(name), /attachment; .*ThoughtKnot Research \d{4}-\d\d-\d\d\.zip$/);
  const text = (at) => files.get(at)?.toString('utf8');
  assert.deepEqual([...files.keys()].filter((at) => at.startsWith('Notes/')).sort(), [
    'Notes/Garden/Beds north south/Beds north south.md',
    'Notes/Garden/Beds north south/Gate photo.png',
    'Notes/Garden/Beds north south/Plan.md',
    'Notes/Garden/Beds north south/Rose (drawing).svg',
    'Notes/Garden/Beds north south/Rose.md',
    'Notes/Garden/Beds north south/What is a tulip.md',
    'Notes/Garden/Beds north south/plan (2).md',
    'Notes/Garden/Jobs/Fix the gate.md',
    'Notes/Garden/Jobs/Jobs.md',
    'Notes/Garden/Old idea.md',
    'Notes/Garden/Round A/Round A.md',
    'Notes/Garden/Round A/Round B.md',
    'Notes/Garden/Shows things.md',
  ]);
  assert.equal(
    text('Notes/Garden/Beds north south/Rose.md'),
    'See [the jobs](../Jobs/Jobs.md), [Tulip?](What%20is%20a%20tulip.md) and [gone](tk:note/nothing).\n\n```\n[x](tk:note/tulip)\n```',
  );
  assert.match(
    text('Notes/Garden/Beds north south/What is a tulip.md'),
    /^---\ntitle: "What is a \\"tulip\\"\?"\n---\n\n---\nA line/,
  );
  assert.equal(
    text('Notes/Garden/Jobs/Fix the gate.md'),
    '---\ntags: [fence, spring]\nCost: 420.5\nOwner: "=Ann"\n---\n\nBring tools',
  );
  assert.equal(
    text('Notes/Garden/Shows things.md'),
    'Look:\n![Gate photo](Beds%20north%20south/Gate%20photo.png)\n![[Garden/Beds north south/Rose]]\nEnd',
  );
  assert.deepEqual(files.get('Notes/Garden/Beds north south/Gate photo.png'), PNG);
  const svg = text('Notes/Garden/Beds north south/Rose (drawing).svg');
  assert.match(svg, /viewBox="-2 -2 204 104"/);
  assert.doesNotMatch(svg, /<script/);

  // A spreadsheet must not run what a note says.
  assert.equal(text('Tables/Jobs.csv').split('\r\n')[1], "Fix the gate,420.5,'=Ann");
  assert.match(
    text('Lists/Links.csv'),
    /Notes\/Garden\/Beds north south\/Rose\.md,Notes\/Garden\/Jobs\/Fix the gate\.md,depends_on,,because/,
  );
  assert.match(text('Lists/All notes.csv'), /Rose\.md,Rose,note,[^\r]*Notes\/Garden\/Jobs\/Jobs\.md/);
  assert.match(text('Read me first.txt'), /NOT PROTECTED[^]*in the bin: 1\./);
  for (const [at, buf] of files) assert.doesNotMatch(`${at}${buf}`, /Never in the copy|In the bin/);

  // Each file is on the list with what it holds.
  const listed = text('Lists/All files.csv').trim().split('\r\n').slice(1);
  assert.equal(listed.length, files.size - 2);
  for (const row of listed) {
    const [, at, size, hash] = /^"?(.*?)"?,(\d+),([0-9a-f]{64})$/.exec(row);
    assert.deepEqual([files.get(at).length, sha(files.get(at))], [Number(size), hash]);
  }
  const { notes, files: held, drawings, tables, gone } = how.counts;
  assert.deepEqual({ notes, held, drawings, tables, gone }, { notes: 11, held: 1, drawings: 1, tables: 1, gone: 1 });
  assert.deepEqual(how.missing, []);

  // One that can't be read is named, and the rest is there.
  const { original } = JSON.parse(app.coordinator.researchRepo.getNode(photo.id).representations);
  fs.rmSync(path.join(app.srv.store.zoneDir('research'), original));
  const again = await copyOf(app);
  assert.deepEqual(again.how.missing, ['Notes/Garden/Beds north south/Gate photo.png']);
  assert.match(again.files.get('Read me first.txt').toString(), /could not be read:\n.*Gate photo\.png/);
  assert.equal(again.files.size, files.size - 1);
});

test('what is marked private in a research note is in no file of the copy, wherever it is', async (t) => {
  const app = await start(t);
  const { repo } = await fill(app);
  const closed = (text, more = {}) => ({ type: 'rich_text', privacy_tier: 'tier1_private', text, ...more });
  const open = (text, more = {}) => ({ type: 'rich_text', text, ...more });
  // Written as an older app or an import could have left them.
  const put = (id, kind, content, props = {}) => {
    repo.createNode({ id, title: `Note ${id}`, topic: 'garden', role: 'element', kind }, HUMAN);
    const set = 'UPDATE nodes SET content_json = ?, properties_json = ? WHERE id = ?';
    app.coordinator.researchDb.writeImmediate((db) =>
      db.prepare(set).run(JSON.stringify(content), JSON.stringify(props), id),
    );
  };
  put('m1', 'note', { note: 'hush01', blocks: [closed('hush02')] });
  put('m2', 'note', { body: 'hush03', blocks: [open('Seen here'), closed('hush04')] });
  put('m3', 'note', { blocks: [{ type: 'group', children: [closed('hush05'), open('Seen inside')] }] });
  put('m4', 'note', { privacy_tier: 'Private', blocks: [open('hush06')], more: 'hush07' }, { why: 'hush08' });
  put(
    'm5',
    'grouping',
    { blocks: [closed('hush09')], part: { privacy_tier: 'tier1', x: 'hush10' } },
    { note: 'hush11' },
  );
  put('m6', 'note', { blocks: [open('Seen last')] }, { parts: [{ privacy_tier: 'private', text: 'hush12' }] });
  put('m9', 'note', {
    blocks: [{ type: 'image', src: `data:image/png;base64,${PNG.toString('base64')}`, filename: 'IMG_1.png' }],
  });
  put('m7', 'note', { blocks: [{ type: 'image', src: 'https://x.test/private/hush13.png' }] });
  // The whole note, with a tag, a field and a title that say too much.
  const cost = listFields(app.coordinator.researchDb.db).find((one) => one.name === 'Cost');
  repo.createNode({ id: 'm8', title: 'hush15', topic: 'garden', role: 'element', kind: 'note' }, HUMAN);
  const set = { [cost.id]: 98765 };
  setFieldValues(repo, { changes: [{ node_id: 'm8', expected_rev: repo.getNode('m8').rev, set }] }, HUMAN);
  const { properties_json: held } = repo.getNode('m8');
  repo.createPlacement({ id: 'pm8', parent_id: 'jobs', child_id: 'm8', order_idx: 9 }, HUMAN);
  // The sum was worked out and kept before the note was marked. 420.5 of it is of a note that is open.
  const sum = { [cost.id]: '=SUM(inside [Cost])' };
  setFieldValues(repo, { changes: [{ node_id: 'jobs', expected_rev: repo.getNode('jobs').rev, set: sum }] }, HUMAN);
  assert.match(repo.getNode('jobs').properties_json, /99185\.5/);
  app.coordinator.researchDb.writeImmediate((db) => {
    const given = { ...JSON.parse(held), privacy_tier: 'private', tags: ['hush16'], _legacy_id: 'hush17' };
    db.prepare('UPDATE nodes SET properties_json = ? WHERE id = ?').run(JSON.stringify(given), 'm8');
    db.prepare("INSERT INTO node_tags (node_id, tag, created_at) VALUES ('m8', 'hush18', '2027')").run();
  });
  repo.createNode({ id: 'ink8', title: 'hush19', topic: 'garden', role: 'element', kind: 'ink' }, HUMAN);
  repo.createEdge({ id: 'on8', from_id: 'ink8', to_id: 'm8', kind: 'annotates', anchor_space: 'element' }, HUMAN);
  const said = { itemId: 'm8', body: 'hush20', text: 'hush20', status: 'open' };
  put('c8', 'comments', said);
  put('c9', 'comments', { ...said, itemId: 'm2', body: 'Seen said', text: 'Seen said' });
  repo.createEdge({ id: 'e8', from_id: 'm8', to_id: 'm2', kind: 'x', properties_json: { why: 'hush21' } }, HUMAN);
  // A mark on a link is refused now, so it goes in the same way as the ones above.
  const link = (id, kind, props) => {
    repo.createEdge({ id, from_id: 'm1', to_id: 'm2', kind }, HUMAN);
    const setLink = 'UPDATE edges SET properties_json = ? WHERE id = ?';
    app.coordinator.researchDb.writeImmediate((db) => db.prepare(setLink).run(JSON.stringify(props), id));
  };
  link('e9', 'hush24', { privacy_tier: 'private', why: 'hush23' });
  app.coordinator.researchDb.writeImmediate((db) => {
    db.prepare("INSERT INTO timeline_tracks (id, container_id, name) VALUES ('t1', 'm2', 'Seen steps')").run();
    const cue = "INSERT INTO timeline_cues (id, track_id, target_node_id, props_json) VALUES ('q1', 't1', 'm2', ?)";
    db.prepare(cue).run(JSON.stringify({ part: { privacy_tier: 'private', x: 'hush25' } }));
  });
  const sheet = (id, word) => {
    put(id, 'dataset', id === 'd8' ? { privacy_tier: 'private' } : {});
    app.coordinator.researchDb.writeImmediate((db) => {
      db.exec(`CREATE TABLE ds_${id} (row_id INTEGER PRIMARY KEY, c_1 TEXT)`);
      db.prepare(`INSERT INTO ds_${id} (c_1) VALUES (?)`).run(word);
      const columns = JSON.stringify([{ col: 'c_1', header: 'Word', type: 'TEXT' }]);
      const row = [id, `ds_${id}`, columns, HUMAN.now];
      db.prepare('INSERT INTO datasets (dataset_id, table_name, columns_json, created_at) VALUES (?, ?, ?, ?)').run(
        row,
      );
    });
  };
  sheet('d8', 'hush22');
  sheet('d9', 'Seen row');
  link('e2', 'depends_on', { why: 'Seen why', part: { privacy_tier: 'private', x: 'hush14' } });
  const { files, how } = await copyOf(app);
  const all = [...files].map(([at, buf]) => `${at}\n${buf}`).join('\n');
  assert.deepEqual(all.match(/hush\d\d|98765|99185/g), null);
  for (const seen of [
    'Seen here',
    'Seen inside',
    'Seen last',
    'Seen why',
    'Seen said',
    'Seen row',
    'Seen steps',
    'From before',
  ])
    assert.ok(all.includes(seen), seen);
  assert.ok(files.has('Notes/Garden/IMG_1.png'));
  assert.equal(how.counts.locked, 12);
  assert.match(files.get('Read me first.txt').toString(), /marked private: 12/);
  assert.match(all, /=SUM\(inside/);
  const item = { locked: 1, content: { blocks: [open('Seen here')] } };
  assert.deepEqual([maySay(item, 'Seen'), maySay(item, 'hush'), maySay({ content: {} }, 'hush')], [true, false, true]);
});

test('the list of timelines has each one, with its moments and sounds, and nothing of a file marked private', async (t) => {
  const app = await start(t);
  const { photo, repo } = await fill(app);
  const { studioDb } = repo;
  const note = { topic: 'garden', role: 'element', kind: 'note' };
  repo.createNode({ ...note, id: 'shut', title: 'Hush' }, HUMAN);
  studioDb.db.prepare("UPDATE nodes SET properties_json = ? WHERE id = 'shut'").run('{"privacy_tier":"private"}');
  const track = (id, name, more = {}) =>
    createTimelineTrack(studioDb, { id, container_id: 'beds', name, ...more }, HUMAN);
  track('tl', 'Through the year');
  track('song', 'Birds', { audio_node_id: photo.id, duration_ms: 900 });
  track('hush', 'Hush song', { audio_node_id: 'shut', duration_ms: 800 });
  createTimelineTrack(studioDb, { id: 'closed', container_id: 'shut', name: 'Secret line' }, HUMAN);
  const deltas = {
    unit: 'click',
    moments: [{ id: 'm1', name: 'First frost', at: 1200 }],
    sounds: { song: { at: 300, words: 'Listen' }, hush: { at: 5, words: 'Hidden words' } },
  };
  studioDb.db
    .prepare(
      "INSERT INTO view_overrides (id, target_container_id, owner_id, deltas_json, persistence, updated_at) VALUES ('v', 'beds', 'app:timeline', ?, 'saved', ?)",
    )
    .run(JSON.stringify(deltas), HUMAN.now);
  const { files } = await copyOf(app);
  const csv = files.get('Lists/Timelines.csv').toString();
  assert.match(csv, /Through the year,Timeline,,,,,,.*click/);
  assert.match(csv, /Through the year,Moment,First frost,1200/);
  assert.match(csv, /Through the year,Sound,Birds,300,900,,Notes\/Garden\/Beds north south\/Gate photo\.png,.*Listen/);
  assert.match(csv, /Through the year,Sound,,5,800/);
  for (const [at, buf] of files) assert.doesNotMatch(`${at}${buf}`, /Hush|Hidden words|Secret line/);
  assert.match(files.get('Read me first.txt').toString(), /still typing/);
});

test('which box each item is in is in the copy, and a canvas lists what stands elsewhere', async (t) => {
  const app = await start(t);
  const { repo } = await fill(app);
  const { studioDb } = repo;
  const note = { topic: 'garden', role: 'element', kind: 'note' };
  repo.createNode({ ...note, id: 'shut', title: 'Hush' }, HUMAN);
  studioDb.db.prepare("UPDATE nodes SET properties_json = ? WHERE id = 'shut'").run('{"privacy_tier":"private"}');
  repo.createNode({ ...note, id: 'map', title: 'Wall', role: 'container', kind: 'map', content_json: {} }, HUMAN);
  const put = (parent_id, child_id) =>
    repo.createPlacement({ id: `x-${parent_id}-${child_id}`, parent_id, child_id, order_idx: 1 }, HUMAN);
  for (const id of ['rose', 'tulip', 'shut']) put('map', id);
  put('beds', 'shut');
  put('jobs', 'map');
  const deltas = {
    boxes: {
      set: 'swot',
      own: [
        { id: 'b1', name: 'Shady side' },
        { id: 'b2', name: 'Still empty' },
      ],
      causes: [{ id: 'c1', name: 'Bad soil' }],
      in: {
        swot: { rose: 'weaknesses', shut: 'threats', job: 'strengths' },
        own: { tulip: 'b1' },
        causes: { plan1: 'c1' },
      },
    },
    known: ['plan2'],
  };
  const add = studioDb.db.prepare(
    "INSERT INTO view_overrides (id, target_container_id, owner_id, deltas_json, persistence, updated_at) VALUES (?, ?, 'app:options', ?, 'saved', ?)",
  );
  add.run('o1', 'beds', JSON.stringify(deltas), HUMAN.now);
  const secret = { boxes: { own: [{ id: 'b', name: 'Secret box' }] } };
  add.run('o2', 'shut', JSON.stringify(secret), HUMAN.now);
  const { files, how } = await copyOf(app);
  const at = 'Notes/Garden/Beds north south';
  const rows = files.get('Lists/Boxes.csv').toString().trim().split('\r\n');
  assert.deepEqual(rows.slice(1).sort(), [
    `${at}/Beds north south.md,Cause and effect,Bad soil,${at}/Plan.md`,
    `${at}/Beds north south.md,Flashcards,Known,${at}/plan (2).md`,
    `${at}/Beds north south.md,My own,Shady side,${at}/What is a tulip.md`,
    `${at}/Beds north south.md,My own,Still empty,`,
    `${at}/Beds north south.md,SWOT,Weaknesses,${at}/Rose.md`,
  ]);
  for (const [name, buf] of files) assert.doesNotMatch(`${name}${buf}`, /Hush|Secret box/);
  assert.equal(
    files.get('Notes/Garden/Jobs/Wall.md').toString(),
    '- [Rose](../Beds%20north%20south/Rose.md)\n- [What is a "tulip"?](../Beds%20north%20south/What%20is%20a%20tulip.md)',
  );
  // What the window promises is what is there.
  const made = [...files.keys()].filter((name) => /^Notes\/.*\.md$/.test(name) && !name.endsWith('(about).md'));
  assert.equal(how.counts.notes, made.length);
  assert.equal(how.counts.folders, 1);
});

test('the Notes folder loads into an empty vault, and a copy of that is the same', async (t) => {
  const [one, two] = [await start(t), await start(t)];
  await fill(one);
  const { files } = await copyOf(one);
  const own = [...files].filter(([at]) => at.startsWith('Notes/'));
  const picked = own.map(([at, buf]) => {
    const file = new globalThis.File([buf], at.split('/').at(-1), { lastModified: 1e12 });
    return Object.defineProperty(file, 'webkitRelativePath', { value: at });
  });
  const api = async (at, { method = 'GET', body, file } = {}) => {
    const headers = file
      ? { 'content-type': file.type, 'x-thoughtknot-name': encodeURIComponent(file.name) }
      : { 'content-type': 'application/json' };
    const r = await two.ask(at, { method, headers, body: file ?? (body && JSON.stringify(body)) });
    const data = await r.json();
    if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
    return data;
  };
  const run = createRun({ api, zone: 'research', picked, say: (why) => why });
  await run.check();
  const end = await run.load();
  assert.deepEqual([end.loaded, end.refused, end.lost], [own.length, [], 0]);

  const { nodes } = await two.read('/nodes?limit=1000');
  const by = (title) => nodes.find((n) => n.title === title && n.role === 'element');
  const said = (title) => JSON.parse(by(title).content_json).blocks[0].text;
  assert.equal(
    said('Rose'),
    `See [the jobs](tk:note/${by('Jobs').id}), [Tulip?](tk:note/${by('What is a "tulip"?').id}) and [gone](tk:note/nothing).\n\n\`\`\`\n[x](tk:note/tulip)\n\`\`\``,
  );
  assert.equal(
    said('What is a "tulip"?'),
    `---\nA line across comes first\n---\nback to [Rose](tk:note/${by('Rose').id})`,
  );
  assert.equal(
    said('Shows things'),
    `Look:\n[Shown here: card](tk:note/${by('Gate photo').id}?as=card)\n[Shown here: card](tk:note/${by('Rose').id}?as=card)\nEnd`,
  );
  assert.deepEqual(JSON.parse(by('Fix the gate').properties_json).tags, ['fence', 'spring']);
  assert.deepEqual([said('Plan'), said('plan')], ['One', 'Two'], 'a name that was taken comes back as it was');

  // The words, titles, tags, pictures and folders again, from the vault that it was loaded in.
  const back = await copyOf(two);
  const inFolder = new Map([...back.files].map(([at, buf]) => [at.replace('Notes/General/Notes/', 'Notes/'), buf]));
  for (const [at, buf] of own.filter(([name]) => !/Fix the gate|plan/i.test(name))) {
    assert.equal(inFolder.get(at)?.toString('latin1').replace('General/Notes/', ''), buf.toString('latin1'), at);
  }
});

test('a private copy needs the open vault, and stops when it is locked', async (t) => {
  const app = await start(t, 'private');
  const ask = { passphrase: PASS };
  assert.equal((await app.send('/exports/start', ask)).status, 403);
  app.srv.store.keyRing.init(PASS);
  await fill(app, 'private');
  const wrong = await app.send('/exports/start', { passphrase: 'not the right one at all' });
  assert.deepEqual([wrong.status, wrong.code], [403, 'wrong_key']);
  const { files, at } = await copyOf(app, 'private');
  assert.ok(files.has('Notes/Garden/Old idea.md'));
  assert.match(files.get('Read me first.txt').toString(), /Private part/);
  assert.equal((await app.ask(at)).status, 409, 'a ticket is good for one download');
  // Only the private notes know of it, with the time and nothing else.
  const logged = (db) => db.db.prepare("SELECT * FROM revisions WHERE table_name = 'exports'").all();
  assert.deepEqual(
    logged(app.coordinator.privateDb).map((row) => row.diff_json),
    ['{}'],
  );
  assert.deepEqual(logged(app.coordinator.researchDb), []);

  const { changes } = await (await app.ask('/api/core/private/history')).json();
  assert.equal(changes.filter((one) => one.label === 'Saved a copy of everything' && !one.can).length, 1);

  // A ticket from before a lock is of no use after it.
  const old = await app.send('/exports/start', ask);
  app.srv.store.keyRing.lock();
  app.srv.store.keyRing.unlockWithPassphrase(PASS);
  assert.equal((await app.ask(`/api/core/private/exports/${old.id}`)).status, 404);

  // Large enough that it can't be sent before the lock, because nobody reads it.
  await addFile(app, 'Large.bin', Buffer.alloc(20 * 1024 * 1024, 7), 'private');
  // Another browser asked for one before this one began.
  const login = { method: 'POST', headers: { 'content-type': 'application/json' } };
  const signIn = await app.ask('/api/auth/login', {
    ...login,
    body: JSON.stringify({ secret: app.srv.accessSecret }),
  });
  const { csrf } = await signIn.json();
  const other = { cookie: signIn.headers.get('set-cookie').split(';')[0], 'x-thoughtknot-csrf': csrf };
  const theirs = await app.ask('/api/core/research/exports/start', {
    ...login,
    headers: { ...login.headers, ...other },
    body: '{}',
  });
  const { id: second } = await theirs.json();
  const { id } = await app.send('/exports/start', ask);
  const slow = await app.ask(`/api/core/private/exports/${id}`);
  const late = await app.ask(`/api/core/research/exports/${second}`, { headers: other });
  assert.equal(late.status, 409, 'two copies are never made at once');
  const why = await (await app.ask(`/api/core/research/exports/${second}/state`, { headers: other })).json();
  assert.deepEqual([why.state, /being made already/.test(why.why)], ['failed', true]);
  assert.equal((await app.send('/exports/start', ask)).status, 409);
  app.srv.store.keyRing.lock();
  const got = [];
  await assert.rejects(async () => {
    for await (const part of slow.body) got.push(part);
  });
  assert.equal(
    Buffer.concat(got).includes(Buffer.from('PK\x05\x06')),
    false,
    'half a copy can not be opened as a whole one',
  );
  assert.equal((await app.ask(`/api/core/private/exports/${id}/state`)).status, 403);
  assert.equal((await app.send('/exports/start', {}, 'research')).status, 201, 'and the next one can start');

  const next = await app.send('/exports/start', {}, 'research');
  const stopped = await app.send(`/exports/${next.id}/stop`, {}, 'research');
  assert.equal(stopped.state, 'failed');
  assert.equal((await app.ask(`/api/core/research/exports/${next.id}`)).status, 409, 'a stopped copy does not start');

  for (let i = 0; i < 5; i += 1) {
    if (i === 0) app.srv.store.keyRing.unlockWithPassphrase(PASS);
    await app.send('/exports/start', { passphrase: `wrong number ${i} of them` });
  }
  assert.equal((await app.send('/exports/start', ask)).status, 429, 'wrong ones count as they do when unlocking');
});

test('only the session that asked for a copy gets it, and never an assistant', async (t) => {
  const app = await start(t);
  await fill(app);
  const { id } = await app.send('/exports/start', {});
  const at = `/api/core/research/exports/${id}`;
  assert.equal((await fetch(new URL(at, `http://127.0.0.1:${app.srv.server.address().port}`))).status, 403);
  const signIn = await app.ask('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: app.srv.accessSecret }),
  });
  const cookie = signIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await app.ask(at, { headers: { cookie } })).status, 404);
  assert.equal((await app.ask(at.replace('research', 'private'))).status, 403);
  const { dispatchMcpCoreRequest } = await import('../src/mcp-core-dispatch.mjs');
  for (const isAppWindow of [false, true]) {
    for (const [method, where] of [
      ['POST', '/exports/start'],
      ['POST', '/exports/check'],
      ['GET', `/exports/${id}`],
    ]) {
      const ctx = { isAppWindow, coordinator: app.coordinator, store: app.srv.store };
      const said = await dispatchMcpCoreRequest(1, { method, path: where, body: {} }, ctx);
      assert.ok([403, 404].includes(said.result.structuredContent.status), `${where} ${isAppWindow}`);
    }
  }
  for (const headers of [{ range: 'bytes=0-9' }, { 'sec-purpose': 'prefetch' }]) {
    assert.equal((await app.ask(at, { headers })).status, 403);
  }
  assert.equal((await app.ask(at, { method: 'HEAD' })).ok, false);
  const both = await Promise.all([app.ask(at), app.ask(at)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'the ticket still works for the user, once');
});

test('a data table comes out as it is read: in its order, with the names of choices, without what was removed', (t) => {
  const fx = openData(t);
  const { answers } = fx.send({
    op: 'create_table',
    title: 'Prices',
    columns: [
      { as: 'item', name: 'Item' },
      { as: 'size', name: 'Size', kind: 'choice', choices: ['Small', 'Large'], before: '$item' },
    ],
  });
  fx.id = answers[0].table;
  fx.add([
    ['Large', '=Spade'],
    ['Small', 'Rake'],
  ]);
  fx.remove([2]);
  const [one] = dataTables(fx.db.db, new Map([[fx.id, {}]]));
  assert.deepEqual([one.title, one.make().trim()], ['Prices', "Size,Item\r\nLarge,'=Spade"]);
});

test('only what a spreadsheet would run is marked as text', () => {
  const same = ['-5', '-5.25', 'a=1', '5-1'];
  assert.deepEqual(same.map(asText), same);
  for (const one of ['-5+1', '=1', '+1', '@a', ' =1', '\n=1', '\na', '-']) assert.equal(asText(one), `'${one}`);
});

test('no name leads out of the folder, and thousands of the same name are quick', async (t) => {
  const app = await start(t);
  const { repo, photo } = await fill(app);
  const { original } = JSON.parse(repo.getNode(photo.id).representations);
  const held = JSON.stringify({ representations: { original, '/../../../x': original } });
  app.coordinator.researchDb.writeImmediate((db) =>
    db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'old'").run(held),
  );
  const { files } = await copyOf(app);
  assert.deepEqual(
    [...files.keys()].filter((at) => /\.\.|\/\//.test(at)),
    [],
  );
  await assert.rejects(createZip(() => {}).add('a/../../b', PNG), /not safe/);
  const take = createNames();
  const from = Date.now();
  for (let i = 0; i < 20_000; i += 1) take('', 'Untitled', '.md');
  assert.equal(take('', 'untitled', '.md'), 'untitled (20001).md');
  assert.ok(Date.now() - from < 2000);
});

test('names work on every disk, and links lead from one to the other', () => {
  assert.equal(safeName('  ..a/b:c*?  '), 'a b c');
  assert.equal(safeName('???'), 'Untitled');
  assert.equal(safeName('CON'), '_CON');
  assert.ok(Buffer.byteLength(safeName('漢'.repeat(200))) <= 180);
  assert.equal(linkTo('A/B/x.md', 'A/C (1)/50% y.md'), '../C%20%281%29/50%25%20y.md');
  assert.equal(linkTo('x.md', 'x.md'), 'x.md');
});

test('a ZIP with more files than the old form can count is read back', async (t) => {
  const app = await start(t);
  const parts = [];
  const zip = createZip((buf) => void parts.push(Buffer.from(buf)));
  for (let i = 0; i < 66_000; i += 1) await zip.add(`f/${i}`, Buffer.from(i % 1000 ? '' : `n${i}`));
  await zip.end();
  const files = readZip(app, Buffer.concat(parts));
  assert.equal(files.size, 66_000);
  assert.equal(files.get('65000').toString(), 'n65000');
});
