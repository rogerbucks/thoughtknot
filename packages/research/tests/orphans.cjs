// Orphans view: broken records, containers on no page and elements on no page; delete with Undo, place on a page.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#orphans');
  await p.evaluate(() => {
    const S = __store,
      it = (name) => ({ topic: 't1', kind: 'term', name, status: 'not checked' });
    S.items = { i1: it('Placed'), i2: it('Related'), i3: it('Partner'), i4: it('Lonely') };
    S.relations = {
      r1: { topic: 't1', from: 'i2', to: 'i3', label: 'uses' },
      r2: { topic: 't1', from: 'i2', to: 'gone', label: 'cites' },
    };
    S.containers = {
      c1: { topic: 't1', name: 'Page board', kind: 'board', filter: {} },
      c2: { topic: 't1', name: 'Old board', kind: 'board', filter: {} },
    };
    S.layout = {
      t1_c1_i1: { topic: 't1', item: 'i1', container: 'c1', x: 40, y: 40 },
      t1_c1_ix: { topic: 't1', item: 'ix', container: 'c1', x: 90, y: 40 },
    };
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'c2', text: 'Forgotten note', x: 10, y: 10, by: 'you' },
      k1: { topic: 't1', type: 'link', container: 'c1', from: 'i1', to: 'nx', label: 'see', by: 'you' },
    };
    S.comments = {
      m1: { topic: 't1', target: 'gone', text: 'Old remark', uid: 'u1' },
      m2: { topic: 't1', target: 'i4', text: 'Keep?', uid: 'u1' },
    };
    S.pages = { p1: { topic: 't1', name: 'Main page', parent: '', at: 1, containers: ['c1'] } };
    ['items', 'relations', 'containers', 'layout', 'boardels', 'comments', 'pages'].forEach(__emit);
  });
  // the first draw can come before the seeded records arrive: wait until the broken ones show
  await p.waitForSelector('#view section.card:has(h2:text-matches("^Broken records")) .orrow');
  const groups = () =>
    p.$$eval('#view section.card', (cs) =>
      cs.map(
        (c) =>
          c.querySelector('h2').textContent +
          ': ' +
          [...c.querySelectorAll('.orrow')].map((r) => r.textContent.trim().replace(/\s+/g, ' ')).join(' / '),
      ),
    );
  for (const g of await groups()) console.log(g);
  console.log('side bar', await p.textContent('#sidebody .trow:has(a:text-is("Orphans"))'));
  const sec = (t) => `#view section.card:has(h2:text-matches("^${t}"))`;
  await p.click(sec('Broken records') + ' button:text-is("Pick all")');
  await p.click(sec('Broken records') + ' button:text-is("Delete picked")');
  console.log('confirm', await p.textContent('dialog p'));
  await p.click('dialog .btn.primary:text-is("Delete")');
  await settle(p);
  const left = () =>
    p.evaluate(() =>
      ['relations', 'layout', 'boardels', 'comments']
        .map((k) => k + ':' + Object.keys(__store[k]).sort().join(','))
        .join(' '),
    );
  console.log('after delete', await left());
  await p.click('#toast button');
  await settle(p);
  console.log('after undo', await left());
  // delete an element: its relationship and comment go with it, so nothing new is left broken
  await p.click(sec('Elements on no page') + ' .orrow:has-text("Related") input');
  await p.click(sec('Elements on no page') + ' button:text-is("Delete picked")');
  console.log('confirm element', await p.textContent('dialog p'));
  await p.click('dialog .btn.primary:text-is("Delete")');
  await settle(p);
  console.log(
    'element deleted',
    await p.evaluate(
      () => Object.keys(__store.items).sort().join(',') + ' ' + Object.keys(__store.relations).sort().join(','),
    ),
  );
  await p.click('#toast button');
  await settle(p);
  console.log(
    'element back',
    await p.evaluate(
      () => Object.keys(__store.items).sort().join(',') + ' ' + Object.keys(__store.relations).sort().join(','),
    ),
  );
  // place an element on a page's board
  await p.click(sec('Elements on no page') + ' .orrow:has-text("Lonely") input');
  await p.click(sec('Elements on no page') + ' button:text-is("Place on a page…")');
  console.log('place to', await p.$$eval('#f_to option', (o) => o.map((x) => x.textContent).join(' | ')));
  await p.click('dialog .btn.primary:text-is("Place")');
  await settle(p);
  console.log('placed', await p.evaluate(() => !!__store.layout.t1_c1_i4));
  // show a loose container on a page
  await p.click(sec('Containers on no page') + ' .orrow input');
  await p.click(sec('Containers on no page') + ' button:text-is("Show on a page…")');
  await p.click('dialog .btn.primary:text-is("Place")');
  await settle(p);
  console.log('page shows', await p.evaluate(() => __store.pages.p1.containers.join(',')));
  for (const g of await groups()) console.log(g);
  // the row menu
  await p.click(sec('Elements on no page') + ' .orrow a', { button: 'right' });
  console.log('row menu', await p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent).join(' | ')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
