// spec/22 Using what a picture holds: its words become its description, after what is there, and its data becomes notes
// that are not checked. Both have Undo. A line that is a note already makes no copy.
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
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  const URL = 'file://' + OUT + '/index.html';
  await p.goto(URL + '#overview');
  await loaded(p);
  const tool = (name, args) =>
    p.evaluate(
      ([n, a]) =>
        Promise.resolve()
          .then(() =>
            __reg
              .tools()
              .find((t) => t.name === n)
              .execute(a || {}),
          )
          .catch((e) => 'REFUSED ' + e.message),
      [name, args],
    );
  await p.evaluate(() => {
    const info = (by) => ({ status: 'not checked', by, how: 'Claude looked at the picture', at: 5 });
    __store.boardels = {
      im1: {
        topic: 't1',
        type: 'image',
        name: 'Sales chart',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#ff0000"/></svg>',
        nw: 200,
        nh: 100,
        x: 900,
        y: 60,
        w: 200,
        h: 100,
        by: 'you',
        props: {
          text: 'Sales by\nregion',
          data: ['Revenue 2025: 4.2', 'Revenue 2025: 5.1', 'Ratio 3:1', 'NIST CSF: 2.0', 'North = strong growth'],
        },
        propInfo: { text: info('claude'), data: info('claude') },
      },
    };
    __store.items.nc = { topic: 't1', kind: 'framework', ref: 'F9', name: 'NIST CSF', status: 'not checked' };
    ['boardels', 'items'].forEach(__emit);
  });
  await p.goto(URL + '#map');
  await settle(p);
  const open = async () => {
    await p.evaluate(() => document.querySelector('.imgbox[data-id="im1"]').scrollIntoView({ block: 'center' }));
    const bb = await p.locator('.imgbox[data-id="im1"]').boundingBox();
    await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await settle(p);
  };
  const alt = () => p.evaluate(() => __store.boardels.im1.alt || '');
  const box = () => p.inputValue('.imgfocus textarea[aria-label="Description (alt text)"]');
  const made = () =>
    p.evaluate(() =>
      Object.entries(__store.items)
        .filter(([, i]) => i.fromImage === 'im1')
        .map(([id, i]) => ({
          name: i.name,
          kind: i.kind,
          status: i.status,
          by: i.by,
          props: i.props,
          note: i.note,
          placed: Object.values(__store.layout || {}).filter((l) => l.item === id).length,
        })),
    );
  // An Undo takes several saves, one after the other, and settle does not wait for a save. The page says "Undone."
  // only once the last one is kept, so the scenario waits for that before it reads the store.
  const undone = async () => {
    await p.click('.iaundo button');
    await p.waitForFunction(() => /Undone\./.test(document.querySelector('#toast').textContent));
    await settle(p);
  };
  await open();
  await p.click('.iaprop[data-k="text"] button:text-is("Use as description")');
  await settle(p);
  console.log('described', await alt(), '| shown', await box());
  await undone();
  console.log('undo', JSON.stringify(await alt()), JSON.stringify(await box()));
  await p.fill('.imgfocus textarea[aria-label="Description (alt text)"]', 'My own words');
  await p.click('.iaprop[data-k="text"] button:text-matches("description$")');
  await settle(p);
  console.log('after my words', await alt());
  await p.click('.iaprop[data-k="text"] button:text-is("Add to description")');
  await settle(p);
  console.log('twice', await alt(), '|', await p.textContent('#toast'));
  await p.click('.iaprop[data-k="data"] button:text-is("Make notes")');
  await settle(p);
  for (const n of await made()) console.log('note', JSON.stringify(n));
  console.log('said', await p.textContent('.iaundo'));
  await p.click('.iaprop[data-k="data"] button:text-is("Make notes")');
  await settle(p);
  console.log('again', (await made()).length, await p.textContent('#toast'));
  await undone();
  console.log(
    'undo leaves',
    (await made()).length,
    'places left',
    await p.evaluate(() => Object.values(__store.layout || {}).filter((l) => !__store.items[l.item]).length),
  );
  console.log('the finding is still not checked', await p.evaluate(() => __store.boardels.im1.propInfo.data.status));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
