const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#docs');
  await p.waitForSelector('.doclist');
  console.log('tab', await p.$$eval('#tabs a', (x) => x.some((a) => a.textContent === 'App docs')));
  const titles = await p.$$eval('.doclist a', (x) => x.map((a) => a.textContent));
  console.log(
    'has spec, to-do list, developer notes',
    ['Spec index', 'To-do list', 'Developer notes'].every((t) => titles.includes(t)),
    'spec files',
    titles.length >= 12,
  );
  console.log('opens on', await p.textContent('.doclist a.here'), '| tables', (await p.$$('.doc table')).length > 0);
  await p.click('.doclist a:text-is("To-do list")');
  await p.waitForSelector('.doclist a.here:text-is("To-do list")');
  console.log(
    'to-do list shows streams',
    await p.evaluate(() => /K\. Images and SVG/.test(document.querySelector('.doc').textContent)),
  );
  await p.fill('#view input[type=search]', 'Scoped search');
  await p.waitForFunction(() => document.querySelectorAll('.doclist li').length < 5);
  console.log('search narrows to', await p.$$eval('.doclist a', (x) => x.map((a) => a.textContent).join(', ')));
  console.log(
    'filtered rows mention it',
    await p.$$eval('.doc table tbody tr', (x) => x.length > 0 && x.every((r) => /scoped search/i.test(r.textContent))),
  );
  await p.fill('#view input[type=search]', '');
  await p.click('.doclist a:text-is("Spec index")');
  const link = p.locator('.doc a[href="#docs"]').first();
  const label = await link.textContent();
  await link.click();
  console.log(
    'relative link opens a spec file',
    (await p.textContent('.doclist a.here')) !== 'Spec index',
    label.length > 0,
  );
  console.log(
    'script tags escaped',
    await p.evaluate(() => !document.querySelector('#app-docs').textContent.includes('</script')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
