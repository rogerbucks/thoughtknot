// Stream J: one navigation (side bar lists every view, top tabs hidden by default) and Focus.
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
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace, or its first load can replace the seeded records
  await p.waitForSelector('#sidebody a:text-is("Overview")');
  await p.evaluate(() => {
    const S = __store;
    S.containers = { c1: { topic: 't1', name: 'Risk table', kind: 'table', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'First page', containers: ['c1'], at: 1 } };
    ['containers', 'pages'].forEach(__emit);
  });
  await p.waitForSelector('#sidebody h4');
  console.log(
    'top tabs hidden',
    await p.evaluate(() => getComputedStyle(document.querySelector('#tabs')).display === 'none'),
  );
  console.log(
    'side bar views',
    await p.$$eval('#sidebody a', (x) =>
      [
        'Overview',
        'Master data',
        'Research',
        'Review',
        '.Plan',
        '.Rules',
        'App docs',
        'How it works',
        'Settings',
      ].every((t) => x.some((a) => a.textContent === t)),
    ),
  );
  await p.click('#sidebody a:text-is("Master data")');
  await p.waitForFunction(() => location.hash.startsWith('#data'));
  console.log(
    'side bar opens a view',
    await p.evaluate(() => location.hash.split('-')[0]),
    'marked here',
    await p.textContent('#sidebody a.here'),
  );
  await p.click('#sidebody a:text-is("Risk table")');
  await p.waitForSelector('.focusv');
  console.log(
    'container in tree opens focused',
    await p.evaluate(() => location.hash.replace(/-t\w+/, '')),
    '| one card',
    await p.$$eval('#view .card', (x) => x.length),
  );
  await p.click('button:has-text("Back to First page")');
  await p.waitForSelector('#view button:text-is("Focus")');
  console.log('back to page', await p.evaluate(() => location.hash.replace(/-t\w+/, '')));
  await p.click('#view button:text-is("Focus")');
  await p.waitForSelector('.focusv');
  console.log('Focus button', await p.evaluate(() => location.hash.replace(/-t\w+/, '')));
  await p.goBack();
  await p.waitForFunction(() => !document.querySelector('.focusv'));
  console.log('browser Back leaves focus', await p.evaluate(() => location.hash.replace(/-t\w+/, '')));
  await p.goForward();
  await p.waitForSelector('.focusv');
  console.log('Forward returns to focus', true);
  await p.click('#sidebody a:text-is("Settings")');
  await p
    .locator('label:has-text("Show the top tabs too") input, .setrow:has-text("Show the top tabs too") input')
    .first()
    .check();
  await p.waitForFunction(() => getComputedStyle(document.querySelector('#tabs')).display !== 'none');
  console.log('setting brings tabs back', await p.evaluate(() => JSON.parse(localStorage.getItem('rb.user')).topTabs));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
