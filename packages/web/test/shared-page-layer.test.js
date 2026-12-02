// The shared web page says which graph and which layer each picture reads (ES§77, view_says_layer; ES§40,
// corporate_filtered_views). The words are the core's one label function, reached through the boundary.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, viewLabel } from '@thoughtknot/core';
import { makeParcel, readSetting, sharedPageLabel } from '@thoughtknot/boundary';
import { buildSite } from '../src/index.ts';

const TEXT = "# Shop\n\n```gql\n// graph: shop\n(w:Product {name: 'Widget'}),\n(g:Product {name: 'Gadget'})\n```\n";
const engine = await loadEngine();
const { setting } = readSetting({ name: 'Acme' });

describe('the shared page names the graph and layer of each picture (view_says_layer)', () => {
  // proves: view_says_layer
  test('the label is the core function for the shared page', () => {
    assert.equal(sharedPageLabel('shop'), viewLabel('shared-page', 'shop'));
    assert.equal(sharedPageLabel('shop'), 'Graph shop. Reads Questions.');
  });

  // proves: view_says_layer
  test('each picture carries the label under it, and the page keeps its picture and caption', () => {
    const { parcel } = makeParcel({ path: 'Shop.md', text: TEXT }, setting, { engine, date: '2026-12-02' });
    const page = buildSite(parcel)[0].text;
    assert.match(page, /<img src="shop\.svg" alt="Picture of the graph shop"><figcaption>shop<\/figcaption>/);
    assert.match(page, /<figcaption>shop<\/figcaption><p class="said">Graph shop\. Reads Questions\.<\/p><\/figure>/);
  });
});
