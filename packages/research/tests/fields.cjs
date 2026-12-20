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
  const ask = async (q) => {
    await p.goto('file://' + OUT + '/index.html#claude');
    await p.waitForTimeout(400);
    await p.evaluate(() => {
      window.__lastReply = '';
    });
    await p.fill('#chatIn', q);
    await p.click('#chatSend');
    await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
    return p.evaluate(() => window.__lastReply);
  };
  console.log('before', await ask('fields check'));
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Data model")');
  await p.waitForTimeout(200);
  await p.click('dialog tr:has-text("Frameworks") button:has-text("Fields")');
  await p.waitForTimeout(200);
  await p.click('dialog button:text-is("Plan item")');
  await p.waitForTimeout(500);
  await p.fill('#f_label', 'Risk');
  await p.selectOption('#f_type', 'select');
  await p.fill('#f_options', 'Low');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(200);
  console.log('one-value choice refused', await p.textContent('dialog .ferr'));
  await p.fill('#f_options', 'Low, High');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log(
    'fields',
    JSON.stringify(
      await p.evaluate(() =>
        (__store.topics.t1.model.fields.framework || []).map((f) => [f.id, f.type, f.role || '', f.options.length]),
      ),
    ),
  );
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
  await p.waitForTimeout(200);
  await p.fill('#f_x_start', '2027-01-04');
  await p.fill('#f_x_done', '150');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(200);
  console.log('percent refused', await p.textContent('dialog .ferr'));
  await p.fill('#f_x_done', '40');
  await p.fill('#f_x_duration', '30');
  await p.check('#f_x_milestone');
  await p.selectOption('#f_x_risk', 'High');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log('values', JSON.stringify(await p.evaluate(() => __store.items.i1.f)));
  console.log('row line', await p.textContent('tr:has-text("NIST CSF") .small.mono'));
  console.log('after', await ask('fields check'));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
