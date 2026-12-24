// spec/36 edit in place. In the Outline, click a line to edit it: Enter or clicking away saves, Escape puts the
// words back. The ⋯ opens the details. An item with a card body shows its headings under a ▸.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items = {
      i1: {
        topic: 't1',
        kind: 'term',
        ref: 'T1',
        name: 'Zero trust',
        status: 'not checked',
        body: [
          { id: 'b1', t: 'heading', text: 'Why', level: 2 },
          { id: 'b2', t: 'text', text: 'Old perimeter fails' },
          { id: 'b3', t: 'heading', text: 'Tests', level: 2 },
        ],
      },
    };
    S.containers = { c1: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.layout = { t1_c1_i1: { topic: 't1', item: 'i1', container: 'c1', x: 40, y: 40 } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'c1', text: 'First thought', x: 300, y: 40, by: 'you' },
    };
    S.pages = { p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 } };
    ['items', 'containers', 'layout', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => location.hash === '#overview-tt1');
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForFunction(() => __store.pages && __store.pages.p1);
  await p.evaluate(() => __ol.setMode('p1', 'outline'));
  await p.waitForSelector('.pagetree .edLine');
  await settle(p);
  const lines = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.pagetree .edLine')].map((x) => x.getAttribute('aria-label')).join(', '),
    );
  // 1. every line can be edited, and each has a name
  console.log('lines', await lines());
  // 2. click a line, type, Enter saves; the status stays
  await p.click('.edLine[data-ed="items:i1:name"]');
  await p.fill('.pagetree .edBox', 'Zero trust model');
  await p.press('.pagetree .edBox', 'Enter');
  await p.waitForFunction(() => __store.items.i1.name === 'Zero trust model');
  await settle(p);
  console.log('enter saved', await p.evaluate(() => __store.items.i1.name + ' / ' + __store.items.i1.status));
  // 3. Escape puts the words back and saves nothing
  await p.click('.edLine[data-ed="boardels:n1:text"]');
  await p.fill('.pagetree .edBox', 'Something else');
  await p.press('.pagetree .edBox', 'Escape');
  await settle(p);
  console.log(
    'escape',
    await p.evaluate(() => __store.boardels.n1.text),
    '|',
    await p.textContent('.edLine[data-ed="boardels:n1:text"]'),
  );
  // 4. clicking away saves
  await p.click('.edLine[data-ed="containers:c1:name"]');
  await p.fill('.pagetree .edBox', 'Ideas to test');
  await p.click('p.sowhat:visible');
  await p.waitForFunction(() => __store.containers.c1.name === 'Ideas to test');
  console.log('click away saved', await p.evaluate(() => __store.containers.c1.name));
  // 4b. a change that arrives just before the press leaves the box open
  await settle(p);
  const stays = await p.evaluate(async () => {
    __emit('boardels');
    document.querySelector('.edLine[data-ed="boardels:n1:text"]').click();
    for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
    return !!document.querySelector('.pagetree .edBox');
  });
  console.log('a redraw on its way: the box stays', stays);
  if (stays) await p.press('.pagetree .edBox', 'Escape');
  // 5. Undo puts it back
  await p.click('#toast button');
  await p.waitForFunction(() => __store.containers.c1.name === 'Ideas');
  console.log('undo', await p.evaluate(() => __store.containers.c1.name));
  // 6. the ▸ shows the card's headings; Show everything shows every block; a heading edits in place
  await settle(p);
  await p.click('.olTog');
  await p.waitForSelector('.olCard');
  const card = () =>
    p.evaluate(() => [...document.querySelectorAll('.olCard .olBlock')].map((x) => x.textContent).join(' | '));
  console.log('headings', await card());
  await p.click('.olCard button:text-is("Show everything")');
  await p.waitForFunction(() => document.querySelectorAll('.olCard .olBlock').length === 3);
  console.log('everything', await card());
  await p.click('.edLine[data-ed="card:i1:b3"]');
  await p.fill('.pagetree .edBox', 'Testing required');
  await p.press('.pagetree .edBox', 'Enter');
  await p.waitForFunction(() => __store.items.i1.body[2].text === 'Testing required');
  console.log('heading saved', await p.evaluate(() => __store.items.i1.body.map((x) => x.text).join(', ')));
  // 7. the ⋯ opens the details
  await settle(p);
  await p.click('.olNote .edMore');
  await p.waitForFunction(() => document.querySelector('#dlg').open);
  console.log('details', await p.evaluate(() => document.querySelector('#dlg h2').textContent));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
