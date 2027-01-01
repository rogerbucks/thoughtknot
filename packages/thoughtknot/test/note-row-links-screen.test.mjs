// A field of a note that links to rows of a data table, on the note screen (#3542).
import assert from 'node:assert/strict';
import test from 'node:test';
import { allLinks, usesOf } from '../web/note-screen-used.js';
import { openData, settle } from './data-table-fixture.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const keyed = (fx, k) => fx.all().find((el) => el.dataset?.k?.startsWith(k));
const press = async (fx, k) => {
  keyed(fx, k).onclick({ stopPropagation() {}, preventDefault() {} });
  await wait(20);
  await settle();
};
const words = (fx) => fx.all().filter((el) => el.classList?.contains('tk-f-rows')).map((el) => [el, ...fx.all(el)].map((one) => one._text).filter(Boolean).join(': ')); // prettier-ignore
const linksIn = async (fx, note = 'garden') =>
  (await fx.api('/api/core/research/data/links', { method: 'POST', body: { what: 'note', note } })).fields;

async function type(fx, text) {
  const box = keyed(fx, 'note-link-box');
  box.value = text;
  box.oninput();
  await wait(150);
  await settle();
  return box;
}

test('a link to a table is added, filled in with several rows, named and taken off', async (t) => {
  const fx = await openData(t);
  assert.deepEqual(words(fx), []);
  await press(fx, 'add-field');
  await press(fx, 'new-rows');
  await press(fx, `link-to-${fx.id}`);
  let box = await type(fx, 'ros');
  await fx.key(box, 'Enter');
  box = await type(fx, 'Thyme');
  await fx.key(box, 'Enter');
  box.onblur();
  await wait(60);
  await settle();
  assert.deepEqual(words(fx), ['Plants: Rose, Thyme']);
  assert.equal((await fx.read()).length, 4);
  assert.deepEqual(
    (await linksIn(fx))[0].links,
    [1, 4].map((row) => `tk-row:${fx.id}:${row}`),
  );

  const name = keyed(fx, 'note-link-name');
  name.value = 'Grown here';
  name.onchange();
  await wait(60);
  await settle();
  assert.deepEqual(words(fx), ['Grown here: Rose, Thyme']);
  await press(fx, 'note-link-off');
  await wait(40);
  assert.deepEqual([words(fx), await linksIn(fx)], [[], []]);
});

test('words that name no row are not saved, and leaving the box takes the name of one row', async (t) => {
  const fx = await openData(t);
  await press(fx, 'add-field');
  await press(fx, 'new-rows');
  await press(fx, `link-to-${fx.id}`);
  let box = await type(fx, 'nothing like it');
  box.onblur();
  await wait(60);
  assert.deepEqual(await linksIn(fx), []);
  box = await type(fx, 'fern');
  box.onblur();
  await wait(60);
  await settle();
  assert.deepEqual((await linksIn(fx))[0].links, [`tk-row:${fx.id}:2`]);
});

test('a field is one line on a map, and where the note is used', async (t) => {
  const fx = await openData(t);
  const set = [1, 2].map((row) => `tk-row:${fx.id}:${row}`);
  await fx.ask([{ op: 'link_note', table: fx.id, note: 'garden', name: 'Grows', set, was: [] }]);
  await fx.ws.load();
  await settle();
  const { local } = fx.ws.inner();
  const lines = allLinks(local).filter((one) => one.isField);
  assert.deepEqual(lines.map(({ from_id, to_id, column, count }) => [from_id, to_id, column, count]), [['garden', fx.id, 'Grows', 2]]); // prettier-ignore
  assert.equal(usesOf(local, 'garden').linksTo.length, 1);
});

const pick = async (fx, text) => {
  await fx.key(await type(fx, text), 'Enter');
  await settle();
};
const leave = async (fx) => {
  keyed(fx, 'note-link-box').onblur();
  await wait(60);
  await settle();
};
const start = async (fx) => {
  await press(fx, 'add-field');
  await press(fx, 'new-rows');
  await press(fx, `link-to-${fx.id}`);
};
const rowsIn = async (fx) => ((await linksIn(fx))[0]?.links ?? []).map((ref) => Number(ref.split(':').at(-1)));

test('what is picked while the last choice is on its way is saved after it', async (t) => {
  const fx = await openData(t);
  await start(fx);
  await pick(fx, 'Brand new');
  const box = keyed(fx, 'note-link-box');
  box.onblur();
  await wait(1);
  await pick(fx, 'Fern');
  await leave(fx);
  await wait(60);
  assert.equal((await rowsIn(fx)).length, 2);
  assert.equal((await fx.read()).length, 4);
  await type(fx, '');
  const [chosen] = fx.all().filter((el) => el.role === 'option' || el.getAttribute?.('role') === 'option');
  chosen.onclick({ stopPropagation() {} });
  await leave(fx);
  assert.deepEqual(await rowsIn(fx), [2]);
});

test('a choice in a panel that is opened again keeps the one that is still being saved', async (t) => {
  const fx = await openData(t);
  const set = [`tk-row:${fx.id}:1`];
  await fx.ask([{ op: 'link_note', table: fx.id, note: 'garden', name: 'Grows', set }]);
  await fx.ws.load();
  await settle();
  await wait(40);
  await press(fx, 'rows-');
  await pick(fx, 'Fern');
  keyed(fx, 'note-link-box').onblur();
  await wait(1);
  keyed(fx, 'rows-').onclick({ stopPropagation() {} });
  keyed(fx, 'rows-').onclick({ stopPropagation() {} });
  await pick(fx, 'Mint');
  await leave(fx);
  await wait(80);
  assert.deepEqual(await rowsIn(fx), [1, 2, 3]);
});
