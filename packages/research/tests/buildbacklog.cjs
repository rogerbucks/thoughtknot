// The to-do list of this build, as cards (spec/07). App docs shows the first table of BACKLOG.md as cards in columns, by
// status, with the rest of the file as text. A search filters them. Nothing is saved, and only a .Plan card with
// exactly the same title gets a link.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const DOC = [
  '# To-do',
  '',
  '| Priority | Action | Why it matters | Status |',
  '| --- | --- | --- | --- |',
  '| High | Fix: the zoom stays put. It jumps today | People lose their place | Under way (wave 2) |',
  '| Medium | Export to `Markdown`: files and copy | Work leaves the app | Built (first release) |',
  '| Low | Pick a colour set? Two are ready | Taste | Waits for the owner |',
  '| Medium | Read old files | Some are old | Partly done: two kinds. Next: the third |',
  '| Medium | A new view | Wanted | Open (stream C) |',
  '',
  '## Streams',
  '',
  'The rest of the file.',
].join('\n');
(async () => {
  const page = fs.readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8');
  fs.writeFileSync(OUT + '/index.html', page.replace('<script>', '<script src="mock.js"></script><script>'));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  // the build's own file changes with every release, so this one stands in for it
  await p.addInitScript((text) => {
    const get = Document.prototype.getElementById;
    Document.prototype.getElementById = function (id) {
      const el = get.call(this, id);
      if (id === 'app-docs' && el && !el.dataset.fixed) {
        el.dataset.fixed = '1';
        el.textContent = JSON.stringify([{ path: 'BACKLOG.md', text }]);
      }
      return el;
    };
  }, DOC);
  await p.goto('file://' + OUT + '/index.html#docs');
  await p.waitForSelector('.bldcards');
  await p.evaluate(() => {
    __store.plans = {
      b1: { topic: 't1', action: 'Fix: the zoom stays put', stage: 'Doing', pri: 'High' },
      b2: { topic: 't1', action: 'A new view of the map', stage: 'Next', pri: 'Low' },
    };
    __emit('plans');
  });
  await p.waitForFunction(() => document.querySelectorAll('.bldcards .kcard button').length > 0);
  const board = () =>
    p.$$eval('.bldcards .kcol', (cs) =>
      cs
        .map(
          (c) =>
            c.querySelector('h3').textContent +
            ': ' +
            ([...c.querySelectorAll('.kcard')]
              .map((k) => k.querySelector('b').textContent + (k.querySelector('button') ? ' [linked]' : ''))
              .join(', ') || 'none'),
        )
        .join(' | '),
    );
  console.log('cards', await board());
  await p.click('.bldcards .kcard:has(button) summary');
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  console.log('more', await p.$eval('.bldcards details[open]', (d) => d.innerText.replace(/\s+/g, ' ')));
  console.log('rest of the file', /The rest of the file/.test(await p.textContent('.doc')));
  await p.fill('#view input[type=search]', 'colour');
  await p.waitForFunction(() => document.querySelectorAll('.bldcards .kcard').length === 1);
  console.log('search', await board());
  await p.fill('#view input[type=search]', '');
  await p.waitForFunction(() => document.querySelectorAll('.bldcards .kcard').length === 5);
  await p.click('.bldcards .kcard button');
  await p.waitForSelector('#dlg[open]');
  console.log(
    'link opens',
    await p.$eval('#dlg', (d) =>
      [...d.querySelectorAll('input,textarea')].map((x) => x.value).find((v) => /zoom/.test(v)),
    ),
  );
  await settle(p);
  console.log('plan cards still', await p.evaluate(() => Object.keys(__store.plans).length));
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
