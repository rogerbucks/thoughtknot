// The words that name the graph and the layers a view reads (ES§77, view_says_layer; ES§42, words_catalogue):
// view-types/view-label.ts. The words come from the catalogue, in the person's language. This is step 1 of the
// conversion. The graph card shows it since step 2, so the rule is only partly met.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addTranslation, setLanguage, SOURCE_LANGUAGE } from '../src/words.ts';
import { CORE_DIAGRAMS_ID } from '../src/core-diagrams.ts';
import { VIEW_TYPES } from '../src/view-types/view-types.ts';
import { PANEL_IDS, VIEW_LAYER_TABLE } from '../src/view-types/view-layer-table.ts';
import { cardLayerLabel, drawnViewId, layerWord, viewLabel } from '../src/view-types/view-label.ts';

afterEach(() => setLanguage(SOURCE_LANGUAGE));

describe('a view names its graph and its layers (view_says_layer)', () => {
  // proves: view_says_layer
  test('a view of things names the graph and Things', () => {
    assert.equal(viewLabel('network', 'work'), 'Graph work. Reads Things.');
    assert.equal(viewLabel('timeline', 'work'), 'Graph work. Reads Things.');
  });

  // proves: view_says_layer
  test('tab words are the block names of D-21, and Layers is not one of them', () => {
    const said = ['things', 'kinds', 'lists', 'numbers', 'questions'].map(layerWord);
    assert.deepEqual(said, ['Things', 'Kinds', 'Lists', 'Numbers', 'Questions']);
    assert.ok(!said.includes('Layers'));
  });

  // proves: view_says_layer
  test('the schema picture says Kinds and a named view says Questions', () => {
    assert.equal(viewLabel('schema', 'work'), 'Graph work. Reads Kinds.');
    assert.equal(viewLabel('named-view', 'work'), 'Graph work. Reads Questions.');
  });

  // proves: view_says_layer
  test('a mixed view names each layer and which part reads it', () => {
    assert.equal(
      viewLabel('table', 'work'),
      'Graph work. Reads Things and Numbers. Cells: Things. Calculated columns: Numbers. Totals row: Numbers.',
    );
    assert.match(viewLabel('details', 'work'), /^Graph work\. Reads Things, Kinds and Numbers\. Properties: Things\./);
  });

  // proves: view_says_layer
  test('a view that finds groups says so, so no one takes them for a written list', () => {
    assert.equal(viewLabel('grid', 'work'), 'Graph work. Reads Things. It finds its own groups.');
    assert.match(viewLabel('density', 'work'), /It shows a count of things\. It finds its own groups\.$/);
    assert.ok(!viewLabel('force', 'work').includes('finds'));
  });

  // proves: view_says_layer
  test('a view of presentation only, or one that shows another view, says so and names no layer', () => {
    assert.equal(viewLabel('board', 'work'), 'Graph work. Shows presentation only.');
    assert.equal(viewLabel('space', 'work'), 'Graph work. Reads the layers of the view it shows.');
  });

  // proves: view_says_layer
  test('a run of a process and notes from the host are not called a layer', () => {
    assert.equal(viewLabel('process-debugger', 'work'), 'Graph work. Reads a run of a process.');
    assert.equal(viewLabel('bases-graph', 'work'), 'Notes from the host, not a graph block.');
  });

  // proves: view_says_layer
  test('every view and panel in the table has a label that names the graph', () => {
    for (const id of [...Object.keys(VIEW_LAYER_TABLE), ...PANEL_IDS]) {
      const label = viewLabel(id, 'work');
      assert.ok(label.length > 0, id);
      if (id !== 'bases-graph') assert.ok(label.includes('work'), id);
    }
  });
});

describe('the label is said in the language of the catalogue (words_catalogue)', () => {
  // proves: view_says_layer
  test('a translation changes the label, and a word it leaves out is said in UK English', () => {
    addTranslation('fr', {
      'view.layer.things': 'Choses',
      'view.layer.numbers': 'Chiffres',
      'view.label.reads': 'Graphe {graph}. Lit {layers}.',
    });
    setLanguage('fr');
    assert.equal(viewLabel('network', 'work'), 'Graphe work. Lit Choses.');
    assert.equal(viewLabel('table', 'work').startsWith('Graphe work. Lit Choses et Chiffres.'), true);
    assert.match(viewLabel('table', 'work'), /Cells: Choses\./);
  });
});

/** What a card is given of its diagram, with `drawn` as the type and `now` the mark view drawn, if any. */
const shown = (drawn, now, extra = {}) => ({
  views: VIEW_TYPES.map((v) => ({ type: `${CORE_DIAGRAMS_ID}.${v}`, title: v, now: v === now })),
  choice: { drawn },
  ...extra,
});

describe('the graph card says which graph and layers it reads (view_says_layer, step 2)', () => {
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
    const card = readFileSync(new URL('../src/display/graph-view/graph-view.ts', import.meta.url), 'utf8');
    assert.equal(card.match(/spokenName\(/g).length, 1);
    const strip = readFileSync(new URL('../src/display/graph-view/type-strip.ts', import.meta.url), 'utf8');
    assert.match(strip, /createDiv\(\{ cls: 'thoughtknot-view-layers', text: layers \}\)/);
    assert.match(strip, /return layers \? `\$\{said\} \$\{layers\}` : said/);
  });
});
