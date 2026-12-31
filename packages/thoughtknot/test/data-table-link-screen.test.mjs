// Links between data tables on the note screen (#3542): picking a row, adding one, following a link, and the lines of a map.
import { saveCell } from '../web/data-table-save.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readTableLinks } from '../web/data-table-map.js';
import { fromPick } from '../web/data-table-pick.js';
import { allLinks } from '../web/note-screen-used.js';
import { openData, settle } from './data-table-fixture.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const keyed = (fx, k) => fx.all().find((el) => el.dataset?.k === k);
const starting = (fx, k) => fx.all().find((el) => el.dataset?.k?.startsWith(k));

/** "Plants" with a column of firms, and the table "Firms" beside it in the garden. */
async function openLinked(t, { isInNote = false, ...how } = {}) {
  let fx = null;
  const firms = { value: null };
  fx = await openData(t, { columns: [{ name: 'Plant', kind: 'text' }, { name: 'Firm', kind: 'text' }], rows: [['Rose', 'Acme'], ['Fern', 'Bolt'], ['Mint', 'Nobody']], ...how }); // prettier-ignore
  const out = await fx.ask([
    {
      op: 'create_table',
      as: 'f',
      title: 'Firms',
      ...(isInNote ? { in: 'garden' } : {}),
      columns: [{ name: 'Name' }, { name: 'Town' }],
    },
    { op: 'add_rows', table: '$f', columns: ['c_1', 'c_2'].map((id) => ({ id, kind_rev: 1 })), rows: [['Acme', 'Perth'], ['Bolt', 'Hobart'], ['Bolt', 'Darwin']] }, // prettier-ignore
  ]);
  firms.value = out.answers[0].table;
  await fx.ws.load();
  await settle();
  fx.firms = firms.value;
  fx.link = async () => {
    const change = { what: 'kind', to: 'link', to_table: fx.firms, was: 'text' };
    await fx.ask([{ op: 'change_column', table: fx.id, column: { id: 'c_2', kind_rev: 1 }, changes: [change] }]);
    await fx.ws.load();
    await settle();
  };
  fx.table = () => fx.all().find((el) => el.classList.contains('tk-dt') && el.dataset.k.startsWith(`data-${fx.id}|`));
  return fx;
}

async function edit(fx, i, text) {
  await fx.tap(fx.cell(i, 'Firm'));
  await fx.key(fx.cell(i, 'Firm'), 'F2');
  const box = fx.box(i, 'Firm');
  await settle();
  if (text !== undefined) {
    box.value = text;
    box.oninput();
    await wait(150);
    await settle();
  }
  return box;
}
const options = (fx) => fx.all(fx.table()).filter((el) => el.getAttribute?.('role') === 'option').map((el) => el.children.map((one) => one._text).join(' | ')); // prettier-ignore

test('a link shows the name of its row, and words that name no single row are marked', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  assert.deepEqual(fx.column('Firm'), ['Acme', 'Bolt', 'Nobody']);
  assert.equal(fx.cell(0, 'Firm').getAttribute('aria-invalid'), null);
  assert.match(fx.cell(1, 'Firm').title, /No row in Firms has this name, or more than one/);
});

test('typing finds the rows, two with one name say what tells them apart, and Enter takes the first', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  let box = await edit(fx, 2, 'bol');
  assert.deepEqual(options(fx), ['Bolt | Town: Hobart', 'Bolt | Town: Darwin', 'Add "bol" to Firms']);
  assert.equal(box.getAttribute('aria-expanded'), 'true');
  // It is not clear which is meant, so none of the two is chosen until the user does.
  assert.equal(box.getAttribute('aria-activedescendant'), null);
  await fx.key(box, 'ArrowDown');
  await fx.key(box, 'ArrowDown');
  await fx.key(box, 'Enter');
  assert.equal((await fx.read()).at(2).c_2, `tk-row:${fx.firms}:3`);
  box = await edit(fx, 1, 'ac');
  await fx.key(box, 'Enter');
  assert.deepEqual(fx.column('Firm'), ['Acme', 'Acme', 'Bolt']);
});

