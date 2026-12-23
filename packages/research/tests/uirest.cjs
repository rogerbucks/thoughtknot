// The rest of the phone flows: Details keeps unsaved changes, and one Back leaves the board. The menu searches
// while the person types, and Home's picture shows what is on the board.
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
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
    S.containers = { c0: { topic: 't1', name: 'Plan board', kind: 'board', filter: {} } };
    S.boardels = { n1: note('Call the **supplier**', 40, 60), n2: note('Second note', 40, 260) };
    S.items = { i1: { topic: 't1', kind: 'control', name: 'Access control', status: 'official' } };
    S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 300, y: 60 } };
    S.pages = {
      p1: { topic: 't1', name: 'Plan', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Risks', parent: 'p1', containers: [], at: 2 },
    };
    ['items', 'layout', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  const text = (sel) => p.$$eval(sel, (x) => x.map((e) => e.textContent).join(' | '));
  const title = () => p.$eval('#tkTop .tk-title b', (e) => e.textContent);
  const home = async () => {
    await p.tap('#tkMenuBtn');
    await p.tap('#tkSheet .tk-sheetitem >> text=Home');
    await p.waitForSelector('.tk-homelist');
    await settle(p);
  };
  const tapNote = async (id) => {
    await p.tap(`#view .drag[data-id="${id}"]`);
    await p.waitForSelector('#tkElMenu');
    await settle(p);
  };
  await home();

  // Home's picture: the notes' own words, as plain text, and the sub-page card
  console.log('picture', await text('.tk-homepic .tk-pic'));
  console.log('an official item has its colour', await text('.tk-homepic .tk-pic.ok'));
  await p.tap('#tkHomeOpen');
  await p.waitForSelector('#view svg.board');
  await settle(p);

  // Back: choosing notes on the way adds no steps
  await tapNote('n1');
  await tapNote('n2');
  console.log('a note is selected', await p.evaluate(() => /-sn2$/.test(location.hash)));
  await p.goBack();
  await p.waitForSelector('.tk-homelist');
  console.log('one Back leaves the board', await title());
  await p.goForward();
  await p.waitForSelector('#view svg.board');
  await settle(p);
  console.log('Forward returns', await title());

  // A to-do's form: Close keeps what was typed, only for that to-do; Cancel and Save do not
  await p.evaluate(() => {
    const S = __store;
    S.plans = S.plans || {};
    ['Backup', 'Logging'].forEach((name, n) => {
      const id = 'i' + (n + 2);
      S.items[id] = { topic: 't1', kind: 'control', name, status: 'not checked' };
      S.layout['t1_c0_' + id] = { topic: 't1', item: id, container: 'c0', x: 40, y: 340 + n * 90 };
      S.plans['p' + (n + 2)] = { topic: 't1', action: name, pri: 'Medium', status: 'Open', at: { k: 'el', id } };
    });
    ['items', 'layout', 'plans'].forEach(__emit);
  });
  await p.waitForSelector('#view .drag[data-id="i3"]');
  await settle(p);
  const details = async (id) => {
    await tapNote(id);
    await p.tap('#tkElMenu [aria-label="More actions"]');
    await p.tap('#tkStrip [aria-label="Details"]');
    await p.click('#tkNoteParts [data-k="todo.open.' + id.replace('i', 'p') + '"]');
    await p.waitForSelector('#dlg[open] #f_action');
    await settle(p);
  };
  const words = () => p.inputValue('#dlg #f_action');
  const type = async (t) => {
    await p.click('#dlg #f_action');
    await p.keyboard.press('End');
    await p.keyboard.type(t);
  };
  const shut = async (sel) => {
    await p.click(sel);
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
  };
  const CLOSE = '#dlg .dhead button';
  await details('i2');
  await type(' with more');
  await shut(CLOSE);
  console.log('Close says', await text('#toast'));
  console.log('nothing saved yet', await p.evaluate(() => __store.plans.p2.action));
  await details('i3');
  console.log('another to-do has its own words', await words(), await p.locator('.tk-kept').count());
  await shut(CLOSE);
  await details('i2');
  console.log('opened again', await words(), '|', await text('.tk-kept'));
  await shut('#dlg .frm button[type="submit"]');
  await p.waitForFunction(() => /with more/.test(__store.plans.p2.action));
  console.log('Save saves it', await p.evaluate(() => __store.plans.p2.action));
  await details('i2');
  console.log('and keeps nothing', await p.locator('.tk-kept').count());
  await type(' again');
  await shut('#dlg .frm .frow button:text-is("Cancel")');
  await details('i2');
  console.log('Cancel drops it', await words());
  await type(' twice');
  await shut(CLOSE);
  await details('i2');
  await shut('.tk-kept button');
  await details('i2');
  console.log('Discard drops it', await words());
  await shut(CLOSE);

  // the menu: results while typing, at the top so the keyboard never covers them
  await p.tap('#tkMenuBtn');
  await p.waitForSelector('#tkSheet[open]');
  console.log(
    'the menu opens at the bottom',
    await p.$eval('#tkSheet', (e) => e.getBoundingClientRect().bottom === innerHeight),
  );
  await p.tap('#tkMenuQ');
  await p.keyboard.type('ris');
  console.log('results while typing', await text('#tkMenuList .tk-pallab'));
  console.log('at the top', await p.$eval('#tkSheet', (e) => e.getBoundingClientRect().top === 0));
  console.log('only results show', await p.locator('#tkSheet .tk-sheetitem:visible').count());
  await p.fill('#tkMenuQ', '');
  console.log('empty again shows the menu', (await p.locator('#tkSheet .tk-sheetitem:visible').count()) > 5);
  await p.fill('#tkMenuQ', 'ris');
  await p.tap('#tkMenuList >> text=Risks');
  await p.waitForFunction(() => !document.querySelector('#tkSheet[open]'));
  console.log('a result opens', await title());
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
