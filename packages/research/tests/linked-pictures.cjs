// Linked pictures load only after the person allows the website (spec/12, security 10).
// Uploads and SVG text show at once. Don't allow keeps the site out, Allow once lasts for this visit,
// Always allow is kept in the person's own list.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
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
  const hits = {};
  await p.route(/^https:\/\/pics\d?\.example\.net\//, (r) => {
    const host = new URL(r.request().url()).hostname;
    hits[host] = (hits[host] || 0) + 1;
    r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  await p.addInitScript(() => {
    window.__askServices = true;
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const at = (x) => ({ topic: 't1', type: 'image', x, y: 60, w: 200, h: 100, nw: 200, nh: 100, by: 'you' });
    __store.boardels = {
      lk1: Object.assign(at(60), { name: 'Linked', url: 'https://pics.example.net/a.png' }),
      sv1: Object.assign(at(320), {
        name: 'Drawn',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#ff0000"/></svg>',
      }),
    };
    __emit('boardels');
  });
  await p.waitForTimeout(700);
  const count = () => p.evaluate(() => Object.keys(__store.boardels).length);
  const saved = () => p.evaluate(() => Object.keys(((__store['data/users/u1'] || {}).services || {}).allow || {}));
  const asked = async (answer) => {
    await p.waitForTimeout(300);
    const q = (await p.isVisible('dialog.svcdlg')) ? await p.textContent('dialog.svcdlg h2') : 'no question';
    if (answer) await p.click(`dialog.svcdlg button:text-is("${answer}")`);
    await p.waitForTimeout(400);
    return q;
  };
  const focus = async (id) => {
    await p.evaluate(
      (i) => document.querySelector('.imgbox[data-id="' + i + '"]').scrollIntoView({ block: 'center' }),
      id,
    );
    const bb = await p.locator('.imgbox[data-id="' + id + '"]').boundingBox();
    await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p.waitForTimeout(400);
  };
  // 1. The board shows a placeholder for the linked picture and nothing goes to the site; the SVG shows
  console.log(
    'board',
    await p.locator('.imgbox[data-id="lk1"] .imgask').count(),
    await p.locator('.imgbox[data-id="sv1"] .imgask').count(),
    await p.textContent('.imgbox[data-id="lk1"] .imgask'),
    JSON.stringify(hits),
  );
  // 2. Focus says why, and Analyse picture waits for the site
  await focus('lk1');
  console.log('focus', await p.textContent('.imgload span'), await p.textContent('.imgload button'));
  await p.click('.iasec button:text-is("Analyse picture")');
  await p.waitForTimeout(800);
  console.log('analyse', await p.textContent('#toast'), JSON.stringify(hits));
  // 3. Don't allow: still not loaded, Focus comes back
  await p.click('.imgload button');
  console.log('asked', await asked("Don't allow"));
  console.log('refused', await p.textContent('#toast'), await p.locator('.imgload').count(), JSON.stringify(hits));
  // 4. Allow once: the picture loads, the list stays empty
  await p.click('.imgload button');
  await asked('Allow once');
  await p.waitForTimeout(400);
  console.log('once', await p.locator('.imgload').count(), hits['pics.example.net'] > 0, JSON.stringify(await saved()));
  await p.click('dialog button:text-is("Back")');
  await p.waitForTimeout(300);
  console.log('board after', await p.locator('.imgbox[data-id="lk1"] .imgask').count());
  // 5. Adding a link from another site asks first; Don't allow adds nothing
  const add = async (answer) => {
    await p.click('button:text-is("Add image")');
    await p.fill('#f_imgurl', 'https://pics2.example.net/b.png');
    await p.click('#dlg button[type=submit]');
    return asked(answer);
  };
  const before = await count();
  console.log('add asked', await add("Don't allow"));
  console.log('add refused', await p.textContent('#dlg .ferr'), (await count()) === before, JSON.stringify(hits));
  await p.click('#dlg button:text-is("Cancel")');
  // 6. Always allow: added, loaded, and kept in the person's list
  await add('Always allow');
  console.log(
    'add allowed',
    (await count()) === before + 1,
    hits['pics2.example.net'] > 0,
    JSON.stringify(await saved()),
    await p.evaluate(() => __svc.ok('site:pics2.example.net')),
    await p.evaluate(() => __svc.ok('site:pics.example.net')),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
