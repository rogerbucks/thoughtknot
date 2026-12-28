// proves: views_in_the_note
import assert from 'node:assert/strict';
import test from 'node:test';
import { PresetRegistry } from '../src/presets.mjs';
import { buildSpawnedRecord, composePage, evaluateLiveList } from '../src/publisher.mjs';

test('Publisher page engine swaps presets and wraps blocks with zero mutation to canonical content', () => {
  const registry = new PresetRegistry();
  assert.equal(registry.list().length, 4);

  // Custom user-defined preset registration works cleanly.
  registry.register({
    preset_id: 'custom-brief',
    name: 'Custom Executive Brief',
    version: '1.0.0',
    grid: { columns: 2, gap: '16px', max_width: '1100px', margin_rail: false },
    defaults: {
      prose: { span: 'half', wrap: 'around' },
      image: { span: 'float-left', width: '35%', wrap: 'around' },
    },
  });
  assert.equal(registry.get('custom-brief').name, 'Custom Executive Brief');

  const canonicalProse = Object.freeze({
    id: 'note-1',
    title: 'Mission Narrative',
    unstructured: { body_md: 'Plain narrative text that flows around floated diagrams.' },
    properties: {},
  });
  const canonicalDiagram = Object.freeze({
    id: 'img-1',
    kind: 'image',
    title: 'Architecture Diagram',
    unstructured: { asset_ref: 'blobs/arch.png' },
  });
  const canonicalRisk = Object.freeze({
    id: 'risk-1',
    title: 'Keychain backup risk',
    severity: 'high',
    trust_status: 'official',
    private_ref_id: 'priv-uuid-99',
  });

  const recordsByStore = {
    boardels: [canonicalProse, canonicalDiagram],
    risks: [canonicalRisk],
  };
  const page = { id: 'page-q1', title: 'Q1 Mission Brief', preset_id: 'magazine-brief' };
  const placements = [
    { id: 'pl-1', page: 'page-q1', at: 1, el: { c: 'boardels', id: 'img-1' } },
    { id: 'pl-2', page: 'page-q1', at: 2, el: { c: 'boardels', id: 'note-1' } },
    { id: 'pl-3', page: 'page-q1', at: 3, el: { c: 'livelists', id: 'll-high-risks' } },
    { id: 'pl-4', page: 'page-q1', at: 4, el: { c: 'risks', id: 'risk-1' } },
  ];
  const livelists = [
    { id: 'll-high-risks', title: 'High Risks', query: 'store:risks severity:high trust:official', view: 'table' },
  ];
  const annotations = [{ id: 'ann-1', store: 'risks', itemId: 'risk-1', kind: 'note', body: 'Reviewed by Roger.' }];

  // 1. Magazine Brief preset: image floats right with text wrap; table breaks full-width.
  const mag = composePage({ page, placements, livelists, recordsByStore, annotations, registry });
  assert.equal(mag.preset.preset_id, 'magazine-brief');
  assert.equal(mag.blocks[0].layout.span, 'float-right');
  assert.equal(mag.blocks[0].layout.wrap, 'around');
  assert.equal(mag.blocks[1].layout.wrap, 'around');
  assert.equal(mag.blocks[2].kind, 'livelist');
  assert.equal(mag.blocks[2].rows.length, 1);
  assert.equal(mag.blocks[2].layout.span, 'full');
  assert.equal(mag.blocks[3].privateStub.private_ref_id, 'priv-uuid-99');

  // 2. Swap to Tufte Doc preset: same canonical content flows full-width with margin rail.
  const tufte = composePage({
    page,
    placements,
    livelists,
    recordsByStore,
    annotations,
    registry,
    presetIdOverride: 'tufte-doc',
  });
  assert.equal(tufte.grid.margin_rail, true);
  assert.equal(tufte.blocks[0].layout.span, 'full');
  assert.equal(tufte.blocks[3].marginNotes.length, 1);

  // 3. LiveList query parser filters cleanly.
  assert.equal(evaluateLiveList('store:risks severity:low', recordsByStore).length, 0);
  assert.equal(evaluateLiveList('store:risks keychain', recordsByStore).length, 1);

  // 4. Spawn-and-Link keeps raw capture untouched and creates linked not-checked record.
  const spawned = buildSpawnedRecord({
    sourceStore: 'boardels',
    sourceId: 'ink-42',
    targetStore: 'goals',
    targetId: 'goal-99',
    title: 'Ship Publisher Pages',
    properties: { owner: 'Roger' },
    span: { span_id: 'sp-1', type: 'region_box', box: { x: 10, y: 20, w: 120, h: 80, unit: 'px' } },
  });
  assert.equal(spawned.record.trust_status, 'not checked');
  assert.equal(spawned.relation.kind, 'derived_from');
  assert.equal(spawned.record.spans[0].source_file, 'record:boardels/ink-42');
});
