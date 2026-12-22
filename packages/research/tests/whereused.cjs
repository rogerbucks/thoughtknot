// spec/36 where used. An element can sit on many pages. Where used lists them, a part counts its parent's pages,
// and each page in the list opens with one tap.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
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
    Object.assign(S.items, {
      wi1: { topic: 't1', kind: 'term', name: 'Shared item', status: 'not checked' },
      wi2: { topic: 't1', kind: 'term', name: 'Its part', parent: 'wi1', at: 0, status: 'not checked' },
      wi3: { topic: 't1', kind: 'term', name: 'Nowhere', status: 'not checked' },
    });
    S.containers = S.containers || {};
    S.containers.wc1 = { topic: 't1', name: 'Ideas', kind: 'board', filter: {} };
    S.layout = S.layout || {};
    S.layout.t1_wc1_wi1 = { topic: 't1', item: 'wi1', container: 'wc1', x: 10, y: 10 };
    S.pages = S.pages || {};
    S.pages.wp1 = { topic: 't1', name: 'Overview page', parent: '', at: 1, containers: ['wc1'] };
    S.pages.wp2 = { topic: 't1', name: 'Briefing', parent: '', at: 2, containers: ['wc1'] };
    ['items', 'containers', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.pages && __store.pages.wp2);
  await p.evaluate(() => __plf.auto('t1', true));
  await p.waitForFunction(() => __where.of('wi1').length === 2);
  // 1. the element lists both pages, its part lists them through the parent, and an unplaced one lists none
  for (const id of ['wi1', 'wi2', 'wi3'])
    console.log(
      id,
      await p.evaluate(
        (id) =>
          __where.line(id) +
          ': ' +
          __where
            .of(id)
            .map((w) => w.name + (w.via ? ' via ' + w.via : ''))
            .join(', '),
        id,
      ),
    );
  // 2. the list opens, and a tap opens that page
  await p.evaluate(() => __where.open('wi1'));
  await p.waitForSelector('#dlg .tkTplList button');
  console.log(
    'list',
    await p.evaluate(() =>
      [...document.querySelectorAll('#dlg .tkTplList button')].map((x) => x.textContent).join(', '),
    ),
  );
  await p.click('#dlg .tkTplList li:nth-child(1) button');
  await p.waitForFunction(() => /wp2/.test(location.hash));
  console.log('opened', await p.evaluate(() => location.hash.replace(/-t\w+/, '')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
