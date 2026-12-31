// Requirements: #3337
// Printing a note and saving a copy: what is in it, what it says is not, and who can ask for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { noteAsMarkdown, notInMarkdown } from '../web/note-markdown.js';
import { sharpness } from '../web/note-picture.js';
import { openRealScreen } from './note-screen-fixture.mjs';
import { openTable, settle } from './note-table-fixture.mjs';

const textOf = (fx, id, mode = 'flow') => {
  const ctx = fx.ws.inner();
  const made = noteAsMarkdown(
    ctx,
    ctx.local.nodes.find((n) => n.id === id),
    mode,
  );
  return { text: made.text, left: notInMarkdown(ctx, made) };
};
const change = (fx, id, patch) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, patch);
const words = (fx) => fx.all().map((el) => el._text ?? '');

test('a note becomes text with what is inside it under deeper headings, and its links by name', async (t) => {
  const fx = await openRealScreen(t);
  change(fx, 'garden', { content_json: { note: 'All about\r\nthe garden.' } });
  change(fx, 'seeds', { title: 'Seeds *2027* [new]', content_json: { note: '- peas\n- beans' } });
  fx.repo.createEdge({ id: 'e1', from_id: 'diary', to_id: 'gate', kind: 'links_to' });
  await fx.ws.load();
  const { text, left } = textOf(fx, 'garden');
  const at = (part) => {
    const found = text.indexOf(part);
    assert.ok(found >= 0, `${part}\n${text}`);
    return found;
  };
  assert.ok(text.startsWith('# garden\n\nAll about\nthe garden.\n\n## jobs\n\n### gate'));
  assert.ok(at('### Seeds \\*2027\\* \\[new\\]\n\n- peas\n- beans') < at('## diary'));
  at('Linked with: gate');
  assert.deepEqual(left, ['the layout, sizes and colours']);
});

test('fields are listed, a table stays a table, and what has no place in text is counted', async (t) => {
  const fx = await openTable(t);
  change(fx, 'seeds', {
    title: 'a | b',
    content_json: {
      blocks: [
        { type: 'rich_text', text: 'Open words' },
        { type: 'image', src: '/media/x.png', alt: 'Bed' },
        { type: 'image', src: 'https://example.com/a b.png', alt: 'Plan' },
      ],
    },
  });
  await fx.ws.load();
  await settle();
  // The server refuses to save this now, but an older note can have it.
  const old = fx.ws.inner().local.nodes.find((n) => n.id === 'seeds');
  const content = typeof old.content_json === 'string' ? JSON.parse(old.content_json) : old.content_json;
  content.blocks.push({ type: 'rich_text', text: 'Locked words', privacy_tier: 'tier1_private' });
  old.content_json = JSON.stringify(content);
  const table = textOf(fx, 'jobs', 'table');
  assert.match(table.text, /\| gate \| \$420\.50 \|/);
  assert.match(table.text, /\| a \\\| b \|/);
  assert.ok(table.left.includes('the text of 2 items in a table'));
  const list = textOf(fx, 'jobs');
  assert.match(list.text, /## gate\n\n- \*\*Cost:\*\* \$420\.50\n/);
  assert.match(list.text, /Open words\n\n!\[Plan\]\(https:\/\/example\.com\/a%20b\.png\)/);
  assert.doesNotMatch(list.text, /Locked words|x\.png/);
  assert.ok(list.left.includes('1 part marked private'));
  assert.ok(list.left.includes('1 photo or file kept on this device'));
});

test('a note that is in it twice, or holds itself, is written once', async (t) => {
  const fx = await openRealScreen(t);
  fx.repo.createPlacement({ id: 'again', parent_id: 'jobs', child_id: 'diary', order_idx: 9 });
  await fx.ws.load();
  const { text } = textOf(fx, 'garden');
  assert.equal(text.match(/# diary/g).length, 2);
  assert.equal(text.match(/It is above in full/g).length, 1);
});

test('the user saves Markdown where they choose, and a private note says that the file is not protected', async (t) => {
  const fx = await openRealScreen(t);
  const out = { text: '' };
  const file = { write: async (text) => (out.text += text), close: async () => {} };
  const view = {
    showSaveFilePicker: async ({ suggestedName, types }) => {
      Object.assign(out, { name: suggestedName, types });
      return { createWritable: async () => file };
    },
  };
  view.self = view.top = view;
  fx.doc.defaultView = view;
  await fx.press('more');
  await fx.press('more-copy');
  assert.ok(!words(fx).some((text) => /not be protected/.test(text)));
  await fx.press('copy-text');
  await fx.press('copy-do');
  await settle();
  assert.equal(out.name, 'garden.md');
  assert.deepEqual(out.types[0].accept, { 'text/markdown': ['.md'] });
  assert.ok(out.text.startsWith('# garden'));
  assert.match(fx.said(), /Saved garden\.md/);

  fx.ws.inner().getZone = () => 'private';
  await fx.press('more');
  await fx.press('more-copy');
  assert.ok(words(fx).some((text) => /not be protected/.test(text)));
});

test('an assistant has no way to make a copy', async (t) => {
  const fx = await openRealScreen(t);
  fx.ws.inner().userApi = () => null;
  await fx.press('more');
  assert.equal(fx.byKey('more-copy'), undefined);
});

test('a long picture is less sharp before it is more than a browser can draw', () => {
  assert.equal(sharpness(1000, 2000), 2);
  assert.ok(sharpness(1000, 12_000) * 12_000 <= 16_000);
  assert.ok(1000 * 60_000 * sharpness(1000, 60_000) ** 2 <= 100_000_000);
});
