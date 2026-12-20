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
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(500);
  await p.fill('#chatIn', 'decision check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', await p.evaluate(() => window.__lastReply));
  await p.goto('file://' + OUT + '/index.html#decisions');
  await p.waitForTimeout(500);
  console.log(
    'tab',
    await p.$$eval('#tabs a', (x) => x.some((a) => a.textContent === 'Decisions')),
    'summary',
    await p.textContent('.sowhat'),
  );
  await p.click('button:text-is("Record a decision")');
  await p.fill('#f_question', 'Which tier for verification?');
  await p.fill('#f_options', 'Complex | Accurate | Slower\nDefault | Fast | Misses detail');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.click('section.dec:has(h3:text-is("Which tier for verification?")) button:text-is("Decide")');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(200);
  console.log('needs why', await p.textContent('dialog .ferr'));
  await p.fill('#f_why', 'Verification must not miss detail.');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log(
    'records',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.decisions || {})
          .map((d) => [d.question, d.status, d.chosen, d.by, d.options.length, d.why])
          .sort(),
      ),
    ),
  );
  console.log(
    'chosen row',
    await p.textContent('section.dec:has(h3:text-is("Which tier for verification?")) tr.chosen'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
