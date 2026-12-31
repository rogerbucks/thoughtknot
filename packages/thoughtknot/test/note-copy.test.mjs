// Requirements: #3337
// Printing a note and saving a copy: what is in it, what it says is not, and who can ask for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { saveFile } from '../web/note-export.js';
import { noteAsMarkdown, notInMarkdown, wholeAsMarkdown } from '../web/note-markdown.js';
import { fillIn, printNote, putMediaIn, sharpness } from '../web/note-picture.js';
import { writeEmbed } from '../web/note-embed-line.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { useRegion } from '../web/region.js';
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
  content.blocks.push(
    { type: 'rich_text', text: 'Locked words', privacy_tier: 'tier1_private' },
    { type: 'image', src: 'https://example.com/private/plan.jpg' },
  );
  old.content_json = JSON.stringify(content);
  const table = textOf(fx, 'jobs', 'table');
  assert.match(table.text, /\| gate \| \$420\.50 \|/);
  assert.match(table.text, /\| a \\\| b \|/);
  assert.ok(table.left.includes('the text of 2 items in a table'));
  const list = textOf(fx, 'jobs');
  assert.match(list.text, /## gate\n\n- \*\*Cost:\*\* \$420\.50\n/);
  assert.match(list.text, /Open words\n\n!\[Plan\]\(https:\/\/example\.com\/a%20b\.png\)/);
  assert.doesNotMatch(list.text, /Locked words|x\.png|plan\.jpg/);
  assert.ok(list.left.includes('2 parts marked private'));
  assert.ok(list.left.includes('1 photo or file kept on this device'));
});

