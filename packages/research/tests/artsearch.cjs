// Search inside documents and linked artifacts (spec/07), whose words a person adds from a file or a paste.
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    __store.sources = {
      s1: {
        topic: 't1',
        title: 'Garden plan',
        url: 'https://claude.ai/artifact/abc',
        how: 'linked',
        kind: 'Claude artifact',
        rev: 1,
      },
      s2: {
        topic: 't1',
        title: 'Town council',
        url: 'https://example.org/town',
        how: 'linked',
        kind: 'Web page',
        rev: 1,
      },
    };
    __emit('sources');
  });
  await p.goto('file://' + OUT + '/index.html#research');
  await p.waitForSelector('.siwords[data-src="s1"]');
  await settle(p);
  const row = (id) =>
    p.$eval('.siwords[data-src="' + id + '"]', (e) => e.textContent.replace(/\d{4}-\d\d-\d\d/, 'DATE'));
  console.log('before', await row('s1'));
  const open = async (id) => {
    await p.click('.siwords[data-src="' + id + '"] button');
    await p.waitForSelector('#siSave');
  };
  await open('s1');
  await p.click('#siSave');
  console.log('nothing given', await p.textContent('dialog .ferr'));
  await p.setInputFiles('#siFile', {
    name: 'garden.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(
      'Beds of rhubarb go by the wall.\n\n' +
        'Filler words here. '.repeat(230) +
        '\n\nMore RHUBÁRB near the gate, and rhubarb jam.',
    ),
  });
  await p.click('#siSave');
  await p.waitForFunction(() => /now looks inside/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('after', await row('s1'));
  await open('s2');
  await p.fill('#siText', 'Minutes of the meeting. Rhubarb was not discussed. <img src=x onerror=alert(1)>');
  await p.click('#siSave');
  await p.waitForFunction(() => /Town council/.test(document.querySelector('#toast').textContent));
  await settle(p);
  // a later visit reads the words from the store
  await p.evaluate(() => __rd.drop());
  await p.goto('file://' + OUT + '/index.html#search');
  await p.waitForSelector('#srchq');
  const inside = () =>
    p.$eval('#sqInside', (e) =>
      [...e.querySelectorAll('h2,summary,li')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' / '),
    );
  await p.fill('#srchq', 'rhubarb');
  await p.waitForSelector('#sqInside .sidoc');
  console.log('rhubarb', await inside());
  console.log('no matches shows', await p.isVisible('text=No matches.'));
  await p.fill('#srchq', 'rhubarb gate');
  await p.waitForFunction(() => document.querySelectorAll('#sqInside li').length === 1);
  console.log('both words', await inside());
  await p.fill('#srchq', 'onerror');
  await p.waitForFunction(() => /onerror/.test(document.querySelector('#sqInside').textContent));
  console.log('words are text', await p.$$eval('#sqInside img', (x) => x.length));
  await p.fill('#srchq', 'zebra');
  await p.waitForFunction(() => /\(0\)/.test(document.querySelector('#sqInside').textContent));
  console.log('none', await inside());
  console.log('no matches shows', await p.isVisible('text=No matches.'));
  // a result opens the reader at that part, with the word marked
  await p.fill('#srchq', 'jam');
  await p.waitForSelector('#sqInside li a');
  await p.click('#sqInside li a');
  await p.waitForSelector('mark.rdhit');
  console.log('opened', await p.textContent('.rdhead h2'), await p.textContent('mark.rdhit'));
  // new words replace the old ones, and Undo brings the old ones back
  await p.goto('file://' + OUT + '/index.html#research');
  await p.waitForSelector('.siwords[data-src="s1"] button');
  await settle(p);
  await open('s1');
  await p.fill('#siText', 'Only peas now.');
  await p.click('#siSave');
  // the message must name this source: the one about the save before may still be on the screen
  await p.waitForFunction(() => /now looks inside "Garden plan"/.test(document.querySelector('#toast').textContent));
  await settle(p);
  const kept = () =>
    p.evaluate(() =>
      Object.values(__store.doctexts)
        .filter((d) => d.src === 's1')
        .map((d) => d.text.slice(0, 14) + ' rev ' + d.rev)
        .join(),
    );
  console.log('refreshed', await kept());
  await p.click('#toast button');
  await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
  console.log('undone', await kept());
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
