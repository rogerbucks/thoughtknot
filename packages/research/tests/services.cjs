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
    // wait for the question, or for the call to finish without one
    await p.waitForFunction(() => document.querySelector('dialog.svcdlg[open]') || window.__r !== 'pending');
    const asked = (await p.isVisible('dialog.svcdlg[open]'))
      ? await p.textContent('dialog.svcdlg[open] h2')
      : 'no question';
    if (answer === 'Escape') await p.keyboard.press('Escape');
    else if (answer) await p.click(`dialog.svcdlg button:text-is("${answer}")`);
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
  await p.waitForFunction(() => !(((__store['data/users/u1'] || {}).services || {}).allow || {}).web);
  console.log('saved after remove', JSON.stringify(await saved()));
  await call('__svc.sample({webSearch:true})', "Don't allow");
  // a failed save of Always allow: the call goes ahead once, and the next call asks again
  await p.evaluate(() =>
    window.claude.use('db').then((db) => {
      const doc = db.doc;
      db.doc = function (path) {
        const r = doc.call(db, path);
        if (/\/services$/.test(path) && window.__failSave) r.set = () => Promise.reject(new Error('offline'));
        return r;
      };
    }),
  );
  await p.evaluate(() => (window.__failSave = true));
  await call('__svc.sample({webSearch:true})', 'Always allow');
  console.log('toast', await p.textContent('#toast'));
  await p.evaluate(() => (window.__failSave = false));
  await call('__svc.sample({webSearch:true})', "Don't allow");
  // two questions at once, over an open dialog: one shows at a time, and the open dialog stays
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Export")');
  await p.waitForSelector('dialog#dlg[open]');
  await p.evaluate(() => {
    window.__two = {};
    __svc.sample({ webSearch: true }).then(
      () => (__two.web = 'sent'),
      () => (__two.web = 'refused'),
    );
    __svc.conn('Fastmail').then(
      () => (__two.conn = 'sent'),
      (x) => (__two.conn = /not allowed/.test(x.message) ? 'refused' : 'sent'),
    );
  });
  await p.waitForSelector('dialog.svcdlg[open]');
  console.log('first', await p.$$eval('dialog.svcdlg[open]', (x) => x.map((d) => d.querySelector('h2').textContent)));
  await p.click('dialog.svcdlg button:text-is("Allow once")');
  await p.waitForFunction(() =>
    /Fastmail/.test((document.querySelector('dialog.svcdlg[open] h2') || {}).textContent || ''),
  );
  console.log('second', await p.$$eval('dialog.svcdlg[open]', (x) => x.map((d) => d.querySelector('h2').textContent)));
  await p.click('dialog.svcdlg button:text-is("Don\'t allow")');
  await p.waitForFunction(() => __two.web && __two.conn);
  console.log(
    'both',
    JSON.stringify(await p.evaluate(() => __two)),
    'export still open',
    await p.isVisible('dialog#dlg[open]'),
  );
  console.log('errors', errs);
  await b.close();
})();
