// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { fileURLToPath } from 'node:url';
import { buildTextBlockSpans, queryVault, readPrivateQuarantine, readProposals, runIntake } from '../src/intake.mjs';
import { OmlxClient } from '../src/omlx-client.mjs';
import { createStudioServer } from '../src/server.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const INTAKE_CLI = path.resolve(THIS_DIR, '..', 'src', 'intake.mjs');

// Minimal valid 1x1 transparent PNG.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const TINY_WAV = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([36, 0, 0, 0]),
  Buffer.from('WAVEfmt ', 'ascii'),
  Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x80, 0x3e, 0, 0, 2, 0, 16, 0]),
  Buffer.from('data', 'ascii'),
  Buffer.from([0, 0, 0, 0]),
]);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'ascii');

function makeTempVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-intake-'));
}

function drop(vaultRoot, zone, name, content) {
  const dir = path.join(vaultRoot, zone, 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  fs.writeFileSync(target, content);
  return target;
}

test('sketch PNG with mock OCR produces region_box spans and non-destructive not-checked proposals', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(dir, 'research', 'whiteboard-flow.png', TINY_PNG);

    const summary = await runIntake(store, {
      zone: 'research',
      ocrMode: 'mock',
      goalIds: ['goal-05'],
    });
    assert.equal(summary.ingested, 1);
    assert.equal(summary.proposals_written, 1);
    assert.equal(summary.quarantined, 0);

    const itemSummary = summary.items[0];
    assert.equal(itemSummary.trust_status, 'not checked');
    assert.equal(itemSummary.ocr_status, 'proposed');

    const record = store.get('research', 'items', itemSummary.id);
    assert.equal(record.trust_status, 'not checked');
    assert.deepEqual(record.classification.goal_ids, ['goal-05']);
    assert.equal(record.spans.length, 2);
    assert.equal(record.spans[0].type, 'region_box');
    assert.equal(record.spans[0].trust_status, 'not checked');
    assert.ok(record.representations.original.startsWith('media/'));
    assert.ok(record.representations.proposals.startsWith('proposals/'));

    // Proposal JSON exists on disk, is non-destructive, and stays "not checked".
    const proposals = readProposals(store, 'research', itemSummary.id);
    assert.equal(proposals.trust_status, 'not checked');
    assert.equal(proposals.applied, false);
    assert.equal(proposals.model, 'mock-vision-v1');
    assert.ok(proposals.suggestions.ocr_text.includes('whiteboard flow'));
    assert.equal(proposals.suggestions.regions.length, 2);

    // Search finds OCR text inside studio.sqlite (never collides with index.sqlite).
    const hit = queryVault(store, { zone: 'research', query: 'whiteboard', goalId: 'goal-05' });
    assert.equal(hit.count, 1);
    assert.equal(hit.results[0].citations[0].type, 'region_box');
    assert.equal(fs.existsSync(path.join(dir, 'research', '.cache', 'thoughtknot.sqlite')), true);
    assert.equal(fs.existsSync(path.join(dir, 'research', '.cache', 'index.sqlite')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('markdown note yields text_block_range spans with excerpt_sha256, audio queues stt_status pending, PDF stores cleanly', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    const mdContent =
      '# Architecture Brief\nUnify intake into Studio.\n\nSecond block line one.\nSecond block line two.\n';
    drop(dir, 'research', 'brief.md', mdContent);
    drop(dir, 'research', 'memo.wav', TINY_WAV);
    drop(dir, 'research', 'spec.pdf', TINY_PDF);

    const summary = await runIntake(store, { zone: 'research', ocrMode: 'none', goalIds: ['goal-03'] });
    assert.equal(summary.ingested, 3);

    const mdEntry = summary.items.find((i) => i.original_filename === 'brief.md');
    const mdRec = store.get('research', 'items', mdEntry.id);
    assert.equal(mdRec.spans.length, 2);
    assert.equal(mdRec.spans[0].type, 'text_block_range');
    assert.equal(mdRec.spans[0].start_line, 1);
    assert.equal(mdRec.spans[0].end_line, 2);
    const expectedHash = crypto
      .createHash('sha256')
      .update('# Architecture Brief\nUnify intake into Studio.')
      .digest('hex');
    assert.equal(mdRec.spans[0].excerpt_sha256, expectedHash);
    assert.equal(mdRec.spans[1].start_line, 4);
    assert.equal(mdRec.spans[1].end_line, 5);

    const wavEntry = summary.items.find((i) => i.original_filename === 'memo.wav');
    const wavRec = store.get('research', 'items', wavEntry.id);
    assert.equal(wavRec.properties.intake.stt_status, 'pending');
    assert.equal(wavRec.trust_status, 'not checked');

    const pdfEntry = summary.items.find((i) => i.original_filename === 'spec.pdf');
    const pdfRec = store.get('research', 'items', pdfEntry.id);
    assert.equal(pdfRec.properties.intake.kind, 'pdf');
    assert.equal(pdfRec.properties.intake.extract_status, 'pending');

    // Direct buildTextBlockSpans helper check.
    const helper = buildTextBlockSpans('alpha\nbeta\n\ngamma', { sourceFile: 'notes/a.md', sha256: 'a'.repeat(64) });
    assert.equal(helper.spans.length, 2);
    assert.equal(helper.lineCount, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SHA-256 deduplication skips duplicate notes across sweeps without duplicating records', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    const text = 'Unique intake note for deduplication verification.\n';
    drop(dir, 'research', 'first.md', text);
    const s1 = await runIntake(store, { zone: 'research' });
    assert.equal(s1.ingested, 1);

    drop(dir, 'research', 'second-copy.md', text);
    const s2 = await runIntake(store, { zone: 'research' });
    assert.equal(s2.ingested, 0);
    assert.equal(s2.duplicates, 1);
    assert.equal(s2.items[0].status, 'duplicate');
    assert.equal(store.list('research', 'items').length, 1);
    assert.ok(fs.existsSync(path.join(dir, 'research', s2.items[0].moved_to)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('files that go missing while an item is being saved are put back', async (t) => {
  const dir = makeTempVault();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new VaultStore(dir);
  drop(dir, 'research', 'first.md', 'A note whose file is removed by another window.\n');
  const save = store.save.bind(store);
  t.mock.method(store, 'save', (request) => {
    if (request.collection === 'items') fs.rmSync(path.join(dir, 'research', 'notes'), { recursive: true });
    return save(request);
  });
  assert.equal((await runIntake(store, { zone: 'research' })).ingested, 1);
  const [item] = store.list('research', 'items');
  const { original } = item.representations;
  assert.ok(fs.existsSync(path.join(dir, 'research', original)));
});

test('fail-closed quarantine blocks unsupported, oversized, spoofed, and zone-mismatched files without indexing', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(dir, 'research', 'script.sh', '#!/bin/sh\necho hi\n');
    drop(dir, 'research', 'spoof.png', Buffer.from('not really a png file'));
    drop(dir, 'research', 'too-big.txt', 'x'.repeat(200));
    drop(dir, 'research', 'secret-note.md', '---\nprivacy_tier: tier1_private\n---\nKeep out of research.\n');
    drop(dir, 'research', 'bad-svg.svg', '<svg><script>alert(1)</script></svg>');
    drop(dir, 'research', 'empty.md', '');

    const summary = await runIntake(store, { zone: 'research', maxBytes: 120 });
    assert.equal(summary.ingested, 0);
    assert.equal(summary.quarantined, 6);

    const byName = Object.fromEntries(summary.items.map((it) => [it.original_filename, it]));
    assert.equal(byName['script.sh'].reason, 'unsupported_type');
    assert.equal(byName['spoof.png'].reason, 'invalid_content');
    assert.equal(byName['too-big.txt'].reason, 'oversized');
    assert.equal(byName['secret-note.md'].reason, 'zone_mismatch');
    assert.equal(byName['bad-svg.svg'].reason, 'invalid_content');
    assert.equal(byName['empty.md'].reason, 'empty_file');

    for (const item of summary.items) {
      const reportPath = path.join(dir, 'research', item.report_file);
      assert.equal(fs.existsSync(reportPath), true);
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      assert.equal(report.trust_status, 'not checked');
      assert.equal(report.reason, item.reason);
      // Report must not leak note contents.
      assert.equal(JSON.stringify(report).includes('Keep out of research'), false);
    }

    assert.equal(store.list('research', 'items').length, 0);
    assert.equal(queryVault(store, { zone: 'research', query: 'Keep out' }).count, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('private zone refuses locked access, seals records/assets/proposals, and keeps zero plaintext SQLite on disk', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    drop(dir, 'private', 'ledger.md', '---\nprivacy_tier: tier1_private\n---\nPrivate ledger balance 554433.\n');
    drop(dir, 'private', 'diagram.png', TINY_PNG);

    // Locked-on-boot refusal.
    await assert.rejects(
      () => runIntake(store, { zone: 'private' }),
      (err) => err.code === 'locked',
    );

    store.keyRing.init('strong-private-vault-passphrase');
    const summary = await runIntake(store, { zone: 'private', ocrMode: 'mock', goalIds: ['goal-p1'] });
    assert.equal(summary.ingested, 2);
    assert.equal(summary.proposals_written, 1);

    // Inbox is cleared of plaintext originals.
    const remaining = fs.readdirSync(path.join(dir, 'private', 'inbox')).filter((n) => !n.startsWith('_'));
    assert.deepEqual(remaining, []);

    // Record, asset, and proposals are AES-256-GCM sealed on disk with zero plaintext leakage.
    const mdItem = summary.items.find((i) => i.original_filename === 'ledger.md');
    const recOnDisk = fs.readFileSync(path.join(dir, 'private', 'items', `${mdItem.id}.sealed.json`), 'utf8');
    assert.equal(recOnDisk.includes('554433'), false);
    assert.equal(recOnDisk.includes('aes-256-gcm'), true);

    const assetOnDisk = fs.readFileSync(path.join(dir, 'private', mdItem.source_file), 'utf8');
    assert.equal(assetOnDisk.includes('554433'), false);

    const imgItem = summary.items.find((i) => i.original_filename === 'diagram.png');
    const propOnDisk = fs.readFileSync(path.join(dir, 'private', imgItem.proposals), 'utf8');
    assert.equal(propOnDisk.includes('Mock OCR'), false);
    const decodedProp = readProposals(store, 'private', imgItem.id);
    assert.equal(decodedProp.trust_status, 'not checked');

    // In-memory FTS5 works and creates zero private/.cache directory.
    const recall = queryVault(store, { zone: 'private', query: '554433', goalId: 'goal-p1' });
    assert.equal(recall.count, 1);
    assert.equal(recall.index_storage, ':memory:');
    assert.equal(fs.existsSync(path.join(dir, 'private', '.cache')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('omlx egress guard blocks remote endpoints without leaking sketch payloads', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(dir, 'research', 'egress-check.png', TINY_PNG);
    let called = false;
    const remoteOmlx = new OmlxClient({
      baseUrl: 'https://remote.example.com/v1',
      visionModel: 'remote-v1',
      fetchImpl: async () => {
        called = true;
        throw new Error('Should never be called');
      },
    });
    const summary = await runIntake(store, { zone: 'research', ocrMode: 'omlx', omlxClient: remoteOmlx });
    assert.equal(called, false);
    assert.equal(summary.ingested, 1);
    assert.equal(summary.proposals_written, 0);
    assert.equal(summary.items[0].ocr_status, 'failed');
    const rec = store.get('research', 'items', summary.items[0].id);
    assert.equal(rec.properties.intake.ocr_error_code, 'egress_blocked');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI supports --once --json and cited --query --goal --json recall via studio.sqlite', () => {
  const dir = makeTempVault();
  const env = { ...process.env, THOUGHTKNOT_RESEARCH_KEY: 'ab'.repeat(32) };
  try {
    new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'cli', env }).close();
    drop(dir, 'research', 'cli-note.md', '# CLI Recall\nUnified studio sqlite citation test.\n');
    const intakeOut = execFileSync(
      process.execPath,
      [INTAKE_CLI, '--vault', dir, '--zone', 'research', '--once', '--goal', 'goal-07', '--json'],
      { encoding: 'utf8', env },
    );
    const parsedIntake = JSON.parse(intakeOut);
    assert.equal(parsedIntake.ingested, 1);

    const queryOut = execFileSync(
      process.execPath,
      [INTAKE_CLI, '--vault', dir, '--zone', 'research', '--query', 'citation', '--goal', 'goal-07', '--json'],
      { encoding: 'utf8', env },
    );
    const parsedQuery = JSON.parse(queryOut);
    assert.equal(parsedQuery.count, 1);
    assert.equal(parsedQuery.index_storage, 'research.sqlite');
    assert.equal(parsedQuery.results[0].citations[0].type, 'text_block_range');
    assert.equal(parsedQuery.results[0].trust_status, 'not checked');

    // Private CLI refuses cleanly when passphrase env var is missing.
    let failed = false;
    try {
      execFileSync(process.execPath, [INTAKE_CLI, '--vault', dir, '--zone', 'private', '--once'], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, THOUGHTKNOT_VAULT_PASSPHRASE: '' },
      });
    } catch (err) {
      failed = err.status === 2;
    }
    assert.equal(failed, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quarantine refuses symlinks without following targets and HTTP intake route requires session + CSRF', async () => {
  const dir = makeTempVault();
  const outsideFile = path.join(dir, 'outside-target.md');
  fs.writeFileSync(outsideFile, 'Outside secret that must never be indexed.\n');
  const { server, accessSecret } = createStudioServer({
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    autoLockMs: 0,
  });

  const dispatch = ({ method = 'GET', url = '/', headers = {}, body } = {}) =>
    new Promise((resolve) => {
      const raw = body === undefined ? '' : JSON.stringify(body);
      const req = Readable.from(raw ? [Buffer.from(raw, 'utf8')] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: 'localhost:8787', ...headers };
      const res = new EventEmitter();
      res.statusCode = 200;
      res.headers = {};
      const chunks = [];
      res.writeHead = (code, hdrs = {}) => {
        res.statusCode = code;
        res.headers = { ...res.headers, ...hdrs };
        return res;
      };
      res.write = (c) => {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c), 'utf8'));
        return true;
      };
      res.end = (c) => {
        if (c) res.write(c);
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) });
      };
      server.emit('request', req, res);
    });

  try {
    const inboxDir = path.join(dir, 'research', 'inbox');
    fs.mkdirSync(inboxDir, { recursive: true });
    fs.symlinkSync(outsideFile, path.join(inboxDir, 'link.md'));
    fs.writeFileSync(path.join(inboxDir, 'http-sketch.png'), TINY_PNG);

    // Unauthenticated caller cannot trigger intake.
    assert.equal((await dispatch({ method: 'POST', url: '/api/zones/research/intake/run', body: {} })).status, 403);

    const login = await dispatch({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const { csrf } = login.json();

    // Missing CSRF is rejected.
    assert.equal(
      (await dispatch({ method: 'POST', url: '/api/zones/research/intake/run', headers: { cookie }, body: {} })).status,
      403,
    );

    const runRes = await dispatch({
      method: 'POST',
      url: '/api/zones/research/intake/run',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: { ocrMode: 'mock', goalIds: ['goal-http'] },
    });
    assert.equal(runRes.status, 200);
    const payload = runRes.json();
    assert.equal(payload.ingested, 1);
    assert.equal(payload.quarantined, 1);
    assert.equal(payload.proposals_written, 1);
    const linkItem = payload.items.find((i) => i.original_filename === 'link.md');
    assert.equal(linkItem.reason, 'symlink_refused');
    assert.equal(fs.existsSync(outsideFile), true);

    // Non-object JSON body is rejected cleanly with HTTP 400.
    const badBody = await dispatch({
      method: 'POST',
      url: '/api/zones/research/intake/run',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: null,
    });
    assert.equal(badBody.status, 400);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('concurrent runIntake calls serialise cleanly without deleting committed assets or proposals', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(dir, 'research', 'concurrent-sketch.png', TINY_PNG);

    const [a, b] = await Promise.all([
      runIntake(store, { zone: 'research', ocrMode: 'mock' }),
      runIntake(store, { zone: 'research', ocrMode: 'mock' }),
    ]);

    assert.equal(a.ingested + b.ingested, 1);
    assert.equal(a.quarantined + b.quarantined, 0);
    const ingested = [...a.items, ...b.items].find((i) => i.status === 'ingested');
    assert.ok(ingested);
    assert.equal(fs.existsSync(path.join(dir, 'research', ingested.source_file)), true);
    assert.equal(fs.existsSync(path.join(dir, 'research', ingested.proposals)), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('private media filenames are opaque SHA-256 hashes and private quarantine entries are sealed on disk', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    store.keyRing.init('strong-private-vault-passphrase');
    const preInbox = path.join(dir, 'private', 'inbox');
    fs.mkdirSync(preInbox, { recursive: true, mode: 0o755 });
    fs.chmodSync(preInbox, 0o755);

    const secretNote = '---\nprivacy_tier: tier1_private\n---\nOpaque filename check 778899.\n';
    const expectedSha = crypto.createHash('sha256').update(secretNote).digest('hex');
    drop(dir, 'private', 'very-sensitive-client-name.md', secretNote);
    drop(
      dir,
      'private',
      'wrong-zone-secret-name.md',
      '---\nprivacy_tier: tier2_research\n---\nDo not leak this text.\n',
    );

    const summary = await runIntake(store, { zone: 'private' });
    assert.equal(summary.ingested, 1);
    assert.equal(summary.quarantined, 1);

    // Pre-existing private inbox dir was tightened to 0700.
    assert.equal(fs.statSync(preInbox).mode & 0o777, 0o700);

    // Media filename is strictly <sha256>.sealed.json with zero filename stem leak.
    const okItem = summary.items.find((i) => i.status === 'ingested');
    assert.equal(okItem.source_file, `media/${expectedSha}.sealed.json`);
    const mediaFiles = fs.readdirSync(path.join(dir, 'private', 'media'));
    assert.deepEqual(mediaFiles, [`${expectedSha}.sealed.json`]);

    // Quarantined entry is AES-256-GCM sealed on disk with zero plaintext name/content.
    const qItem = summary.items.find((i) => i.status === 'quarantined');
    assert.equal(qItem.sealed, true);
    assert.equal(qItem.reason, 'zone_mismatch');
    const qDir = path.join(dir, 'private', 'inbox', '_quarantine');
    const qFiles = fs.readdirSync(qDir);
    assert.equal(qFiles.length, 1);
    assert.equal(qFiles[0].endsWith('.sealed.json'), true);
    assert.equal(qFiles[0].includes('wrong-zone-secret-name'), false);
    const qRaw = fs.readFileSync(path.join(qDir, qFiles[0]), 'utf8');
    assert.equal(qRaw.includes('Do not leak this text'), false);
    assert.equal(qRaw.includes('wrong-zone-secret-name'), false);
    assert.equal(qRaw.includes('aes-256-gcm'), true);

    const decoded = readPrivateQuarantine(store, qItem.quarantined_id);
    assert.equal(decoded.original_filename, 'wrong-zone-secret-name.md');
    assert.equal(decoded.reason, 'zone_mismatch');
    assert.equal(
      Buffer.from(decoded.payload_base64, 'base64').toString('utf8').includes('Do not leak this text'),
      true,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('UTF-8 BOM frontmatter zone mismatch and bidi/variation-selector hidden chars are quarantined', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(dir, 'research', 'bom-secret.md', '\uFEFF---\nprivacy_tier: tier1_private\n---\nBOM bypass attempt.\n');
    drop(dir, 'research', 'bidi.md', 'Safe text \u202Ereversed\u202C.\n');
    drop(dir, 'research', 'vs-smuggle.md', 'Normal\u{E0101}text.\n');
    drop(dir, 'research', 'tag-smuggle.md', 'Hidden\u{E0001}tag.\n');

    const summary = await runIntake(store, { zone: 'research' });
    assert.equal(summary.ingested, 0);
    assert.equal(summary.quarantined, 4);

    const byName = Object.fromEntries(summary.items.map((it) => [it.original_filename, it]));
    assert.equal(byName['bom-secret.md'].reason, 'zone_mismatch');
    assert.equal(byName['bidi.md'].reason, 'hidden_unicode_chars');
    assert.equal(byName['vs-smuggle.md'].reason, 'hidden_unicode_chars');
    assert.equal(byName['tag-smuggle.md'].reason, 'hidden_unicode_chars');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