test('a name that is not there can be added, and the cell points to the new row', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  const box = await edit(fx, 2, 'Cable');
  assert.deepEqual(options(fx), ['Add "Cable" to Firms']);
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(fx.text(2, 'Firm'), 'Cable');
  assert.equal((await fx.read()).at(2).c_2, `tk-row:${fx.firms}:4`);
});

test('leaving the cell with a name that was typed links it, and words that are no name stay', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  let box = await edit(fx, 2, 'acme');
  box.onblur();
  await settle();
  assert.equal(fx.text(2, 'Firm'), 'Acme');
  box = await edit(fx, 2);
  assert.equal(options(fx).at(-1), 'Open Acme');
  await fx.key(box, 'Escape');
  assert.equal(fx.text(2, 'Firm'), 'Acme');
});

test('looking for another row and leaving keeps the link, also with Escape', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  const ref = `tk-row:${fx.firms}:1`;
  let box = await edit(fx, 0, 'bol');
  await fx.key(box, 'Escape');
  await settle();
  assert.deepEqual([fx.text(0, 'Firm'), (await fx.read()).at(0).c_2], ['Acme', ref]);
  for (const typed of ['bol', 'Bolt', 'nothing like it']) {
    box = await edit(fx, 0, typed);
    box.onblur();
    await settle();
    assert.deepEqual([fx.text(0, 'Firm'), (await fx.read()).at(0).c_2], ['Acme', ref], typed);
  }
});

test('a row with another name shows it in the other tables on the screen', async (t) => {
  const fx = await openLinked(t, { isInNote: true });
  await fx.link();
  await settle();
  const ctx = fx.ws.inner();
  const model = [...ctx.local.dataTables.values()].find(({ id }) => id === fx.firms);
  assert.ok(model, 'both tables are on the screen');
  const field = model.fields.find(({ names }) => names);
  await saveCell(ctx, model, { row: 1, field, was: 'Acme', value: 'Acme Farm' });
  await wait(60);
  await settle();
  const other = [...ctx.local.dataTables.values()].find(({ id }) => id === fx.id);
  assert.equal(other.links.get(`tk-row:${fx.firms}:1`).name, 'Acme Farm');
});

test('the panel of a row says what points to it, and leads there', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  await fx.ws.inner().openNote(fx.firms);
  await settle();
  const number = fx
    .all()
    .find((el) => el.dataset?.k?.startsWith(`data-row-${fx.firms}|`) && el.dataset.k.endsWith('|0'));
  await fx.tap(number);
  await settle();
  const use = starting(fx, `data-use-${fx.id}-1`);
  assert.ok(use);
  await fx.tap(use);
  await wait(60);
  await settle();
  assert.equal(fx.ws.inner().local.activeContainerId, fx.id);
});

test('removing a row that others use says how many first', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  await fx.ws.inner().openNote(fx.firms);
  await settle();
  await fx.tap(
    fx.all().find((el) => el.dataset?.k?.startsWith(`data-row-${fx.firms}|`) && el.dataset.k.endsWith('|0')),
  );
  await fx.tap(keyed(fx, 'data-rows-off'));
  await settle();
  const words = fx
    .all()
    .map((el) => el._text ?? '')
    .find((text) => /points to it/.test(text));
  assert.match(words, /^1 cell in "Plants" points to it/);
});

