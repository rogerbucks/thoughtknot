// The 2 x 2 matrix never drops a thing without saying so. Two kinds hold different fields, so a pair of fields can
// leave things with no place. They are named under the picture, and the picture says when a pair shows nothing. Also
// the swap of across and up, one dot for things at one spot, and drags that change only the axis they moved along.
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
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      it = (ref, name, kind, f) => ({ topic: 't1', kind, ref, name, status: 'not checked', impact: 'Medium', f }),
      num = (id, label, type) => ({ id, label, type, options: [], role: '' }),
      pick = (id, label, options) => ({ id, label, type: 'select', options, role: '' });
    S.topics.t1.model = {
      kinds: [
        { id: 'part', label: 'Parts', prefix: 'P' },
        { id: 'wish', label: 'Wishes', prefix: 'W' },
      ],
      fields: {
        part: [num('size', 'Size', 'number'), num('done', 'Done', 'percent')],
        wish: [pick('stage', 'Stage', ['New', 'Doing', 'Live']), pick('worth', 'Worth', ['Low', 'Medium', 'High'])],
      },
      verbs: [],
    };
    S.items = {
      a1: it('P1', 'Alpha', 'part', { size: 10, done: 20 }),
      a2: it('P2', 'Beta', 'part', { size: 110, done: 80 }),
      a3: it('P3', 'Gamma', 'part', { size: 60, done: 100 }),
      a4: it('P4', 'Delta', 'part', { size: 61, done: 100 }),
      a5: it('P5', 'Epsilon', 'part', { size: 40 }),
      b1: it('W1', 'Wish one', 'wish', { stage: 'New', worth: 'High' }),
      b2: it('W2', 'Wish two', 'wish', { stage: 'Live', worth: 'Low' }),
    };
    S.containers = { c1: { topic: 't1', name: 'All', kind: 'table', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'All', containers: ['c1'], at: 1 } };
    ['topics', 'items', 'containers', 'pages'].forEach(__emit);
  });
  await p.evaluate(() => {
    localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'matrix' }));
    location.hash = '#pages-tt1-pp1';
  });
  await p.waitForFunction(() => {
    if (document.querySelector('svg.mx, .pmodes button, .tk-segbtn')) return true;
    location.hash = '#pages-tt1-pp1';
    return false;
  });
  await settle(p);
  if (!(await p.$('svg.mx'))) {
    if (await p.$('.pmodes button:text-is("Matrix")')) await p.click('.pmodes button:text-is("Matrix")');
    else await p.selectOption('#tkTop select.tk-more', 'matrix');
  }
  await p.waitForSelector('svg.mx');
  const axis = (l) => p.$eval('select[aria-label="' + l + '"]', (s) => s.selectedOptions[0].text);
  const vals = (id) => p.evaluate((id) => JSON.stringify(__store.items[id].f), id);
  const dots = () =>
    p.$$eval('.mx-card', (x) => x.map((e) => e.dataset.id + (e.dataset.n > 1 ? 'x' + e.dataset.n : '')).join(' '));
  const tray = async () =>
    [
      (await p.$('.mx-tray h3')) ? await p.textContent('.mx-tray h3') : 'everything is on the matrix',
      'can: ' + (await p.$$eval('.mx-can .mx-name', (x) => x.map((e) => e.textContent).join(', '))),
      await p.$$eval('.mx-not summary', (x) => x.map((e) => e.textContent).join('; ')),
    ].join(' | ');
  const toast = () => p.textContent('#toast span');
  const choose = async (l, v) => {
    await p.selectOption('select[aria-label="' + l + '"]', v);
    await settle(p);
  };
  await choose('Across', 'f:size');
  await choose('Up', 'f:done');
  console.log('axes', await axis('Across'), '/', await axis('Up'), '| dots', await dots());
  console.log(await tray());
  // the list under the picture: set the missing value, and the thing takes its place
  await p.click('.mx-can .mx-name');
  await p.fill('#f_v1', '140');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => document.querySelector('dialog .ferr').textContent !== '');
  console.log('refused', await p.textContent('dialog .ferr'));
  await p.fill('#f_v1', '50');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('.mx-card[data-id="a5"]');
  console.log('placed', await vals('a5'), '|', await tray());
  // one dot for things at one spot
  await p.click('.mx-pile');
  await p.waitForSelector('dialog .mx-list');
  console.log('pile', await p.$$eval('dialog .mx-list li', (x) => x.map((e) => e.textContent).join(', ')));
  await p.click('dialog button:text-is("Close")');
  // a slip changes nothing; a move along one axis changes that one; Escape cancels
  const drag = async (id, dx, dy, key) => {
    // measured in one go inside the page, because a late redraw swaps the dot for a new one
    await settle(p);
    const c = await p.evaluate((id) => {
      const e = document.querySelector('.mx-card[data-id="' + id + '"] .mx-dot');
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, id);
    await p.mouse.move(c[0], c[1]);
    await p.mouse.down();
    await p.mouse.move(c[0] + dx, c[1] + dy, { steps: 4 });
    await settle(p);
    const live = await p.textContent('.mx-card[data-id="' + id + '"] .tl-label');
    if (key) await p.keyboard.press(key);
    await p.mouse.up();
    await settle(p);
    if (await p.$('dialog[open]')) await p.click('dialog button:text-is("Close")');
    return live;
  };
  const k = await p.evaluate(() => document.querySelector('svg.mx').getBoundingClientRect().width / 700);
  await drag('a1', 7, 2);
  console.log('slip', await vals('a1'));
  console.log('escape', await drag('a1', 90 * k, 0, 'Escape'), await vals('a1'));
  console.log('drag', await drag('a1', 0, -164 * k), '|', await vals('a1'), '|', await toast());
  // swap, with the quarter names
  await p.click('button:text-is("Name the quarters")');
  await p.fill('#f_q0', 'Small and done');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('svg.mx .mx-qname');
  const corner = () =>
    p.$eval(
      'svg.mx .mx-qname',
      (e) =>
        e.textContent +
        (+e.getAttribute('y') < 210 ? ' top' : ' bottom') +
        (+e.getAttribute('x') < 280 ? ' left' : ' right'),
    );
  console.log('before', await corner());
  await p.click('button[aria-label="Swap across and up"]');
  await p.waitForSelector('svg.mx[aria-label="Size against Done"]');
  console.log('swapped', await axis('Across'), '/', await axis('Up'), '|', await corner());
  await choose('Across', 'f:size');
  console.log('picking the other field swaps', await axis('Across'), '/', await axis('Up'), '|', await corner());
  // a pair nothing shares
  console.log('marked', await p.$eval('select[aria-label="Up"] option[value="f:stage"]', (o) => o.textContent));
  await choose('Up', 'f:stage');
  await p.waitForSelector('.mx-none');
  console.log(await p.textContent('.mx-none p'), '|', await tray());
  console.log('offers', await p.$$eval('.mx-none .btn', (x) => x.map((e) => e.textContent).join('; ')));
  await p.click('.mx-none .btn:text-is("Worth and Stage")');
  await p.waitForSelector('.mx-card[data-id="b1"]');
  console.log('dots', await dots());
  // a chosen axis stays when its values become the same, and when they are gone: the things wait beside it
  await p.evaluate(() => {
    __store.items.b2.f.stage = 'New';
    __emit('items');
  });
  await p.waitForSelector('.mx-card[data-id="b2"][data-y="New"]');
  console.log('same', await axis('Up'), await dots());
  await p.evaluate(() => {
    delete __store.items.b1.f.stage;
    delete __store.items.b2.f.stage;
    __emit('items');
  });
  await p.waitForSelector('.mx-can .mx-name[data-id="b2"]');
  console.log('gone', await axis('Up'), '|', await tray());
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
