// Requirements: container_layouts
// The Details panel says what an item is in plain words, and what is stored of it is closed at first (#3669).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderDetails } from '../web/note-details.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** Opens the panel for an item of the garden. */
async function openOn(t, id, given = {}) {
  const fx = await openRealScreen(t, 'garden', given);
  const target = fx.doc.createElement('div');
  const calls = [];
  const callbacks = { onAddTag: (...all) => calls.push(all) };
  const draw = () => {
    const ctx = fx.ws.inner();
    const node = ctx.local.nodes.find((one) => one.id === id) ?? null;
    renderDetails(ctx, target, node, callbacks);
    const all = fx.all(target);
    const tag = (name) => all.filter((el) => el.tagName === name);
    const words = (el) => [el, ...fx.all(el).filter((one) => one !== el)].map((one) => one._text).filter(Boolean).join(' '); // prettier-ignore
    const [names, values] = [tag('DT').map(words), tag('DD').map(words)];
    return { tag, all, words, facts: Object.fromEntries(names.map((name, i) => [name, values[i]])) };
  };
  return Object.assign(fx, { draw, calls, change: (patch) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, patch) });
}

test('an item says what it is, where it is and whether it is checked', async (t) => {
  const fx = await openOn(t, 'diary');
  const { facts, tag, words } = fx.draw();
  assert.equal(words(tag('H3')[0]), fx.repo.getNode('diary').title);
  assert.equal(facts.What, 'Note');
  assert.equal(facts.In, 'garden allotment', 'every note that it is in');
  assert.equal(facts.Check, 'Not checked yet');
  assert.match(facts.Added, /\d{4}/);
  assert.match(facts['Last changed'], /\d{4}/);
  assert.equal(facts.Linked, undefined);
});

test('a note says how many items it holds, and its links are counted', async (t) => {
  const fx = await openOn(t, 'jobs');
  fx.repo.createEdge({ from_id: 'jobs', to_id: 'diary', kind: 'relates_to' });
  await fx.ws.load();
  await rest();
  const count = fx.inside('jobs').length;
  const { facts } = fx.draw();
  assert.equal(facts.What, 'Note with items');
  assert.equal(facts.Holds, count === 0 ? 'No items yet' : `${count} ${count === 1 ? 'item' : 'items'}`);
  assert.equal(facts.Linked, '1 link or mention');
});

test('a change by an assistant and a check are told', async (t) => {
  const fx = await openOn(t, 'diary');
  fx.db.db.prepare("UPDATE nodes SET updated_by_kind = 'ai', trust_status = 'official', verified_at = ? WHERE id = 'diary'").run('2026-03-05T10:00:00Z'); // prettier-ignore
  await fx.ws.load();
  await rest();
  const { facts } = fx.draw();
  assert.match(facts['Last changed'], /, by an assistant$/);
  assert.match(facts.Check, /^Checked on .*2026/);
});

test('what is stored is closed at first, and stays open once it is opened', async (t) => {
  const fx = await openOn(t, 'diary');
  const first = fx.draw();
  assert.equal(first.tag('PRE').length, 0);
  assert.ok(!first.all.some((el) => /rev|trust_status|"id"/.test(el._text ?? '')));
  const [box] = first.tag('DETAILS');
  box.open = true;
  box.ontoggle();
  assert.match(fx.draw().tag('PRE')[0]._text, /"id": "diary"/);
});

test('a tag is added from here, and with nothing selected it says what to do', async (t) => {
  const fx = await openOn(t, 'diary');
  const input = fx.draw().all.find((el) => el.className === 'tk-tag-input');
  input.value = 'Spring jobs';
  input.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(fx.calls, [['diary', 'spring-jobs']]);
  const empty = await openOn(t, 'nothing');
  assert.equal(empty.draw().words(empty.draw().all[0]), 'Select an item to see its details.');
});

test('on a small screen the panel makes way for what is opened from it', async (t) => {
  const fx = await openOn(t, 'jobs');
  fx.repo.createEdge({ from_id: 'jobs', to_id: 'diary', kind: 'relates_to' });
  await fx.ws.load();
  await rest();
  const ctx = fx.ws.inner();
  const was = fx.doc.defaultView;
  t.after(() => (fx.doc.defaultView = was));
  for (const [innerWidth, isOpen] of [
    [1440, true],
    [390, false],
  ]) {
    fx.doc.defaultView = { ...was, innerWidth };
    ctx.setDetails(true);
    await rest();
    fx.draw()
      .all.find((el) => el.dataset.k === 'details-used')
      .onclick();
    await rest();
    assert.equal(ctx.local.detailsOpen, isOpen, `${innerWidth} px wide`);
    assert.ok(
      fx.all().some((el) => el.classList.contains('tk-nm') && !el.hidden),
      'the list is open',
    );
    ctx.screen.panels.close();
  }
});
