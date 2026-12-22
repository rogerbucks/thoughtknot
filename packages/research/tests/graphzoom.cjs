// Graph's zoom steps (spec/44): the whole workspace, one step out, this page, and one idea.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const ITEMS = {
  a1: ['control', 'Access rules'],
  a2: ['control', 'Sign in'],
  b1: ['control', 'Backup plan'],
  b2: ['control', 'Restore test'],
  z1: ['control', 'Office plants'],
  r1: ['risk', 'Lost password'],
  r2: ['risk', 'Stolen laptop'],
  t1: ['term', 'Encryption'],
  o1: ['document', 'Old draft'],
};
const LINKS = ['a1 a2', 'b1 b2', 'a1 b1', 'a1 r1', 'z1 r2'];
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(
    ([items, links]) => {
      const S = __store,
        rec = (o) => Object.assign({ topic: 't1' }, o),
        table = (name, kind) => rec({ name, kind: 'table', filter: { kind } });
      S.items = {};
      Object.keys(items).forEach((id) => {
        S.items[id] = rec({ kind: items[id][0], name: items[id][1], status: 'not checked' });
      });
      S.relations = {};
      links.forEach((l, i) => {
        const [from, to] = l.split(' ');
        S.relations['l' + i] = rec({ from, to, label: 'references', status: 'my link', by: 'you' });
      });
      S.containers = { c1: table('Controls', 'control'), c2: table('Risks', 'risk'), c3: table('Words', 'term') };
      S.pages = {
        p1: rec({ name: 'Security', containers: ['c1'], at: 1 }),
        p2: rec({ name: 'Threats', containers: ['c2'], at: 2 }),
        p3: rec({ name: 'Glossary', containers: ['c3'], at: 3 }),
        p4: rec({ name: 'Notes', containers: [], at: 4, parent: 'p1' }),
      };
      ['items', 'relations', 'containers', 'pages'].forEach(__emit);
      localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'graph' }));
    },
    [ITEMS, LINKS],
  );
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('.gr[data-page="p1"] .gr-map');
  await settle(p);
  const all = (q) => p.$$eval(q, (x) => x.map((e) => e.textContent));
  const text = (q) => p.textContent(q);
  const press = async (q) => {
    await p.click(q);
    await settle(p);
  };
  const say = async (what) =>
    console.log(
      what,
      '|',
      await text('.gr-zoom [aria-pressed=true]'),
      '|',
      await text('.gr-bar [role=status]'),
      '|',
      JSON.stringify(await all('.gr-ti')),
    );
  console.log('steps', JSON.stringify(await all('.gr-zoom button')));
  await say('starts at');

  // minus goes left and further out
  await press('[data-k="zoom−"]');
  await say('one out');
  console.log('its pages', JSON.stringify(await all('.gr-card li')));
  console.log('under each name', JSON.stringify(await all('.gr-su')));
  await press('[data-k="zoom−"]');
  await say('two out');
  console.log('minus is at its end', await p.getAttribute('[data-k="zoom−"]', 'aria-disabled'));
  await p.focus('[data-k="zoom−"]');
  await p.keyboard.press('Enter');
  await settle(p);
  await say('and stays');

  // a group folds and opens in place, and the step stays
  await press('[data-k="f:pg:p1"]');
  console.log('folded', await p.locator('.gr-n').count(), 'dots at', await text('.gr-zoom [aria-pressed=true]'));
  await press('[data-k="f:pg:p1"]');
  console.log('opened', await p.locator('.gr-n').count(), 'dots at', await text('.gr-zoom [aria-pressed=true]'));

  // a page's card, and an element's links to another page
  await press('[data-k="c:pg:p2"]');
  console.log('page card', await text('.gr-card h3'), JSON.stringify(await all('.gr-card li > div')));
  await press('[data-k="n:r1"]');
  console.log('element on another page', await text('.gr-card h3'), JSON.stringify(await all('.gr-card h4')));
  await press('[data-k="n:o1"]');
  console.log('on no page', await text('.gr-card .gr-lone p'), JSON.stringify(await all('.gr-card .gr-lone button')));

  // plus goes right and closer
  await press('[data-k="zoom:page"]');
  await press('[data-k="n:b2"]');
  await press('[data-k="zoom+"]');
  await say('one idea');
  console.log(
    'its groups are whole',
    JSON.stringify(await all('.gr-n')),
    '| lit',
    await p.locator('.gr-n.hit').count(),
  );
  await press('[data-k="n:b1"]');
  await say('the next idea');
  await p.keyboard.press('Escape');
  await settle(p);
  await say('Escape');
  await press('[data-k="zoom:idea"]');
  console.log('with nothing picked', await text('.gr-card h3'));

  // Ctrl and the wheel, or a pinch, take one step
  await p.locator('.gr-map').hover();
  await p.keyboard.down('Control');
  await p.mouse.wheel(0, 120);
  await p.keyboard.up('Control');
  await p.waitForFunction(() => document.querySelector('.gr-zoom [aria-pressed=true]').textContent === 'This page');
  await say('wheel');

  // Blocks has the same steps
  await press('[data-k="look:Blocks"]');
  await press('[data-k="zoom:out"]');
  await say('Blocks');
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  console.log(
    'phone shows',
    JSON.stringify(await p.$$eval('.gr-zoom button', (x) => x.filter((e) => e.offsetWidth).map((e) => e.textContent))),
  );
  console.log('extra width', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  await press('[data-k="c:pg:p2"]');
  await press('.gr-card button:text-is("Open page")');
  console.log('opens', await p.evaluate(() => location.hash));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
