// Cited vault recall, inbox watcher, and CLI entry point for ThoughtKnot intake.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal, isPlainObject, tierForZone } from './schema.mjs';
import { resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { VaultStore } from './vault-store.mjs';
import { DEFAULT_COLLECTION, DEFAULT_MAX_FILE_BYTES, DEFAULT_TOPIC, shouldSkipEntry } from './intake-validate.mjs';

export function queryVault(store, { zone = 'research', query, goalId = null, collection = null, limit = 25 } = {}) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (typeof query !== 'string' || !query.trim()) throw new Refusal('schema', 'Query text must not be empty.');
  const hits = store.search(zone, query, { collection, goalId, limit, everyMatch: true });
  const results = hits.map((hit) => {
    const rec = store.get(zone, hit.collection, hit.record_id);
    const spans = Array.isArray(rec?.spans) ? rec.spans : [];
    return {
      collection: hit.collection,
      record_id: hit.record_id,
      title: hit.title,
      topic: hit.topic,
      trust_status: rec?.trust_status || hit.status || 'not checked',
      rank: hit.rank,
      snippet: hit.snippet,
      goal_ids: Array.isArray(rec?.classification?.goal_ids) ? rec.classification.goal_ids : [],
      representations: isPlainObject(rec?.representations) ? rec.representations : {},
      proposals: rec?.representations?.proposals || null,
      citations: spans.map((s) => ({
        span_id: s.span_id,
        type: s.type,
        source_file: s.source_file,
        ...(s.type === 'text_block_range'
          ? {
              ...(s.page !== undefined ? { page: s.page } : {}),
              start_line: s.start_line,
              end_line: s.end_line,
              excerpt_sha256: s.excerpt_sha256,
            }
          : {}),
        ...(s.type === 'region_box' ? { page: s.page ?? 1, box: s.box, label: s.label || null } : {}),
        ...(s.type === 'card_block' ? { block_id: s.block_id } : {}),
      })),
    };
  });
  return {
    zone,
    query,
    goal_id: goalId || null,
    index_storage: zone === 'private' ? ':memory:' : path.posix.join('research', '.cache', 'thoughtknot.sqlite'),
    count: results.length,
    results,
  };
}

export function createWatchInbox(runIntakeFn) {
  return function watchInbox(
    store,
    { zone = 'research', debounceMs = 250, onSweep = null, onError = null, ...intakeOpts } = {},
  ) {
    tierForZone(zone);
    if (zone === 'private') store.keyRing.requireKey();
    const inboxDir = path.join(store.zoneDir(zone), 'inbox');
    fs.mkdirSync(inboxDir, { recursive: true, mode: zone === 'private' ? 0o700 : 0o755 });
    let closed = false;
    let running = false;
    let pending = false;
    let timer = null;
    const trigger = async () => {
      if (closed) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      try {
        const res = await runIntakeFn(store, { zone, ...intakeOpts });
        if (onSweep) onSweep(res);
      } catch (err) {
        if (onError) onError(err);
      } finally {
        running = false;
        if (pending && !closed) {
          pending = false;
          schedule();
        }
      }
    };
    const schedule = () => {
      if (closed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void trigger();
      }, debounceMs);
    };
    const watcher = fs.watch(inboxDir, (_event, filename) => {
      if (filename && shouldSkipEntry(String(filename))) return;
      schedule();
    });
    const ready = trigger();
    return {
      ready,
      stop() {
        closed = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        watcher.close();
      },
    };
  };
}

function parseArgs(argv) {
  const opts = {
    vault: resolveDefaultVaultRoot(os.homedir()),
    zone: 'research',
    collection: DEFAULT_COLLECTION,
    topic: DEFAULT_TOPIC,
    goalIds: [],
    ocrMode: 'none',
    mode: 'once',
    json: false,
    limit: 25,
    maxBytes: DEFAULT_MAX_FILE_BYTES,
    debounceMs: 250,
    passphraseEnv: 'THOUGHTKNOT_VAULT_PASSPHRASE',
    initPrivate: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--vault') opts.vault = argv[++i];
    else if (arg === '--zone') opts.zone = argv[++i];
    else if (arg === '--collection') opts.collection = argv[++i];
    else if (arg === '--topic') opts.topic = argv[++i];
    else if (arg === '--goal') opts.goalIds.push(argv[++i]);
    else if (arg === '--ocr-mode') opts.ocrMode = argv[++i];
    else if (arg === '--once') opts.mode = 'once';
    else if (arg === '--watch') opts.mode = 'watch';
    else if (arg === '--query') {
      opts.query = argv[++i];
      opts.mode = 'query';
    } else if (arg === '--limit') opts.limit = Number(argv[++i]);
    else if (arg === '--max-bytes') opts.maxBytes = Number(argv[++i]);
    else if (arg === '--debounce-ms') opts.debounceMs = Number(argv[++i]);
    else if (arg === '--passphrase-env') opts.passphraseEnv = argv[++i];
    else if (arg === '--init-private') opts.initPrivate = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Refusal('schema', `Unknown option: ${arg}`);
  }
  return opts;
}

