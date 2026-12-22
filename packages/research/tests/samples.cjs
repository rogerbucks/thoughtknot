// More sample workspaces (spec/39): each is added once, whole, private and not checked, and leaves the first steps alone.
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
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html');
  await p.waitForFunction(() => !!document.querySelector('#tkTop') && !document.querySelector('.tk-homewait'));
  await p.evaluate(() => {
    __store.topics = {};
    __store.items = {};
    ['topics', 'items'].forEach(__emit);
  });
  await p.waitForSelector('.tk-welcome');
  const home = async () => {
    await settle(p);
    await p.evaluate(() => (location.hash = '#home'));
    await p.waitForSelector('.tk-homelist');
    await settle(p);
  };
  const names = () =>
    p.evaluate(() =>
      Object.values(__store.topics)
        .map((t) => t.name)
        .sort()
        .join(' | '),
    );
  await p.click('#tkSample');
  await p.waitForSelector('#view svg.board');
  await home();
  console.log(
    'offered',
    JSON.stringify(await p.$$eval('.tk-obsample', (x) => x.map((e) => e.innerText.replace(/\s*\n\s*/g, ' / ')))),
  );
  const head = () => p.textContent('#tkSteps h2');
  const before = await head();
  for (const id of ['compare', 'study']) {
    await p.dblclick('[data-sample="' + id + '"]');
    await p.waitForSelector('#view svg.board');
    await settle(p);
    await home();
  }
  console.log('added', await names());
  console.log('steps unchanged', before === (await head()));
  await p.click('[data-sample="compare"]');
  await p.waitForSelector('#view svg.board');
  await settle(p);
  console.log('again adds nothing', (await names()).split(' | ').length);
  console.log(
    await p.evaluate(() => {
      const t = Object.keys(__store.topics).find((k) => __store.topics[k].sample === 'compare');
      const mine = (c) => Object.values(__store[c] || {}).filter((o) => o.topic === t);
      const ids = new Set([...Object.keys(__store.items), ...Object.keys(__store.boardels)]);
      return [
        'pages ' + mine('pages').length,
        'options ' +
          mine('items')
            .filter((i) => i.kind === 'option')
            .map((i) => i.name + ' ' + i.props['Width cm'])
            .join(','),
        'not official ' + mine('items').every((i) => i.status === 'not checked'),
        'decided ' + mine('decisions').some((d) => d.status === 'decided'),
        'links whole ' +
          mine('boardels')
            .filter((e) => e.type === 'link')
            .every((e) => ids.has(e.from) && ids.has(e.to)),
      ].join(', ');
    }),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
