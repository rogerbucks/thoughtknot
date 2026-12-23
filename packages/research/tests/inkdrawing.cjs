// A drawing as an element (spec/52): ink with a name, a purpose, a reason or a comment. Nothing asks for them. The
// ink stays loose until one is given. Also the links that ink implies, and what Claude is told about ink.
const { chromium, settle } = require('./pw.cjs');
const { start, pageOut } = require('./fixtures/ink-lib.cjs');

(async () => {
  pageOut();
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  let p = await start(b, { width: 1440, height: 900 }, false);
  const drawings = () =>
    p.evaluate(() => {
      const S = __store,
        l = Object.entries(S.items).filter(([, i]) => i.kind === 'drawing');
      return (
        l
          .map(([id, i]) => {
            const n = Object.values(S.boardels).filter((e) => e.type === 'ink' && e.ig === id).length;
            const c = Object.values(S.comments || {}).filter((x) => x.target === id).length;
            return [i.name, i.f.intent, i.f.why, i.status, n + ' strokes', c + ' comments'].join(' | ');
          })
          .join('; ') || 'no drawing'
      );
    });
  const links = () =>
    p.evaluate(() => {
      const l = __ink.all();
      return l.map((x) => [x.a, x.arrow, x.b, '(' + x.why + ')'].join(' ')).join('; ') || 'none';
    });
  const about = async () => {
    await p.click('#tkElMenu [aria-label="More actions"]');
    await p.click('#tkStrip button:has-text("Name, reason")');
    await p.waitForSelector('dialog .inkabout');
  };

  // ---------- on a canvas ----------
  await p.pen();
  /* a place on the canvas, on the screen */
  const corner = () =>
    p.evaluate(() => {
      const m = document.querySelector('#view svg.board').getScreenCTM();
      return [m.e, m.f];
    });
  let o = await corner();
  const at = (x, y) => [o[0] + x, o[1] + y];
  await p.draw([at(600, 420), at(660, 380), at(720, 420), at(660, 470), at(602, 424)]);
  await p.draw([at(640, 420), at(680, 424)]);
  await p.done();
  /* a drawing becomes a note by itself now; this is about ink that stays loose, so it is taken back */
  await p.waitForSelector('#toast:has-text("is a note") button');
  await p.undo();
  const all = async () => {
    await p.mouse.move(...at(560, 340));
    await p.mouse.down();
    await p.mouse.move(...at(760, 520), { steps: 5 });
    await p.mouse.up();
    await settle(p);
  };
  await all();
  await about();
  await p.click('dialog button:has-text("Cancel")');
  await settle(p);
  console.log('looked at and closed:', await drawings());
  await all();
  await about();
  const field = (n) => p.locator('dialog .inkabout form input, dialog .inkabout form textarea').nth(n);
  await field(0).fill('Decision point');
  await field(1).fill('Shows where we can stop');
  await field(2).fill('Asked for at the review');
  await p.click('dialog .inkabout button:has-text("Save")');
  await p.waitForFunction(() => Object.values(__store.items).some((i) => i.kind === 'drawing'));
  await settle(p);
  console.log('described:', await drawings());
  await p.undo();
  console.log('undone:', await drawings());

  // ---------- a comment is enough ----------
  await p.hit(...at(500, 560));
  await all();
  await about();
  await p.fill('dialog .cmbox textarea', 'Is this the right place?');
  await p.click('dialog .cmbox button:has-text("Comment")');
  await p.waitForFunction(() => Object.values(__store.comments || {}).length > 0);
  await settle(p);
  console.log('commented on:', await drawings());
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('boxes for it on the canvas:', await p.locator('svg.board .item').count());
  await p.mode('document');
  const doc = p.locator('#view .tk-docel:has(.inksmall)');
  console.log('in the document:', await doc.count(), 'with', await doc.locator('path.ink').count(), 'strokes');
  await p.click('#tkRail [data-ds]');
  await p.click('.ds-row .ds-go');
  await p.waitForSelector('#view svg.board');
  await settle(p);
  const talk = (await p.locator('#dlg[open], #tkNote').first().innerText()).includes('Is this the right place?');
  console.log('its row in Discussions:', await p.locator('.inkglow').count(), 'strokes picked, thread open', talk);
  await p.keyboard.press('Escape');
  await settle(p);
  /* it scrolled the drawing to the middle */
  o = await corner();
  await p.hit(...at(500, 560));
  await p.hit(...at(660, 381));
  console.log('one click takes all of it:', await p.locator('.inkglow').count());
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.type === 'ink'));
  await settle(p);
  console.log('ink deleted, kept for its comment:', await drawings());

  // ---------- links that ink implies ----------
  await p.mode('document');
  await p.pen();
  const n1 = await p.item('n1'),
    n3 = await p.item('n3'),
    x = n1.x + n1.width - 60;
  await p.draw([
    [x, n1.y + 20],
    [x, n3.y + 30],
  ]);
  await p.draw([
    [x - 9, n1.y + 32],
    [x, n1.y + 20],
    [x + 9, n1.y + 32],
  ]);
  await p.done();
  console.log('implied:', await links());
  console.log('nothing was linked by itself:', await p.evaluate(() => JSON.stringify(__store.relations || {})));
  const told = await p.evaluate(() => {
    const s = __ink.told();
    return { marks: s.inkMarks, implies: s.inkImplies, drawings: JSON.stringify(s.drawings || []).includes('~') };
  });
  console.log('Claude is told:', JSON.stringify(told));
  await p.evaluate(async () => {
    const r = await __ink.drop(__ink.all()[0].id, 'Not in that order');
    window.__back = r.undo;
  });
  await settle(p);
  console.log('turned down:', await links());
  await p.evaluate(() => __back());
  await settle(p);
  console.log('undone:', await links());
  await p.evaluate(async () => {
    window.__back = (await __ink.accept(__ink.all()[0].id)).undo;
  });
  await settle(p);
  const made = () =>
    p.evaluate(
      () =>
        Object.values(__store.boardels)
          .filter((e) => e.type === 'link')
          .map((l) => [l.from, l.arrow, l.to, 'by', l.by].join(' '))
          .join() || 'no link',
    );
  console.log('accepted:', await made(), '| still implied:', await links());
  await p.evaluate(() => __back());
  await settle(p);
  console.log('undone:', await made());

  // ---------- shapes ----------
  await p.evaluate(() => {
    const S = __store,
      ink = (id, pts, n) => {
        const o = { topic: 't1', type: 'ink', container: 'c0', col: '#4338CA', w: 3, uid: '' };
        S.boardels[id] = { ...o, pts, createdAt: 1000 + n };
      };
    S.boardels = {};
    ink('k1', [100, 380, 170, 340, 240, 382, 168, 422, 102, 384], 1);
    const round = Array.from({ length: 26 }, (_, i) => [370 + 70 * Math.cos(i / 4), 380 + 40 * Math.sin(i / 4)]);
    ink('k2', round.flat(), 2);
    ink('k3', [500, 420, 570, 340, 640, 421, 502, 419], 3);
    __emit('boardels');
  });
  await p.mode('canvas');
  await p.evaluate(() =>
    document.querySelector('#view path.ink[data-id="k2"]').scrollIntoView({ block: 'center', inline: 'center' }),
  );
  await settle(p);
  o = await corner();
  await p.mouse.move(...at(60, 320));
  await p.mouse.down();
  await p.mouse.move(...at(700, 470), { steps: 5 });
  await p.mouse.up();
  await settle(p);
  console.log('shapes:', await p.says());
  await p.convert();
  console.log(
    'made:',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .map((e) => e.shape || 'box')
        .join(', '),
    ),
  );
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');

  // ---------- a phone ----------
  p = await start(b, { width: 390, height: 844 }, true);
  await p.mode('document');
  await p.pen();
  const w = await p.words('n1', 'contract');
  await p.ring(w, 6);
  await p.done();
  await p.touchscreen.tap(w.x - 6, w.y + w.height / 2);
  await settle(p);
  await p.tap('#tkElMenu [aria-label="Name, reason and comments"]');
  await p.waitForSelector('dialog .inkabout');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= 390);
  console.log('phone, about this ink fits:', wide);
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');
  await b.close();
})();
