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
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace, or its first load can replace the seeded records
  await p.waitForSelector('#sidebody a:text-is("Overview")');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      name: 'Policy, "draft" | v2',
      code: 'P1',
      version: 'v2',
      status: 'official',
      owner: 'Acme',
    };
    S.relations = { r1: { topic: 't1', from: 'i1', to: 'i2', label: 'maps to', status: 'my link' } };
    S.containers = { k1: { topic: 't1', name: 'All items', kind: 'table', filter: {} } };
    S.pages = {
      p1: { topic: 't1', name: 'Summary', containers: ['k1'], at: 1 },
      p2: { topic: 't1', name: '.Working', containers: [], at: 2 },
    };
    S.plans = { x1: { topic: 't1', pri: 'High', action: 'Secret plan row', status: 'Open' } };
    ['items', 'relations', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForTimeout(500);
  await p.click('button:text-is("Export")');
  await p.click('dialog button:has-text("Markdown")');
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  await p.click('button:text-is("Export")');
  await p.click('dialog button:has-text("Web page")');
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  await p.click('button:text-is("Export")');
  await p.click('dialog button:has-text("Table")');
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  const sv = await p.evaluate(() => __saved);
  console.log('files', JSON.stringify(sv.map((s) => s.filename)));
  const md = sv[0].data;
  console.log('md has count line', md.includes('Checked 1 of 2 items, 1 not checked.'));
  console.log('md escapes pipe', md.includes('Policy, "draft" \\| v2'));
  console.log('md version once', md.includes('Acme, v2') && !md.includes('vv2'));
  console.log(
    'snapshot leaves out plan and internal page',
    !md.includes('Secret plan row') && !md.includes('.Working') && md.includes('- Summary'),
  );
  console.log('html escaped', sv[1].data.includes('&quot;draft&quot;') && !sv[1].data.includes('"draft"'));
  console.log(
    'csv quoted',
    sv[2].data.split('\r\n').find((l) => l.includes('Policy')),
  );
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Export page")');
  await p.click('dialog button:has-text("Markdown")');
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  const pg = await p.evaluate(() => __saved[__saved.length - 1]);
  console.log('page file', pg.filename, pg.data.includes('## All items'));
  await p.click('button:text-is("Export page")');
  await p.click('dialog button:has-text("Copy as text")');
  await p.waitForTimeout(200);
  console.log('copy box', (await p.inputValue('dialog textarea')).split('\n')[0]);
  console.log('errors', errs);
  await b.close();
})();
