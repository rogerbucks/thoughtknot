// spec/36 other forms of one note. A picture's alt text and findings, a drawing's name and a translation list alike.
// Each says its trust status, who made it, and whether the original changed since. Search reads a picture's words.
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
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40"/></svg>',
      at = { topic: 't1', container: 'main', by: 'you', createdAt: 1 };
    __store.boardels = {
      sign: {
        ...at,
        type: 'image',
        svg,
        nw: 60,
        nh: 40,
        x: 40,
        y: 40,
        name: 'Hall sign',
        alt: 'A sign at the hall door',
        props: { text: 'Open nine to five', objects: 'a sign, a door' },
        propInfo: {
          text: { status: 'not checked', by: 'claude', at: 2, pic: 'old' },
          objects: { status: 'official', by: 'claude', at: 2 },
        },
      },
      dr: {
        topic: 't1',
        type: 'ink',
        container: 'main',
        ig: 'dr',
        nm: 'Floor plan',
        pts: [10, 300, 80, 360],
        by: 'you',
      },
      hi: {
        ...at,
        type: 'note',
        text: 'Hello',
        x: 300,
        y: 40,
        tr: { fr: { text: 'Bonjour', state: 'verified', by: 'you', src: 'x', at: 3 } },
      },
    };
    __emit('boardels');
  });
  await p.waitForFunction(() => __forms.of('sign').length > 0);
  await settle(p);
  const show = (id) =>
    p.evaluate(
      (id) =>
        __forms
          .of(id)
          .map((f) => [f.form, f.value, f.status, f.by, f.stale ? 'out of date' : 'current'].join(' / '))
          .join('\n'),
      id,
    );
  console.log('picture\n' + (await show('sign')));
  console.log('note\n' + (await show('hi')));
  console.log('drawing\n' + (await show('dr')));
  const find = (q) =>
    p.evaluate(
      (q) =>
        __forms
          .search(q)
          .map((x) => x.r.kind + ': ' + x.r.label)
          .join(' | ') || 'none',
      q,
    );
  console.log('search "nine to five"', await find('"nine to five"'));
  console.log('search "hall door"', await find('"hall door"'));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
