// Search marks: a result opens with its record outlined and every match marked, in each view, until Clear.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#search');
  await p.waitForSelector('#srchq');
  await p.evaluate(() => {
    const S = __store;
    S.containers = { ca: { topic: 't1', name: 'Alpha board', kind: 'board' } };
    S.pages = { pa: { topic: 't1', name: 'Alpha', parent: '', at: 1, containers: ['ca'] } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'ca', text: 'Logging retention rules', x: 10, y: 10 },
      n2: { topic: 't1', type: 'note', container: 'ca', text: 'Backups are weekly', x: 300, y: 10 },
      n3: { topic: 't1', type: 'note', container: 'ca', text: 'Who reads the logging data', x: 10, y: 200 },
    };
    ['containers', 'pages', 'boardels'].forEach(__emit);
  });
  await p.selectOption('select[aria-label="Search mode"]', 'exact');
  await p.selectOption('select[aria-label="Where to search"]', 'ws');
  await p.fill('#srchq', 'logging');
  await p.waitForFunction(() => document.querySelectorAll('.sqres li a').length >= 2);
  console.log('no marks bar on the search view itself', !(await p.$('#sqmBar')));
  await p.click('.sqres li a:text("Logging retention rules")');
  await p.waitForSelector('#sqmBar');
  await p.waitForFunction(() => document.querySelector('#view svg .sqm-hit'));
  console.log('the opened note is outlined', await p.$$eval('#view svg .sqm-hit', (x) => x.map((e) => e.dataset.id)));
  console.log(
    'matching lines are lit',
    await p.$$eval('#view svg text.sqm-svg', (x) => x.map((e) => e.textContent).sort()),
  );
  console.log('bar', await p.$eval('#sqmBar span', (e) => e.textContent));
  // another view of the same page keeps the marks: its outline
  await p.click('.pmodes button:text("Outline")');
  await p.waitForFunction(() => document.querySelector('#view mark.sqm'));
  console.log(
    'marks in another view',
    await p.$$eval('#view mark.sqm', (x) => [...new Set(x.map((e) => e.textContent.toLowerCase()))]),
  );
  await p.click('#sqmClear');
  await p.waitForFunction(() => !document.querySelector('#sqmBar'));
  await p.click('.pmodes button:text("Whiteboard")');
  await p.waitForFunction(() => document.querySelector('#view svg .drag'));
  console.log(
    'Clear removes every mark',
    await p.evaluate(() => !document.querySelector('#view .sqm-hit, #view mark.sqm, #view .sqm-svg, #sqmBar')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
