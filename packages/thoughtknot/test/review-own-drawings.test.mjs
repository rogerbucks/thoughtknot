// Requirements: #3337
// What the user draws on a note is theirs, so its link does not wait in Review. An assistant's does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { updateEdge } from '../src/core-repo-crud.mjs';
import { createObjectAttachedInk } from '../src/core-repo-multimedia-ink.mjs';
import { start } from './folder-load-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const YOU = { actorKind: 'human', actorId: 'user', source: 'web' };
const AI = { actorKind: 'ai', actorId: 'made-up', source: 'mcp_core' };

test('your own drawing does not wait in Review, and one that an assistant made or changed does', async (t) => {
  const app = await start(t);
  const repo = app.srv.coordinator.researchRepo;
  const page = { window: { ...PAGE_WORDS } };
  vm.runInNewContext(fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8'), page);
  const waiting = () => {
    const relations = app.srv.store.list('research', 'relations');
    const { needsCheck } = page.window.__TK_REVIEW_INBOX__.computeInboxSummary({ relations });
    return Array.from(needsCheck, ({ rec }) => rec.id);
  };
  const beds = repo.createNode({ role: 'element', kind: 'note', title: 'Garden beds', topic: 'garden' }, YOU).id;
  const draw = (ctx, more = {}) => {
    const strokes = [{ path_json: [[0, 0], [9, 9]], color: '#000000', width: 2 }]; // prettier-ignore
    return createObjectAttachedInk(repo.studioDb, repo, { target_id: beds, strokes, ...more }, ctx).edge;
  };
  const own = draw(YOU);
  assert.deepEqual(waiting(), []);
  // Undo and Redo give it another version, and it is still the user's.
  const again = updateEdge(repo.studioDb, own.id, own.rev, { anchor_space: 'container' }, YOU);
  assert.deepEqual(waiting(), []);
  const theirs = draw(AI);
  assert.deepEqual(waiting(), [theirs.id]);
  updateEdge(repo.studioDb, own.id, again.rev, { anchor_space: 'element' }, AI);
  assert.deepEqual(waiting().sort(), [own.id, theirs.id].sort());
  // An assistant can add a line to a drawing of the user's and leave its link alone.
  const shared = draw(YOU);
  draw(YOU, { ink_node_id: shared.from_id });
  assert.ok(!waiting().includes(shared.id));
  draw(AI, { ink_node_id: shared.from_id });
  assert.ok(waiting().includes(shared.id));
  // The app in the browser and in Antigravity draws with the tools of the window, under its name.
  for (const actorId of ['app-window', 'app-window/:signed-in', 'app-window/mac']) {
    assert.ok(!waiting().includes(draw({ ...AI, actorId }).id), actorId);
  }
});
