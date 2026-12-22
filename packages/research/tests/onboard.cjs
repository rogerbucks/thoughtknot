// Getting started: the welcome, the sample workspace, the first steps on Home, and someone with only shared work.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const URL = 'file://' + OUT + '/index.html';
  const KINDS = ['topics', 'pages', 'containers', 'boardels', 'items', 'relations', 'plans', 'decisions', 'questions'];
  const open = async (viewport) => {
    const p = await b.newPage({ viewport });
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.goto(URL);
    await p.waitForFunction(() => !!document.querySelector('#tkTop') && !document.querySelector('.tk-homewait'));
    await p.evaluate(() => {
      __store.topics = {};
      __store.items = {};
      ['topics', 'items'].forEach(__emit);
    });
    await p.waitForSelector('.tk-welcome');
    return p;
  };
  const text = (p, sel) => p.$$eval(sel, (x) => x.map((e) => e.innerText.replace(/\s*\n\s*/g, ' / ')).join(' | '));
  const counts = (p) =>
    p.evaluate(
      (ks) => ks.map((k) => k + ' ' + Object.keys(__store[k] || {}).length).join(', '),
      KINDS.concat('layout', 'livelists', 'placements'),
    );
  // the app's own late address change must land first, so the page settles before it goes Home
  const home = async (p) => {
    await p.waitForFunction(() => !document.querySelector('dialog[open]'));
    await settle(p);
    await p.evaluate(() => (location.hash = '#home'));
    await p.waitForSelector('.tk-homelist');
    await settle(p);
  };
  const steps = (p) =>
    p.$$eval('.tk-obstep', (x) => x.filter((e) => /Done$/.test(e.innerText)).map((e) => e.dataset.step));
  const command = async (p, words) => {
    await p.keyboard.press('Control+k');
    await p.fill('#tkPalQ', words);
    await p.locator('.tk-palitem', { hasText: words }).first().click();
  };

  let p = await open({ width: 1280, height: 800 });
  console.log('welcome', await text(p, '.tk-welcome li b, .tk-welcome button'));

  // one click adds the whole sample and opens its first canvas; a double click adds only one
  await p.dblclick('#tkSample');
  await p.waitForSelector('#view svg.board');
  await settle(p);
  console.log('opens', (await text(p, '#tkTop .tk-crumb')).replace(/ \/ /g, ' '));
  console.log('holds', await counts(p));
  const trust = await p.evaluate(() => ({
    official: JSON.stringify([__store.items, __store.relations]).includes('"official"'),
    decided: Object.values(__store.decisions).some((d) => d.status !== 'open'),
    links: /https?:/.test(JSON.stringify([__store.items, __store.boardels, __store.plans, __store.questions])),
    dates: Object.values(__store.plans).every(
      (x) => x.start <= x.due && x.start >= new Date().toISOString().slice(0, 4),
    ),
  }));
  console.log('nothing official, decided or linked outside', !trust.official && !trust.decided && !trust.links);
  console.log('to-dos have dates', trust.dates);

  // the dated page works in the Timeline view, as its note says
  const tid = await p.evaluate(() => Object.keys(__store.topics)[0]);
  await p.evaluate((t) => (location.hash = '#pages-t' + t + '-p' + t + 'cpage'), tid);
  await p.waitForFunction(() => /Opening day/.test(document.querySelector('#tkTop').innerText));
  await settle(p);
  console.log(
    'Timeline is offered',
    await p.$$eval('#tkTop option, #tkTop .tk-segbtn', (x) => x.some((e) => /Timeline/.test(e.textContent))),
  );

  // the steps tick from what was done
  await home(p);
  console.log('steps', await text(p, '#tkSteps h2, .tk-obstep b'));
  console.log('done after looking', await steps(p));
  await p.click('[data-step="ask"]');
  await p.waitForSelector('#tkAskSheet[open]');
  console.log('Ask Claude opens the ask sheet', await p.locator('#view svg.board').count());
  await p.locator('#tkAskSheet textarea, #tkAskSheet input').first().fill('What is missing?');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => Object.values(__store.topics)[0].onboard);
  await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await p.evaluate(
    ([t, at]) => {
      const el = { topic: t, container: t + 'acanvas', by: 'you', createdAt: at, updatedAt: at };
      __store.boardels.mine1 = { ...el, type: 'note', text: 'Mine', x: 600, y: 60 };
      __store.boardels.mine2 = { ...el, type: 'link', from: 'mine1', to: t + 'a1', label: '' };
      __emit('boardels');
    },
    [tid, 5],
  );
  await home(p);
  console.log('done after a note, a link and a request', await steps(p));
  await p.click('[data-step="decide"]');
  await p.click('.dec button:text-is("Decide")');
  await p.fill('dialog[open] textarea >> nth=0', 'It has water.');
  await p.click('dialog[open] button:text-is("Decide")');
  await p.waitForFunction(() => Object.values(__store.decisions)[0].status === 'decided');
  await home(p);
  console.log('done after deciding', await text(p, '#tkSteps h2'));

  // asked for again: the same one opens
  await command(p, 'Getting started');
  await settle(p);
  console.log('still one sample', await p.evaluate(() => Object.keys(__store.topics).length));

  // hidden, then back from search
  await p.click('#tkStepsHide');
  await p.waitForSelector('#tkSteps', { state: 'detached' });
  console.log('hidden', await p.locator('#tkSteps').count());
  await command(p, 'Getting started');
  await p.waitForSelector('#tkSteps');
  console.log('back', await p.locator('#tkSteps').count());

  // removed whole, and back whole
  const before = await counts(p);
  await p.click('#tkSampleRemove');
  await p.click('dialog[open] button:text-is("Remove")');
  await p.waitForSelector('.tk-welcome');
  await settle(p);
  console.log('removed', await counts(p));
  await p.click('#toast button');
  await p.waitForSelector('.tk-homelist');
  await settle(p);
  console.log('Undo brings all of it back', (await counts(p)) === before);
  await p.close();

  // a phone: one column, and nothing wider than the screen
  p = await open({ width: 390, height: 844 });
  await p.click('#tkSample');
  await p.waitForSelector('#view svg.board');
  await home(p);
  console.log(
    'phone: steps fit',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    await p.$$eval('.tk-obstep', (x) => x.every((e) => e.getBoundingClientRect().height >= 44)),
  );
  await p.close();

  // a save that fails says why and leaves nothing
  p = await open({ width: 390, height: 844 });
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/plans']));
  await p.click('#tkSample');
  await p.waitForFunction(() => /could not be saved/.test(document.querySelector('#toast').innerText));
  await settle(p);
  console.log('failed', await text(p, '#toast'));
  console.log('nothing left', await counts(p));
  // only shared work: the sample is offered beside it
  await p.evaluate(() => {
    window.__failWrites = [];
    __store.shared_topics = { g1: { name: 'Shared with me', createdAt: 1, sharedBy: 'u9' } };
    __emit('shared_topics');
  });
  await p.waitForSelector('#tkNewHere');
  await settle(p);
  console.log('only shared work', await text(p, '#tkNewHere, .tk-homelist li b'));
  await p.click('#tkSample');
  await p.waitForSelector('#view svg.board');
  await home(p);
  console.log('with the sample', await p.locator('#tkNewHere').count(), await p.locator('#tkSteps').count());
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