test('the text has all the words that the page shows: a summary, notes, tags, values and web addresses', async (t) => {
  const fx = await openRealScreen(t);
  change(fx, 'garden', {
    content_json: { summary: 'In short', note: 'At length', blocks: [{ type: 'rich_text', text: 'In a block' }] },
    properties_json: { tags: ['spring'], supplier: 'Bunya *farm*' },
  });
  change(fx, 'jobs', { content_json: { summary: 'Short jobs', note: 'Long jobs', fields: { Beds: 4 } } });
  const src = 'https://example.com/o/a%2Fb (1).png?x=%26';
  const data = { type: 'data', title: 'Soil', fields: { pH: 6.5 } };
  change(fx, 'seeds', { content_json: { blocks: [data, { type: 'image', src, alt: 'Plan' }] } });
  await fx.ws.load();
  const { text, left } = textOf(fx, 'garden');
  assert.ok(text.includes('In a block\n\nIn short\n\nAt length\n\n## jobs'), text);
  assert.ok(text.includes('Short jobs\n\nLong jobs'), text);
  assert.match(text, /Tags: #?spring\n/);
  for (const row of ['supplier:** Bunya \\*farm\\*', 'Beds:** 4', 'pH:** 6.5', '**Soil**'])
    assert.ok(text.includes(row), row);
  assert.ok(text.includes('![Plan](https://example.com/o/a%2Fb%20%281%29.png?x=%26)'), text);
  assert.deepEqual(left, ['the layout, sizes and colours']);
});

test('words that a block repeats are written once', async (t) => {
  const fx = await openRealScreen(t);
  change(fx, 'garden', { content_json: { summary: 'Same', blocks: [{ type: 'rich_text', text: 'Same words' }] } });
  await fx.ws.load();
  assert.equal(textOf(fx, 'garden').text.match(/Same/g).length, 1);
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

  // The panel closes because the copy was saved, whatever language says so.
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  useRegion({}, { languages: ['en-XA'] });
  const { panels } = fx.ws.inner().screen;
  await fx.press('more');
  await fx.press('more-copy');
  await fx.press('copy-text');
  assert.ok(panels.current());
  await fx.press('copy-do');
  await settle();
  assert.match(fx.said(), /\[Šávéd garden\.md/);
  assert.equal(panels.current(), null);
  useRegion({}, { languages: ['en-AU'] });

  fx.ws.inner().getZone = () => 'private';
  await fx.press('more');
  await fx.press('more-copy');
  assert.ok(words(fx).some((text) => /not be protected/.test(text)));
});

test('the place for a file is asked for before a slow copy is made, and no empty file stays when it fails', async () => {
  const said = [];
  const place = { getFile: async () => ({ size: 0 }), remove: async () => said.push('removed') };
  const view = { showSaveFilePicker: async () => (said.push('asked'), place) };
  view.self = view.top = view;
  const ctx = { doc: { defaultView: view } };
  const make = async () => {
    said.push('made');
    throw new Error('No');
  };
  await assert.rejects(saveFile(ctx, 'a.png', make), /No/);
  assert.deepEqual(said, ['asked', 'made', 'removed']);
  view.showSaveFilePicker = async () => {
    throw Object.assign(new Error('x'), { name: 'AbortError' });
  };
  assert.equal(await saveFile(ctx, 'a.png', make), false);
  assert.equal(said.length, 3);
});

/** A page with just what printing needs, and a `print` that does what one browser or another does. */
async function withPrinter(t, print) {
  const fx = await openRealScreen(t);
  const { ui, local } = fx.ws.inner();
  const { doc } = fx;
  const heard = new Map();
  const say = (name) => heard.get(name)?.();
  const { createElement } = doc;
  doc.createElement = (tag) => {
    const el = createElement(tag);
    el.style.setProperty = () => {};
    return el;
  };
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const css = { getPropertyValue: () => '#123', fontFamily: 'x' };
  doc.defaultView = {
    getComputedStyle: () => css,
    addEventListener: (name, run) => heard.set(name, run),
    removeEventListener: (name) => heard.delete(name),
    print: () => print({ say, isThere: () => doc.body.children.length === 1 }),
  };
  ui.scroll.className += ' has-theme look-chalk';
  ui.treeHost.cloneNode = () => {
    const el = doc.createElement('div');
    el.append(doc.createElement('p'));
    return el;
  };
  const state = () => [doc.body.children.length, doc.documentElement.classList.contains('is-printing-note')];
  return { say, state, doc, ui, local, print: () => printNote({ doc, ui, local }), heard };
}

test('a copy with the title and the theme is printed, and goes again however the browser prints', async (t) => {
  let looks = '';
  const waits = await withPrinter(t, ({ say }) => {
    const [body] = waits.doc.body.children[0].children;
    looks = `${body.className} ${body.children[0].textContent}`;
    say('beforeprint');
    say('afterprint');
  });
  assert.equal(await waits.print(), true);
  assert.match(looks, /has-theme look-chalk garden/);
  assert.deepEqual([waits.state(), waits.heard.size], [[0, false], 0]);

  const goesOn = await withPrinter(t, ({ say }) => say('beforeprint'));
  assert.equal(await goesOn.print(), true);
  assert.deepEqual(goesOn.state(), [1, true], 'it went before the page was taken');
  goesOn.say('afterprint');
  assert.deepEqual(goesOn.state(), [0, false]);

  const cannot = await withPrinter(t, () => {});
  assert.equal(await cannot.print(), false);
  assert.deepEqual(cannot.state(), [0, false]);

  const fails = await withPrinter(t, () => {
    throw new Error('Not here');
  });
  await assert.rejects(fails.print(), /Not here/);
  assert.deepEqual(fails.state(), [0, false]);
});

test('on paper a drawing shows as it is kept, and an item that is scaled stays as large', async (t) => {
  let page = null;
  const fx = await withPrinter(t, () => {});
  const el = (name, tag = 'div') => Object.assign(fx.doc.createElement(tag), { className: name });
  const { copyOf } = await import('../web/note-picture.js');
  const shown = (zoom, wide) => {
    const [slot, item] = [el('tk-slot holds-shape'), el('has-kept-ink')];
    Object.assign(slot, { clientWidth: wide });
    Object.assign(item.style, { width: '100px', zoom });
    item.append(el('is-tl-undrawn', 'polyline'), el('is-tl-part', 'polyline'), el('is-ink-effect', 'g'));
    slot.append(item);
    return slot;
  };
  const slots = [shown('2', 200), shown('0.8', 300), shown('0.5', 40)];
  fx.ui.treeHost.cloneNode = () => {
    page = el('');
    page.append(...slots);
    return page;
  };
  copyOf(fx, 700);
  assert.deepEqual(slots.map((slot) => slot.children[0].style.zoom), ['2', '1', '0.4']); // prettier-ignore
  for (const slot of slots) assert.deepEqual(slot.children[0].children.map((one) => one.className), ['']); // prettier-ignore
});

test('a table is offered as a file only while the note shows it', async (t) => {
  const fx = await openTable(t);
  const { local } = fx.ws.inner();
  local.shownTable = { note: { id: local.activeContainerId } };
  const offered = async (layoutMode) => {
    fx.ws.inner().screen.lastView.layoutMode = layoutMode;
    fx.ws.inner().screen.panels.close();
    await fx.press('more');
    await fx.press('more-copy');
    return Boolean(fx.byKey('copy-table'));
  };
  assert.deepEqual([await offered('table'), await offered('flow')], [true, false]);
});

test('what was typed or ticked is in the copy, and a photo that is gone is counted and named', async () => {
  const doc = makeFakeDoc();
  const box = (tag, more) => {
    const el = Object.assign(doc.createElement(tag), more);
    el.tagName = tag.toUpperCase();
    el.toggleAttribute = (name, isOn) => (isOn ? el.setAttribute(name, '') : el.removeAttribute(name));
    return el;
  };
  const page = (kids) => {
    const el = doc.createElement('div');
    el.append(...kids);
    // The stand-in for a page knows only one kind of element at a time.
    const find = el.querySelectorAll;
    el.querySelectorAll = (what) => what.split(', ').flatMap((one) => find(one));
    return el;
  };
  const was = page([box('input', { type: 'text', value: 'Peas' }), box('input', { type: 'checkbox', checked: true })]);
  const now = page([box('input', { type: 'text' }), box('input', { type: 'checkbox' })]);
  fillIn(doc, was, now);
  assert.equal(now.children[0].textContent, 'Peas');
  assert.ok(now.children[1].hasAttribute('checked'));

  const srcs = ['/files/a', '/files/gone', 'data:image/png;base64,AA'];
  const copy = page([...srcs.map((src) => box('img', { src, alt: `Photo ${src}` })), box('video', {})]);
  const view = {
    fetch: async (url) => ({ ok: url !== '/files/gone', blob: async () => 'bytes' }),
    FileReader: class {
      readAsDataURL(blob) {
        this.result = `data:${blob}`;
        this.onload();
      }
    },
  };
  assert.equal(await putMediaIn(doc, view, copy), 1);
  const shown = copy.children.map((el) => el.src ?? el.textContent);
  assert.deepEqual(shown, ['data:bytes', 'Photo /files/gone', srcs[2], 'Sound or video']);
});

test('what the words show is in the text: a table as a table, a note as a quote, and never round in a circle', async (t) => {
  const fx = await openTable(t);
  const line = (id, as) => writeEmbed({ id, as });
  const note = ['Before.', line('jobs', 'chart'), line('seeds', 'card'), line('nowhere', 'card'), 'After.'];
  const code = ['```', line('jobs', 'table'), '```'].join('\n');
  change(fx, 'diary', { content_json: { note: [...note, code].join('\n\n') } });
  change(fx, 'seeds', { title: 'Seeds', content_json: { note: `Peas\n\n${line('diary', 'card')}` } });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  await wholeAsMarkdown(
    ctx,
    ctx.local.nodes.find((n) => n.id === 'diary'),
    'flow',
  );
  const { text, left } = textOf(fx, 'diary');
  assert.match(text, /Before\.\n\n\*\*jobs\*\*\n\n\| Name \|.*\n\| --- .*\n\| gate \| \$420\.50 \|/);
  assert.ok(text.includes('> **Seeds**\n>\n> Peas\n>\n> **diary**\n\n'), text);
  assert.ok(text.includes('*Something that was shown here is not there now.*\n\nAfter.'), text);
  assert.ok(text.includes(code), 'code stays as it is');
  assert.ok(!text.replace(code, '').includes('tk:note'), 'no line of the app is left');
  assert.ok(left.includes('1 thing shown in the words that is no longer there'));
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
