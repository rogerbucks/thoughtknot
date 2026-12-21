const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  const html = fs
    .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
    .replace('<script>', '<script src="mock.js"></script><script>');
  fs.writeFileSync(OUT + '/index.html', html);
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  for (const [name, vp] of [
    ['desktop', { width: 1280, height: 900 }],
    ['phone', { width: 390, height: 844 }],
    ['tablet', { width: 820, height: 1180 }],
  ]) {
    const p = await b.newPage({ viewport: vp, hasTouch: name !== 'desktop' });
    p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(name + ' console: ' + m.text());
    });
    await p.goto('file://' + OUT + '/index.html#map');
    if (name !== 'desktop') {
      await p.evaluate(() => {
        __store.items.i2 = {
          topic: 't1',
          kind: 'document',
          ref: 'D1',
          name: 'ISO 27001',
          code: 'ISO/IEC 27001',
          status: 'my link',
        };
        __store.boardels = {
          n1: { topic: 't1', type: 'note', text: 'Check the 2022 revision', x: 300, y: 120, by: 'you' },
        };
      });
      await p.goto('about:blank');
      await p.goto('file://' + OUT + '/index.html#map');
    }
    await settle(p);
    if (name === 'desktop') {
      await p.click('button:text-is("Add note")');
      await p.fill('dialog .inl.rich', 'Look at ISO 27001 for controls');
      await p.click('dialog button[type=submit]');
      // Claude follows the board after a 4 s pause, then adds what the note names
      await p.waitForFunction(() => Object.keys(__store.items).length === 3 && __calls.length === 1);
      await settle(p, 4500);
      const st = await p.evaluate(() => ({
        items: Object.values(__store.items).map((i) => i.name),
        notes: Object.values(__store.boardels)
          .filter((e) => e.type === 'note')
          .map((n) => [n.text, n.x, n.y, n.itemId]),
        layout: __store.layout,
        feed: document.body.innerText.includes('Added ISO 27001'),
      }));
      console.log(JSON.stringify(st));
      // drag the note
      const g = await p.$('g.note');
      const bb = await g.boundingBox();
      await p.mouse.move(bb.x + 20, bb.y + 20);
      await p.mouse.down();
      await p.mouse.move(bb.x + 220, bb.y + 180, { steps: 8 });
      await p.mouse.up();
      await settle(p);
      console.log(
        'after drag',
        JSON.stringify(
          Object.values(await p.evaluate(() => __store.boardels))
            .filter((e) => e.type === 'note')
            .map((n) => [n.x, n.y]),
        ),
      );
      await settle(p, 4500);
      console.log('calls', await p.evaluate(() => __calls.length));
    }
    await p.screenshot({ path: OUT + '/' + name + '.png', fullPage: false });
    const ov = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    console.log(name, 'horizontal overflow:', ov);
    await p.close();
  }
  console.log('errors', errs);
  await b.close();
})();
