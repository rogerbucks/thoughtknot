// Canvas, adding ideas: a new note opens for typing at once, the link dot makes the next one, pasted lines become notes.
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
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = {
        a: note('First', 40, 80),
        b: note('Second', 40, 240),
        c: note('Third', 340, 240),
        d: note('Alone', 340, 420),
        l1: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'b', label: 'because' },
        l2: { topic: 't1', type: 'link', container: 'c0', from: 'b', to: 'c', label: '' },
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="d"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const notes = (p) =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'note')
        .map((e) => e.text),
    );
  const id = (p, text) =>
    p.evaluate((t) => Object.keys(__store.boardels).find((k) => __store.boardels[k].text === t), text);
  const linked = (p, from, to) =>
    p.evaluate(
      ([a, b]) => Object.values(__store.boardels).filter((e) => e.type === 'link' && e.from === a && e.to === b).length,
      [from, to],
    );
  const typing = (p) => p.evaluate(() => !!document.activeElement.closest('#tkNote.tk-npfresh .tk-npwords'));
  const saved = (p, text) =>
    p.waitForFunction((t) => Object.values(__store.boardels).some((e) => e.text === t), text).then(() => settle(p));
  const shown = (p, text) =>
    p.$$eval('#view .drag', (gs, t) => gs.filter((g) => g.textContent.includes(t)).length, text);
  const spot = (p, dx, dy) =>
    p.$eval(
      '#view .drag[data-id="a"] rect',
      (g, d) => {
        const r = g.getBoundingClientRect();
        return { x: r.left + d[0], y: r.top + d[1] };
      },
      [dx, dy],
    );
  const dot = (p) =>
    p.$eval('#view .tk-linkdot circle', (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  const gate = () => p.evaluate(() => void (window.__gate = new Promise((ok) => (window.__open = ok))));
  const open = () =>
    p.evaluate(() => {
      window.__gate = null;
      window.__open();
    });

  // a new note needs no save before it can be typed in
  await gate();
  let q;
  await p.click('#tkDockNote');
  console.log('a new note is ready for typing before any save', await typing(p));
  await p.keyboard.type('Quick idea');
  await p.keyboard.press('Control+Enter');
  await settle(p);
  console.log('it stays on the canvas while it is saved', await shown(p, 'Quick idea'), (await notes(p)).length);
  await open();
  await saved(p, 'Quick idea');
  console.log('then it is saved once', await shown(p, 'Quick idea'), await p.$eval('#toast', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.text === 'Quick idea'));
  await settle(p);
  console.log('one Undo takes it back', await shown(p, 'Quick idea'));
  const before = await p.evaluate(() => JSON.stringify(__store.boardels));
  await p.keyboard.press('Escape');
  await p.click('#tkDockNote');
  await p.waitForSelector('#tkNote.tk-npfresh');
  await p.keyboard.press('Escape');
  await settle(p);
  console.log(
    'left without a word, nothing was ever saved',
    before === (await p.evaluate(() => JSON.stringify(__store.boardels))),
  );

  // a save that fails gives the words back
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/boardels/']));
  await p.click('#tkDockNote');
  await p.keyboard.type('Do not lose me');
  await p.keyboard.press('Control+Enter');
  await p.waitForSelector('#dlg[open] textarea');
  console.log('a failed save gives the words back:', await p.$eval('#dlg textarea', (e) => e.value));
  await p.evaluate(() => (window.__failWrites = []));
  await p.click('#dlg .btn.primary');
  await saved(p, 'Do not lose me');
  console.log('and Save again saves them', await shown(p, 'Do not lose me'));
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.text === 'Do not lose me'));
  await settle(p);

  // ---------- the link dot ----------
  q = await spot(p, 50, 12);
  await p.mouse.click(q.x, q.y);
  await p.waitForSelector('#view .tk-linkdot');
  q = await dot(p);
  await p.mouse.click(q.x, q.y);
  console.log('a click on the link dot opens a new note', await typing(p));
  await p.keyboard.type('Next step');
  await p.keyboard.press('Control+Enter');
  await saved(p, 'Next step');
  console.log('and it is linked', await linked(p, 'a', await id(p, 'Next step')));
  console.log('one Undo for both', await p.$eval('#toast', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.text === 'Next step'));
  await settle(p);
  console.log(
    'links left',
    await p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length),
  );
  await p.keyboard.press('Escape');
  q = await spot(p, 50, 12);
  await p.mouse.click(q.x, q.y);
  await p.waitForSelector('#view .tk-linkdot');
  q = await dot(p);
  await p.mouse.move(q.x, q.y);
  await p.mouse.down();
  await p.mouse.move(q.x + 260, q.y + 90, { steps: 5 });
  await p.mouse.up();
  await p.keyboard.type('Dropped here');
  await p.keyboard.press('Control+Enter');
  await saved(p, 'Dropped here');
  const at = await p.evaluate((k) => [__store.boardels[k].x, __store.boardels[k].y], await id(p, 'Dropped here'));
  console.log('a drop on empty space makes it there', at.join(), await linked(p, 'a', await id(p, 'Dropped here')));

  // ---------- paste ----------
  const paste = (text) =>
    p.evaluate((t) => {
      const d = new DataTransfer();
      d.setData('text/plain', t);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  const n0 = (await notes(p)).length;
  await paste('- Alpha\n- Beta\n\u2022 Gamma\n4. Delta');
  await saved(p, 'Delta');
  await p.waitForSelector('#tkMany');
  console.log(
    'pasted lines',
    (await notes(p)).slice(n0).join(' | '),
    '|',
    await p.$eval('#toast', (e) => e.textContent),
  );
  console.log('they are picked', await p.$eval('#tkMany [role="status"]', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === n, n0);
  await paste('A paragraph\nof two lines\n\nAnother one');
  await saved(p, 'Another one');
  console.log('blank lines split paragraphs', (await notes(p)).length - n0);
  // Linux sends a paste of the last selected text after a middle press
  const n1 = (await notes(p)).length;
  q = await spot(p, 60, 300);
  await p.mouse.click(q.x, q.y, { button: 'middle' });
  await paste('Never pasted');
  await settle(p);
  console.log('a middle press pastes nothing', (await notes(p)).length - n1);
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  q = await spot(p, 60, 250);
  const nPhone = (await notes(p)).length;
  await p.touchscreen.tap(q.x, q.y);
  await settle(p);
  console.log('phone: a tap on empty canvas adds nothing', !(await typing(p)), (await notes(p)).length === nPhone);
  await p.tap('#tkToolsBtn');
  await p.tap('#tkStrip [aria-label="Note"]');
  await settle(p);
  console.log('phone: Note in Tools opens one for typing', await typing(p));
  await p.keyboard.type('From the phone');
  await p.click('#dlg .dhead button:has-text("Close")');
  await saved(p, 'From the phone');
  console.log('phone: saved', await shown(p, 'From the phone'));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
