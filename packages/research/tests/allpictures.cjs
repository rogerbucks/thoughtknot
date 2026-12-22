// Every picture on a canvas in one go (spec/22): progress, Stop, one Undo, and pictures already read are left alone.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs');
const svg = (colour) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="${colour}"/></svg>`;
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
  await p.evaluate((pics) => {
    __store.boardels = {};
    pics.forEach((s, i) => {
      __store.boardels['im' + (i + 1)] = {
        topic: 't1',
        type: 'image',
        name: 'Picture ' + (i + 1),
        svg: s,
        nw: 200,
        nh: 100,
        x: 60 + 240 * i,
        y: 60,
        w: 200,
        h: 100,
        by: 'you',
      };
    });
    // the third was read before, and one of its findings is confirmed
    Object.assign(__store.boardels.im3, {
      props: { objects: ['A blue wall'] },
      propInfo: { objects: { status: 'official', by: 'claude' } },
    });
    __emit('boardels');
  }, ['#ff0000', '#00aa00', '#0000ff', '#ffaa00'].map(svg));
  await p.waitForSelector('.imgbox[data-id="im4"]');
  await settle(p);
  // each reply waits until the scenario lets it go, so the progress line and Stop can be seen
  await p.evaluate(() => {
    window.__asked = 0;
    window.__let = [];
    window.__answers = [
      [
        '\\[img-analyse\\]',
        () => {
          window.__asked++;
          return new Promise((ok) => window.__let.push(() => ok('{"objects":["wall"],"text":"Hi"}')));
        },
      ],
    ];
  });
  const menu = async () => {
    if (await p.$('#tkElMenu')) await p.keyboard.press('Escape');
    await p.click('.imgbox[data-id="im1"]');
    await p.click('#tkElMenu [aria-label="More actions"]');
  };
  const start = async () => {
    await menu();
    await p.click('button[aria-label^="Analyse all"]');
  };
  const read = () =>
    p.evaluate(() =>
      Object.keys(__store.boardels)
        .sort()
        .map((k) => k + ':' + Object.keys(__store.boardels[k].props || {}).join('+'))
        .join(' '),
    );
  const reply = () => p.evaluate(() => window.__let.shift()());
  await menu();
  console.log('menu', await p.getAttribute('button[aria-label^="Analyse all"]', 'aria-label'));
  await p.keyboard.press('Escape');
  await start();
  await p.waitForFunction(() => window.__asked === 2);
  console.log('progress', await p.textContent('#toast'));
  // Stop: the two under way finish, and the last one is not asked
  await p.click('#toast button:text-is("Stop")');
  await reply();
  await reply();
  await p.waitForFunction(() => /Read 2 pictures/.test(document.querySelector('#toast').textContent));
  console.log('stopped', await p.textContent('#toast'));
  console.log('asked', await p.evaluate(() => window.__asked), await read());
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
  console.log('undone', await read());
  // again, to the end
  await start();
  for (const n of [3, 4, 5]) {
    await p.waitForFunction((k) => window.__asked >= k, n);
    await reply();
  }
  await p.waitForFunction(() => /Read 3 pictures/.test(document.querySelector('#toast').textContent));
  console.log('all', await p.textContent('#toast'));
  console.log(await read());
  console.log(
    'trust',
    await p.evaluate(() =>
      Object.keys(__store.boardels)
        .sort()
        .map((k) => [...new Set(Object.values(__store.boardels[k].propInfo).map((i) => i.status))].join('+'))
        .join(' '),
    ),
  );
  await start();
  await p.waitForFunction(() => /already/.test(document.querySelector('#toast').textContent));
  console.log('again', await p.textContent('#toast'), await p.evaluate(() => window.__asked));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
