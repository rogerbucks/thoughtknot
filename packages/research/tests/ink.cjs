// Stream Q: freehand drawing; eraser with Undo; geometry finds boxes, arrows and writing; Claude reads the words;
// a checked preview adds notes and links in one step with one Undo; a link to an unticked note is refused.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.layout = { t1_i1: { topic: 't1', item: 'i1', x: 40, y: 400 } };
    S.boardels = { n1: { topic: 't1', type: 'note', text: 'Existing note', x: 640, y: 60, w: 190, by: 'you' } };
    ['layout', 'boardels'].forEach(__emit);
  });
  await p.waitForTimeout(700);
  const els = (t) =>
    p.evaluate(
      (t) =>
        Object.entries(__store.boardels || {})
          .filter(([k, v]) => v.type === t)
          .map(([k, v]) => Object.assign({ id: k }, v)),
      t,
    );
  await p.click('button:text-is("Draw")');
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('svg.board').scrollIntoView({ block: 'start' }));
  const at = async (x, y) => {
    const svg = await p.$('svg.board');
    const bb = await svg.boundingBox(),
      W = +(await svg.getAttribute('width'));
    const k = bb.width / W;
    return [bb.x + x * k, bb.y + y * k];
  };
  const stroke = async (pts) => {
    let q = await at(...pts[0]);
    await p.mouse.move(...q);
    await p.mouse.down();
    for (const pt of pts.slice(1)) {
      q = await at(...pt);
      await p.mouse.move(...q, { steps: 3 });
    }
    await p.mouse.up();
    await p.waitForTimeout(250);
  };
  const rect = (x, y, w, h) => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y + 4],
  ];
  const squiggle = (x, y) => [
    [x, y],
    [x + 8, y - 8],
    [x + 16, y],
    [x + 24, y - 8],
    [x + 32, y],
  ];
  await stroke(rect(60, 60, 200, 90));
  await stroke(rect(400, 60, 180, 90));
  await stroke(squiggle(100, 110));
  await stroke(squiggle(440, 110));
  await stroke([
    [262, 105],
    [330, 105],
    [398, 105],
  ]);
  await stroke([
    [388, 97],
    [398, 105],
    [388, 113],
  ]);
  await stroke(squiggle(310, 80));
  await stroke([
    [582, 105],
    [610, 105],
    [638, 105],
  ]);
  await stroke([
    [200, 300],
    [260, 300],
  ]);
  console.log('strokes', (await els('ink')).length, 'pen colour', (await els('ink'))[0].col);
  // eraser: rub out the stray line, Undo brings it back, rub it out again
  await p.click('button:text-is("Eraser")');
  await p.waitForTimeout(200);
  await stroke([
    [230, 295],
    [230, 305],
  ]);
  console.log('erased', (await els('ink')).length, await p.textContent('#toast'));
  await p.click('#toast button');
  await p.waitForTimeout(400);
  console.log('undo erase', (await els('ink')).length);
  await stroke([
    [230, 295],
    [230, 305],
  ]);
  console.log('erased again', (await els('ink')).length);
  await p.click('button:text-is("Eraser")');
  // turn into notes: preview first
  await p.click('button:has-text("Turn drawing into notes")');
  await p.waitForSelector('.inkprev input[type=text]');
  await p.waitForTimeout(300);
  const vals = await p.$$eval('.inkprev input[type=text]', (a) =>
    a.map((i) => i.getAttribute('aria-label') + '=' + i.value),
  );
  console.log('preview', JSON.stringify(vals));
  console.log(
    'links shown',
    JSON.stringify(await p.$$eval('.inkprev .row .small', (a) => a.map((x) => x.textContent))),
  );
  console.log(
    'picture sent',
    JSON.stringify(await p.evaluate(() => window.__inkImages)),
    'nothing saved yet',
    (await els('note')).length,
  );
  // untick B2: its link is refused and nothing is written
  await p.uncheck('input[aria-label="Add B2"]');
  await p.click('button:text-is("Add to board")');
  await p.waitForTimeout(300);
  console.log('refused', await p.textContent('.inkprev .ferr'), (await els('note')).length);
  await p.check('input[aria-label="Add B2"]');
  await p.fill('input[aria-label="Text for B2"]', 'Controls (checked)');
  await p.click('button:text-is("Add to board")');
  await p.waitForTimeout(800);
  const notes = (await els('note')).filter((n) => n.fromInk).sort((a, b) => a.x - b.x);
  console.log('notes', JSON.stringify(notes.map((n) => [n.text, n.x, n.y, n.w, n.h, n.fromInk.length])));
  const links = await els('link');
  console.log(
    'links',
    JSON.stringify(
      links.map((l) => [
        (notes.find((n) => n.id === l.from) || { text: l.from }).text,
        l.label,
        (notes.find((n) => n.id === l.to) || { text: l.to }).text,
      ]),
    ),
  );
  console.log('strokes left', (await els('ink')).length, await p.textContent('#toast'));
  await p.click('#toast button');
  await p.waitForTimeout(600);
  console.log('undo all', (await els('note')).length, (await els('link')).length, (await els('ink')).length);
  // Claude's board view lists drawings
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
