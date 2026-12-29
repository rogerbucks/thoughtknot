// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { buildBackupLaunchdPlist, runDualTierBackup } from '../src/backup-cli.mjs';
import { EnvKeyProvider, PrivateKeyRing } from '../src/key-ring.mjs';
import { migrateLegacyVault } from '../src/legacy-migrate.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { createStudioServer } from '../src/server.mjs';
import { openPrivateDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { verifyVaultBackup } from '../src/vault-backup.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const TEST_KEY = crypto.randomBytes(32).toString('hex');

function listJsonFiles(dir, { exclude = new Set() } = {}) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.json') && !exclude.has(ent.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function callTool(mcp, id, name, args = {}) {
  return mcp.handleRequest({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

test('computeMissionDerived computes cashflow waterfall, crunch months, net equity, expiring contracts, proof registry, and 5-lens atlas', () => {
  const now = new Date('2026-12-01T00:00:00.000Z');
  const stores = {
    strategic_goals: [{ id: 'sg-1', title: 'Resilience' }],
    outcomes: [{ id: 'out-1', title: 'Runway Stable', strategic_goal_id: 'sg-1' }],
    outcome_specs: [
      { id: 'sp-1', title: 'Cash Floor', kind: 'required', threshold: '>= 0', status: 'watch' },
      { id: 'sp-2', title: 'Stretch Buffer', kind: 'desired', status: 'ok' },
    ],
    goals: [{ id: 'g-1', title: 'Close Deal', outcome_id: 'out-1', owner: 'p-1', depends_on: ['out-1'] }],
    recurring_items: [{ id: 'rec-1', title: 'Monthly Review' }],
    schedule: [{ id: 'sch-1', title: 'Gate Alpha', date: '2027-02-15', kind: 'gate', goal_id: 'g-1' }],
    assets: [
      { id: 'a-cash', title: 'Everyday Cash', category: 'Bank Cash', gross_value: 10000, debt: 0, liquid: true },
      { id: 'a-prop', title: 'Home', category: 'Property', gross_value: 500000, debt: 300000, liquid: false },
    ],
    spend_ongoing: [
      { id: 'ong-1', title: 'Rent', cadence: 'monthly', amount: 3000 },
      { id: 'inc-1', title: 'Salary', direction: 'inflow', cadence: 'monthly', amount: 2000 },
    ],
    spend_one_off: [{ id: 'oo-1', title: 'Laptop Upgrade', month: '2027-02', amount: 9000 }],
    contracts: [
      { id: 'c-soon', title: 'Cloud Plan', end_date: '2027-01-20' },
      { id: 'c-later', title: 'Office Lease', end_date: '2028-06-01' },
    ],
    people: [{ id: 'p-1', name: 'Alex' }],
    risks: [{ id: 'r-1', title: 'Runway Dip', goal_id: 'g-1' }],
    issues: [{ id: 'i-1', title: 'Delayed Invoice', goal_id: 'g-1' }],
    situations: [
      { id: 's-1', title: 'Transition', active: true },
      { id: 's-2', title: 'Archived Mode', status: 'dormant' },
    ],
  };

  const d = computeMissionDerived(stores, { now, horizonMonths: 12 });
  assert.equal(d.assets.totals.gross, 510000);
  assert.equal(d.assets.totals.debt, 300000);
  assert.equal(d.assets.totals.net_equity, 210000);
  assert.equal(d.assets.liquid_cash, 10000);

  // Month 0 (2026-12): 10000 - 1000 = 9000; 2027-01: 8000; 2027-02: 8000 - 1000 - 9000 = -2000 (crunch!).
  const base = d.spend_plan.monthly_by_scenario.base;
  assert.equal(base[0].closing_cash, 9000);
  assert.equal(base[2].month, '2027-02');
  assert.equal(base[2].closing_cash, -2000);
  assert.equal(base[2].crunch, true);
  assert.equal(base[2].events.length, 1);
  assert.ok(d.spend_plan.crunch_months.includes('2027-02'));
  assert.equal(d.spend_plan.cash_waterfall.liquid_today_aud, 10000);
  assert.equal(d.spend_12m.ongoing_annual, 36000);

  assert.deepEqual(
    d.contracts.expiring_soon.map((c) => c.id),
    ['c-soon'],
  );
  assert.equal(d.outcome_specs_summary.required_count, 1);
  assert.equal(d.outcome_specs_summary.desired_count, 1);
  assert.equal(d.situations.active.length, 1);
  assert.equal(d.situations.all.length, 2);
  assert.equal(d.lenses.risks.length, 1);
  assert.equal(d.lenses.issues.length, 1);
  assert.equal(d.lenses.dependencies.length, 1);
  assert.ok(d.lenses.cashflow_gates.some((g) => g.id === 'sch-1'));
  assert.ok(d.lenses.cashflow_gates.some((g) => g.id === 'crunch-2027-02'));
  assert.equal(d.lenses.scenario_assumptions.length, 3);
  assert.equal(d.lenses.project_tolerances.length, 1);
  assert.equal(d.schedule.milestones.length, 1);
  assert.equal(d.people.items.length, 1);

  for (const k of ['kpi-net-equity', 'kpi-cash-floor', 'kpi-ongoing-spend', 'kpi-one-off-spend']) {
    assert.ok(d.proof_registry[k], `Missing proof_registry.${k}`);
  }
  assert.deepEqual(Object.keys(d.connection_atlas.lenses).sort(), ['money', 'people', 'rhythm', 'risk', 'strategy']);
});

test('SqliteVaultStore provides CRUD, FTS5 search, Confirm gate, watchers, and Tier 1 lock/zeroize with zero .json records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-svs-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: TEST_KEY });
  const store = new SqliteVaultStore(dir, { coordinator, autoLockMs: 0 });
  try {
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 'main',
      record: { name: 'Main Topic', rev: 1 },
      source: 'host',
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'n-1',
      record: { topic: 'main', name: 'Solar Battery Notes', note: 'LFP chemistry benchmark', rev: 1 },
      source: 'page',
    });
    store.save({
      zone: 'research',
      collection: 'recipes',
      id: 'w-1',
      record: { topic: 'main', kind: 'watcher', name: 'Security Watch', enabled: true, rev: 1 },
      source: 'host',
    });

    // FTS5 search returns matching record shape.
    const hits = store.search('research', 'chemistry');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].collection, 'items');
    assert.equal(hits[0].record_id, 'n-1');

    // Human-only Confirm gate queues official promotion and requires matching digest.
    const queued = store.save({
      zone: 'research',
      collection: 'items',
      id: 'n-1',
      record: { topic: 'main', name: 'Solar Battery Notes', trust_status: 'official', rev: 2 },
      source: 'page',
    });
    assert.equal(queued.status, 'confirm_required');
    assert.equal(store.listPendingConfirms().length, 1);
    const resolved = store.resolveConfirm(queued.confirmId, 'confirm', { expectedDigest: queued.proposedDigest });
    assert.equal(resolved.status, 'saved');
    assert.equal(store.get('research', 'items', 'n-1').trust_status, 'official');

    // Tier 1 unlock -> write -> lock -> fail-closed + sidecars zeroized.
    store.keyRing.init('tier1-sqlite-vault-passphrase-14');
    store.save({
      zone: 'private',
      collection: 'topics',
      id: 'priv-t',
      record: { name: 'Private Estate Topic', rev: 1 },
      source: 'host',
    });
    assert.equal(store.get('private', 'topics', 'priv-t').name, 'Private Estate Topic');
    store.lockPrivate();
    assert.equal(store.summary('private').locked, true);
    assert.throws(() => store.get('private', 'topics', 'priv-t'));
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite-wal')), false);
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite-shm')), false);

    // Zero .json files written under research/ or private/ (only .vault-key.json metadata).
    assert.deepEqual(listJsonFiles(path.join(dir, 'research')), []);
    assert.deepEqual(listJsonFiles(path.join(dir, 'private'), { exclude: new Set(['.vault-key.json']) }), []);
  } finally {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Full migration -> single research.sqlite boot (no :8788, no JSON) serves snapshot, lists, watchers, and backups', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-e2e-sc-'));
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-e2e-cfg-'));
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });

  // Seed legacy JSON vault.
  const legacy = new VaultStore(dir, { autoLockMs: 0 });
  legacy.save({
    zone: 'research',
    collection: 'topics',
    id: 'ops',
    record: { name: 'Operations', rev: 1 },
    source: 'host',
  });
  legacy.save({
    zone: 'research',
    collection: 'items',
    id: 'item-1',
    record: { topic: 'ops', name: 'Cutover Checklist', rev: 1 },
    source: 'host',
  });
  legacy.save({
    zone: 'research',
    collection: 'recipes',
    id: 'watch-ops',
    record: { topic: 'ops', kind: 'watcher', name: 'Ops Advisory Watch', enabled: true, rev: 1 },
    source: 'host',
  });
  legacy.close();

  const missionStores = {
    now: [{ itemId: 'now-1', etag: 'e1', payload: { title: 'Verify cutover', topic: 'ops' } }],
    assets: [
      {
        itemId: 'a-1',
        etag: 'e2',
        payload: { title: 'Operating Cash', category: 'Bank Cash', gross_value: 25000, debt: 0, liquid: true },
      },
    ],
    spend_ongoing: [{ itemId: 'ong-1', etag: 'e3', payload: { title: 'Hosting', cadence: 'monthly', amount: 500 } }],
  };

  await migrateLegacyVault({ vaultRoot: dir, keyProvider, missionStores, dryRun: false });
  assert.equal(fs.existsSync(path.join(dir, 'research', 'topics')), false);
  assert.equal(fs.existsSync(path.join(dir, 'research.sqlite')), true);

  const settingsStore = new AppSettingsStore({ configDir: cfgDir });
  const { server, store } = createStudioServer({
    vaultRoot: dir,
    configDir: cfgDir,
    settingsStore,
    researchKeyHex: TEST_KEY,
    dbPollMs: 0,
  });
  const mcp = createStudioMcpHandler({ vaultRoot: dir, settingsStore, researchKeyHex: TEST_KEY });
  try {
    assert.equal(store.isSqliteBacked, true);
    const snap = (await callTool(mcp, 1, 'thoughtknot_app_snapshot')).result.structuredContent;
    assert.equal(snap.sqlcipherConnected, true);
    assert.equal(snap.derived.assets.totals.net_equity, 25000);
    assert.ok(Array.isArray(snap.derived.spend_plan.monthly_by_scenario.base));
    assert.equal(snap.counts.now, 1);
    assert.equal(snap.counts.topics, 1);
    assert.equal(snap.counts.watchers, 1);

    const nowList = (await callTool(mcp, 2, 'thoughtknot_list', { collection: 'now' })).result.structuredContent;
    assert.equal(nowList.count, 1);
    assert.equal(nowList.records[0].title, 'Verify cutover');

    const topicsList = (await callTool(mcp, 3, 'thoughtknot_list', { collection: 'topics' })).result.structuredContent;
    assert.equal(topicsList.count, 1);

    const watchersList = (await callTool(mcp, 4, 'thoughtknot_list_watchers')).result.structuredContent;
    assert.equal(watchersList.watchers.length, 1);
    assert.equal(watchersList.watchers[0].id, 'watch-ops');

    const bkp = await callTool(mcp, 5, 'thoughtknot_backup_now');
    assert.equal(bkp.result.isError, undefined);
    assert.equal(bkp.result.structuredContent.backupStatus.count, 1);
  } finally {
    mcp.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('Coordinator fails closed when research.sqlite exists and key is invalid or unavailable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-failclosed-'));
  try {
    const c1 = new StudioSqliteCoordinator({ vaultRoot: dir, keyHex: TEST_KEY });
    c1.close();
    assert.equal(fs.existsSync(path.join(dir, 'research.sqlite')), true);

    const wrongKey = crypto.randomBytes(32).toString('hex');
    assert.throws(() => new StudioSqliteCoordinator({ vaultRoot: dir, keyHex: wrongKey }), /Failed to open encrypted/);
    assert.throws(
      () =>
        new StudioSqliteCoordinator({
          vaultRoot: dir,
          env: { THOUGHTKNOT_DISABLE_KEYCHAIN: '1' },
        }),
      /no Tier 2 key provider/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backup-cli backs up both tiers, prunes beyond --keep per tier, and renders LaunchAgent plist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkpcli-'));
  const backupRoot = path.join(dir, 'backups');
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });
  try {
    const c = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
    c.researchRepo.createNode({ id: 'r1', role: 'element', kind: 'note', title: 'Research Row', topic: 'main' });
    c.close();

    const privDir = path.join(dir, 'private');
    fs.mkdirSync(privDir, { recursive: true, mode: 0o700 });
    const kr = new PrivateKeyRing(privDir, { autoLockMs: 0 });
    kr.init('backup-cli-tier1-passphrase-14');
    const pDb = openPrivateDb({ dbPath: path.join(dir, 'private.sqlite'), keyRing: kr, ownerRole: 'server' });
    pDb.close();

    for (let i = 0; i < 4; i += 1) {
      const now = new Date(`2026-12-0${i + 1}T00:00:00.000Z`);
      const out = runDualTierBackup({ vaultRoot: dir, backupRoot, keep: 2, keyProvider, now });
      assert.equal(out.results.research.skipped, undefined);
      assert.equal(out.results.private.lockedCiphertextBackup, true);
      if (i >= 2) {
        assert.equal(out.pruned.research.length, 1);
        assert.equal(out.pruned.private.length, 1);
      }
    }
    const rSnaps = fs.readdirSync(backupRoot).filter((n) => n.startsWith('research-'));
    const pSnaps = fs.readdirSync(backupRoot).filter((n) => n.startsWith('private-'));
    assert.equal(rSnaps.length, 2);
    assert.equal(pSnaps.length, 2);
    assert.equal(verifyVaultBackup(path.join(backupRoot, rSnaps[0]), { keyProvider }).verified, true);
    assert.equal(verifyVaultBackup(path.join(backupRoot, pSnaps[0]), { keyRing: kr }).verified, true);

    const plist = buildBackupLaunchdPlist({ vaultRoot: dir, keep: 30, intervalSeconds: 21600 });
    assert.ok(plist.includes('<key>Label</key><string>com.thoughtknot.backup</string>'));
    assert.ok(plist.includes('<key>StartInterval</key><integer>21600</integer>'));
    assert.ok(plist.includes('<string>--once</string>'));
    assert.ok(plist.includes('<string>30</string>'));
    kr.lock();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
