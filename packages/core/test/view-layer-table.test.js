// The table of views by layer (editor spec §77, view_says_layer; docs/design/semantic-layers-next.md, Part 2):
// view-types/view-layer-table.ts. Each view type and panel has an entry: its layers, its band, and whether it finds
// groups itself. This is step 1 of the conversion, so the rule is only partly met: no card says its layer yet.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DIAGRAM_TYPES } from '../src/style-graph.ts';
import { VIEW_TYPES } from '../src/view-types/view-types.ts';
import {
  DIAGRAM_IDS,
  PANEL_IDS,
  VIEW_BANDS,
  VIEW_BLOCKS,
  VIEW_LAYER_TABLE,
} from '../src/view-types/view-layer-table.ts';

describe('the table copies the diagram types rather than importing them (view_says_layer)', () => {
  // proves: view_says_layer
  test('its copy matches style-graph.ts, so a new diagram type cannot slip past it', () => {
    assert.deepEqual([...DIAGRAM_IDS], [...DIAGRAM_TYPES]);
  });
});

describe('every view type and panel has an entry in the table of views (view_says_layer)', () => {
  // proves: view_says_layer
  test('a mark view type with no entry fails here', () => {
    const missing = VIEW_TYPES.filter((t) => !Object.hasOwn(VIEW_LAYER_TABLE, t));
    assert.deepEqual(missing, []);
  });

  // proves: view_says_layer
  test('a diagram type or a panel with no entry fails here', () => {
    const missing = [...DIAGRAM_TYPES, ...PANEL_IDS].filter((t) => !Object.hasOwn(VIEW_LAYER_TABLE, t));
    assert.deepEqual(missing, []);
  });

  // proves: view_says_layer
  test('an entry that names no view type, diagram type or panel fails here', () => {
    const known = new Set([...VIEW_TYPES, ...DIAGRAM_TYPES, ...PANEL_IDS]);
    assert.deepEqual(
      Object.keys(VIEW_LAYER_TABLE).filter((k) => !known.has(k)),
      [],
    );
  });

  // proves: view_says_layer
  test('each entry names real layers and a real band, and its parts name layers it reads', () => {
    for (const [id, e] of Object.entries(VIEW_LAYER_TABLE)) {
      assert.ok(VIEW_BANDS.includes(e.band), `${id} band`);
      for (const l of e.layers) assert.ok(VIEW_BLOCKS.includes(l), `${id} layer ${l}`);
      for (const p of e.parts ?? []) assert.ok(e.layers.includes(p.layer), `${id} part ${p.part}`);
      // proposal, changes and editor show the lines of whichever block they come from, so they have no fixed parts
      if (e.layers.length > 1 && e.layers.length < VIEW_BLOCKS.length)
        assert.ok(e.parts?.length, `${id} marks no parts`);
    }
  });
});

describe('the table says what the design says (view_says_layer)', () => {
  // proves: view_says_layer
  test('the 15 mark views: six are screens and nine are layouts, as the owner decided on 1 Dec 2026', () => {
    const band = (b) => VIEW_TYPES.filter((t) => VIEW_LAYER_TABLE[t].band === b).sort();
    assert.deepEqual(band('screen'), ['centroid', 'density', 'grid', 'matrix', 'plan', 'treemap']);
    assert.deepEqual(band('layout'), ['arc', 'block', 'chord', 'containment', 'ego', 'force', 'hive', 'map', 'pole']);
  });

  // proves: view_says_layer
  test('the five layouts of a graph are layouts, and the timeline and table are screens', () => {
    for (const t of ['network', 'tree', 'flow', 'radial', 'lanes']) assert.equal(VIEW_LAYER_TABLE[t].band, 'layout', t);
    assert.equal(VIEW_LAYER_TABLE.timeline.band, 'screen');
    assert.equal(VIEW_LAYER_TABLE.table.band, 'screen');
    assert.equal(VIEW_LAYER_TABLE.board.band, 'screen');
  });

  // proves: view_says_layer
  test('the six mixed views have their parts marked', () => {
    assert.deepEqual(VIEW_LAYER_TABLE.table.layers, ['things', 'numbers']);
    assert.deepEqual(VIEW_LAYER_TABLE.details.layers, ['things', 'kinds', 'numbers']);
    assert.deepEqual(VIEW_LAYER_TABLE.overview.layers, ['things', 'numbers', 'questions']);
    assert.deepEqual(VIEW_LAYER_TABLE.proposal.layers, [...VIEW_BLOCKS]);
    assert.deepEqual(VIEW_LAYER_TABLE.changes.layers, [...VIEW_BLOCKS]);
    assert.deepEqual(VIEW_LAYER_TABLE.editor.layers, [...VIEW_BLOCKS]);
  });

  // proves: view_says_layer
  test('the views that work out groups for themselves are marked, and the plain layouts are not', () => {
    for (const t of ['grid', 'matrix', 'treemap', 'chord', 'hive', 'centroid', 'density', 'group-by', 'level-clouds'])
      assert.equal(VIEW_LAYER_TABLE[t].finds, true, t);
    for (const t of ['network', 'force', 'ego', 'plan', 'table', 'timeline'])
      assert.equal(VIEW_LAYER_TABLE[t].finds, false, t);
  });

  // proves: view_says_layer
  test('the schema picture reads Kinds, a named view reads Questions, and the board reads no layer', () => {
    assert.deepEqual(VIEW_LAYER_TABLE.schema.layers, ['kinds']);
    assert.deepEqual(VIEW_LAYER_TABLE['named-view'].layers, ['questions']);
    assert.deepEqual(VIEW_LAYER_TABLE.board.layers, []);
  });
});
