// Interface Ask and Draw: the new default, the screen budget, the Ask plan with Confirm and Undo, Draw and page colours.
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
  const errs = [];
  const seed = (p) =>
    p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Security board', kind: 'board', filter: {} } };
      S.boardels = {
        n1: { topic: 't1', type: 'note', container: 'c0', text: 'Start here', x: 40, y: 40 },
        n2: { topic: 't1', type: 'note', container: 'c0', text: 'Second idea', x: 300, y: 160 },
        n3: { topic: 't1', type: 'note', container: 'c0', text: 'From the feed only', x: 40, y: 300, fromFeed: true },
      };
      S.pages = { p1: { topic: 't1', name: 'Security', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'pages'].forEach(__emit);
    });
  // a new device: nothing chosen, so the app's own default shows
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      window.__appDefault = true;
      localStorage.setItem('rb.guide', '1');
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    await seed(p);
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="n2"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await p.waitForTimeout(300);
    return { ctx, p };
  };
  const count = (p, type) =>
    p.evaluate((t) => Object.values(__store.boardels).filter((e) => e.type === t).length, type);
  // how much of the screen the bars take, and whether the canvas fills the rest
  const budget = (p) =>
    p.evaluate(() => {
      const r = (s) => {
        const e = document.querySelector(s);
        return e && e.getBoundingClientRect().height ? e.getBoundingClientRect() : null;
      };
      const wrap = r('#view .boardwrap'),
        svg = r('#view svg.board'),
        top = r('#tkTop'),
        bottom = r('#tkBottom');
      const bars = (top ? top.height : 0) + (bottom ? bottom.height : 0);
      return {
        boardTop: Math.round(wrap.top),
        barsShare: Math.round((bars / innerHeight) * 100),
        reachesBottom: Math.abs((bottom ? bottom.top : innerHeight) - wrap.bottom) < 2 || Math.round(wrap.bottom),
        canvasFills: svg.width >= wrap.width - 1 && svg.height >= wrap.height - 1,
      };
    });
  const visible = (p, sel) =>
    p.evaluate((s) => {
      const e = document.querySelector(s);
      if (!e) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }, sel);

  // ---------- desktop ----------
  let { ctx, p } = await start({ width: 1440, height: 900 }, false);
  console.log('a new device gets the new interface', await p.evaluate(() => document.body.classList.contains('ui2')));
  const bd = await budget(p);
  console.log('desktop budget', JSON.stringify(bd), bd.boardTop <= 64 && bd.barsShare <= 10);
  console.log(
    'the old Tools switch is gone',
    await p.evaluate(() => [...document.querySelectorAll('#cfMore, .cf-toolbtn')].every((e) => !e.offsetWidth)),
  );
  // empty canvas far from the notes still takes a click
  await p.mouse.click(1100, 640);
  await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.type === 'note').length === 4);
  console.log('a click on far empty canvas adds a note', await count(p, 'note'));
  await p.keyboard.press('Escape');
  await p.evaluate(() => {
    const id = Object.keys(__store.boardels).find((k) => __store.boardels[k].type === 'note' && !/^n\d$/.test(k));
    delete __store.boardels[id];
    __emit('boardels');
  });
  await p.waitForFunction(() => document.querySelectorAll('#view svg.board .drag').length === 3);

  // Ask: a plan first, nothing changes until Confirm
  await p.evaluate(() => {
    window.__answers = [
      [
        'Request: What is missing',
        (txt) => {
          window.__prompt = txt;
          return JSON.stringify({
            answer: 'Supplier risk is missing.',
            changes: [
              { op: 'add_note', text: 'Supplier risk', near: 'n2' },
              { op: 'link', from: 'n1', to: 'n2', label: 'leads to' },
              { op: 'status', id: 'nope', status: 'official' },
              { op: 'launch_rocket' },
            ],
          });
        },
      ],
    ];
  });
  await p.click('#tkDockAsk');
  await p.waitForSelector('#tkAskQ');
  console.log(
    'suggestions',
    await p.$$eval('#tkAskSheet .tk-sug', (x) => x.map((e) => e.textContent.trim()).join(', ')),
  );
  await p.fill('#tkAskQ', 'What is missing?');
  await p.click('#tkAskSend');
  await p.waitForSelector('#tkPlan');
  console.log('answer', await p.$eval('#tkAskSheet .tk-answer', (e) => e.textContent));
  console.log('Claude will', await p.$$eval('#tkPlan li', (x) => x.map((e) => e.textContent).join(' | ')));
  console.log('left out', await p.$eval('#tkLeftOut', (e) => e.textContent));
  console.log('nothing changed yet', (await count(p, 'note')) === 3 && (await count(p, 'link')) === 0);
  console.log(
    'the request leaves out feed notes',
    await p.evaluate(() => /Start here/.test(window.__prompt) && !/From the feed only/.test(window.__prompt)),
  );
  await p.click('#tkAskConfirm');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.type === 'link'));
  console.log(
    'Confirm makes the changes, marked as Claude\u2019s',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.by === 'claude')
        .map((e) => e.type + (e.text ? ':' + e.text : '') + (e.label ? ':' + e.label : ''))
        .sort()
        .join(', '),
    ),
  );
  await p.waitForSelector('#toast button');
  console.log('message', await p.$eval('#toast span', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.type === 'link'));
  console.log('one Undo takes it all back', (await count(p, 'note')) === 3 && (await count(p, 'link')) === 0);

  // Draw: the dock becomes the draw bar
  await p.click('#tkDockDraw');
  await p.waitForSelector('#tkDrawDone');
  console.log(
    'draw bar',
    await p.$$eval('#tkDock [aria-label]', (x) => x.map((e) => e.getAttribute('aria-label')).join(', ')),
  );
  console.log('hint', await p.$eval('#tkHint', (e) => e.textContent));
  await p.click('#tkDock .tk-swatch:nth-of-type(2)');
  await p.waitForSelector('#tkDock .tk-swatch[aria-pressed=true][title="#4338CA"]');
  console.log('colour chosen', await p.$eval('#tkDock .tk-swatch[aria-pressed=true]', (e) => e.title));
  await p.mouse.move(900, 500);
  await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(900 + i * 15, 500 + i * 6);
  await p.mouse.up();
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.type === 'ink'));
  console.log(
    'a stroke in that colour',
    await p.evaluate(() => Object.values(__store.boardels).find((e) => e.type === 'ink').col),
  );
  // the picker: three tabs, and a colour added to the page
  await p.click('#tkWheel');
  await p.waitForSelector('#tkPicker');
  console.log('picker tabs', await p.$$eval('#tkPicker [role=tab]', (x) => x.map((e) => e.textContent).join(', ')));
  await p.click('#tkPicker .tk-cell:nth-child(20)');
  await p.click('#tkAddColour');
  await p.waitForFunction(() => (__store.pages.p1.palette || []).length === 6);
  console.log('added to the page', await p.evaluate(() => __store.pages.p1.palette.length));
  await p.click('#tkPicker .tk-rmcol:last-of-type');
  if (process.env.DBG)
    console.log(
      await p.evaluate(() => [
        document.querySelector('dialog[open]') && document.querySelector('dialog[open]').innerText.slice(0, 300),
        JSON.stringify(__store.pages.p1.palette),
        document.querySelector('#toast').textContent,
      ]),
    );
  await p.waitForFunction(() => __store.pages.p1.palette.length === 5);
  console.log('removed again, with Undo', await p.$eval('#toast span', (e) => e.textContent));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open] #tkPicker'));
  // Done offers to turn the sketch into notes and links, and Convert hands it to Claude's checked preview
  await p.click('#tkDrawDone');
  await p.waitForSelector('#tkConvert');
  console.log('Done asks', await p.$eval('dialog[open] h2, dialog[open] h3', (e) => e.textContent));
  await p.click('#tkConvertBtn');
  await p.waitForFunction(() =>
    /Turn drawing into notes/.test((document.querySelector('dialog[open]') || {}).textContent || ''),
  );
  console.log('Convert opens the checked preview', true);
  console.log('the dock is back', await p.evaluate(() => !!document.querySelector('#tkDock #tkDockAsk')));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  const bp = await budget(p);
  console.log('phone budget', JSON.stringify(bp), bp.boardTop <= 60 && bp.barsShare <= 15);
  await p.tap('#tkBottom #tkAsk');
  await p.waitForSelector('#tkAskQ');
  console.log('Send fits on screen', await visible(p, '#tkAskSend'));
  await p.tap('#tkAskSheet .tk-sug:last-child');
  await p.waitForSelector('#tkDrawDone');
  console.log('Sketch an idea starts Draw, and Done shows', await visible(p, '#tkDrawDone'));
  await ctx.close();

  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
