// The graph card says which graph and layers it reads (ES§77, view_says_layer): display/graph-view/card-layer-label.ts.
// Step 2 of the conversion: the 15 mark views, the five layouts and the timeline. The table, tool answers and the
// shared page come in later steps, so the rule is only partly met.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setLanguage, SOURCE_LANGUAGE } from '../src/words.ts';
import { CORE_DIAGRAMS_ID } from '../src/core-diagrams.ts';
import { VIEW_TYPES } from '../src/view-types/view-types.ts';
import { viewLabel } from '../src/view-types/view-label.ts';
import { cardLayerLabel, drawnViewId } from '../src/display/graph-view/card-layer-label.ts';

afterEach(() => setLanguage(SOURCE_LANGUAGE));

/** What a card is given of its diagram, with `drawn` as the type and `now` the mark view drawn, if any. */
const shown = (drawn, now, extra = {}) => ({
  views: VIEW_TYPES.map((v) => ({ type: `${CORE_DIAGRAMS_ID}.${v}`, title: v, now: v === now })),
  choice: { drawn },
  ...extra,
});

// proves: view_says_layer
test('each of the 15 mark views is labelled by the one label function', () => {
  for (const v of VIEW_TYPES) {
    assert.equal(drawnViewId(shown('network', v)), v);
    assert.equal(cardLayerLabel('work', shown('network', v)), viewLabel(v, 'work'));
    assert.match(cardLayerLabel('work', shown('network', v)), /^Graph work\. Reads Things\./);
  }
});

// proves: view_says_layer
test('the five layouts and the timeline are labelled', () => {
  for (const t of ['network', 'tree', 'flow', 'radial', 'lanes', 'timeline'])
    assert.equal(cardLayerLabel('work', shown(t)), viewLabel(t, 'work'), t);
});

// proves: view_says_layer
test('a view that finds its own groups says so, as the table says', () => {
  assert.match(cardLayerLabel('work', shown('network', 'matrix')), /It finds its own groups\.$/);
  assert.doesNotMatch(cardLayerLabel('work', shown('network', 'force')), /finds/);
});

// proves: view_says_layer
test('a table, a plug-in type and a card with no type strip are not labelled yet', () => {
  assert.equal(cardLayerLabel('work', shown('table')), undefined);
  assert.equal(cardLayerLabel('work', shown('network', undefined, { table: {} })), undefined);
  assert.equal(
    cardLayerLabel('work', shown('network', undefined, { choice: { drawn: 'network', plugin: {} } })),
    undefined,
  );
  assert.equal(cardLayerLabel('work', undefined), undefined);
});

// proves: view_says_layer
test('the card shows the label in its bar and in its spoken name, from one shared call', () => {
  const src = readFileSync(new URL('../src/display/graph-view/graph-view.ts', import.meta.url), 'utf8');
  assert.equal(src.match(/cardLayerLabel\(/g).length, 1);
  assert.match(src, /createDiv\(\{ cls: 'thoughtknot-view-layers', text: layers \}\)/);
  assert.match(src, /word\('drawing\.of'[\s\S]{0,200}?layers,/);
});
