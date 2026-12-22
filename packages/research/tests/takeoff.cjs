// Delete on a page only takes a note or an item off that page. Deleting for good is in the Pages and elements panel.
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
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    // note "h" was hidden while Hide was still there
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      if (!localStorage.getItem('rb.user'))
        localStorage.setItem('rb.user', JSON.stringify({ boardView: { t1_c0: { hidden: ['h'] } } }));
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        el = (o) => Object.assign({ topic: 't1', container: 'c0' }, o);
      S.containers = { c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} } };
      S.boardels = {
        a: el({ type: 'note', text: 'Only here', x: 40, y: 200 }),
        d: el({ type: 'note', text: 'Second note', x: 40, y: 380 }),
        h: el({ type: 'note', text: 'Out of sight', x: 700, y: 380 }),
        g: el({ type: 'group', label: 'Pair', members: ['a', 'd'] }),
        l: el({ type: 'link', from: 'a', to: 'd', label: 'leads to' }),
        m: el({ type: 'link', from: 'i1', to: 'd', label: 'backs up' }),
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 440, y: 200 } };
      S.placements = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const pick = async (p, id, touch) => {
    const r = await p.evaluate((x) => {
      const q = document.querySelector('#view .drag[data-id="' + x + '"] rect').getBoundingClientRect();
      return { x: q.left + 30, y: q.top + 10 };
    }, id);
    if (touch) await p.touchscreen.tap(r.x, r.y);
    else await p.mouse.click(r.x, r.y);
    await p.waitForSelector('#tkElMenu');
  };
  const says = (p) => p.$eval('#toast span', (e) => e.textContent);
  const undo = async (p) => {
    await p.click('#toast button');
    await settle(p);
  };
  const row = (p, id) =>
    p.$eval('#tkSide [data-el="' + id + '"] .tk-brsub', (e) => e.textContent.split(' \u00b7 ').pop());
  const drawn = (p) =>
    p.$$eval('#view .drag', (x) =>
      x
        .map((e) => e.dataset.id)
        .filter(Boolean)
        .sort()
        .join(' '),
    );

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  console.log('on the page', await drawn(p));
  await pick(p, 'a');
  console.log(
    'the bar',
    await p.$$eval('#tkElMenu button', (x) => x.map((e) => e.getAttribute('aria-label')).join(', ')),
  );
  await p.click('#tkElMenu [aria-label="More actions"]');
  console.log(
    'more offers to hide or delete',
    (await p.$$eval('#tkStrip button', (x) =>
      x
        .map((e) => e.getAttribute('aria-label'))
        .filter((t) => /hide|delete/i.test(t))
        .join(', '),
    )) || 'no',
  );
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await pick(p, 'a');
  await p.click('#tkElMenu [aria-label="Remove from this page"]');
  await p.waitForFunction(() => __store.boardels.a.container === 'main');
  await settle(p);
  console.log('its only page:', await says(p));
  console.log(
    'the note is kept',
    await p.evaluate(() => __store.boardels.a.text),
    'its link too',
    !!(await p.evaluate(() => __store.boardels.l)),
  );
  console.log('the group keeps', await p.evaluate(() => __store.boardels.g.members.join(' ')));
  console.log('left on the page', await drawn(p));
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide');
  console.log('the panel says', await row(p, 'a'));
  await undo(p);
  await p.waitForSelector('#view .drag[data-id="a"]');
  console.log(
    'undone',
    await p.evaluate(() => __store.boardels.a.container + ' ' + __store.boardels.g.members.join(' ')),
  );

  await pick(p, 'i1');
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !__store.layout.t1_c0_i1);
  await settle(p);
  console.log('Delete on an item keeps it', await p.evaluate(() => !!__store.items.i1), await row(p, 'i1'));
  await p.click('#tkSide [data-el="d"] .tk-broff');
  await p.waitForFunction(() => __store.boardels.d.container === 'main');
  await settle(p);
  console.log('the tick takes it off', await row(p, 'd'));
  await p.click('#tkSide [data-el="d"] [aria-label^="Add "]');
  await p.waitForSelector('#view .drag[data-id="d"]');
  await settle(p);
  console.log('and + puts it back', await row(p, 'd'));

  // the tick and the + again: the same place, and the links to what stayed on the page
  const place = (id) =>
    p.evaluate((x) => {
      const l = __store.layout['t1_c0_' + x],
        n = l || __store.boardels[x];
      return n.x + ',' + n.y;
    }, id);
  const links = () =>
    p.$$eval(
      '#view svg.board [data-id^="l:"]',
      (x) =>
        x
          .map((e) => e.dataset.id)
          .sort()
          .join(' ') || 'none',
    );
  await p.click('#tkSide [data-el="i1"] [aria-label^="Add "]');
  await p.waitForSelector('#view .drag[data-id="i1"]');
  await settle(p);
  for (const id of ['a', 'i1']) {
    const was = await place(id),
      drawnLinks = await links();
    await p.click('#tkSide [data-el="' + id + '"] .tk-broff');
    await p.waitForFunction((x) => !document.querySelector('#view .drag[data-id="' + x + '"]'), id);
    await settle(p);
    console.log(
      id,
      'off, links drawn',
      await links(),
      'links kept',
      await p.evaluate(() => !!__store.boardels.l && !!__store.boardels.m),
    );
    await p.click('#tkSide [data-el="' + id + '"] [aria-label^="Add "]');
    await p.waitForSelector('#view .drag[data-id="' + id + '"]');
    await settle(p);
    console.log(
      id,
      'back, same place',
      (await place(id)) === was,
      'same links',
      (await links()) === drawnLinks,
      drawnLinks,
    );
  }

  // several at once
  await p.keyboard.press('Escape');
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('Control+a');
  await settle(p);
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !document.querySelector('#view .drag[data-id="a"]'));
  await settle(p);
  console.log('several:', await says(p));
  console.log('all kept', await p.evaluate(() => ['a', 'd', 'h'].filter((x) => __store.boardels[x]).join(' ')));
  await undo(p);
  await p.waitForSelector('#view .drag[data-id="a"]');

  // hidden earlier
  await p.evaluate(() => (document.querySelector('.tk-brlist').scrollTop = 0));
  console.log('named', await p.$eval('.tk-brhid p', (e) => e.textContent), await row(p, 'h'));
  await p.click('.tk-brhid button');
  await p.waitForSelector('#view .drag[data-id="h"]');
  console.log('shown', await row(p, 'h'), (await p.$('.tk-brhid')) ? 'still named' : 'no longer named');

  // for good
  await p.click('#tkSide [data-el="a"] .tk-brdots');
  await p.waitForSelector('#tkBrMenu:popover-open');
  console.log('menu', await p.$eval('#tkBrMenu', (e) => e.innerText.trim().replace(/\s*\n\s*/g, ' | ')));
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !__store.boardels.a);
  await settle(p);
  console.log(await says(p));
  console.log('its link goes', !(await p.evaluate(() => __store.boardels.l)));
  await undo(p);
  await p.waitForFunction(() => !!__store.boardels.a && !!__store.boardels.l);
  console.log('undone', await drawn(p));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await pick(p, 'a', true);
  const size = await p.$eval('#tkElMenu [aria-label="Remove from this page"]', (e) => {
    const r = e.getBoundingClientRect();
    return Math.min(r.width, r.height) >= 44;
  });
  console.log('phone: the bar has it, big enough', size);
  await p.tap('#tkElMenu [aria-label="Remove from this page"]');
  await p.waitForFunction(() => __store.boardels.a.container === 'main');
  console.log('off', await says(p));
  await p.click('#tkMenuBtn');
  await p.click('#tkMenuBrowse');
  await p.waitForSelector('#tkSide');
  await p.tap('#tkSide [data-el="a"] .tk-brdots');
  await p.waitForSelector('#tkBrMenu:popover-open');
  console.log('menu', await p.$eval('#tkBrMenu', (e) => e.innerText.trim().replace(/\s*\n\s*/g, ' | ')));
  await p.tap('#tkBrMenu .tk-danger');
  await p.waitForFunction(() => !__store.boardels.a);
  console.log(await says(p));
  await ctx.close();
  await b.close();
  console.log('errors', errs.length ? errs.join(' / ') : 'none');
})();
