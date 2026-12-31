// Requirements: storage_contract
// Search lists the note, not the pieces inside it, and the app, the server and the AI tools agree (#3408).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listEdges, listPlacements, softDeletePlacement } from '../src/core-repo-crud.mjs';
import { createObjectAttachedInk } from '../src/core-repo-multimedia-ink.mjs';
import { searchCoreNodes } from '../src/core-repo-search-groupings.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { formatSearchText } from '../src/mcp-text-format.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { searchVault } from '../src/vault-search.mjs';
import { evaluateClientSearch } from '../web/search-filter-ui.js';
import { listExistingToAdd } from '../web/note-screen-add.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const byUser = { actorKind: 'human' };
const element = (kind, title, more = {}) => ({ role: 'element', kind, title, topic: 'garden', ...more });

function openVault(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-listed-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  const add = (id, node, ...parents) => {
    repo.createNode({ id, ...node }, byUser);
    for (const parent_id of parents)
      repo.createPlacement({ id: `${parent_id}>${id}`, parent_id, child_id: id }, byUser);
  };
  return { db, repo, add };
}

/** All of it is in an area. plan > (sketch group > (photo, inner group > label), shared photo, sub note); diary > shared photo. */
function fill({ add }) {
  add('area', { role: 'container', kind: 'topics', title: 'Garden area', topic: 'garden' });
  add('plan', { role: 'container', kind: 'note', title: 'Garden plan', topic: 'garden' }, 'area');
  add('diary', { role: 'container', kind: 'note', title: 'Diary', topic: 'garden' }, 'area');
  add('sketch', { role: 'container', kind: 'section', title: 'Quokka sketch', topic: 'garden' }, 'plan');
  add('inner', { role: 'container', kind: 'section', title: 'Inner', topic: 'garden' }, 'sketch');
  add('photo', element('media', 'Wombat photo'), 'sketch');
  add('label', element('text', 'Numbat label'), 'inner');
  add('shared', element('media', 'Bilby photo'), 'plan', 'diary');
  add('sub', element('note', 'Potoroo jobs'), 'plan');
  add('loose', element('media', 'Dunnart photo'));
}

/** The same search through each door. Each gives the ids listed, and what was found inside each. */
function everywhere({ db }, q, { kinds = [], pieces = false } = {}) {
  const nodes = db.db.prepare('SELECT * FROM nodes').all();
  const app = evaluateClientSearch({
    nodes,
    placements: listPlacements(db, { limit: 2000 }),
    edges: listEdges(db, { limit: 2000 }),
    params: { q, kinds, pieces },
  });
  const server = searchCoreNodes(db, { q, kinds, pieces });
  assert.equal(app.count, app.matches.length);
  assert.equal(server.count, server.results.length);
  const inApp = app.matches.map((m) => [m.node.id, m.foundInside.map((x) => x.node.id).sort()]);
  const onServer = server.results.map((r) => [r.id, (r._found_inside || []).map((x) => x.id).sort()]);
  assert.deepEqual(onServer.sort(), inApp.sort(), `app and server differ for "${q}"`);
  if (kinds.length === 0 && !pieces) {
    const ai = searchVault(db.db, q).map((r) => [r.record_id, (r.found_inside || []).map((x) => x.record_id).sort()]);
    assert.deepEqual(ai.sort(), inApp, `AI tools and app differ for "${q}"`);
  }
  return Object.fromEntries(inApp);
}

test('a piece in one note is found through the nearest note, and a note is always listed', (t) => {
  const vault = openVault(t);
  fill(vault);
  assert.deepEqual(everywhere(vault, 'Quokka'), { plan: ['sketch'] });
  assert.deepEqual(everywhere(vault, 'Wombat'), { plan: ['photo'] });
  assert.deepEqual(everywhere(vault, 'Numbat'), { plan: ['label'] });
  assert.deepEqual(everywhere(vault, 'Potoroo'), { sub: [] });
  assert.deepEqual(everywhere(vault, 'Dunnart'), { loose: [] });
  assert.deepEqual(everywhere(vault, 'photo'), { plan: ['photo'], shared: [], loose: [] });
});

