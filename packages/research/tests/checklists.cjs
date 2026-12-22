// spec/36 checklists. A checklist is an element whose parts can be ticked. Each step is an element of its own.
// Ticking marks a step done and never makes it official. The parent shows how many steps are done.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    __store.boardels = __store.boardels || {};
    __store.boardels.cn1 = { topic: 't1', type: 'note', container: 'main', text: 'Workshop prep', x: 0, y: 0 };
    __emit('boardels');
  });
  await p.waitForFunction(() => __elm.of('cn1'));
  // 1. a note becomes a checklist, and steps added to it are parts
  await p.evaluate(() => __cl.make('cn1'));
  await p.waitForFunction(() => __elm.of('cn1').o.checklist === true);
  for (const s of ['Book room', 'Send agenda', 'Print cards']) {
    const n = await p.evaluate(() => __cl.steps('cn1').length);
    await p.evaluate((s) => __cl.add('cn1', s), s);
    await p.waitForFunction((n) => __cl.steps('cn1').length === n + 1, n);
  }
  console.log(
    'steps',
    await p.evaluate(() =>
      __cl
        .steps('cn1')
        .map((s) => s.text + (s.done ? ' [x]' : ' [ ]'))
        .join(', '),
    ),
  );
  console.log('line', await p.evaluate(() => __cl.line('cn1')));
  // 2. the checklist opens as a list of labelled tick boxes; ticking one saves it
  await p.evaluate(() => __cl.open('cn1'));
  await p.waitForSelector('#dlg ul.tkChecklist input[type=checkbox]');
  console.log(
    'list',
    await p.evaluate(() =>
      [...document.querySelectorAll('#dlg ul.tkChecklist input')].map((x) => x.getAttribute('aria-label')).join(', '),
    ),
  );
  await p.click('#dlg ul.tkChecklist li:nth-child(2) input');
  await p.waitForFunction(() => __cl.steps('cn1')[1].done);
  await p.evaluate(() => document.activeElement.blur());
  await p.evaluate(() => __cl.tick(__cl.steps('cn1')[0].id, true));
  await p.waitForFunction(() => /2 of 3/.test(document.querySelector('#dlg .tkChecklistBox .tkRollup').textContent));
  console.log('ticked', await p.evaluate(() => document.querySelector('#dlg .tkChecklistBox .tkRollup').textContent));
  console.log('roll-up', await p.evaluate(() => __rollup.text('cn1')));
  // 3. a step added from the box goes last
  await p.fill('#dlg .tkChecklistBox input[type=text]', 'Order lunch');
  await p.press('#dlg .tkChecklistBox input[type=text]', 'Enter');
  await p.waitForFunction(() => __cl.steps('cn1').length === 4);
  console.log('added', await p.evaluate(() => __cl.steps('cn1')[3].text));
  // 4. a tick is yes or no
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('bad tick', await tryIt(() => __gw.gw.patch('boardels', __cl.steps('cn1')[2].id, { done: 'yes' })));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