test('making a column a link asks which table, and says what matches before anything changes', async (t) => {
  const fx = await openLinked(t);
  await fx.tap(fx.head('Firm'));
  await fx.tap(keyed(fx, 'data-more'));
  await fx.tap(keyed(fx, 'data-kind-link'));
  await settle();
  await fx.tap(keyed(fx, `data-link-to-${fx.firms}`));
  await settle();
  const said = fx.all().map((el) => el._text ?? '');
  assert.ok(said.some((text) => /^1 cell matches a row of Firms/.test(text)));
  assert.ok(said.some((text) => /^1 cell has no row there, such as "Nobody"/.test(text)));
  assert.ok(said.some((text) => /^1 cell could be more than one row, such as "Bolt"/.test(text)));
  await fx.tap(keyed(fx, 'data-link-go'));
  await settle();
  assert.equal((await fx.read()).at(0).c_2, `tk-row:${fx.firms}:1`);
  // And back to a kind that reads the words.
  await fx.tap(fx.head('Firm'));
  await fx.tap(keyed(fx, 'data-more'));
  await fx.tap(keyed(fx, 'data-kind-text'));
  await settle();
  assert.deepEqual(
    (await fx.read()).map((row) => row.c_2),
    ['Acme', 'Bolt', 'Nobody'],
  );
});

test('a column that points to another table is a link between the two on a map', async (t) => {
  const fx = await openLinked(t, { isInNote: true });
  const ctx = fx.ws.inner();
  await readTableLinks(ctx, { again: true });
  assert.deepEqual(ctx.local.tableLinks.links, []);
  await fx.link();
  await settle();
  const [link] = allLinks(ctx.local).filter((one) => one.column);
  assert.deepEqual([link.from_id, link.to_id, link.kind, link.count], [fx.id, fx.firms, 'Firm', 1]);
});

test('what is saved for a box: the row that was picked, or the words', () => {
  const box = { value: ' Acme ' };
  assert.deepEqual(fromPick({ box, stored: '' }), { value: 'Acme' });
  assert.equal(fromPick({ box, stored: ' Acme ' }), null);
  assert.equal(fromPick({ box, stored: '', picked: { ref: 'x', name: 'Acme' } }).value, 'x');
});

test('where several are allowed, Enter puts one in and waits for the next, and pressing it takes it out', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  const change = { what: 'several', to: true, was: null };
  await fx.ask([{ op: 'change_column', table: fx.id, column: { id: 'c_2', kind_rev: 2 }, changes: [change] }]);
  await fx.ws.load();
  await settle();
  const ref = (...rows) => rows.map((row) => `tk-row:${fx.firms}:${row}`).join('\n');
  let box = await edit(fx, 0, 'Cable');
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(box.value, '');
  assert.deepEqual(options(fx).slice(0, 2), ['Acme | Town: Perth, press to take it out', 'Cable | press to take it out']); // prettier-ignore
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(fx.text(0, 'Firm'), 'Acme, Cable');
  assert.equal((await fx.read()).at(0).c_2, ref(1, 4));
  // The arrow keys come to those that are in it first.
  box = await edit(fx, 0);
  await fx.key(box, 'ArrowDown');
  await fx.key(box, 'Enter');
  await settle();
  await fx.key(box, 'Escape');
  await settle();
  assert.equal((await fx.read()).at(0).c_2, ref(4));
  // What was typed to find one goes with Escape, and the links stay.
  box = await edit(fx, 0, 'xyz');
  await fx.key(box, 'Escape');
  await settle();
  assert.equal((await fx.read()).at(0).c_2, ref(4));
});

/** The column of firms allows several, and the first plant has a firm and a word that is none. */
async function openSeveral(t, value) {
  const fx = await openLinked(t);
  await fx.link();
  const column = { id: 'c_2', kind_rev: 2 };
  const requests = [{ op: 'change_column', table: fx.id, column, changes: [{ what: 'several', to: true, was: null }] }];
  if (value) requests.push({ op: 'change_rows', table: fx.id, columns: [column], rows: [{ row: 1, set: [value(fx.firms)], was: [`tk-row:${fx.firms}:1`] }] }); // prettier-ignore
  await fx.ask(requests);
  await fx.ws.load();
  await settle();
  fx.first = async () => (await fx.read()).at(0).c_2.replaceAll(`tk-row:${fx.firms}:`, '#');
  fx.names = async () => (await fx.ask([{ op: 'add_rows', table: fx.firms, columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['Last']] }])).answers[0].rows[0][0] - 1; // prettier-ignore
  return fx;
}

