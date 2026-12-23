// Pictures and sketches inside notes, parts, items and a note's own page show in Document, Slides and PowerPoint.
const { chromium, out: OUT, loaded, settle, read } = require('./pw.cjs');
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
  await p.addInitScript(() => {
    localStorage.setItem('rb.guide', '1');
    if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      svg = (c) =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="' +
        c +
        '"/></svg>',
      pic = (id, name, c, more) =>
        Object.assign({ id, t: 'image', at: 1, name, alt: '', nw: 40, nh: 20, svg: svg(c) }, more),
      sk = (id) => ({
        id,
        t: 'sketch',
        at: 1,
        h: 0.5,
        s: [{ i: 's1', c: '#1C1C1E', w: 6, p: [100, 100, 500, 400, 900, 100] }],
      }),
      note = (text, y, more) => Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x: 40, y }, more);
    S.containers = {
      c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Record canvas', kind: 'board', filter: {} },
    };
    S.boardels = {
      own: note('A note with both', 40, { body: [pic('bi1', 'Harbour', 'teal'), sk('bs1')] }),
      only: note('', 200, { body: [sk('bs2')] }),
      up: note('A note with a part', 360, {}),
      part: note('The part', 400, { parent: 'up', at: 0, body: [pic('bi2', 'Lighthouse', 'orange')] }),
      vault: note('Vault part', 440, {
        parent: 'up',
        at: 1,
        obsidian: { at: 1, path: 'a.md' },
        body: [pic('bi3', 'Secret chart', 'red')],
      }),
      /* opened as a page: one sketch moved to a note there, one was added to the note since */
      rec: note('The record', 560, { body: [{ id: 'be1', t: 'el', e: 'moved' }, sk('bs4')] }),
      moved: note('', 40, { container: 'c1', body: [sk('bs3')] }),
      told: note('Said on the page', 300, { container: 'c1' }),
      sea: {
        topic: 't1',
        type: 'image',
        container: 'c1',
        name: 'A sea view',
        alt: 'The sea',
        nw: 40,
        nh: 20,
        x: 400,
        y: 40,
        w: 240,
        svg: svg('navy'),
      },
      ink: { topic: 't1', type: 'ink', container: 'c0', pts: [10, 10, 60, 60], color: '#1C1C1E', w: 3 },
    };
    S.items = {
      k1: { topic: 't1', kind: 'term', name: 'Uptime', status: 'not checked', body: [pic('bi5', 'Trend', 'purple')] },
    };
    S.layout = { t1_c0_k1: { topic: 't1', item: 'k1', container: 'c0', x: 40, y: 800 } };
    S.placements = {};
    ['own', 'only', 'up', 'k1', 'rec'].forEach(
      (id, i) =>
        (S.placements['pl-p1-' + id] = {
          topic: 't1',
          page: 'p1',
          el: { c: id === 'k1' ? 'items' : 'boardels', id },
          section: '',
          at: i,
        }),
    );
    S.pages = {
      p1: { topic: 't1', name: 'Pictures', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'The record', note: 'rec', parent: 'p1', containers: ['c1'], at: 2 },
    };
    ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => !!__elm.of('k1') && !!__elm.of('own'));
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="own"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  const view = async (v, sel) => {
    await p.click('#tkTop [data-mode="' + v + '"]');
    await p.waitForSelector(sel);
    await settle(p);
  };
  /* each picture by its name, with whether it is drawn at a size a person can see */
  const pics = (sel) =>
    p.$$eval(sel, (x) =>
      x.map((e) => {
        const r = e.getBoundingClientRect(),
          loaded = e.tagName !== 'IMG' || (e.complete && e.naturalWidth > 0);
        const name = e.getAttribute('aria-label') || e.alt;
        return name + (r.width > 60 && r.height > 30 && loaded ? '' : ' NOT SHOWN');
      }),
    );
  const ready = () =>
    p.waitForFunction(() => {
      const big = document.querySelector('.sld-frame.big');
      /* a slide takes its size on the frame after it is drawn */
      if (big && !big.style.getPropertyValue('--s')) return false;
      return [...document.querySelectorAll('#view .big img, .tk-doc img')].every((e) => e.complete);
    });
  const DRAWN = ':is(img,svg[role=img])';

  // ---------- Document ----------
  await view('document', '#view .tk-doc');
  for (const id of ['own', 'only', 'up', 'k1', 'rec']) {
    await p.locator('.tk-docel[data-id="' + id + '"]').scrollIntoViewIfNeeded();
    await ready();
    console.log('Document', id + ':', (await pics('.tk-docel[data-id="' + id + '"] ' + DRAWN)).join(' | '));
  }
  console.log('under it', await p.innerText('.tk-doc .tk-docsec > p.mute'));

  /* the words of a part, and of what is on a note's page, are typed where they are read */
  for (const [id, was] of [
    ['part', 'The part'],
    ['told', 'Said on the page'],
  ]) {
    await p.locator('.tk-doc .tk-docwords:has-text("' + was + '")').click();
    await p.waitForSelector('.tk-doc .inl.rich');
    await p.keyboard.press('End');
    await p.keyboard.type(', and more');
    await p.keyboard.press('Escape');
    await p.waitForFunction((k) => /and more/.test(__store.boardels[k].text), id);
    await settle(p);
    console.log('typed in its place:', await p.evaluate((k) => __store.boardels[k].text, id));
  }

  // ---------- Slides ----------
  await view('slides', '#view .sld-thumb');
  const n = await p.$$eval('.sld-thumb', (x) => x.length);
  for (let i = 0; i < n; i++) {
    await p.click('.sld-thumb:nth-child(' + (i + 1) + ') button');
    await p.waitForFunction((k) => document.querySelector('.slnav').textContent.includes('Slide ' + k + ' of'), i + 1);
    await settle(p);
    await ready();
    const slide = await read(p, '.sld-frame.big', (f) => {
      const b = f.querySelector('.sld-body');
      return f.querySelector('h3').textContent + (b.scrollHeight > b.clientHeight + 1 ? ' OVER THE EDGE' : '');
    });
    console.log('Slide', i + 1, slide + ':', (await pics('.sld-frame.big ' + DRAWN)).join(' | '));
  }
  console.log('no words in place of a picture', !/A sketch|Picture:/.test(await p.innerText('.sld-frame.big')));
  console.log('under them', await p.innerText('.slides > p.mute'));

  // ---------- what leaves the app ----------
  await p.evaluate(() => {
    window.__answers = [
      ['turn a page of notes into slides', '{"slides":[{"first":"own","title":"Pictures"}],"leaveOff":[]}'],
    ];
    window.__calls.length = 0;
  });
  await p.click('.slides button:text-is("Suggest with Claude")');
  await p.waitForSelector('.sld-try');
  const told = await p.evaluate(() => JSON.stringify(window.__calls));
  console.log(
    'Claude reads the names',
    ['Harbour', 'Lighthouse', 'Secret chart'].map((t) => t + ' ' + told.includes(t)),
  );

  // ---------- dark mode: a slide stays white, so its ink stays dark ----------
  await p.click('.sld-try button:text-is("Discard")');
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await p.click('.sld-thumb:nth-child(1) button');
  await settle(p);
  console.log(
    'in dark mode the ink is',
    await read(p, '.sld-frame.big path.ink', (e) => getComputedStyle(e).stroke + ' / ' + getComputedStyle(e).fill),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
