const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    window.__askServices = true;
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => window.__svc);
  await p.waitForTimeout(300);
  // start a call, then answer the question it raises (or none)
  const call = async (expr, answer) => {
    await p.evaluate((e) => {
      window.__r = 'pending';
      eval(e).then(
        () => (window.__r = 'sent'),
        (x) => (window.__r = 'refused: ' + x.message),
      );
    }, expr);
    // a call that asks opens the dialog; wait for it rather than a fixed pause, which raced busy CI runners
    if (answer) await p.waitForSelector('dialog[open] h2');
    else await p.waitForFunction(() => window.__r !== 'pending' || document.querySelector('dialog[open]'));
    const asked = (await p.isVisible('dialog')) ? await p.textContent('dialog h2') : 'no question';
    if (answer === 'Escape') await p.keyboard.press('Escape');
    else if (answer) await p.click(`dialog button:text-is("${answer}")`);
    await p.waitForFunction(() => window.__r !== 'pending');
    console.log(asked, '->', await p.evaluate(() => window.__r));
  };
  const saved = () => p.evaluate(() => Object.keys(((__store['data/users/u1'] || {}).services || {}).allow || {}));
  await call('__svc.sample({})');
  await call('__svc.sample({webSearch:true})', "Don't allow");
  await call('__svc.sample({webSearch:true})', 'Allow once');
  console.log('saved after once', JSON.stringify(await saved()));
  await call('__svc.sample({webSearch:true})', 'Always allow');
  console.log('saved after always', JSON.stringify(await saved()));
  await call('__svc.sample({webSearch:true})');
  await call("__svc.conn('Fastmail')", 'Escape');
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForSelector('ul.svcl li');
  const list = await p.$$eval('ul.svcl li', (x) => x.map((y) => y.textContent));
  console.log('settings lists', JSON.stringify(list));
  await p.click('button[aria-label="Remove Web search through Claude"]');
  await p.waitForFunction(() => !Object.keys(((__store['data/users/u1'] || {}).services || {}).allow || {}).length);
  console.log('saved after remove', JSON.stringify(await saved()));
  await call('__svc.sample({webSearch:true})', "Don't allow");
  console.log('errors', errs);
  await b.close();
})();
