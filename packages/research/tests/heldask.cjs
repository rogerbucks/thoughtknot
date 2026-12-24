// spec/19 A button that would send a held item to Claude names it and waits. Nothing goes until the person says so, and
// the next press asks again. A cleared item, and a free one, go without a question.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const URL = 'file://' + OUT + '/index.html';
  await p.addInitScript(() => {
    window.__limits = { images: true };
  });
  await p.goto(URL + '#overview');
  await loaded(p);
  await p.evaluate(() => {
    const doc = (ref, name, more) =>
      Object.assign({ topic: 't1', kind: 'document', ref, name, status: 'not checked' }, more);
    __store.items = {
      h1: doc('D8', 'Quiet Harbour plan', {
        definition: 'Boats wait "outside" the wall.',
        obsidian: { at: 4, fields: [] },
      }),
      h2: doc('D9', 'Low Tide map', { status: 'official', obsidian: { at: 4, fields: [] } }),
      f1: doc('D7', 'Open reef'),
    };
    __store.boardels = {
      n1: {
        topic: 't1',
        type: 'note',
        container: 'main',
        text: 'The harbour has a hidden gate.',
        x: 40,
        y: 40,
        itemId: 'h1',
      },
      n2: { topic: 't1', type: 'note', container: 'main', text: 'Anyone may read this one.', x: 40, y: 240 },
    };
    ['items', 'boardels'].forEach(__emit);
  });
  await settle(p);
  const WORDS = /Quiet Harbour|Low Tide|Boats wait|hidden gate/;
  // what went to Claude in the calls since the last look, without the canvas watch, which comes by itself
  let seen = 0;
  const went = async () => {
    const all = await p.evaluate(() => __calls.map((c) => JSON.stringify(c.msgs)));
    const now = all.slice(seen).filter((t) => !/You are watching/.test(t));
    seen = all.length;
    return now.length + ' calls, ' + now.filter((t) => WORDS.test(t)).length + ' with held content';
  };
  const box = 'dialog.heldask[open]';
  const asked = async () =>
    (await p.locator(box).count()) ? (await p.locator(box + ' li').allTextContents()).join(', ') : 'no';
  const press = async (text) => {
    await p.click(`${box} button:text-is("${text}")`);
    await settle(p);
  };
  const data = async () => {
    await p.goto(URL + '#data');
    await settle(p);
  };
  const verify = async (name) => {
    await data();
    await p.click(`tr:has-text("${name}") button:text-is("Verify")`);
    await settle(p);
  };
  await went();

  // ---------- one item ----------
  await verify('Quiet Harbour plan');
  console.log('verify asks', await asked(), '| before the answer', await went());
  await press("Don't send");
  console.log("don't send:", await went(), '|', await p.textContent('#toast'));
  await p.keyboard.press('Escape');
  await settle(p);
  await verify('Quiet Harbour plan');
  console.log('asks again', await asked());
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('Escape:', await went());
  await p.keyboard.press('Escape');
  await settle(p);
  await verify('Quiet Harbour plan');
  await press('Send this time');
  console.log('send this time:', await went());
  await p.keyboard.press('Escape');
  await settle(p);
  await verify('Open reef');
  console.log('a free item asks', await asked(), '|', await went());
  await p.keyboard.press('Escape');
  await settle(p);

  // ---------- writing for an audience names the held items it would use ----------
  await p.goto(URL + '#outputs');
  await settle(p);
  await p.click('button:text-is("Add executive")');
  await settle(p);
  await p.click('button:text-is("Write")');
  await settle(p);
  console.log('outputs ask', await asked(), '|', await went());
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await press("Don't send");
  console.log('written', await p.evaluate(() => Object.keys(__store.outputs || {}).length), '|', await went());

  // ---------- a picture has no words to look at, so the record it belongs to is what counts ----------
  await p.goto(URL + '#map');
  await p.evaluate(() => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#1f6feb"/></svg>';
    const pic = {
      topic: 't1',
      type: 'image',
      svg,
      nw: 200,
      nh: 100,
      w: 200,
      h: 100,
      alt: 'A wall by the sea',
      by: 'you',
    };
    __store.boardels.im1 = Object.assign({ name: 'Wall', x: 420, y: 60, itemId: 'h1' }, pic);
    __emit('boardels');
  });
  await p.waitForSelector('.imgbox[data-id="im1"]');
  await settle(p);
  await p.locator('.imgbox[data-id="im1"]').dblclick();
  await p.click('.iasec button:text-is("Analyse picture")');
  await p.waitForSelector(box);
  console.log('a picture asks', await asked(), '|', await went());
  await press("Don't send");
  await p.waitForFunction(() => !!__store.boardels.im1.propInfo);
  console.log('not looked at by Claude', await went());
  await p.keyboard.press('Escape');
  await settle(p);

  // ---------- translating: by itself it leaves held notes out ----------
  await p.evaluate(() => {
    __store.topics.t1.settings = { trLangs: 'de' };
    __emit('topics');
  });
  await p.waitForFunction(() => (__store.boardels.n2.tr || {}).de);
  await settle(p);
  console.log('by itself: asks', await asked(), '|', await went());
  console.log('held note translated', await p.evaluate(() => !!(__store.boardels.n1.tr || {}).de));

  // ---------- cleared by the owner ----------
  await p.evaluate(() => {
    ['h1', 'h2'].forEach((i) => (__store.items[i].obsidian.shareOk = { by: 'u1', at: 9 }));
    __emit('items');
  });
  await settle(p);
  await verify('Quiet Harbour plan');
  console.log('cleared: asks', await asked(), '|', /[1-9] with held/.test(await went()));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
