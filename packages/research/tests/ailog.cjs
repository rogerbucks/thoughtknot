// spec/04 What each AI was asked. There is one line for each request, on this device. It names the private notes that went
// along, and holds none of the words.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const press = async (name, scope) => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const lines = () =>
    p.evaluate(() =>
      JSON.parse(localStorage.getItem('rb.ailog') || '[]').map((x) => [x.ai, x.from, x.web, x.tools, x.held, x.end]),
    );
  const open = async () => {
    await p.evaluate(() => __reg.go('settings'));
    await settle(p);
    await p.locator('#aiLogOpen').click();
    await settle(p);
  };
  await open();
  say('at first', await p.locator('.ailog .mute').textContent());
  await press('Close', '#dlg');
  await p.evaluate(() => {
    __store.items = {
      h1: {
        topic: 't1',
        kind: 'document',
        ref: 'D1',
        name: 'Garden diary',
        definition: 'The beds flood in June.',
        status: 'not checked',
        ext: { ref: 'obsidian://open?vault=Home&file=Garden%20diary', feed: 'f', hash: '1' },
      },
    };
    __store.missions = {
      m1: { topic: 't1', name: 'Plan the garden', goal: 'Little work.', parts: [], createdAt: 1, rev: 1 },
    };
    ['items', 'missions'].forEach(__emit);
    window.__answers = [['Suggest a plan', '{"parts":[]}']];
    __reg.go('mission');
  });
  await settle(p);

  // a private note that was allowed is named. One that stayed out is not
  await press('Let Claude suggest a plan', '.tk-mi');
  await press('Go on without', 'dialog.tk-mayask[open]');
  await press('Let Claude suggest a plan', '.tk-mi');
  await press('Allow', 'dialog.tk-mayask[open]');
  say('kept', await lines());

  // a request that fails keeps its reason
  await p.evaluate(() => {
    window.__answers = [
      [
        'Suggest a plan',
        () => {
          throw new Error('The line was busy.');
        },
      ],
    ];
  });
  await press('Let Claude suggest a plan', '.tk-mi');
  await press('Go on without', 'dialog.tk-mayask[open]');
  say('failed', (await lines()).pop());
  say(
    'holds the words',
    await p.evaluate(() => /flood in June|Little work|Suggest a plan/.test(localStorage.getItem('rb.ailog'))),
  );

  await open();
  say(
    'shown',
    await p.evaluate(() =>
      [...document.querySelectorAll('.ailog li')].map((l) =>
        l.innerText.replace(/\s+/g, ' ').replace(/, [^,]*\d{4}, [^S]*/, ', (a time) '),
      ),
    ),
  );
  say('sideways', await p.evaluate(() => document.querySelector('#dlg').scrollWidth > innerWidth));
  await press('Clear the list', '#dlg');
  say('cleared', (await lines()).length);
  await p.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await settle(p);
  say('undone', (await lines()).length);
  say('errors', errs);
  await b.close();
})();
