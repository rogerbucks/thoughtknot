// Replay a path (spec/20): the stages one card has been in, from its change log, and the column it just reached lights up.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    __store.containers = { k1: { topic: 't1', name: 'Work', kind: 'kanban', filter: {} } };
    __store.pages = { p1: { topic: 't1', name: 'Backlog', parent: '', at: 1, containers: ['k1'] } };
    __store.plans = {
      pl1: { topic: 't1', action: 'Write the plan', pri: 'High', status: 'Open', rev: 1 },
      pl2: { topic: 't1', action: 'Never moved', pri: 'Low', status: 'Open', stage: 'Next', rev: 1 },
    };
    // the card was made in Backlog, Claude moved it, and one change was not a move
    const at = (n) => Date.UTC(2026, 0, n, 9, 0);
    __store.provenance = {
      'plans~pl1': {
        topic: 't1',
        c: 'plans',
        rid: 'pl1',
        open: true,
        signed: [],
        entries: [
          {
            at: at(1),
            by: 'u1',
            src: 'you',
            act: 'create',
            f: { topic: [null, 't1'], action: [null, 'Write the plan'] },
          },
          { at: at(2), by: 'claude', src: 'ai', act: 'edit', f: { stage: [null, 'Doing'] } },
          { at: at(3), by: 'u1', src: 'you', act: 'edit', f: { pri: ['Low', 'High'] } },
          { at: at(4), by: 'u1', src: 'you', act: 'edit', f: { stage: ['Doing', 'Next'] } },
        ],
      },
    };
    __store.plans.pl1.stage = 'Next';
    ['containers', 'pages', 'plans', 'provenance'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('.kcard[data-id="pl1"]');
  await settle(p);
  // a card moved now lights up the column it reached, and that ends
  const seen = p.waitForSelector('.kcol[data-stage="Doing"][data-reached="pl1"]');
  await p.click('.kcard[data-id="pl1"] button:text-is("→")');
  await seen;
  console.log('column lights up', true);
  await settle(p);
  console.log('and ends', await p.$$eval('[data-reached]', (x) => x.length));
  const menu = async (id) => {
    const at = await p.locator('.kcard[data-id="' + id + '"] p').boundingBox();
    await p.mouse.click(at.x + 5, at.y + 5, { button: 'right' });
    return p.$$eval('#ctxmenu .ctxi', (x) =>
      x
        .map((e) => e.textContent)
        .filter((t) => /Replay/.test(t))
        .join(),
    );
  };
  console.log('a card that never moved offers', JSON.stringify(await menu('pl2')));
  await p.keyboard.press('Escape');
  console.log('a card that moved offers', JSON.stringify(await menu('pl1')));
  await p.click('#ctxmenu .ctxi:text-is("Replay its path")');
  await p.waitForSelector('.rpview');
  // the last step has the time of this run, so its date is left out
  const steps = () =>
    p.$$eval('.rplist li', (x) =>
      x.map((e, i) => (i === 3 ? e.textContent.replace(/\d{4}-.*?,/, 'now,') : e.textContent)),
    );
  console.log(JSON.stringify(await steps()));
  const now = () =>
    p.evaluate(() => {
      const on = document.querySelector('.rpbox.on');
      return on.getAttribute('data-stage') + ' | ' + document.querySelector('.rpsay').textContent.slice(0, 12);
    });
  console.log('starts', await now(), '|', await p.getAttribute('.rpview svg', 'aria-label'));
  await p.click('.rpview button:text-is("Forward")');
  console.log('forward', await now());
  await p.click('.rpview button:text-is("Back")');
  console.log('back', await now());
  await p.selectOption('.rpview select', 'fast');
  await p.click('#rpPlay');
  console.log('playing', await p.textContent('#rpPlay'));
  await p.waitForFunction(() => document.querySelector('#rpPlay').textContent === 'Play again');
  console.log('played', await now());
  const dot = () =>
    p.$eval('.rpdot', (d) => [d.getAttribute('cx'), d.getAttribute('cy')].map((v) => Math.round(+v)).join());
  // the dot comes to rest at the end of the last step
  await p.waitForFunction(() => {
    const arc = document.querySelector('.rparc.on');
    const end = arc.getPointAtLength(arc.getTotalLength());
    return Math.abs(document.querySelector('.rpdot').getAttribute('cx') - end.x) < 0.01;
  });
  console.log('dot', await dot());
  // reduced motion: the dot is at the end of the step at once
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.click('.rpview button:text-is("Back")');
  await p.click('.rpview button:text-is("Forward")');
  console.log('dot without motion', await dot());
  await p.click('dialog .dhead button');
  // it reads only
  console.log(
    'store',
    await p.evaluate(() =>
      Object.values(__store.plans)
        .map((x) => x.stage)
        .join(),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