test('a word in the cell that names no row stays when another link is put in', async (t) => {
  const fx = await openSeveral(t, (firms) => `tk-row:${firms}:1\nDune`);
  const box = await edit(fx, 0, 'Darw');
  assert.equal(box.value, 'Darw');
  await edit(fx, 0);
  const again = await edit(fx, 0, 'Cable');
  await fx.key(again, 'Enter');
  await settle();
  await fx.key(again, 'Enter');
  await settle();
  assert.equal(await fx.first(), '#1\n#4\nDune');
  assert.match(fx.cell(0, 'Firm').title, /No row in Firms is called "Dune"/);
});

test('typing a name that is in the cell already offers no second one, and part of a name is not left in it', async (t) => {
  const fx = await openSeveral(t);
  let box = await edit(fx, 0, 'acm');
  assert.deepEqual(options(fx), ['Acme | Town: Perth, press to take it out', 'Add "acm" to Firms']);
  assert.equal(box.getAttribute('aria-activedescendant'), null);
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(await fx.first(), '#1');
  box = await edit(fx, 0, 'nothing');
  box.onblur();
  await settle();
  assert.equal(await fx.first(), '#1');
  assert.equal(await fx.names(), 3);
});

test('Enter before the rows are there is about the words typed so far', async (t) => {
  const fx = await openSeveral(t);
  await fx.tap(fx.cell(2, 'Firm'));
  await fx.key(fx.cell(2, 'Firm'), 'F2');
  const box = fx.box(2, 'Firm');
  await settle();
  box.value = 'acme';
  box.oninput();
  await fx.key(box, 'Enter');
  box.value += 'cable';
  box.oninput();
  await fx.key(box, 'Enter');
  await wait(150);
  await settle();
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(fx.text(2, 'Firm'), 'Acme, cable, Nobody');
  assert.equal(await fx.names(), 4);
});

test('a word that is in the cell can be added as a row, with one link and with several', async (t) => {
  const one = await openLinked(t);
  await one.link();
  let box = await edit(one, 2);
  await one.key(box, 'ArrowDown');
  assert.deepEqual(options(one), ['Add "Nobody" to Firms']);
  await one.key(box, 'Enter');
  await settle();
  assert.equal((await one.read()).at(2).c_2, `tk-row:${one.firms}:4`);
  const fx = await openSeveral(t, (firms) => `tk-row:${firms}:1\nDune`);
  box = await edit(fx, 0);
  const add = fx.all(fx.table()).find((el) => el.getAttribute?.('role') === 'option' && el.children[0]._text?.startsWith('Add "Dune"')); // prettier-ignore
  add.onclick({ stopPropagation() {} });
  await settle();
  await fx.key(box, 'Enter');
  await settle();
  assert.equal(await fx.first(), '#1\n#4');
});

test('a row that is added from the panel of a row is asked for once, also when the box is left after it', async (t) => {
  const fx = await openLinked(t);
  await fx.link();
  const ctx = fx.ws.inner();
  const { api } = ctx;
  let sent = 0;
  ctx.api = (url, how) => {
    if (url.includes('/data/change')) sent += 1;
    return api(url, how);
  };
  await fx.tap(fx.number(2));
  const box = keyed(fx, 'data-value-3-c_2');
  await fx.tap(box);
  await wait(150);
  await settle();
  const add = fx.all().find((el) => el.getAttribute?.('role') === 'option' && el.children[0]._text?.startsWith('Add '));
  add.onclick({ stopPropagation() {} });
  box.onblur?.();
  await settle();
  assert.equal(sent, 1);
  assert.equal((await fx.read()).at(2).c_2, `tk-row:${fx.firms}:4`);
});
