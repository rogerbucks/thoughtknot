import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { queryIndex, rebuildIndex } from '../index.mjs';
import { processInbox } from '../intake.mjs';
import { isLocalEndpoint, runVisionOcr } from '../omlx-ocr.mjs';
import { validateEntity } from '../schema-validate.mjs';

const tempDirs = [];

function makeVaultRoot(zoneName) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-vault-'));
  tempDirs.push(parent);
  const root = path.join(parent, zoneName);
  fs.mkdirSync(path.join(root, 'inbox'), { recursive: true });
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ThoughtKnot headless CLI (intake + index)', () => {
  it('ingests a sketch PNG with mock OCR, writes ocr text, region_box span, and sidecar proposals', async () => {
    const root = makeVaultRoot('research');
    const sketchPath = path.join(root, 'inbox', 'architecture-sketch.png');
    fs.writeFileSync(sketchPath, Buffer.from('fake-png-bytes-sketch-1'));

    const res = await processInbox({ root, ocrMode: 'mock' });
    assert.equal(res.processed.length, 1);
    assert.equal(res.quarantined.length, 0);

    const entityAbs = path.join(root, res.processed[0].entity_file);
    const entity = JSON.parse(fs.readFileSync(entityAbs, 'utf8'));
    assert.equal(entity.kind, 'drawing');
    assert.equal(entity.control.privacy_tier, 'tier2_research');
    assert.equal(entity.classification.status, 'seed');
    assert.deepEqual(entity.classification.topics, []);
    assert.ok(entity.representations.ocr_text_file);
    assert.ok(fs.existsSync(path.join(root, entity.representations.ocr_text_file)));
    assert.equal(entity.spans[0].type, 'region_box');
    assert.equal(entity.spans[0].span_id, 'region-1');
    assert.equal(validateEntity(entity, { expectedPrivacyTier: 'tier2_research' }).valid, true);

    const proposalAbs = path.join(root, res.processed[0].proposals_file);
    const proposal = JSON.parse(fs.readFileSync(proposalAbs, 'utf8'));
    assert.equal(proposal.review_status, 'pending');
    assert.deepEqual(proposal.proposed.topics, ['sketch-ocr']);
  });

  it('ingests a markdown note with text_block_range span and excerpt_sha256', async () => {
    const root = makeVaultRoot('research');
    const noteBody = 'Line one\nLine two with topology\nLine three\n';
    fs.writeFileSync(path.join(root, 'inbox', 'field-note.md'), noteBody, 'utf8');

    const res = await processInbox({ root, ocrMode: 'none' });
    assert.equal(res.processed.length, 1);

    const entity = JSON.parse(fs.readFileSync(path.join(root, res.processed[0].entity_file), 'utf8'));
    assert.equal(entity.kind, 'note');
    assert.ok(entity.representations.markdown_body);
    assert.equal(entity.spans[0].type, 'text_block_range');
    assert.equal(entity.spans[0].start_line, 1);
    assert.equal(entity.spans[0].end_line, 4);
    assert.match(entity.spans[0].excerpt_sha256, /^[a-f0-9]{64}$/);
  });

  it('ingests audio as queued media with stt_status pending', async () => {
    const root = makeVaultRoot('research');
    fs.writeFileSync(path.join(root, 'inbox', 'voice-idea.m4a'), Buffer.from('fake-m4a-audio'));

    const res = await processInbox({ root, ocrMode: 'mock' });
    assert.equal(res.processed.length, 1);

    const entity = JSON.parse(fs.readFileSync(path.join(root, res.processed[0].entity_file), 'utf8'));
    assert.equal(entity.kind, 'media');
    assert.equal(entity.properties.intake.stt_status, 'pending');
  });

  it('fails closed into inbox/_quarantine on privacy_tier mismatch and excludes from index', async () => {
    const root = makeVaultRoot('research');
    const classification = { goal_ids: [], topics: [], status: 'seed' };
    const badEntity = {
      id: 'leaked-private-note',
      kind: 'note',
      title: 'Confidential Secret Token',
      control: {
        privacy_tier: 'tier1_private',
        created_at: '2026-12-26T00:00:00Z',
        updated_at: '2026-12-26T00:00:00Z',
        version: '1.0.0',
      },
      classification,
      properties: {},
      representations: {},
    };
    fs.writeFileSync(path.join(root, 'inbox', 'bad.json'), JSON.stringify(badEntity));

    const res = await processInbox({ root, ocrMode: 'none' });
    assert.equal(res.processed.length, 0);
    assert.equal(res.quarantined.length, 1);
    assert.ok(fs.existsSync(path.join(root, 'inbox', '_quarantine', 'bad.json')));
    assert.ok(fs.existsSync(path.join(root, 'inbox', '_quarantine', 'bad.json.quarantine.json')));
    assert.equal(fs.readdirSync(path.join(root, 'entities')).length, 0);

    const idx = rebuildIndex({ root });
    assert.equal(idx.entities_indexed, 0);
    const hits = queryIndex({ root, query: 'Confidential' });
    assert.equal(hits.count, 0);
  });

  it('blocks non-local OCR endpoints for tier1_private', async () => {
    assert.equal(isLocalEndpoint('http://127.0.0.1:8000/v1'), true);
    assert.equal(isLocalEndpoint('http://100.64.0.10:8000/v1'), true);
    assert.equal(isLocalEndpoint('http://host.example.ts.net:8000/v1'), true);
    assert.equal(isLocalEndpoint('https://api.example.com/v1'), false);

    await assert.rejects(
      () =>
        runVisionOcr('unused.png', {
          mode: 'mock',
          privacyTier: 'tier1_private',
          env: { OMLX_BASE_URL: 'https://api.example.com/v1' },
        }),
      /egress guard/i,
    );
  });

  it('keeps Tier 1 and Tier 2 FTS5 indexes strictly isolated with cited goal-scoped recall', async () => {
    const researchRoot = makeVaultRoot('research');
    const privateRoot = makeVaultRoot('private');

    fs.writeFileSync(
      path.join(researchRoot, 'inbox', 'public-design.md'),
      'Open lattice routing protocol for sketches.\n',
      'utf8',
    );
    const classification = { goal_ids: ['goal-05'], topics: ['routing'], status: 'seed' };
    fs.writeFileSync(
      path.join(researchRoot, 'inbox', 'public-design.md.entity.json'),
      JSON.stringify({
        id: 'public-design-doc',
        kind: 'note',
        title: 'Public Lattice Design',
        control: {
          privacy_tier: 'tier2_research',
          created_at: '2026-12-26T00:00:00Z',
          updated_at: '2026-12-26T00:00:00Z',
          version: '1.0.0',
        },
        classification,
        properties: {},
        representations: {},
      }),
    );

    fs.writeFileSync(
      path.join(privateRoot, 'inbox', 'bank-note.md'),
      'Lattice account balance reconciliation secret.\n',
      'utf8',
    );

    await processInbox({ root: researchRoot, ocrMode: 'none' });
    await processInbox({ root: privateRoot, ocrMode: 'none' });

    const rIdx = rebuildIndex({ root: researchRoot });
    const pIdx = rebuildIndex({ root: privateRoot });
    assert.notEqual(rIdx.index_file, pIdx.index_file);
    assert.ok(rIdx.index_file.endsWith(path.join('research', '.cache', 'index.sqlite')));
    assert.ok(pIdx.index_file.endsWith(path.join('private', '.cache', 'index.sqlite')));

    const rHits = queryIndex({ root: researchRoot, query: 'lattice', goal: 'goal-05' });
    assert.equal(rHits.count, 1);
    assert.equal(rHits.results[0].entity_id, 'public-design-doc');
    assert.equal(rHits.results[0].privacy_tier, 'tier2_research');
    assert.equal(rHits.results[0].citation.span_id, 'full-note');
    assert.equal(rHits.results[0].citation.start_line, 1);

    assert.equal(queryIndex({ root: researchRoot, query: 'reconciliation' }).count, 0);
    assert.equal(queryIndex({ root: privateRoot, query: 'reconciliation' }).count, 1);
  });

  it('deduplicates identical files by SHA-256 on re-drop', async () => {
    const root = makeVaultRoot('research');
    const content = Buffer.from('identical-research-payload');

    fs.writeFileSync(path.join(root, 'inbox', 'first.md'), content);
    const first = await processInbox({ root, ocrMode: 'none' });
    assert.equal(first.processed.length, 1);

    fs.writeFileSync(path.join(root, 'inbox', 'duplicate.md'), content);
    const second = await processInbox({ root, ocrMode: 'none' });
    assert.equal(second.processed.length, 0);
    assert.equal(second.skipped_duplicates.length, 1);
    assert.equal(second.skipped_duplicates[0].existing_id, first.processed[0].id);
    assert.equal(fs.readdirSync(path.join(root, 'entities')).length, 1);
  });
});
