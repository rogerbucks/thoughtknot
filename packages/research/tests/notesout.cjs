// Copy for Apple Notes (spec/08): headings, lists and tables on the clipboard, with plain text beside them.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  // the clipboard is a stand-in: it keeps what it is given, or refuses when the scenario says so
  await p.addInitScript(() => {
    window.__clip = [];
    window.ClipboardItem = function (parts) {
      this.parts = parts;
    };
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        write: (items) =>
          window.__refuse
            ? Promise.reject(new Error('blocked'))
            : Promise.all(Object.entries(items[0].parts).map(async ([k, v]) => [k, await v.text()])).then((x) => {
                window.__clip.push(Object.fromEntries(x));
              }),
      },
    });
    document.addEventListener('copy', () => {
      const sel = getSelection();
      const d = document.createElement('div');
      if (sel.rangeCount) d.append(sel.getRangeAt(0).cloneContents());
      window.__copied = d.innerHTML;
    });
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const it = (name, more) => Object.assign({ topic: 't1', kind: 'term', name, status: 'not checked' }, more);
    __store.items = {
      i1: it('Rhubarb <b>red</b>'),
      i2: it('Held name', { obsidian: { at: 1, fields: ['name'] } }),
    };
    __emit('items');
  });
  await settle(p);
  await p.click('button:text-is("Export")');
  await p.click('#xRich');
  await p.waitForFunction(() => window.__clip.length === 1);
  const clip = await p.evaluate(() => window.__clip[0]);
  console.log('kinds', Object.keys(clip).join());
  console.log(
    'heading and table',
    /<h1>/.test(clip['text/html']),
    /<table>.*Not checked|<table>.*not checked/s.test(clip['text/html']),
  );
  console.log('names are text', /Rhubarb &lt;b&gt;red&lt;\/b&gt;/.test(clip['text/html']));
  console.log('held item left out', !/Held name/.test(clip['text/html'] + clip['text/plain']));
  console.log('toast', await p.textContent('#toast'));
  // a frame that refuses the clipboard: the older way copies the same page
  await p.evaluate(() => (window.__refuse = true));
  await p.click('#xRich');
  await p.waitForFunction(() => window.__copied);
  console.log('older way', await p.evaluate(() => /<h1>/.test(window.__copied) && /<table>/.test(window.__copied)));
  console.log('nothing left on the page', await p.$$eval('.xrich', (x) => x.length));
  // and when that is refused as well, the plain text is shown to copy by hand
  await p.evaluate(() => (document.execCommand = () => false));
  await p.click('#xRich');
  await p.waitForSelector('dialog textarea');
  console.log('by hand', /Rhubarb/.test(await p.inputValue('dialog textarea')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
