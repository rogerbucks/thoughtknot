// A vault with a user and an assistant in it, for the tests of baselines, the review and the history.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { windowPass } from '../src/app-window.mjs';
import { showPlaces } from '../src/baseline-places.mjs';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { writingAs } from '../src/who-writes.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
export const KEY = 'c3'.repeat(32);
export const ME = { actorKind: 'human', actorId: 'human', source: 'host', now: new Date().toISOString(), txId: 'me' };
export const lastStep = (db) => db.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
export const user = (fn) => writingAs({ kind: 'owner' }, fn);

export function openVault(t, name = 'vault') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-base-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultRoot = path.join(dir, name);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex: KEY });
  t.after(() => coordinator.close());
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: path.join(dir, 'config') });
  const handler = createStudioMcpHandler({ vaultRoot, store, coordinator, settingsStore });
  const [db, repo] = [coordinator.researchDb, coordinator.researchRepo];
  const tool = async (name, args) =>
    (await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
      .result;
  const rpc = (method, params, how) => handler.handleRequest({ jsonrpc: '2.0', id: 1, method, params }, how);
  const ask = (method, at, body, more) => tool('thoughtknot_core_request', { method, path: at, body, ...more });
  /** A change of the words by an assistant. */
  const change = async (id, patch) => {
    const out = await ask('PATCH', `/nodes/${id}`, { expected_rev: repo.getNode(id).rev, patch });
    assert.ok(out.structuredContent.ok, JSON.stringify(out));
  };
  const add = (id, more = {}) =>
    user(() =>
      repo.createNode({
        id,
        role: 'container',
        kind: 'note',
        topic: 'garden',
        title: id,
        content_json: { kind: 'note', name: id, note: `${id} at first` },
        ...more,
      }),
    );
  const put = (parent, child, order = 0) =>
    user(() =>
      repo.createPlacement({ id: `p-${parent}-${child}`, parent_id: parent, child_id: child, order_idx: order }),
    );
  const tick = (...ids) =>
    user(() => {
      const items = ids
        .map((id) => withFingerprint(repo.getNode(id)))
        .map(({ id, fingerprint }) => ({ id, fingerprint }));
      assert.deepEqual(checkItems(db, { noteId: ids[0], items }).changed, []);
    });
  const type = (id, title) => user(() => repo.updateNode(id, repo.getNode(id).rev, { title }));
  const show = (note, kept) => showPlaces(db, { places: [{ note, kept }] }).places[0];
  const says = (note, kept) => {
    const place = show(note, kept);
    return place.state === 'gone' ? 'gone' : [place.node.title, ...place.items.map((one) => one.node.title)].join(', ');
  };
  return {
    vaultRoot,
    store,
    coordinator,
    rpc,
    db,
    repo,
    tool,
    ask,
    change,
    add,
    put,
    tick,
    type,
    show,
    says,
    pass: () => windowPass(settingsStore.configDir),
  };
}

const box = { min_x: 0, min_y: 0, max_x: 1, max_y: 1 };
const path_json = [
  [0, 0],
  [1, 1],
];
export const stroke = (id) => ({ stroke_id: id, ink_node_id: 'sketch', seq: 1, path_json, color: 'red', ...box });
