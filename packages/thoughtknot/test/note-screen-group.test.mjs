// Requirements: container_layouts
// Titled groups, pressed on the real screen: adding and naming one, how it shows, turning a note into one and back,
// and taking one apart (#3366).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
const addGroup = async (fx) => {
  await fx.press('add');
  await fx.press('add-group');
  await wait();
  return fx.repo.getNode(listPlacements(fx.db, { parentId: 'garden' }).at(-1).child_id);
};
const headingOf = (fx, title) =>
  fx.all().find((el) => el.classList.contains('tk-container-title') && el.textContent === title);
const convert = (fx, id, to) =>
  fx.api('/api/core/research/groups/convert?by=device-of-the-mac', {
    method: 'POST',
    body: { id, to, expected_rev: fx.repo.getNode(id).rev },
  });
/** garden > steps (a group) > seeds. */
async function withGroup(t, more) {
  const fx = await open(t, 'garden', more);
  fx.repo.createNode({ id: 'steps', role: 'container', kind: 'section', title: 'First steps', topic: 'garden' });
  fx.repo.createPlacement({ id: 'g1', parent_id: 'garden', child_id: 'steps', order_idx: 8 });
  fx.repo.createPlacement({ id: 'g2', parent_id: 'steps', child_id: 'seeds', order_idx: 0 });
  await fx.ws.load();
  return fx;
}

test('Add has a group, which is ready to be named and runs across the note', async (t) => {
  const fx = await open(t);
  const group = await addGroup(fx);
  assert.deepEqual([group.kind, group.role, group.title], ['section', 'container', 'New group']);
  assert.equal(listPlacements(fx.db, { parentId: 'garden' }).at(-1).col_span, 4);
  const heading = headingOf(fx, 'New group');
  assert.equal(fx.doc.activeElement, heading);
  heading.textContent = 'This week';
  heading.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await wait(30);
  assert.equal(fx.repo.getNode(group.id).title, 'This week');
});

test('a group is a heading with no box, and its own words show under it', async (t) => {
  const fx = await withGroup(t);
  fx.repo.updateNode('steps', 1, { content_json: { text: 'Before the frost.' } });
  await fx.ws.load();
  const frame = fx.all().find((el) => el.classList.contains('is-group'));
  assert.ok(frame.classList.contains('chrome-unbounded'));
  const heading = headingOf(fx, 'First steps');
  assert.deepEqual([heading.tagName.toLowerCase(), heading.getAttribute('aria-level')], ['h3', '3']);
  assert.ok(fx.all(frame).some((el) => /Before the frost/.test(el._text || '')));
});

test('pressing a group selects it, from the keyboard too, and Open opens it', async (t) => {
  const fx = await withGroup(t);
  const heading = headingOf(fx, 'First steps');
  assert.notEqual(heading.contentEditable, 'plaintext-only', 'the first press only selects');
  heading.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(fx.byKey('title').textContent, 'garden');
  assert.equal(heading.contentEditable, 'plaintext-only');
  await fx.press('item-open');
  assert.equal(fx.byKey('title').textContent, 'First steps');
});

test('a note is made a group and back from its menu, and each can be undone', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-to-group');
  assert.equal(fx.repo.getNode('diary').kind, 'section');
  assert.match(fx.said(), /"diary" is now a group\. Its words, links and check stay/);
  await fx.press('item-to-note');
  assert.deepEqual([fx.repo.getNode('diary').kind, fx.repo.getNode('diary').role], ['note', 'element']);
  await fx.click(fx.toastButton('Undo'));
  assert.equal(fx.repo.getNode('diary').kind, 'section');
});

test('the open note can be made a group, a photo can not, and an assistant is not offered it', async (t) => {
  const fx = await open(t, 'jobs');
  fx.repo.createNode({ id: 'photo', role: 'element', kind: 'media', title: 'Photo', topic: 'garden' });
  fx.repo.createPlacement({ id: 'p', parent_id: 'jobs', child_id: 'photo', order_idx: 9 });
  await fx.ws.load();
  await fx.select('photo');
  assert.equal(fx.byKey('item-to-group'), undefined);
  await fx.press('note-to-group');
  assert.equal(fx.repo.getNode('jobs').kind, 'section');

  const ai = await withGroup(t, { assistant: true });
  await ai.select('diary');
  assert.ok(ai.byKey('item-used'));
  assert.equal(ai.byKey('item-to-group'), undefined);
});

test('a group with items says Ungroup and moves them up, and an empty one says Delete', async (t) => {
  const fx = await withGroup(t);
  await fx.select('steps');
  assert.equal(fx.byKey('item-bar-delete').getAttribute('aria-label'), 'Ungroup');
  await fx.press('item-bar-delete');
  assert.match(fx.said(), /Ungrouped "First steps"\. What was in it is now in "garden"/);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'seeds']);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('steps'), ['seeds']);
  const empty = await addGroup(fx);
  assert.equal(empty.title, 'New group');
  assert.equal(fx.byKey('item-bar-delete').getAttribute('aria-label'), 'Delete');
});

