// The note of a row of a data table on the screen (#3542), on the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openData, settle } from './data-table-fixture.mjs';

async function giveNote(fx, i = 0) {
  await fx.tap(fx.number(i));
  await fx.press('data-row-note');
  await settle();
  return (await fx.read())[i].note;
}
const strip = (fx) => fx.all().findLast((el) => el.classList.contains('tk-dt-of'));
// As the user goes back: what is open for typing is closed on the way.
const back = async (fx, id) => (await fx.ws.inner().openNote(id), await settle());

test('a row gets a note from its panel, and the note shows the values of the row', async (t) => {
  const fx = await openData(t);
  const note = await giveNote(fx, 2);
  assert.ok(note);
  assert.equal(fx.ws.getActiveContainerId(), note);
  const shown = fx.words(strip(fx));
  assert.match(shown, /A row of Plants.*Plant.*Mint.*Price.*3\.20.*1 column is empty/);
  await back(fx, fx.id);
  assert.match(fx.number(2).getAttribute('aria-label'), /has a note/);
  assert.doesNotMatch(fx.number(0).getAttribute('aria-label'), /has a note/);
  await fx.type(2, 'Plant', 'Peppermint');
  await fx.tap(fx.number(2));
  await fx.press('data-row-note');
  await settle();
  assert.equal(fx.ws.getActiveContainerId(), note);
  await fx.ws.load();
  await settle();
  assert.match(fx.words(strip(fx)), /Peppermint/);
  assert.equal((await fx.read())[2].note, note);
});

test('a row goes at once with its note, and Undo brings both back', async (t) => {
  const fx = await openData(t);
  const note = await giveNote(fx);
  await back(fx, fx.id);
  await fx.tap(fx.number(0));
  await fx.press('data-rows-off');
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Fern', 'Mint']);
  await fx.pressKey('z');
  await settle();
  assert.equal((await fx.read())[0].note, note);
});

test('when the note is in another note too, the app asks before the row or the table goes', async (t) => {
  const fx = await openData(t);
  const note = await giveNote(fx);
  await fx.api('/api/core/research/placements', { method: 'POST', body: { parent_id: 'garden', child_id: note } });
  await back(fx, fx.id);
  await fx.tap(fx.number(0));
  await fx.press('data-rows-off');
  await settle();
  assert.equal((await fx.read()).length, 3);
  assert.match(
    fx.words(fx.all().find((el) => el.classList.contains('tk-nm-data-row'))),
    /The note "Rose" is also shown in "garden"/i,
  );
  await fx.press('remove-anyway');
  await settle();
  assert.equal((await fx.read()).length, 2);
  await fx.pressKey('z');
  await settle();
  await fx.press('more');
  await fx.press('note-delete');
  await settle();
  assert.equal((await fx.read()).length, 3);
  await fx.press('remove-anyway');
  await settle();
  await assert.rejects(fx.read());
  await assert.rejects(fx.api(`/api/core/research/nodes/${note}`));
});
