// Stream K follow-up: what a picture holds. Analyse picture saves sentiment, layout, relations, words, things, data
// (from Claude) and the palette (counted from the pixels) as not checked, with where each came from. Confirm makes
// one official, Edit makes it the person's own, Analyse again keeps both, Remove has Undo, and a changed picture says so.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#ff0000"/><rect x="0" y="70" width="200" height="30" fill="#0000ff"/></svg>';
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
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate((svg) => {
    __store.boardels = {
      im1: {
        topic: 't1',
        type: 'image',
        name: 'Panel',
        svg,
        nw: 200,
        nh: 100,
        x: 60,
        y: 60,
        w: 200,
        h: 100,
        by: 'you',
      },
      im2: {
        topic: 't1',
        type: 'image',
        name: 'Far away',
        url: 'https://example.org/none.png',
        nw: 300,
        nh: 150,
        x: 400,
        y: 60,
        w: 300,
        h: 150,
        by: 'you',
      },
    };
    __emit('boardels');
  }, SVG);
  await p.waitForTimeout(700);
  const rec = (id) => p.evaluate((i) => JSON.parse(JSON.stringify(__store.boardels[i] || null)), id);
  const focus = async (id) => {
    await p.evaluate(
      (i) => document.querySelector('.imgbox[data-id="' + i + '"]').scrollIntoView({ block: 'center' }),
      id,
    );
    const bb = await p.locator('.imgbox[data-id="' + id + '"]').boundingBox();
    await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p.waitForTimeout(400);
  };
  const statuses = (m) =>
    JSON.stringify(Object.fromEntries(Object.entries(m.propInfo || {}).map(([k, v]) => [k, v.status + '/' + v.by])));
  // 1. Focus offers Analyse picture; it saves every finding as not checked, with where it came from
  await focus('im1');
  console.log('section', await p.textContent('.iasec h3'), await p.textContent('.iasec button.primary'));
  await p.click('.iasec button:text-is("Analyse picture")');
  await p.waitForTimeout(1200);
  let m = await rec('im1');
  console.log('sent', JSON.stringify(await p.evaluate(() => window.__iaImages)));
  console.log('props', JSON.stringify(m.props));
  console.log('info', statuses(m));
  console.log('boxes', JSON.stringify(m.layoutBoxes));
  console.log('sentiment detail', m.propInfo.sentiment.sure, m.propInfo.sentiment.why, !!m.propInfo.sentiment.pic);
  console.log('nothing official', !JSON.stringify(m).includes('official'), m.status === undefined);
  // 2. Focus opens again with the findings, shown as text only
  console.log(
    'reopened',
    await p.evaluate(() => dlg.open),
    await p.locator('.iaprop').count(),
    await p.locator('.iaprop img').count(),
  );
  console.log(
    'provenance',
    await p.textContent('.iaprop[data-k="palette"] .iaprov').then((t) => t.split(' \u00b7 ').slice(0, 2).join(' | ')),
  );
  await p.click('.iasec button:text-is("Show layout boxes")');
  await p.waitForTimeout(500);
  console.log('layout boxes drawn', await p.locator('.imgpv .iaboxes rect').count());
  // 3. Confirm one; edit another
  await p.click('.iaprop[data-k="sentiment"] button:text-is("Confirm")');
  await p.waitForTimeout(700);
  m = await rec('im1');
  console.log(
    'confirmed',
    m.propInfo.sentiment.status,
    m.propInfo.sentiment.confirmedBy,
    !!m.propInfo.sentiment.confirmedAt,
  );
  await p.click('.iaprop[data-k="objects"] button:text-is("Edit")');
  await p.fill('textarea[aria-label="Edit Things shown"]', 'red panel\nblue band');
  await p.click('#dlg button:text-is("Save")');
  await p.waitForTimeout(700);
  m = await rec('im1');
  console.log('edited', JSON.stringify(m.props.objects), m.propInfo.objects.status, m.propInfo.objects.by);
  // 4. Analyse again: confirmed and edited findings stay as the person set them
  await p.click('.iasec button:text-is("Analyse again")');
  await p.waitForTimeout(1200);
  m = await rec('im1');
  console.log('again kept', m.propInfo.sentiment.status, JSON.stringify(m.props.objects), m.propInfo.objects.status);
  console.log('toast', await p.textContent('#toast'));
  // 5. Remove one, then Undo
  await p.click('.iaprop[data-k="data"] button:text-is("Remove")');
  await p.waitForTimeout(600);
  console.log('removed', (await rec('im1')).props.data === undefined);
  console.log('undo line', await p.textContent('.iaundo'));
  await p.click('.iaundo button');
  await p.waitForTimeout(700);
  console.log('undo', JSON.stringify((await rec('im1')).props.data));
  // 6. A changed picture: the findings say so
  await p.evaluate(() => {
    __store.boardels.im1.crop = { x: 0, y: 0, w: 0.5, h: 1 };
    __emit('boardels');
  });
  await p.waitForTimeout(500);
  await p.keyboard.press('Escape');
  await focus('im1');
  console.log(
    'stale',
    await p.locator('.iasec .banner').count(),
    /picture changed since/.test(await p.textContent('.iaprop[data-k="palette"] .iaprov')),
  );
  await p.keyboard.press('Escape');
  // 7. A linked picture that does not load: told why, nothing saved
  await focus('im2');
  await p.click('.iasec button:text-is("Analyse picture")');
  await p.waitForTimeout(1500);
  console.log('linked', await p.textContent('#toast'), (await rec('im2')).props === undefined);
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