function formatTextResult(data, mode) {
  if (mode === 'query') {
    if (data.results.length === 0) return `No matches in ${data.zone} for "${data.query}".`;
    const lines = [`${data.count} match(es) in ${data.zone} (${data.index_storage}):`];
    for (const r of data.results) {
      const cites = r.citations.map((c) => {
        if (c.type === 'text_block_range') {
          const pageSuffix = c.page !== undefined ? `#p${c.page}` : '';
          return `${c.source_file}${pageSuffix}:${c.start_line}-${c.end_line}`;
        }
        if (c.type === 'region_box') return `${c.source_file}#p${c.page}(${c.box.x},${c.box.y},${c.box.w},${c.box.h})`;
        return c.source_file;
      });
      lines.push(`- [${r.collection}/${r.record_id}] ${r.title} (${r.trust_status})`);
      if (r.snippet) lines.push(`  ${r.snippet}`);
      if (cites.length > 0) lines.push(`  cite: ${cites.join(', ')}`);
      if (r.proposals) lines.push(`  proposals: ${r.proposals}`);
    }
    return lines.join('\n');
  }
  return `Intake (${data.zone}): scanned=${data.scanned} ingested=${data.ingested} duplicates=${data.duplicates} quarantined=${data.quarantined} proposals=${data.proposals_written}`;
}

export async function runIntakeCli(argv, { runIntake, watchInbox }) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.error(
      'Usage: node src/intake.mjs [--vault <dir>] [--zone research|private] [--once|--watch] [--ocr-mode none|mock|omlx] [--topic <id>] [--goal <id>] [--json]\n' +
        '       node src/intake.mjs [--vault <dir>] [--zone research|private] --query "<text>" [--goal <id>] [--limit <n>] [--json]',
    );
    return 0;
  }
  tierForZone(opts.zone);
  try {
    assertCliSetupReady({ vaultRoot: opts.vault, configDir: resolveConfigDir() });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const store = new VaultStore(opts.vault, { autoLockMs: opts.mode === 'watch' ? 0 : 30 * 60 * 1000 });
  const coordinator =
    opts.zone === 'research' ? new StudioSqliteCoordinator({ vaultRoot: opts.vault, ownerRole: 'cli' }) : null;
  const unsubSync = coordinator
    ? store.onChange((evt) => {
        if (evt.zone === 'research') coordinator.mirrorVaultChange(evt, store);
      })
    : null;
  if (opts.zone === 'private') {
    const pass = process.env[opts.passphraseEnv];
    if (!pass) {
      console.error('Private zone intake requires the configured vault unlock environment variable.');
      return 2;
    }
    if (!store.keyRing.isInitialised()) {
      if (!opts.initPrivate) {
        console.error('Private vault is not initialised. Initialise it in ThoughtKnot first or pass --init-private.');
        return 2;
      }
      store.keyRing.init(pass);
    } else {
      store.keyRing.unlockWithPassphrase(pass);
    }
  }
  try {
    if (opts.mode === 'query') {
      const result = queryVault(store, {
        zone: opts.zone,
        query: opts.query,
        goalId: opts.goalIds[0] || null,
        limit: opts.limit,
      });
      console.log(opts.json ? JSON.stringify(result, null, 2) : formatTextResult(result, 'query'));
      return 0;
    }
    if (opts.mode === 'watch') {
      const ctl = watchInbox(store, {
        zone: opts.zone,
        collection: opts.collection,
        topic: opts.topic,
        goalIds: opts.goalIds,
        ocrMode: opts.ocrMode,
        maxBytes: opts.maxBytes,
        debounceMs: opts.debounceMs,
        onSweep: (res) => console.log(opts.json ? JSON.stringify(res) : formatTextResult(res, 'once')),
        onError: (err) => console.error(`Intake watch error: ${err instanceof Error ? err.message : String(err)}`),
      });
      await ctl.ready;
      await new Promise((resolve) => {
        const stop = () => {
          ctl.stop();
          resolve();
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      });
      return 0;
    }
    const result = await runIntake(store, {
      zone: opts.zone,
      collection: opts.collection,
      topic: opts.topic,
      goalIds: opts.goalIds,
      ocrMode: opts.ocrMode,
      maxBytes: opts.maxBytes,
    });
    console.log(opts.json ? JSON.stringify(result, null, 2) : formatTextResult(result, 'once'));
    return 0;
  } finally {
    unsubSync?.();
    coordinator?.close();
    store.lockPrivate();
    store.close();
  }
}
