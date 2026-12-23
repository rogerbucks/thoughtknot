// An element on the slides shows its derived version (spec/29, spec/53).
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
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    window.__answers = [
      ['You derive a short piece of writing', () => JSON.stringify({ text: '- Costs fall 30%\n- Decide by June' })],
    ];
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
    S.containers = { c0: { topic: 't1', name: 'Harbour canvas', kind: 'board', filter: {} } };
    S.boardels = {
      a: note('Costs fall by thirty percent. We need the decision by June, and the rest can wait.', 40, 80),
      b: note('Staff need training.', 40, 300),
    };
    S.items = { i2: { topic: 't1', kind: 'document', ref: 'D2', name: 'Harbour plan', definition: 'The whole plan.' } };
    S.layout = { t1_c0_i2: { topic: 't1', item: 'i2', container: 'c0', x: 500, y: 80 } };
    S.placements = {};
    ['a', 'b'].forEach(
      (id, i) =>
        (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
    );
    S.pages = { p1: { topic: 't1', name: 'Harbour', containers: ['c0'], at: 1 } };
    ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
  });
  await settle(p);
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="b"]');
  await settle(p);
  await p.click('#tkTop [data-mode="slides"]');
  await p.waitForSelector('.big .slide[tabindex]');
  await settle(p);
  const says = () =>
    p.$$eval('.sld-thumb .sld-el', (x) =>
      x.map((e) => e.dataset.id + ': ' + e.textContent.replace(/\s+/g, ' ')).join(' | '),
    );
  const pick = async (id) => {
    await p.click('.big .sld-el[data-id="' + id + '"]');
    await p.waitForSelector('.sld-acts [data-mv="sl:ver"]');
  };
  const bar = () => p.$$eval('.sld-acts button,.sld-acts .pill', (x) => x.map((e) => e.textContent).join(', '));
  const until = (fn, arg) => p.waitForFunction(fn, arg).then(() => settle(p));
  const ver = (id) => p.evaluate((i) => ((__store.layouts || {})['lo-p1-slides-' + i] || {}).ver || 'own', id);

  console.log('before', await says());
  await pick('a');
  console.log('bar', await bar());
  await p.click('[data-mv="sl:ver"]');
  console.log('choices', await p.$$eval('#svdlg .sv-pick b', (x) => x.map((e) => e.textContent).join()));
  console.log('to make', await p.$$eval('#svdlg .row > button', (x) => x.map((e) => e.textContent).join()));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/pick.png' });
  await p.click('#svdlg button:text-is("C-level summary")');
  await until(() => ((__store.layouts || {})['lo-p1-slides-a'] || {}).ver);
  console.log('after', await says());
  console.log('bar', await bar());
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/after.png' });
  console.log('used', await p.textContent('.sv-used summary'));
  console.log('page words kept', await p.evaluate(() => __store.boardels.a.text.slice(0, 29)));
  console.log('file', await p.evaluate(() => __sv.file('p1')));

  // Edit changes what is on the slide
  await p.click('.sld-acts [data-mv="sl:edit"]');
  console.log(
    'edit opens',
    await p.$eval('#dlg', (d) =>
      /Decide by June/.test(d.textContent + [...d.querySelectorAll('textarea')].map((t) => t.value)),
    ),
  );
  await p.keyboard.press('Escape');
  await settle(p);

  // the source changes: the slide keeps the version and says it is old
  await p.evaluate(() => {
    __store.boardels.a.text += ' More.';
    __emit('boardels');
  });
  await settle(p);
  console.log('source changed', await p.textContent('.sv-used summary'));

  // back to its own words, then Undo
  await p.click('[data-mv="sl:ver"]');
  await p.click('#svdlg .sv-pick:has(b:text-is("Its own words"))');
  await until(() => !__store.layouts['lo-p1-slides-a'].ver);
  console.log('own words', await says());
  console.log('the version', await p.textContent('.sld-off summary'));
  await p.click('#toast button:text-is("Undo")');
  await until(() => !!__store.layouts['lo-p1-slides-a'].ver);
  console.log('undone', (await ver('a')) !== 'own');

  // an item, from a template with no Claude
  await pick('i2');
  await p.click('[data-mv="sl:ver"]');
  await p.click('#svdlg button:text-is("First sentence")');
  await until(() => ((__store.layouts || {})['lo-p1-slides-i2'] || {}).ver);
  console.log('item', await says());
  console.log(
    'on this page',
    await p.evaluate(() => __store.boardels[__store.layouts['lo-p1-slides-i2'].ver].container),
  );

  // the version is deleted: its own words are back
  await p.evaluate(() => {
    delete __store.boardels[__store.layouts['lo-p1-slides-a'].ver];
    __emit('boardels');
  });
  await settle(p);
  console.log('deleted', await says());
  console.log('errors', errs.length, errs.slice(0, 2).join(' / '));
  await b.close();
})();