test('a group in two notes says so before it is taken apart', async (t) => {
  const fx = await withGroup(t);
  fx.repo.createPlacement({ id: 'g3', parent_id: 'allotment', child_id: 'steps', order_idx: 8 });
  await fx.ws.load();
  await fx.select('steps');
  await fx.press('item-bar-delete');
  assert.match(fx.panel('remove'), /Ungroup everywhere.*it is in 2 notes/s);
  await fx.press('ask-delete');
  assert.deepEqual(fx.inside('allotment').sort(), ['diary', 'seeds']);
});

test('an item that shows in the note and in a group is taken out of the one that was pressed', async (t) => {
  const fx = await withGroup(t);
  fx.repo.createPlacement({ id: 'g4', parent_id: 'steps', child_id: 'diary', order_idx: 1 });
  await fx.ws.load();
  const [, inGroup] = fx.all().filter((el) => el.dataset.nodeId === 'diary');
  await fx.pressOn(inGroup);
  assert.ok(inGroup.classList.contains('is-selected'));
  assert.match(fx.panel('item'), /Take out of "First steps"/);
  await fx.press('item-bar-delete');
  assert.match(fx.panel('remove'), /Take out of "First steps"/);
  await fx.press('item-take-out');
  assert.deepEqual([fx.inside('steps'), fx.inside('garden')], [['seeds'], ['jobs', 'diary', 'steps']]);
  assert.equal((await convert(fx, 'steps', 'note')).node.kind, 'note');
});

test('after another item is selected, Enter on the heading selects the group again', async (t) => {
  const fx = await withGroup(t);
  await fx.select('steps');
  const heading = headingOf(fx, 'First steps');
  assert.equal(heading.contentEditable, 'plaintext-only');
  await fx.select('diary');
  assert.equal(heading.contentEditable, 'inherit');
  heading.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.ok(heading.closest('.is-group').classList.contains('is-selected'));
});

test('a note from the older list is offered it, and one that the server would refuse is not', async (t) => {
  const fx = await open(t);
  const add = (id, properties_json) => {
    fx.repo.createNode({ id, role: 'element', kind: 'items', title: id, topic: 'garden', properties_json });
    fx.repo.createPlacement({ id: `p-${id}`, parent_id: 'garden', child_id: id, order_idx: 9 });
  };
  add('listed', { _legacy_collection: 'items', _legacy_id: 'listed' });
  add('loose', {});
  await fx.ws.load();
  await fx.select('loose');
  assert.equal(fx.byKey('item-to-group'), undefined);
  await fx.select('listed');
  await fx.press('item-to-group');
  assert.equal(fx.repo.getNode('listed').kind, 'section');
});

test('the title of a note inside another is saved by Enter and by Escape, and put back when it is empty', async (t) => {
  const fx = await open(t);
  const type = (text, key) => {
    const title = headingOf(fx, fx.repo.getNode('jobs').title);
    fx.doc.activeElement = title;
    title.textContent = text;
    title.onkeydown({ key, preventDefault() {}, stopPropagation() {} });
    title.onblur?.();
    return wait(30);
  };
  await type('Odd jobs', 'Enter');
  assert.equal(fx.repo.getNode('jobs').title, 'Odd jobs');
  await type('Small jobs', 'Escape');
  assert.equal(fx.repo.getNode('jobs').title, 'Small jobs');
  await type('  ', 'Enter');
  assert.ok(headingOf(fx, 'Small jobs'));
  assert.equal(fx.repo.getNode('jobs').rev, 3, 'nothing else was saved');
});

test('an item of a note inside the open one is taken out of the note it was pressed in', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement({ id: 'twice', parent_id: 'garden', child_id: 'gate', order_idx: 9 });
  await fx.ws.load();
  const inJobs = fx.all().find((el) => el.dataset.nodeId === 'gate');
  await fx.pressOn(inJobs);
  await fx.press('item-more');
  assert.match(fx.panel('item'), /Take out of "jobs"/);
  await fx.press('item-take-out');
  assert.deepEqual([fx.inside('jobs'), fx.inside('garden').includes('gate')], [['seeds'], true]);
});

test('full width is one of the sizes in a grid', async (t) => {
  const fx = await open(t);
  const make = fx.doc.createElement;
  fx.doc.createElement = (...given) => Object.assign(make(...given), { clientWidth: 1190 });
  fx.repo.updateNode('garden', 1, { default_layout: 'grid' });
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-size');
  await fx.press('size-across-12');
  const { col_span, row_span } = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'diary');
  assert.deepEqual([col_span, row_span], [4, 1]);
});

test('the /group command adds one as well', async (t) => {
  const fx = await open(t);
  await fx.press('more');
  await fx.press('more-commands');
  const find = (name) => fx.all().find((el) => el.classList.contains(name));
  const input = find('tk-slash-input');
  input.value = '/group';
  input.oninput?.();
  await find('tk-slash-item').onclick();
  await wait(30);
  const added = fx.repo.getNode(fx.inside('garden').at(-1));
  assert.deepEqual([added.kind, added.title], ['section', 'New group']);
});
