// Ink in every view (spec/52): it holds on to words, items and places, so it stays right in another view. It can be
// erased, picked and converted there. Links that ink implies are offered, and are only made when accepted.
const { chromium, settle } = require('./pw.cjs');
const { start, pageOut } = require('./fixtures/ink-lib.cjs');

(async () => {
  pageOut();
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  let p = await start(b, { width: 1440, height: 900 }, false);

  // ---------- words ----------
  await p.mode('document');
  await p.pen();
  let r = await p.words('n0', 'three suppliers');
  await p.draw([
    [r.x, r.y + r.height + 2],
    [r.x + r.width / 2, r.y + r.height + 4],
    [r.x + r.width, r.y + r.height + 2],
  ]);
  await p.ring(await p.words('n1', 'contract'), 6);
  await p.tool('tkHl');
  r = await p.words('n2', 'delivery time');
  const over = [
    [r.x + 2, r.y + r.height / 2],
    [r.x + r.width - 2, r.y + r.height / 2],
  ];
  await p.draw(over);
  const marked = () => p.evaluate(() => __store.boardels.n2.text.split('\n')[1].slice(27, 57));
  console.log('words:', await p.ink(), '|', await marked());
  await p.tool('tkEraser');
  await p.draw([
    [r.x + 20, r.y - 14],
    [r.x + 20, r.y + r.height / 2],
  ]);
  console.log('one word rubbed out:', await marked());
  await p.tool('tkUndoStroke');
  console.log('undone:', await marked());
  await p.done();
  await p.setViewportSize({ width: 1000, height: 900 });
  await settle(p);
  const under = await p.locator('.inksheet .inklayer:not(.inkhl) path.ink').first().boundingBox();
  r = await p.words('n0', 'three suppliers');
  console.log('a narrow window, still under the words:', Math.abs(under.x - r.x) < 6 && under.y > r.y + 8);
  await p.setViewportSize({ width: 1440, height: 900 });
  await settle(p);
  await p.mode('slides');
  console.log('slides:', await p.shows());
  await p.mode('outline');

  // ---------- items ----------
  await p.pen();
  const a = await p.item('n1'),
    c = await p.item('n2');
  const both = { x: a.x + 20, y: a.y, width: 170, height: c.y + c.height - a.y };
  await p.ring(both, 3);
  console.log('two rows:', (await p.ink()).split('; ').pop());
  await p.done();
  await p.hit(both.x - 3, both.y + both.height / 2);
  console.log('a click picks it:', await p.says());
  const links = () =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'link')
        .map((l) => [l.from, l.arrow, l.to].join(' '))
        .join('; '),
    );
  await p.convert();
  console.log(
    'converted:',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'group')
        .map((g) => 'a group of ' + g.members.join(' and '))
        .join(),
    ),
  );
  await p.undo();
  await p.mode('document');
  console.log('another view has dots:', await p.shows());
  await p.locator('.inkdot').first().click();
  await settle(p);
  console.log('a press shows it here:', await p.shows());

  // ---------- a line ----------
  await p.pen();
  const n3 = await p.item('n3'),
    n4 = await p.item('n4'),
    x = n3.x + n3.width - 60;
  await p.draw([
    [x, n3.y + 25],
    [x, n4.y + 30],
  ]);
  await p.draw([
    [x - 9, n4.y + 18],
    [x, n4.y + 30],
    [x + 9, n4.y + 18],
  ]);
  console.log('line:', (await p.ink()).split('; ').slice(-2).join('; '));
  await p.done();
  await p.hit(x, (n3.y + 25 + n4.y + 30) / 2);
  console.log('picked:', await p.says());
  await p.convert();
  console.log('converted:', await links());
  await p.undo();

  // ---------- pictures ----------
  await p.evaluate(() => localStorage.setItem('rb.tip', 'chalk'));
  await p.pen();
  const im = await p.item('im');
  await p.ring({ x: im.x + 90, y: im.y + 70, width: 80, height: 40 }, 0);
  console.log('picture:', (await p.ink()).split('; ').pop());
  await p.done();
  await p.mode('canvas');
  console.log('on the canvas too, in chalk:', (await p.locator('svg.inkpic path.ink.chalk').count()) > 0);
  await p.evaluate(() => localStorage.removeItem('rb.tip'));

  // ---------- what ink is on leaves the page, or is deleted ----------
  const left = async () => (await p.ink()).split('; ').filter((x) => /contract/.test(x)).length;
  const seen = async () => {
    await p.mode('document');
    const n = await p.shows();
    await p.mode('canvas');
    return n;
  };
  console.log('in the document:', await seen(), '|', await left(), 'on the note');
  const notes = await p.locator('svg.board g.note').count();
  await p.locator('svg.board g.note').nth(1).click();
  await p.keyboard.press('Escape');
  await p
    .locator('svg.board g.note')
    .nth(1)
    .click({ modifiers: ['Shift'] });
  await p.keyboard.press('Delete');
  await p.waitForFunction((n) => document.querySelectorAll('svg.board g.note').length < n, notes);
  await settle(p);
  console.log('note taken off the page:', await seen(), '|', await left(), 'kept with it');
  await p.undo();
  console.log('one Undo:', await seen(), '|', await left(), 'on the note');
  await p.click('[aria-label="Pages and notes"]');
  await p.waitForSelector('#tkSide');
  await p.click('#tkSide [data-el="n1"] .tk-brdots');
  await p.click('#tkBrMenu button:has-text("Delete")');
  await p.waitForFunction(() => !__store.boardels.n1);
  await settle(p);
  console.log('deleted for good, its ink goes too:', await left());
  await p.undo();
  console.log('one Undo brings both back:', await left());
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide', { state: 'detached' });
  await settle(p);

  // ---------- table and Kanban ----------
  await p.evaluate(() => {
    __store.pages.p1.views = { c0: 'table' };
    __emit('pages');
  });
  await settle(p);
  await p.pen();
  r = await p.box('[data-row="n0"]');
  await p.ring({ x: r.x + 20, y: r.y + 4, width: 150, height: r.height - 8 }, 0);
  console.log('table:', (await p.ink()).split('; ').pop());
  await p.done();
  await p.evaluate(() => {
    __store.pages.p1.containers = ['k0'];
    __emit('pages');
  });
  await settle(p);
  await p.pen();
  const k1 = await p.locator('#view .kcard').nth(0).boundingBox(),
    k2 = await p.locator('#view .kcard').nth(1).boundingBox();
  await p.draw([
    [k1.x + k1.width - 10, k1.y + 30],
    [k2.x + 10, k2.y + 30],
  ]);
  console.log('Kanban:', (await p.ink()).split('; ').pop());
  await p.done();

  // ---------- the switch ----------
  await p.tool('tkInkEye');
  console.log('ink hidden:', await p.shows());
  await p.tool('tkInkEye');
  console.log('shown again:', await p.shows());
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');

  // ---------- a phone ----------
  p = await start(b, { width: 390, height: 844 }, true);
  await p.mode('document');
  await p.pen();
  await p.ring(await p.words('n1', 'contract'), 6);
  console.log('phone:', await p.ink());
  await p.done();
  const w = await p.words('n1', 'contract');
  await p.touchscreen.tap(w.x - 6, w.y + w.height / 2);
  await settle(p);
  const m = await p.locator('#tkElMenu').boundingBox();
  console.log('a tap picks it, menu on screen:', m.x >= 0 && m.x + m.width <= 390);
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');
  await b.close();
})();
