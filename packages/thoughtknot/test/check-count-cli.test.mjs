// The count of checked notes: finds the ones to look at, prints numbers only, and changes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCheckCount } from '../src/check-count-cli.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { dumpVault } from './full-vault-fixture.mjs';

const KEY = 'c3'.repeat(32);
const MARKED = JSON.stringify({ parts: [{ text: 'Zanzibar', privacy_tier: 'Private' }] });
const CHECK = { trust_status: 'official', status: 'official', verifiedAt: '2026-12-01T00:00:00.000Z' };

test('the count sorts checks by who gave them, and leaves the vault as it was', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-count-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vault = path.join(dir, 'vault');
  const env = { THOUGHTKNOT_RESEARCH_KEY: KEY, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' };
  const count = () => runCheckCount(['--vault', vault], { env, homeDir: dir });
  assert.throws(count, /No research\.sqlite/);

  const coordinator = new StudioSqliteCoordinator({ vaultRoot: vault, ownerRole: 'cli', keyHex: KEY });
  t.after(() => coordinator.close());
  const store = new SqliteVaultStore(vault, { coordinator, disablePrivate: true });
  const { db } = coordinator.researchDb;
  const add = (id, check) =>
    store.save({
      zone: 'research',
      collection: 'items',
      id,
      record: { id, name: `Zanzibar ${id}`, topic: 'garden', rev: 1, ...check },
      source: 'host',
      confirmedByHost: true,
    });
  add('plain', {});
  add('mine', CHECK);
  add('binned', {});
  assert.match(count(), /Notes: 3, of which checked: 1\n[^]*nothing needs a look/);

  // Rows as an older app could leave them: the check is in the copy, and the history says who wrote it.
  add('older', CHECK);
  add('waiting', CHECK);
  add('kept', CHECK);
  add('unknown', CHECK);
  add('nested', { properties: { _lens_meta: CHECK } });
  db.exec("UPDATE revisions SET source = 'mcp_app' WHERE record_id = 'nested'");
  db.exec("UPDATE nodes SET trust_status = 'not checked', verified_at = NULL WHERE id IN ('older', 'waiting')");
  db.exec(
    "UPDATE revisions SET actor_kind = 'ai', trust_status = 'not checked' WHERE record_id IN ('waiting', 'kept')",
  );
  db.exec("DELETE FROM revisions WHERE record_id = 'unknown'");

  db.prepare(
    "UPDATE nodes SET properties_json = json_set(properties_json, '$.privacy_tier', 'private') WHERE title = ?",
  ).run('Zanzibar plain');
  // One in the Bin, and what the history says of a mark that is gone.
  db.prepare("UPDATE nodes SET content_json = ?, deleted_at = ? WHERE id = 'binned'").run(MARKED, CHECK.verifiedAt);
  db.prepare("UPDATE revisions SET diff_json = ? WHERE record_id = 'mine' AND op = 'insert'").run(
    JSON.stringify([{ path: '/content_json', before: MARKED, after: '{}' }]),
  );
  const before = dumpVault(db);
  const text = count();
  assert.match(text, /Notes: 7, of which checked: 3/);
  for (const line of [/^A\..*: 1$/m, /^B\..*: 2$/m, /^C\..*: 1$/m, /^D\..*: 1$/m, /^E\..*: 3 \(history 1, notes 2\)$/m])
    assert.match(text, line);
  assert.match(text, /some notes need a look/);
  assert.doesNotMatch(text, /Zanzibar|garden/);
  assert.deepEqual(dumpVault(db), before);
});