test('an element in two notes is listed once and says which, until it is in one again', (t) => {
  const vault = openVault(t);
  fill(vault);
  assert.deepEqual(everywhere(vault, 'Bilby'), { shared: [] });
  const [hit] = searchCoreNodes(vault.db, { q: 'Bilby' }).results;
  assert.deepEqual(hit._in_notes.map((n) => n.title).sort(), ['Diary', 'Garden plan']);
  assert.equal(searchVault(vault.db.db, 'Bilby')[0].in_notes.length, 2);
  softDeletePlacement(vault.db, 'diary>shared', byUser);
  assert.deepEqual(everywhere(vault, 'Bilby'), { plan: ['shared'] });
  softDeletePlacement(vault.db, 'plan>shared', byUser);
  assert.deepEqual(everywhere(vault, 'Bilby'), { shared: [] });
});

test('a note in the bin and a research grouping are not places', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.add('set', { role: 'container', kind: 'grouping', title: 'Set', topic: 'garden' });
  vault.repo.createPlacement({ id: 'set>photo', parent_id: 'set', child_id: 'photo' }, byUser);
  assert.deepEqual(everywhere(vault, 'Wombat'), { plan: ['photo'] });
  // Deleting it the usual way would move what is inside up, so only the note goes.
  vault.db.db.exec("UPDATE nodes SET deleted_at = '2026-12-31T00:00:00Z' WHERE id = 'diary'");
  assert.deepEqual(everywhere(vault, 'Bilby'), { plan: ['shared'] });
});

test('a drawing of 100 strokes, three groups and a photo are one line', (t) => {
  const vault = openVault(t);
  vault.add('plan', { role: 'container', kind: 'note', title: 'Zephyr plan', topic: 'garden' });
  for (let i = 0; i < 3; i += 1)
    vault.add(`g${i}`, { role: 'container', kind: 'section', title: `Zephyr group ${i}`, topic: 'garden' }, 'plan');
  vault.add('photo', element('media', 'Zephyr photo'), 'g0');
  const pts = [
    [0, 0],
    [5, 5],
  ];
  for (let i = 0; i < 100; i += 1)
    createObjectAttachedInk(vault.db, vault.repo, { target_id: 'plan', strokes: [{ points: pts }] }, byUser);
  assert.equal(searchVault(vault.db.db, 'Zephyr').length, 1);
  const { count, results } = searchCoreNodes(vault.db, { q: 'Zephyr' });
  assert.deepEqual([count, results[0]._found_count, results[0]._found_inside.length], [1, 104, 10]);
  // With only a filter and no words, the pieces are left out as well.
  assert.equal(searchCoreNodes(vault.db, { topic: 'garden' }).count, 1);
});

test('a drawing on a photo in two notes is found through the photo', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.add('ink', element('ink', 'Kowari ring'));
  vault.repo.createEdge(
    { id: 'e', from_id: 'ink', to_id: 'shared', kind: 'annotates', anchor_space: 'element' },
    byUser,
  );
  assert.deepEqual(everywhere(vault, 'Kowari'), { shared: ['ink'] });
});

test('a line drawn on the canvas is never listed', (t) => {
  const vault = openVault(t);
  vault.add('line', element('boardels', 'Quoll', { content_json: { kind: 'ink', pts: [] } }));
  assert.deepEqual(everywhere(vault, 'Quoll'), {});
});

test('groups that hold each other do not hang the search', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.db.db.exec("INSERT INTO placements (id, parent_id, child_id) VALUES ('loop', 'inner', 'sketch')");
  assert.deepEqual(everywhere(vault, 'Quokka'), { plan: ['sketch'] });
});

test('Pieces lists them under their note, and so does picking a type that goes inside notes', (t) => {
  const vault = openVault(t);
  fill(vault);
  const { results, count } = searchCoreNodes(vault.db, { q: 'photo', pieces: true });
  assert.equal(count, 3);
  assert.deepEqual(
    results.find((r) => r.id === 'plan')._pieces.map((p) => p.id),
    ['photo'],
  );
  assert.deepEqual(everywhere(vault, 'photo', { kinds: ['media'] }), { photo: [], shared: [], loose: [] });
  const [photo] = searchCoreNodes(vault.db, { q: 'Wombat', kinds: ['media'] }).results;
  assert.deepEqual(
    photo._in_notes.map((n) => n.id),
    ['plan'],
  );
  assert.deepEqual(everywhere(vault, 'Wombat', { kinds: ['note'] }), { plan: ['photo'] });
  assert.deepEqual(
    searchVault(vault.db.db, 'Wombat', { pieces: true }).map((r) => r.record_id),
    ['plan', 'photo'],
  );
  assert.deepEqual(
    searchVault(vault.db.db, 'Wombat', { collection: 'media' }).map((r) => r.record_id),
    ['photo'],
  );
  assert.deepEqual(
    searchVault(vault.db.db, 'Wombat', { collection: 'note' }).map((r) => r.record_id),
    ['plan'],
  );
});

