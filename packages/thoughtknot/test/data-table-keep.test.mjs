// Cells of a data table that are typed and not saved yet are still there after the page was closed (#3542), on the real
// routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openData, settle } from './data-table-fixture.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const down = () => {
  throw new TypeError('Failed to fetch');
};
const noChanges = (_method, url) => {
  if (url.includes('/data/change')) throw Object.assign(new Error('Not allowed here.'), { status: 403 });
};
async function until(is, what) {
  for (let n = 0; n < 60; n += 1) {
    if (await is()) return;
    await settle();
  }
  assert.fail(`never: ${what}`);
}
const keptOf = (fx) => fx.storage.kept.size;
/** The page closes: nothing that it still wants to do reaches the vault. Then it is opened again. */
async function reopen(t, fx) {
  fx.before = down;
  fx.ws.inner().kept.forget('research');
  await settle();
  const again = await openRealScreen(t, 'garden', { from: fx });
  again.drafts = () => [...again.ws.inner().local.dataTables.values()].flatMap((one) => [...one.drafts.values()]);
  again.read = async () => {
    const body = { table: fx.id };
    return (await again.api('/api/core/research/data/read', { method: 'POST', body })).rows;
  };
  return again;
}
const sign = (fx) => fx.byKey('save-sign').getAttribute('aria-label');

test('a cell that could not be sent is saved once the app is open again and the server answers', async (t) => {
  const fx = await openData(t);
  fx.before = down;
  await fx.type(0, 'Plant', 'Tulip');
  await until(() => keptOf(fx) === 1, 'it is kept');
  assert.doesNotMatch([...fx.storage.kept].flat().join(), /Tulip/, 'nothing readable is left on the disk');
  const again = await reopen(t, fx);
  await until(async () => (await again.read())[0].c_1 === 'Tulip', 'it is saved');
  await until(() => keptOf(again) === 0 && sign(again) === 'Saved', 'and let go');
});

test('a cell that was refused is still there with its reason, and is not sent by itself', async (t) => {
  const fx = await openData(t);
  fx.before = noChanges;
  await fx.type(0, 'Plant', 'Tulip');
  await until(() => keptOf(fx) === 1, 'it is kept');
  const again = await reopen(t, fx);
  await until(() => again.drafts().length === 1, 'it is back');
  const [draft] = again.drafts();
  assert.equal(draft.value, 'Tulip');
  assert.match(draft.why, /Not allowed here/);
  assert.equal((await again.read())[0].c_1, 'Rose');
  assert.equal(sign(again), 'Not saved');
  assert.equal(keptOf(again), 1);
});

test('what was still being typed in a cell waits for the user', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.cell(0, 'Plant'));
  await fx.key(fx.cell(0, 'Plant'), 'F2');
  const box = fx.box(0, 'Plant');
  box.value = 'Tul';
  box.oninput();
  await until(() => keptOf(fx) === 1, 'it is kept');
  const again = await reopen(t, fx);
  await until(() => again.drafts().length === 1, 'it is back');
  assert.match(again.drafts()[0].why, /still typing "Tul" in Plant/);
  assert.equal((await again.read())[0].c_1, 'Rose');
});

test('nothing stays kept of a cell that is saved, left as it was or let go', async (t) => {
  const fx = await openData(t);
  await fx.type(0, 'Plant', 'Tulip');
  await until(() => keptOf(fx) === 0, 'saved');
  await fx.type(0, 'Plant', 'Tulip');
  await until(() => keptOf(fx) === 0, 'left as it was');
  fx.before = noChanges;
  await fx.type(0, 'Plant', 'Lily');
  await until(() => keptOf(fx) === 1, 'refused');
  fx.before = null;
  await fx.key(fx.cell(0, 'Plant'), 'Delete');
  await until(() => keptOf(fx) === 0, 'let go');
});

test('words typed in the panel of a row are kept too', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.number(0));
  const box = fx.all().find((el) => el.dataset.k === 'data-value-1-c_1');
  box.value = 'Tul';
  box.oninput();
  await until(() => keptOf(fx) === 1, 'it is kept');
});

test('words for a table that is gone meanwhile get a line of their own', async (t) => {
  const fx = await openData(t);
  fx.before = noChanges;
  await fx.type(0, 'Plant', 'Tulip');
  await until(() => keptOf(fx) === 1, 'it is kept');
  fx.before = null;
  const { rev } = (await fx.api(`/api/core/research/nodes/${fx.id}`)).node;
  await fx.api(`/api/core/research/nodes/${fx.id}?expected_rev=${rev}`, {
    method: 'DELETE',
    body: { expected_rev: rev },
  });
  const again = await reopen(t, fx);
  const lines = () => [...again.ws.inner().local.unsaved.values()];
  await until(() => lines().length === 1, 'the line');
  assert.match(lines()[0].why, /"Plants" is no longer here/);
  assert.equal(lines()[0].title, 'Tulip');
});

test('half a date stays in its box when the table is drawn again', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.cell(0, 'Planted'));
  await fx.key(fx.cell(0, 'Planted'), 'F2');
  const box = fx.box(0, 'Planted');
  assert.equal(box.type, 'date');
  // What the browser says while only the day and the month are there.
  Object.assign(box, { value: '', validity: { badInput: true } });
  box.oninput();
  fx.ws.inner().renderStage();
  await fx.settle();
  assert.equal(fx.box(0, 'Planted'), box, 'the same box, because its words cannot be read');
  assert.equal((await fx.read())[0].c_3, '2026-03-01');
});
