// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildInkRegionSpan, selectStrokesInBox } from '../src/ink-region.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { VaultStore } from '../src/vault-store.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

test('Ink lasso region selection isolates only circled strokes and emits a valid region_box span', () => {
  const boardels = [
    {
      id: 'ink-1',
      kind: 'ink',
      pts: [
        [10, 10],
        [40, 45],
      ],
    },
    {
      id: 'ink-2',
      kind: 'ink',
      pts: [
        [300, 300],
        [360, 340],
      ],
    },
    { id: 'note-1', kind: 'note', text: 'Not ink' },
  ];
  const selected = selectStrokesInBox(boardels, { x: 0, y: 0, w: 80, h: 80 });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, 'ink-1');

  const cropped = buildInkRegionSpan(selected, { spanId: 'lasso-1', pad: 10 });
  assert.equal(cropped.span.type, 'region_box');
  assert.equal(cropped.span.source_file, 'record:boardels/ink-1');
  assert.equal(cropped.span.box.x, 0);
  assert.equal(cropped.span.box.w, 50);
});

test('Studio MCP composes Publisher pages across presets and drafts Mission items strictly from official research as not checked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-mission-'));
  try {
    const store = new VaultStore(dir);
    // Seed one official finding, one unchecked guess, one open question, and one Publisher page.
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'find-official',
      record: {
        id: 'find-official',
        topic: 'mission-alpha',
        name: 'SQLCipher AES-256 verified',
        note: 'Confirmed with Homebrew sqlcipher 4.22.0',
        trust_status: 'official',
        verifiedAt: '2026-12-28T05:00:00Z',
      },
      source: 'restore',
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'find-guess',
      record: {
        id: 'find-guess',
        topic: 'mission-alpha',
        name: 'Unverified rumour',
        trust_status: 'not checked',
      },
      source: 'ai',
    });
    store.save({
      zone: 'research',
      collection: 'questions',
      id: 'q-backup',
      record: {
        id: 'q-backup',
        topic: 'mission-alpha',
        question: 'How fast is Arq encrypted backup?',
        priority: 'high',
      },
      source: 'ai',
    });
    store.save({
      zone: 'research',
      collection: 'pages',
      id: 'page-brief',
      record: { id: 'page-brief', topic: 'mission-alpha', title: 'Alpha Brief', preset_id: 'tufte-doc' },
      source: 'page',
    });
    store.save({
      zone: 'research',
      collection: 'placements',
      id: 'pl-1',
      record: {
        id: 'pl-1',
        topic: 'mission-alpha',
        page: 'page-brief',
        at: 1,
        el: { c: 'items', id: 'find-official' },
      },
      source: 'page',
    });

    const { handleRequest } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'no-studio-config.json'),
    });

    // 1. Draft mission from research: only the official finding becomes a goal; all drafted records are "not checked".
    const drafted = await handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_draft_mission', arguments: { topic: 'mission-alpha', save: true } },
    });
    assert.equal(drafted.result.isError, undefined);
    const out = drafted.result.structuredContent;
    assert.equal(out.sourceOfficialCount, 1);
    assert.equal(out.goals.length, 1);
    assert.equal(out.goals[0].trust_status, 'not checked');
    assert.equal(out.risks.length, 1);
    assert.equal(out.risks[0].trust_status, 'not checked');
    assert.equal(out.relations.length, 2);

    // 2. Compose Publisher page with preset override ("magazine-brief") without mutating stored page preset.
    const composed = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_compose_page', arguments: { pageId: 'page-brief', presetId: 'magazine-brief' } },
    });
    assert.equal(composed.result.isError, undefined);
    assert.equal(composed.result.structuredContent.preset.preset_id, 'magazine-brief');
    assert.equal(composed.result.structuredContent.blocks.length, 1);
    assert.equal(store.get('research', 'pages', 'page-brief').preset_id, 'tufte-doc');

    // 3. Refuses private zone on new tools.
    const priv = await handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_draft_mission', arguments: { zone: 'private', topic: 'mission-alpha' } },
    });
    assert.equal(priv.error.code, -32602);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
