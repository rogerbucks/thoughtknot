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
  const errs = [];
  const open = async (vp, hash) => {
    const p = await b.newPage({ viewport: vp });
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.goto('file://' + OUT + '/index.html' + (hash || ''));
    await p.waitForTimeout(600);
    return p;
  };
  const cls = (p) =>
    p.evaluate(() => ['side-on', 'side-pin', 'side-mini'].filter((c) => document.body.classList.contains(c)).join(' '));
  // a new person: pinned by default, on a wide and a narrow screen
  let p = await open({ width: 1366, height: 900 });
  console.log('new user wide', await cls(p), 'opens on', await p.evaluate(() => location.hash || '(none)'));
  await p.close();
  p = await open({ width: 900, height: 600 }, '#map');
  console.log('new user narrow', await cls(p));
  await p.mouse.click(700, 400);
  await p.waitForTimeout(200);
  console.log('click away keeps it', await cls(p));
  await p.click('#sidepin');
  await p.waitForTimeout(300);
  console.log('after unpin', await cls(p), await p.textContent('#sidepin'));
  await p.mouse.click(700, 400);
  await p.waitForTimeout(200);
  console.log('unpinned closes on click away', await cls(p));
  console.log('saved', await p.evaluate(() => JSON.parse(localStorage.getItem('rb.user')).pinNav));
  await p.close();
  // settings view
  p = await open({ width: 1366, height: 900 }, '#settings');
  console.log('sections', await p.$$eval('#view h2', (x) => x.map((y) => y.textContent)));
  const nums = await p.$$('#view input[type=number]');
  await nums[0].fill('5');
  await nums[0].press('Tab');
  await p.waitForTimeout(400);
  console.log(
    'workspace cap saved',
    await p.evaluate(() => __store.topics.t1.settings && __store.topics.t1.settings.cap),
  );
  await p.goto('file://' + OUT + '/index.html#research');
  await p.waitForFunction(() => /\d+ of \d+ open/.test(document.querySelector('#view').textContent));
  console.log('queue says', (await p.textContent('#view')).match(/\d+ of \d+ open/)[0]);
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForSelector('#view select');
  // a locator retries if the view renders again before the pick
  await p.locator('#view select').nth(1).selectOption('csv');
  await p.waitForTimeout(300);
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Export")');
  console.log('export primary', await p.$eval('dialog .btn.primary', (x) => x.textContent));
  // display preset: one click sets several choices, each saved on its own
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForSelector('#view select');
  await p.click('button:text-is("Easier to read")');
  await p.waitForTimeout(300);
  console.log(
    'preset',
    await p.evaluate(() => {
      const u = JSON.parse(localStorage.getItem('rb.user'));
      return [
        u.textSize,
        u.contrast,
        document.body.classList.contains('ts-large'),
        document.body.classList.contains('more-contrast'),
      ].join(' ');
    }),
    'view still',
    await p.evaluate(() => location.hash.split('-')[0]),
  );
  console.log('errors', errs);
  await b.close();
})();
