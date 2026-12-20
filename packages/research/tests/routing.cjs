// Stream A: browser Back and Forward move through views, topics, pages and the selected element.
const { chromium, out: OUT } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  /* this test drives the top tabs, which are a setting since stream J */ await p.addInitScript(() => {
    if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({ topTabs: true }));
  });
  p.on('pageerror', (e) => errs.push(e.message));
  const seed = () =>
    p.evaluate(() => {
      const S = __store;
      S.topics.t2 = { name: 'Other topic', createdAt: 9 };
      S.pages = {
        p1: { topic: 't1', name: 'First page', containers: [], at: 1 },
        p2: { topic: 't1', name: 'Second page', containers: [], at: 2 },
      };
      S.layout = { t1_i1: { topic: 't1', item: 'i1', x: 200, y: 200 } };
      ['topics', 'pages', 'layout'].forEach(__emit);
    });
  const where = async () => {
    await p.waitForTimeout(350);
    return (
      (await p.evaluate(() => location.hash)) +
      ' view=' +
      (await p.evaluate(() => document.querySelector('#tabs a[aria-current]')?.textContent))
    );
  };
  await p.goto('file://' + OUT + '/index.html#map');
  await seed();
  console.log('start', await where(), 'history', await p.evaluate(() => history.length));
  await p.click('#tabs a:text-is("Pages")');
  console.log('pages tab', await where());
  await p.click('#view a:text-is("Second page")');
  console.log('second page', await where());
  await p.click('#tabs a:text-is("Board")');
  await p.waitForTimeout(500);
  await p.locator('g.nd[data-id="i1"]').click({ position: { x: 30, y: 20 } });
  await p.keyboard.press('Escape');
  console.log('selected', await where());
  await p.selectOption('#topicSel', 't2');
  console.log('other topic', await where());
  for (let i = 0; i < 4; i++) {
    await p.goBack();
    console.log('back', await where());
  }
  await p.goForward();
  console.log('forward', await where());
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await seed();
  console.log(
    'deep link',
    await where(),
    'page shown',
    await p.evaluate(() => /First page/.test(document.querySelector('#view').textContent)),
  );
  console.log('errors', errs);
  await b.close();
})();
