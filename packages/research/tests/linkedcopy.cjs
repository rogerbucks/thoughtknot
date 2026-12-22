// spec/49 linked copies: the same note on another page, a linked copy that says when its original changed, and a
// separate copy. Private and client content stays where it belongs, and nothing about a link is ever shared.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.topics.t8 = { name: 'Other subject', createdAt: 8 };
    S.topics.t9 = { name: 'Acme review', client: 'Acme', createdAt: 9 };
    S.containers = {
      c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Plan', kind: 'board', filter: {} },
      c8: { topic: 't8', name: 'Notes', kind: 'board', filter: {} },
    };
    S.boardels = {
      a: { topic: 't1', type: 'note', container: 'c0', text: 'Keep records for five years', x: 40, y: 40 },
      z: { topic: 't1', type: 'note', container: 'c0', text: 'Ask the owner', x: 320, y: 40, itemIds: ['i1'] },
      l: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'z', label: 'needs' },
      k: { topic: 't8', type: 'note', container: 'c8', text: 'Here first', x: 40, y: 40 },
    };
    S.items.i7 = { topic: 't1', kind: 'term', ref: 'T70', name: 'Retention', note: 'How long', status: 'official' };
    S.layout = { t1_c0_i7: { topic: 't1', item: 'i7', container: 'c0', x: 40, y: 260 } };
    S.pages = {
      p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Plan', containers: ['c1'], at: 2 },
      p3: { topic: 't1', name: 'Bare', containers: [], at: 3 },
      p8: { topic: 't8', name: 'Findings', containers: ['c8'], at: 1 },
      p9: { topic: 't9', name: 'Client page', containers: [], at: 1 },
    };
    ['topics', 'containers', 'boardels', 'items', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const copyOf = (id) =>
    p.evaluate((x) => (Object.values(__store.copies || {}).find((r) => r.of.id === x) || { copy: {} }).copy.id, id);
  const set = async (c, id, f) => {
    await p.evaluate(
      ([col, i, v]) => {
        Object.assign(__store[col][i], v);
        __emit(col);
      },
      [c, id, f],
    );
    await settle(p);
  };
  const state = (id) => p.evaluate((x) => __copies.state(x), id);
  const menu = async (id, word) => {
    await p.keyboard.press('Escape');
    // pick the note, then More actions, then the action. A drawing in between puts a menu away, so each step looks again.
    for (let n = 0; n < 40; n++) {
      const at = await p.evaluate(
        ([i, w]) => {
          const go = document.querySelector('#tkStrip [aria-label^="' + w + '"]'),
            more = document.querySelector('#tkElMenu [aria-label="More actions"]');
          if (go || more) return (go || more).click() || (go ? 'done' : 'more');
          const r = document.querySelector('#view .drag[data-id="' + i + '"] > rect').getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        },
        [id, word],
      );
      if (at === 'done') return;
      if (at !== 'more') await p.mouse.click(...at);
      await settle(p);
    }
    throw new Error('no action ' + word);
  };
  const text = (id) => p.evaluate((x) => __store.boardels[x].text, id);
  const note = (id) => p.evaluate((x) => __store.boardels[x], id);

  // 1. where it can go
  await menu('a', 'Use it somewhere else');
  await p.waitForSelector('.cp-dialog');
  console.log('as', (await p.$$eval('.cp-how b', (l) => l.map((x) => x.textContent))).join(', '));
  console.log('pages', (await p.$$eval('.cp-places button', (l) => l.map((x) => x.textContent))).join(', '));

  // 2. the same note: one record, two places
  await p.click('.cp-places button[data-page="p2"]');
  await p.waitForFunction(() => Object.values(__store.layout).some((l) => l.item === 'a' && l.container === 'c1'));
  console.log(
    'same',
    await p.evaluate(() => Object.keys(__store.boardels).length),
    'records, links',
    await copyOf('a'),
  );

  // 3. a linked copy in another workspace, clear of what is there
  await menu('a', 'Use it somewhere else');
  await p.fill('.cp-dialog input[type="search"]', 'other find');
  console.log('found', (await p.$$eval('.cp-places button', (l) => l.map((x) => x.textContent))).join(', '));
  await p.click('.cp-places button[data-page="p8"]');
  await p.waitForFunction(() => Object.keys(__store.copies || {}).length === 1);
  await settle(p);
  const far = await copyOf('a');
  const f = await note(far);
  console.log('linked', f.topic, f.container, f.text, '| below', f.y > 100, '|', await state(far));

  // 4. the original changes: the copy says so, and takes only that
  await set('boardels', 'a', { text: 'Keep records for seven years' });
  console.log('changed', await state(far), '| copy still says', await text(far));
  await menu('a', '1 linked copy');
  await p.click('.cp-list button:has-text("Compare")');
  await p.waitForSelector('.cp-diff');
  console.log('diff', await p.$eval('.cp-diff', (e) => e.textContent));
  await p.click('.cp-panel button:has-text("Take the change")');
  await p.waitForFunction((id) => __store.boardels[id].text.includes('seven'), far);
  await settle(p);
  console.log('taken', await text(far), '|', await state(far));
  await p.evaluate(() => document.querySelector('#toast button').click());
  await p.waitForFunction((id) => __store.boardels[id].text.includes('five'), far);
  await settle(p);
  console.log('undone', await text(far), '|', await state(far));

  // 5. both changed, then keep mine
  await set('boardels', far, { text: 'Keep records for five years, sealed' });
  console.log('both', await state(far));
  await p.evaluate((id) => __copies.panel(id), far);
  console.log('yours', await p.$eval('.cp-field .small', (e) => e.textContent));
  await p.click('.cp-panel button:has-text("Keep mine")');
  await p.waitForFunction((id) => __copies.state(id) === 'mine, mine text', far);
  console.log('kept', await text(far), '|', await state(far));

  // 6. items and arrangements here: trust is not copied, links are, a page without a canvas gets one
  await p.evaluate(() => __copies.put(['i7', 'a', 'z'], 'p3', 'link'));
  await p.waitForFunction(() => Object.keys(__store.copies).length === 4);
  await settle(p);
  const item = await copyOf('i7');
  console.log(
    'item',
    await p.evaluate((id) => __store.items[id].name + ', ' + __store.items[id].status, item),
    '| links',
    await p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length),
    '| canvas made',
    await p.evaluate(() => __store.pages.p3.containers.length),
  );
  await set('items', 'i7', { note: 'How long to keep it', f: { basis: 'Law' }, status: 'not checked' });
  console.log('item', await state(item));
  await p.evaluate((id) => __copies.take([id]), item);
  await p.waitForFunction((id) => __store.items[id].note === 'How long to keep it', item);
  await settle(p);
  console.log(
    'took',
    await p.evaluate((id) => JSON.stringify(__store.items[id].f) + ' ' + __store.items[id].status, item),
    '|',
    await state(item),
  );

  // a note given a kind still compares with its original
  const z = await p.evaluate(() => Object.values(__store.copies).find((r) => r.of.id === 'z').copy.id);
  await p.evaluate((id) => __elm.give(id, 'term'), z);
  await p.waitForFunction((id) => !!__store.items[id], z);
  await settle(p);
  console.log('given a kind', await state(z));
  await set('boardels', 'z', { text: 'Ask the owner first' });
  await p.evaluate((id) => __copies.take([id]), z);
  await p.waitForFunction((id) => __store.items[id].name === 'Ask the owner first', z);
  await settle(p);
  console.log('still follows', await state(z));

  // 7. a separate copy keeps no link, and leaves names of this workspace's items behind
  const n0 = await p.evaluate(() => Object.keys(__store.copies).length);
  await p.evaluate(() => __copies.put(['z'], 'p8', 'copy'));
  await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.topic === 't8').length === 3);
  await settle(p);
  console.log(
    'separate',
    (await p.evaluate(() => Object.keys(__store.copies).length)) - n0,
    'links, names',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.topic === 't8' && e.text === 'Ask the owner first')
        .map((e) => (e.itemIds || []).length)
        .join(),
    ),
  );

  // 8. the tag on the canvas opens the comparison; an original that is deleted leaves its copy safe
  await set('boardels', 'a', { text: 'Keep records for ten years' });
  await p.evaluate(() => (location.hash = '#pages-tt1-pp3'));
  await p.waitForSelector('#view .cp-tag.loud');
  console.log('tags', (await p.$$eval('.cp-tag', (l) => l.map((x) => x.textContent))).sort().join(', '));
  await p.focus('.cp-tag.loud');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.cp-panel');
  console.log('opens', (await p.$$eval('.cp-panel button', (l) => l.map((x) => x.textContent))).join(', '));
  await p.keyboard.press('Escape');
  await p.evaluate(() => {
    delete __store.boardels.a;
    __emit('boardels');
  });
  await settle(p);
  console.log('original deleted', await state(far), '|', await text(far));
  await p.evaluate((id) => __copies.part(id), far);
  await p.waitForFunction((id) => !__store.copies['cp-' + id], far);
  console.log('made separate', await state(far));

  // 9. what stays safe
  console.log('shared with the workspace', await p.evaluate(() => __copies.shared()));
  await set('topics', 't1', { client: 'Globex' });
  console.log(
    'client work',
    await p.evaluate(() =>
      __copies.put(['z'], 'p9', 'link').then(
        () => 'added',
        (e) => e.message,
      ),
    ),
  );
  await p.evaluate(() => __copies.ask(['z']));
  console.log('not offered', (await p.$$eval('.cp-no li', (l) => l.map((x) => x.textContent))).join(' | '));
  await p.keyboard.press('Escape');
  await p.evaluate(() => {
    __store.items.i7.obsidian = { at: 1 };
    __store.items.i7.note = 'From the vault';
    __emit('items');
  });
  await settle(p);
  await p.evaluate((id) => __copies.take([id]), item);
  await p.waitForFunction((id) => __store.items[id].note === 'From the vault', item);
  console.log('held content stays held', await p.evaluate((id) => !!__store.items[id].obsidian, item));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
