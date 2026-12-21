// Interface: the redesign's tokens, the labels setting and the switch that turns the new interface on for a device.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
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
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  console.log('the test mock starts classic', await p.evaluate(() => !document.body.classList.contains('ui2')));
  await p.evaluate(() => (location.hash = '#settings'));
  await p.waitForSelector('#tkSettings');
  console.log('settings has the interface section', await p.$eval('#tkSettings h2', (e) => e.textContent));
  console.log('labels off by default', await p.$eval('#tkLabels', (e) => !e.checked));
  await p.check('#tkNew');
  await p.waitForFunction(() => document.body.classList.contains('ui2'));
  console.log('new interface on, kept on this device', await p.evaluate(() => localStorage.getItem('rb.ui')));
  console.log(
    'tokens',
    await p.evaluate(() =>
      ['--tk-accent', '--tk-ground', '--tk-official', '--tk-r-sheet']
        .map((k) => getComputedStyle(document.body).getPropertyValue(k).trim())
        .join(' '),
    ),
  );
  // dark mode: the Theme setting (or the device) switches every token to its dark value
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  console.log(
    'dark tokens',
    await p.evaluate(() =>
      ['--tk-ground', '--tk-surface', '--tk-ink']
        .map((k) => getComputedStyle(document.body).getPropertyValue(k).trim())
        .join(' '),
    ),
  );
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await p.emulateMedia({ colorScheme: 'dark' });
  console.log(
    'Light wins over a dark device',
    await p.evaluate(() => getComputedStyle(document.body).getPropertyValue('--tk-ground').trim()),
  );
  await p.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  console.log(
    'a dark device turns it dark',
    await p.evaluate(() => getComputedStyle(document.body).getPropertyValue('--tk-ground').trim()),
  );
  await p.emulateMedia({ colorScheme: 'light' });
  await p.waitForSelector('#tkLabels');
  await p.check('#tkLabels');
  await p.waitForFunction(() => document.body.classList.contains('tk-labels'));
  console.log('labels on, kept on this device', await p.evaluate(() => localStorage.getItem('rb.labels')));
  await p.waitForFunction(() => document.querySelector('#toast').textContent.length > 0);
  console.log('messages sit at the top', await p.$eval('#toast', (e) => e.getBoundingClientRect().top < 120));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.reload();
  await loaded(p);
  console.log(
    'both choices survive a reload',
    await p.evaluate(() => document.body.classList.contains('ui2') && document.body.classList.contains('tk-labels')),
  );
  await p.evaluate(() => (location.hash = '#settings'));
  await p.waitForSelector('#tkNew');
  await p.uncheck('#tkNew');
  await p.waitForFunction(() => !document.body.classList.contains('ui2'));
  console.log('turning it off brings the classic layout back', await p.evaluate(() => localStorage.getItem('rb.ui')));
  await ctx.close();
  // the app's own default, with nothing chosen on the device: the new interface
  const ctx2 = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errs.push(e.message));
  await p2.addInitScript(() => {
    window.__appDefault = true;
  });
  await p2.goto('file://' + OUT + '/index.html#overview');
  await p2.waitForSelector('#tkTop');
  console.log(
    'a new device gets the new interface',
    await p2.evaluate(() => document.body.classList.contains('ui2') && localStorage.getItem('rb.ui') === null),
  );
  await ctx2.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
