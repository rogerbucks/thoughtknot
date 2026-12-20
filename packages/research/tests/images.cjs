// Stream K: images and SVG pictures on boards: add, move, resize, Focus, crop, SVG text and colours, page views, delete.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><script>alert(1)</script><rect width="200" height="100" fill="#ff0000" onclick="x()"/><text x="10" y="50" style="fill:#0000ff">Hello board</text><image href="https://example.org/x.png" width="5" height="5"/><circle r="2" style="stroke:url(https://example.org/p)"/><a href="javascript:alert(1)"><use href="#r"/></a><foreignObject><div>x</div></foreignObject></svg>';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mP8z8DwnwEIGGEMAB8YA/9h1oOlAAAAAElFTkSuQmCC',
  'base64',
);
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
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(700);
  const imgs = () =>
    p.evaluate(() =>
      Object.entries(__store.boardels || {})
        .filter(([k, v]) => v.type === 'image')
        .map(([k, v]) => Object.assign({ id: k }, v)),
    );
  const drag = async (x, y, dx, dy) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
    await p.mouse.move(x + dx, y + dy, { steps: 4 });
    await p.mouse.up();
    await p.waitForTimeout(400);
  };
  // 1. Add image button on the Board tab; upload an SVG file
  await p.click('button:text-is("Add image")');
  await p.setInputFiles('#f_imgfile', { name: 'diagram.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
  await p.fill('#f_imgalt', 'A red box that says hello');
  await p.click('#dlg button[type=submit]');
  await p.waitForTimeout(500);
  let m = (await imgs())[0];
  console.log('svg added', m.name, m.alt, m.nw, m.nh, m.w, m.h, !!m.svg, !m.asset);
  console.log(
    'script and handlers stripped',
    !/script|onclick/.test(m.svg),
    'external links stripped',
    !/example\.org|javascript|foreignObject/i.test(m.svg),
    'internal ref kept',
    /href="#r"/.test(m.svg),
  );
  await p.click('button:text-is("Add image")');
  await p.setInputFiles('#f_imgfile', {
    name: 'bad.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"><text>&x;</text></svg>',
    ),
  });
  await p.click('#dlg button[type=submit]');
  await p.waitForTimeout(400);
  console.log('entities refused', await p.textContent('#dlg .ferr'));
  await p.click('#dlg button:text-is("Cancel")');
  console.log('on board', await p.locator('.imgbox').count());
  // 2. move it
  await p.evaluate(() => document.querySelector('.imgbox').scrollIntoView({ block: 'center' }));
  let bb = await p.locator('.imgbox').boundingBox(),
    k = bb.width / m.w;
  await drag(bb.x + bb.width / 2, bb.y + bb.height / 2, 100 * k, 40 * k);
  let m2 = (await imgs())[0];
  console.log('moved', m2.x - m.x > 80, m2.y - m.y > 20);
  // 3. resize by the right edge
  bb = await p.locator('.imgbox').boundingBox();
  await drag(bb.x + bb.width - 1, bb.y + bb.height / 2, 60 * k, 0);
  m2 = (await imgs())[0];
  console.log('resized', m2.w > m.w + 40, m2.h === m.h);
  // 4. double-click the edge: fit the height to the picture
  bb = await p.locator('.imgbox').boundingBox();
  await p.mouse.dblclick(bb.x + bb.width - 1, bb.y + bb.height / 2);
  await p.waitForTimeout(500);
  m2 = (await imgs())[0];
  console.log('fitted', m2.h === Math.round(m2.w / 2), await p.textContent('#toast'));
  // 5. double-click the picture: Focus; edit SVG text and a colour
  bb = await p.locator('.imgbox').boundingBox();
  await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(400);
  console.log(
    'focus open',
    await p.evaluate(() => dlg.open && dlg.classList.contains('wide')),
    await p.textContent('#dlg h2'),
  );
  console.log(
    'svg fields',
    await p.locator('.svged input[type=text]').count(),
    await p.locator('.svged input[type=color]').count(),
  );
  await p.fill('.svged input[type=text]', 'Hello world');
  await p.evaluate(() => {
    const i = document.querySelector('.svged input[type=color]');
    i.value = '#00aa00';
    i.dispatchEvent(new Event('input'));
  });
  await p.click('button:text-is("Save SVG changes")');
  await p.waitForTimeout(400);
  m2 = (await imgs())[0];
  console.log(
    'svg edited',
    /Hello world/.test(m2.svg),
    /#00aa00/.test(m2.svg),
    !/#ff0000/.test(m2.svg),
    /#0000ff/.test(m2.svg),
    await p.textContent('#toast'),
  );
  // 6. click to select, Enter opens Focus (keyboard path); crop by typing: keep the left half
  bb = await p.locator('.imgbox').boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(500);
  await p.keyboard.press('Enter');
  await p.waitForTimeout(400);
  console.log('enter opens focus', await p.evaluate(() => dlg.open));
  await p.fill('input[aria-label="Crop width (%)"]', '50');
  await p.dispatchEvent('input[aria-label="Crop width (%)"]', 'change');
  await p.click('button:text-is("Apply crop")');
  await p.waitForTimeout(400);
  let m3 = (await imgs())[0];
  console.log('cropped', JSON.stringify(m3.crop), m3.h === m3.w);
  // 7. crop by dragging on the preview, then Undo puts the old crop back
  await p.mouse.dblclick(bb.x + bb.width / 4, bb.y + 20);
  await p.waitForTimeout(400);
  let pv = await p.locator('.imgpv').boundingBox();
  await drag(pv.x + pv.width * 0.25, pv.y + pv.height * 0.25, pv.width * 0.5, pv.height * 0.5);
  console.log(
    'crop fields',
    await p.inputValue('input[aria-label="Crop left (%)"]'),
    await p.inputValue('input[aria-label="Crop width (%)"]'),
  );
  await p.click('button:text-is("Apply crop")');
  await p.waitForTimeout(400);
  console.log('dragged crop', JSON.stringify((await imgs())[0].crop));
  await p.click('#toast button');
  await p.waitForTimeout(400);
  console.log('undo crop', JSON.stringify((await imgs())[0].crop));
  // 8. upload a PNG: goes to the asset store
  await p.click('button:text-is("Add image")');
  await p.setInputFiles('#f_imgfile', { name: 'photo.png', mimeType: 'image/png', buffer: PNG });
  await p.click('#dlg button[type=submit]');
  await p.waitForTimeout(800);
  let png = (await imgs()).find((x) => x.name === 'photo');
  console.log('png', png.asset, png.nw, png.nh, !png.svg, JSON.stringify(await p.evaluate(() => __uploads)));
  // 9. a link must be https
  await p.click('button:text-is("Add image")');
  await p.fill('#f_imgurl', 'http://example.org/a.png');
  await p.click('#dlg button[type=submit]');
  await p.waitForTimeout(300);
  console.log('http refused', await p.textContent('#dlg .ferr'));
  await p.click('#dlg button:text-is("Cancel")');
  // 10. a board container shown as a table lists its images; its own Add image button
  await p.evaluate(() => {
    const S = __store;
    S.containers = { c1: { topic: 't1', name: 'Pics', kind: 'board', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Pics page', containers: ['c1'], at: 1 } };
    S.boardels.im9 = {
      topic: 't1',
      type: 'image',
      container: 'c1',
      name: 'Pinned chart',
      alt: 'A chart',
      url: 'https://example.org/c.png',
      nw: 300,
      nh: 150,
      x: 40,
      y: 40,
      w: 300,
      by: 'you',
    };
    ['containers', 'pages', 'boardels'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForTimeout(700);
  console.log(
    'board container button',
    await p.locator('.card button:text-is("Add image")').count(),
    'boxes',
    await p.locator('.imgbox').count(),
  );
  await p.selectOption('select[aria-label="Show as"]', 'table');
  await p.waitForTimeout(500);
  console.log('table strip', await p.locator('.imgthumb').count(), await p.textContent('.imgstrip h3'));
  await p.click('.imgthumb');
  await p.waitForTimeout(300);
  console.log(
    'thumb focus',
    await p.textContent('#dlg h2'),
    await p.locator('.svged').count(),
    /link/.test(await p.textContent('.imgfocus')),
  );
  // 11. delete from Focus, then Undo
  await p.click('#dlg button:text-is("Delete")');
  await p.waitForTimeout(400);
  console.log('deleted', !(await p.evaluate(() => !!__store.boardels.im9)));
  await p.click('#toast button');
  await p.waitForTimeout(400);
  console.log('restored', await p.evaluate(() => __store.boardels.im9 && __store.boardels.im9.name));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