test('a filter that fits only the piece still leads to its note, and says which piece', (t) => {
  const vault = openVault(t);
  fill(vault);
  const { db } = vault.db;
  db.exec("UPDATE nodes SET trust_status = 'my link' WHERE id IN ('photo', 'diary')");
  db.exec("INSERT INTO node_goals (node_id, goal_id) VALUES ('photo', 'goal-1')");
  vault.add('set', { role: 'container', kind: 'grouping', title: 'Set', topic: 'garden' });
  vault.repo.createPlacement({ id: 'set>photo', parent_id: 'set', child_id: 'photo' }, byUser);
  const nodes = db.prepare('SELECT * FROM nodes').all();
  const placements = listPlacements(vault.db, { limit: 2000 });
  const both = (server, app) => {
    const onServer = searchCoreNodes(vault.db, server).results.map((r) => [r.id, r._found_inside?.map((x) => x.id)]);
    const inApp = evaluateClientSearch({ nodes, placements, ...app }).matches;
    assert.deepEqual(onServer.sort(), inApp.map((m) => [m.node.id, m.foundInside.map((x) => x.node.id)]).sort());
    return onServer;
  };
  const groupingMemberIds = new Set(['photo']);
  const found = [['plan', ['photo']]];
  assert.deepEqual(both({ q: 'photo', grouping_id: 'set' }, { params: { q: 'photo' }, groupingMemberIds }), found);
  assert.deepEqual(
    searchCoreNodes(vault.db, { grouping_id: 'set' }).results.map((r) => [r.id, r._found_inside.map((x) => x.id)]),
    found,
  );
  const trust = { q: 'Wombat', trust_status: 'my link' };
  assert.deepEqual(both(trust, { params: { q: 'Wombat', trustStatus: 'my link' } }), found);
  assert.deepEqual(searchCoreNodes(vault.db, { ...trust, trust_status: 'official' }).results, []);
  const focus = searchCoreNodes(vault.db, { q: 'photo', focus_filter: { kind: 'media', hops: 0 } });
  assert.deepEqual(focus.results.map((r) => r.id).sort(), ['loose', 'plan', 'shared']);
  assert.ok(focus.results.every((r) => r._focus_hop === 0));
  const [byGoal] = searchVault(db, 'photo', { goalId: 'goal-1' });
  assert.deepEqual([byGoal.record_id, byGoal.only_inside], ['plan', true]);
  const recall = searchVault(db, 'photo', { goalId: 'goal-1', everyMatch: true });
  assert.deepEqual(
    recall.map((r) => r.record_id),
    ['photo'],
  );
});

test('a research area is not a note: what is straight in it is listed, but a group or a drawing leads to it', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.add('card', element('text', 'Bettong card'), 'area');
  vault.add('heading', { role: 'container', kind: 'section', title: 'Bettong group', topic: 'garden' }, 'area');
  vault.add('in-group', element('media', 'Bettong photo'), 'heading');
  vault.add('ring', element('ink', 'Bettong ring'));
  vault.repo.createEdge(
    { id: 'e', from_id: 'ring', to_id: 'area', kind: 'annotates', anchor_space: 'container' },
    byUser,
  );
  assert.deepEqual(everywhere(vault, 'Bettong'), { card: [], 'in-group': [], area: ['heading', 'ring'] });
  assert.deepEqual(everywhere(vault, 'Bettong', { kinds: ['note'] }), { card: [] });
  vault.repo.createPlacement({ id: 'area>photo', parent_id: 'area', child_id: 'photo' }, byUser);
  assert.deepEqual(everywhere(vault, 'Wombat'), { plan: ['photo'] });
});

