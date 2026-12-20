// Research tools, release 1 (spec/26): find sources with approved words, keep the picked ones as Claude's and not
// checked, check a citation (DOI, retraction, free copy) and record a snapshot with its quote.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
const FOUND = {
  sources: [
    {
      url: 'https://doi.org/10.1000/xyz123',
      title: 'Cloud controls study',
      owner: 'J. Res',
      doi: 'https://doi.org/10.1000/XYZ123.',
      date: '2024',
      type: 'paper',
      why: 'Measures control use.',
    },
    { url: 'https://example.org/std/', title: 'Example standard', owner: 'Example Body', type: 'standard' },
    { url: 'https://example.org/std#part', title: 'Same page again', type: 'standard' },
    { url: 'http://insecure.example', title: 'Not https' },
    { url: 'https://example.net/old', title: 'Already here', type: 'news' },
  ],
};
const CITE = {
  found: true,
  doi: '10.1000/xyz123',
  title: 'Cloud controls study',
  authors: ['Res, J', 'Ear, C'],
  published: '2024-03-01',
  publisher: 'Journal of Tests',
  type: 'journal-article',
  retracted: true,
  retraction: 'Retracted 2025-01 for data errors.',
  oaUrl: 'https://repo.example.edu/paper.pdf',
  couldNotConfirm: '',
};
const SNAP = {
  archived: true,
  snapUrl: 'https://web.archive.org/web/20250101/https://example.org/std/',
  snapDate: '2025-01-01',
  quote: 'Controls shall be reviewed yearly.',
  clause: '5.2',
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(
    ([f, c, s]) => {
      window.__answers = [
        ['Find up to 8 reliable sources', JSON.stringify(f)],
        ["Check this source's citation", JSON.stringify(c)],
        ['Find an archived copy', JSON.stringify(s)],
      ];
    },
    [FOUND, CITE, SNAP],
  );
  await p.goto('file://' + OUT + '/index.html#evidence');
  await p.evaluate(() => {
    __store.sources = { s0: { topic: 't1', url: 'https://example.net/old/', title: 'Old', how: 'manual' } };
    __emit('sources');
  });
  await p.waitForTimeout(500);
  console.log(
    'keys',
    JSON.stringify(
      await p.evaluate(() => [
        __ev.srcKey({ url: 'https://A.org/x/#y' }),
        __ev.srcKey({ url: 'https://a.org/x', doi: 'doi:10.5555/AB.' }),
        __ev.normDoi('none'),
      ]),
    ),
  );
  await p.click('button:text-is("Find sources")');
  console.log('query', await p.inputValue('#f_q'));
  await p.fill('#f_q', 'cloud control reviews');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(600);
  const sent = await p.evaluate(() => window.__calls.map((c) => c.msgs).filter((m) => /reliable sources/.test(m)));
  console.log('sent only approved words', sent.length === 1 && sent[0].includes('"cloud control reviews"'));
  console.log(
    'found',
    JSON.stringify(
      await p.$$eval('ul.found li', (x) =>
        x.map((li) => [
          li.querySelector('b').textContent,
          li.querySelector('input').checked,
          li.querySelector('input').disabled,
        ]),
      ),
    ),
  );
  await p.click('button:text-is("Keep ticked")');
  await p.waitForTimeout(600);
  const srcs = () =>
    p.evaluate(() =>
      Object.values(__store.sources)
        .map((s) => [s.title, s.how, s.by || '', s.status || '', s.doi || '', s.query || ''])
        .sort(),
    );
  console.log('kept', JSON.stringify(await srcs()));
  await p.click('tr:has-text("Cloud controls study") button:text-is("Check citation")');
  await p.waitForTimeout(600);
  const paper = () => p.evaluate(() => Object.values(__store.sources).find((s) => s.title === 'Cloud controls study'));
  const c = await paper();
  console.log('cited', JSON.stringify([c.doi, c.authors, c.published, c.retracted, c.retraction, c.oaUrl, !!c.citeAt]));
  console.log('retracted first', await p.$eval('table tbody tr', (r) => r.textContent.includes('Retracted')));
  await p.click('tr:has-text("Example standard") button:text-is("Snapshot")');
  await p.waitForTimeout(600);
  const s = await p.evaluate(() => Object.values(__store.sources).find((s) => s.title === 'Example standard'));
  console.log('snap', JSON.stringify([s.snapUrl, s.snapDate, s.quote, s.clause, !!s.seenAt]));
  console.log('quote shown', await p.$eval('tr:has-text("Example standard") blockquote', (q) => q.textContent));
  await p.evaluate(() => {
    window.open = (u) => {
      window.__opened = u;
    };
  });
  await p.click('tr:has-text("Old") button:text-is("Save to archive")');
  await p.waitForSelector('dialog[open] button:text-is("Allow once")');
  console.log(
    'asks first',
    JSON.stringify(
      await p.evaluate(() => [
        !window.__opened,
        /Internet Archive/.test(document.querySelector('dialog[open]').textContent),
      ]),
    ),
  );
  await p.click('dialog button:text-is("Allow once")');
  await p.waitForTimeout(200);
  console.log('save link', await p.evaluate(() => window.__opened));
  console.log('services named', await p.$eval('tr:has-text("Old") button:text-is("Check citation")', (x) => x.title));
  console.log(
    'nothing official',
    Object.values(await p.evaluate(() => __store.sources)).every((x) => x.status !== 'official'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
