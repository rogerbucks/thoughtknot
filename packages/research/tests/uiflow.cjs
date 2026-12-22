// Interface flows on a phone, with real touch events: every state has a way out, and leaving one never loses work.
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
  // two boards: one with two notes, one far wider and taller than the phone
  await p.evaluate(() => {
    const S = __store,
      note = (container, text, x, y) => ({ topic: 't1', type: 'note', container, text, x, y });
    S.containers = {
      c0: { topic: 't1', name: 'Small board', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Wide board', kind: 'board', filter: {} },
    };
    S.boardels = { n1: note('c0', 'First note', 40, 60), n2: note('c0', 'Second note', 40, 260) };
    for (let i = 0; i < 8; i++) S.boardels['w' + i] = note('c1', 'Wide ' + i, 40 + i * 260, 60 + i * 170);
    S.pages = {
      p1: { topic: 't1', name: 'Small', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Wide', containers: ['c1'], at: 2 },
    };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  const open = async (hash, sel) => {
    await p.waitForFunction(
      ([h, s]) => {
        if (document.querySelector(s)) return true;
        location.hash = h;
        return false;
      },
      [hash, sel],
      { polling: 500 },
    );
    await settle(p);
  };
  const small = () => open('#pages-tt1-pp1', '#view .drag[data-id="n2"]');
  const wide = () => open('#pages-tt1-pp2', '#view .drag[data-id="w7"]');
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
  const tap = async (q) => {
    await touch('touchStart', [q]);
    await touch('touchEnd', []);
    await settle(p);
  };
  const slide = async (dx, dy, from) => {
    for (let k = 1; k <= 8; k++)
      await touch(
        'touchMove',
        from.map((q) => [q[0] + (dx * k) / 8, q[1] + (dy * k) / 8]),
      );
    await touch('touchEnd', []);
    await settle(p);
  };
  // two fingers as they really land: one, a little movement, then the other
  const two = async (q, dx, dy) => {
    await touch('touchStart', [q]);
    await touch('touchMove', [[q[0] + 12, q[1] + 12]]);
    const at = [
      [q[0] + 12, q[1] + 12],
      [q[0] + 92, q[1] + 60],
    ];
    await touch('touchStart', at);
    await slide(dx, dy, at);
  };
  const spot = (sel) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [Math.round(r.left + Math.min(60, r.width / 2)), Math.round(r.top + r.height / 2)];
    }, sel);
  const note = (id) => spot('#view .drag[data-id="' + id + '"]');
  const near = (a, z) => Math.abs(a[0] - z[0]) <= 2 && Math.abs(a[1] - z[1]) <= 2;
  const has = (sel) => p.evaluate((s) => !!document.querySelector(s), sel);
  const sign = () => p.evaluate(() => (document.querySelector('#tkSign') || {}).innerText || 'none').then(oneLine);
  const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
  const press = async (sel) => {
    await p.click(sel);
    await settle(p);
  };
  const tool = async (name) => {
    await tap(await spot('#tkToolsBtn'));
    await press('#tkStrip [aria-label="' + name + '"]');
  };
  const kinds = (type) =>
    p.evaluate((t) => Object.values(__store.boardels).filter((e) => e.type === t && e.container === 'c0').length, type);
  const EMPTY = [300, 620];

  await small();
  // ---------- pan ----------
  const f0 = await note('n1');
  await touch('touchStart', [[300, 560]]);
  await slide(-50, 40, [[300, 560]]);
  const f1 = await note('n1');
  console.log('one finger on empty space moves the board', near([f0[0] - 50, f0[1] + 40], f1), await sign());
  const a0 = await note('n1');
  await two([150, 520], 60, 40);
  const a1 = await note('n1');
  console.log('a small board pans right and down', a1[0] - a0[0] > 40 && a1[1] - a0[1] > 20);
  await tap(await note('n2'));
  console.log(
    'a tap on a note keeps the board where it is',
    near(a1, await note('n1')),
    await p.$eval('#tkElMenu', (e) => e.getAttribute('aria-label')),
  );
  await tap(EMPTY);
  await tool('Pan');
  console.log('sign:', await sign());
  const b0 = await note('n2'),
    at0 = await p.evaluate(() => [__store.boardels.n2.x, __store.boardels.n2.y].join());
  await touch('touchStart', [b0]);
  await slide(40, 60, [b0]);
  const b1 = await note('n2');
  console.log(
    'the Pan tool pans from on top of a note, and the note stays put on its board',
    b1[1] - b0[1] > 40,
    at0 === (await p.evaluate(() => [__store.boardels.n2.x, __store.boardels.n2.y].join())),
  );
  await tap(await note('n2'));
  console.log('a tap still opens its menu', await has('#tkElMenu'));
  await tap(EMPTY);
  await press('#tkSign button');
  console.log('Done turns Pan off:', await sign());

  // ---------- Draw ----------
  await tool('Draw');
  const d0 = await note('n1');
  await two([150, 520], -40, -40);
  const d1 = await note('n1');
  console.log('two fingers in Draw pan and leave no stroke', d0[1] - d1[1] > 20, await kinds('ink'));

  // ---------- leaving a board ----------
  await wide();
  await small();
  console.log('Draw ends with the board', !(await has('#tkHint')));
  await tool('Connect');
  console.log('sign:', await sign());
  await wide();
  console.log('linking ends with the board:', await sign());
  await small();
  await tap(await note('n1'));
  await press('#tkElMenu [aria-label="Edit"]');
  await p.keyboard.type('Saved on the way out');
  await wide();
  await p.waitForFunction(() => __store.boardels.n1.text === 'Saved on the way out');
  console.log('leaving saves the open note, and the new board shows', !(await has('#view .drag[data-id="n1"]')));
  await tap(await note('w1'));
  await small();
  console.log('an open menu does not follow to another board', !(await has('#tkElMenu')));

  // ---------- taps that close, and empty notes ----------
  const n0 = await kinds('note');
  await tap(await spot('#tkToolsBtn'));
  await tap(EMPTY);
  console.log('a tap that closes Tools adds nothing', !(await has('#tkStrip')), (await kinds('note')) - n0);
  await tap(EMPTY);
  console.log('the next tap adds nothing either', await p.$$eval('#tkNote.tk-npfresh', (x) => x.length));
  await tool('Note');
  console.log('Note in Tools adds one', await p.$$eval('#tkNote.tk-npfresh', (x) => x.length));
  await press('#dlg .dhead button:last-child');
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.container === 'c0').length === n, n0);
  console.log('left without a word, it is not kept', (await kinds('note')) - n0);
  await tap(EMPTY);

  // ---------- lasso ----------
  await tool('Lasso');
  console.log('sign:', await sign());
  const c1 = await note('n1'),
    c2 = await note('n2'),
    loop = [
      [4, c1[1] - 60],
      [340, c1[1] - 60],
      [340, c2[1] + 90],
      [4, c2[1] + 90],
      [4, c1[1] - 50],
    ];
  await touch('touchStart', [loop[0]]);
  // a slow start is still a lasso: with it on, a finger held still opens no tool ring
  await settle(p);
  for (let i = 1; i < loop.length; i++)
    for (let k = 1; k <= 6; k++)
      await touch('touchMove', [
        [
          loop[i - 1][0] + ((loop[i][0] - loop[i - 1][0]) * k) / 6,
          loop[i - 1][1] + ((loop[i][1] - loop[i - 1][1]) * k) / 6,
        ],
      ]);
  await touch('touchEnd', []);
  await settle(p);
  console.log('sign:', await sign());
  await press('#tkSign button:last-child');

  // ---------- someone else deletes the note ----------
  await tap(await note('n2'));
  await p.evaluate(() => {
    window.__n2 = __store.boardels.n2;
    delete __store.boardels.n2;
    __emit('boardels');
  });
  await p.waitForFunction(() => !document.querySelector('#view .drag[data-id="n2"]'));
  await settle(p);
  console.log('its menu closes', !(await has('#tkElMenu')));
  await p.evaluate(() => {
    __store.boardels.n2 = window.__n2;
    __emit('boardels');
  });
  await small();
  await tap(await note('n2'));
  await press('#tkElMenu [aria-label="Edit"]');
  await p.keyboard.type('Words I typed');
  await p.evaluate(() => {
    delete __store.boardels.n2;
    __emit('boardels');
  });
  await tap([300, 250]);
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Words I typed'));
  await p.waitForFunction(() => /deleted while you typed/.test(document.querySelector('#toast').textContent));
  console.log('words typed into it are kept', await p.$eval('#toast', (e) => e.textContent));

  // ---------- a comment half typed ----------
  const comment = async () => {
    await tap(await note('n1'));
    await press('#tkElMenu [aria-label="More actions"]');
    await press('#tkStrip [aria-label="Comment"]');
  };
  await comment();
  await p.fill('#dlg textarea', 'Half a comment');
  await press('#dlg .dhead button');
  await comment();
  console.log('a half-typed comment waits:', await p.$eval('#dlg textarea', (e) => e.value));
  await press('#dlg .dhead button');
  await tap(EMPTY);

  // ---------- Ask ----------
  await p.evaluate(() => {
    window.__answers = [['Board: ', () => new Promise((ok) => (window.__reply = ok))]];
  });
  await tap(await spot('#tkAsk'));
  await p.fill('#tkAskQ', 'Add a note about risk');
  await tap([200, 100]);
  await tap(await spot('#tkAsk'));
  console.log('a half-typed request waits:', await p.$eval('#tkAskQ', (e) => e.value));
  await press('#tkAskSend');
  await tap([200, 100]);
  console.log('the sheet can be put away while Claude works:', oneLine(await p.innerText('#tkAsk')));
  await wide();
  await p.evaluate(() =>
    __reply(JSON.stringify({ answer: 'Here it is.', changes: [{ op: 'add_note', text: 'Risk' }] })),
  );
  await p.waitForFunction(() => /plan is ready/.test(document.querySelector('#toast').textContent));
  console.log('a reply does not pop the sheet open', !(await p.$eval('#tkAskSheet', (e) => e.open)));
  await press('#toast button');
  console.log('See the plan opens it.', await p.innerText('#tkAskWhere'));
  await press('#tkAskConfirm');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Risk'));
  console.log(
    'Confirm changes the board it was asked about',
    await p.evaluate(() => Object.values(__store.boardels).find((e) => e.text === 'Risk').container),
  );
  await tap(await spot('#tkAsk'));
  await p.fill('#tkAskQ', 'Never mind');
  await press('#tkAskSend');
  await press('#tkAskStop');
  console.log('Stop gives the request back:', await p.$eval('#tkAskQ', (e) => e.value));
  await tap([200, 100]);

  // ---------- typing on a wide board ----------
  await tool('Fit');
  const size = () =>
    p.evaluate(() => document.querySelector('#view .drag[data-id="w4"]').getBoundingClientRect().width);
  const s0 = await size();
  await tap(await note('w4'));
  await press('#tkElMenu [aria-label="Edit"]');
  const ed = await p.evaluate(() => {
    const e = document.querySelector('#view [contenteditable="true"]'),
      r = e.getBoundingClientRect();
    return {
      px: parseFloat(getComputedStyle(e).fontSize) * document.querySelector('#view svg.board').getScreenCTM().a,
      seen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.top < innerHeight / 2,
    };
  });
  console.log('a small note comes up to reading size, on screen', ed.px >= 14, ed.seen);
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('and the board goes back after', s0 < 100 && Math.abs((await size()) - s0) < 1);

  // ---------- away from a board ----------
  await open('#overview-tt1', '#view:not(:has(svg.board))');
  await tap(await spot('#tkToolsBtn'));
  console.log(
    'Tools away from a board:',
    await p.$$eval('#tkStrip .tk-chip', (x) => x.map((e) => e.getAttribute('aria-label')).join(', ')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
