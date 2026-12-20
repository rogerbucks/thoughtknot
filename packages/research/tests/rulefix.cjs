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
  await p.goto('file://' + OUT + '/index.html#rules');
  await p.waitForTimeout(600);
  await p.click('button:text-is("Check rules for contradictions")');
  await p.waitForSelector('button:text-is("Fix")');
  await p.click('button:text-is("Fix")');
  await p.waitForTimeout(600);
  const st = await p.evaluate(() => ({
    rules: __store.topics.t1.rules,
    order: __store.topics.t1.ruleOrder,
    plans: Object.values(__store.plans || {}).map((x) => [x.pri, x.where, x.status]),
  }));
  console.log('topic rules', JSON.stringify(st.rules.map((r) => [r.pri, r.text])));
  const i = st.order.indexOf('s10');
  console.log('placed after rule 10', st.order[i + 1] && st.order[i + 1].startsWith('t0:'));
  console.log('plan', JSON.stringify(st.plans));
  console.log('fixed badge', await p.$$eval('span.pill.ok', (x) => x.some((y) => y.textContent === 'Fixed')));
  console.log('errors', errs);
  await b.close();
})();