test('thousands of pieces never crowd a note out of the search', (t) => {
  const vault = openVault(t);
  vault.add('plan', { role: 'container', kind: 'note', title: 'Plan', topic: 'garden' });
  vault.add('buy', element('note', 'Buying black ink for the big printer in the study before the end of the month'));
  const add = vault.db.db.prepare(
    `INSERT INTO nodes (id, role, kind, title, topic, content_json, privacy_tier, created_by_kind, created_at, updated_at)
     VALUES (?, 'element', 'ink', 'Ink', 'garden', '{}', (SELECT privacy_tier FROM nodes LIMIT 1), 'human', '2026-12-31T00:00:00Z', '2026-12-31T00:00:00Z')`,
  );
  const put = vault.db.db.prepare("INSERT INTO placements (id, parent_id, child_id) VALUES (?, 'plan', ?)");
  vault.db.db.transaction(() => {
    for (let i = 0; i < 2100; i += 1) {
      add.run(`i${i}`);
      put.run(`p${i}`, `i${i}`);
    }
  })();
  const ids = searchVault(vault.db.db, 'ink').map((r) => r.record_id);
  assert.deepEqual(ids.sort(), ['buy', 'plan']);
});

test('a piece of a group in two notes is listed once under Pieces', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.repo.createPlacement({ id: 'diary>sketch', parent_id: 'diary', child_id: 'sketch' }, byUser);
  const rows = searchVault(vault.db.db, 'Quokka', { pieces: true });
  assert.deepEqual(rows.map((r) => r.record_id).sort(), ['diary', 'plan', 'sketch']);
  assert.equal(rows.find((r) => r.record_id === 'sketch').in_notes.length, 2);
});

test('an AI tool is never told of a note it can’t see', (t) => {
  const vault = openVault(t);
  fill(vault);
  vault.add('hidden', { role: 'container', kind: 'note', title: 'Hidden note', topic: 'secret' });
  vault.repo.createPlacement({ id: 'hidden>photo', parent_id: 'hidden', child_id: 'photo' }, byUser);
  vault.repo.createPlacement({ id: 'hidden>loose', parent_id: 'hidden', child_id: 'loose' }, byUser);
  const allowed = { allowedTopics: ['garden'], allowedCollections: ['note', 'media', 'section'] };
  const seen = searchVault(vault.db.db, 'photo', allowed);
  assert.doesNotMatch(JSON.stringify(seen), /idden/);
  assert.deepEqual(seen.map((r) => r.record_id).sort(), ['loose', 'plan', 'shared']);
  assert.match(JSON.stringify(searchVault(vault.db.db, 'photo')), /idden/);
  assert.deepEqual(searchVault(vault.db.db, 'photo', { ...allowed, allowedTopics: [] }), []);
});

test('the text an AI tool reads names the piece and the notes', (t) => {
  const vault = openVault(t);
  fill(vault);
  const text = (q) => formatSearchText(q, searchVault(vault.db.db, q));
  assert.match(text('Wombat'), /Garden plan \| found inside: Wombat photo/);
  assert.match(text('Bilby'), /Bilby photo \| in: (Garden plan, Diary|Diary, Garden plan)/);
});

test('the list of items to add leaves out groups, and still offers a photo that is in another note', (t) => {
  const vault = openVault(t);
  fill(vault);
  const nodes = vault.db.db.prepare('SELECT * FROM nodes').all();
  const local = { nodes, placements: listPlacements(vault.db, { limit: 2000 }) };
  const offered = listExistingToAdd(local, 'diary').map((n) => n.id);
  assert.ok(offered.includes('photo'));
  assert.ok(!offered.includes('sketch') && !offered.includes('inner'));
});

test('on the real screen a piece is one line under its note, and pressing it opens the note there', async (t) => {
  const fx = await openRealScreen(t);
  fx.repo.createNode({ id: 'pic', ...element('media', 'Wombat photo') }, byUser);
  fx.repo.createPlacement({ id: 'jobs>pic', parent_id: 'jobs', child_id: 'pic' }, byUser);
  await fx.ws.load();
  const input = fx.all().find((el) => /tk-search-input/.test(el.className));
  const chips = () => fx.all().filter((el) => /tk-search-hit-chip/.test(el.className));
  input.value = 'wombat';
  input.oninput();
  assert.deepEqual(
    chips().map((el) => el._text),
    ['jobs (note, in garden) · Found inside: Wombat photo'],
  );
  await fx.click(chips()[0]);
  const at = (id) => fx.all().find((el) => el.dataset.nodeId === id);
  assert.ok(at('jobs').classList.contains('is-root'));
  assert.ok(at('pic').classList.contains('is-selected'));
});
