// The PowerPoint file has the slides as they are on the screen: places, layouts, theme and motion.
const { chromium, out: OUT, loaded, settle, read } = require('./pw.cjs');
const fs = require('fs');
/* the parts of a file packed without compression */
const unzip = (buf) => {
  const parts = {};
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) {
    const size = buf.readUInt32LE(at + 18),
      n = buf.readUInt16LE(at + 26),
      from = at + 30 + n + buf.readUInt16LE(at + 28);
    parts[buf.toString('utf8', at + 30, at + 30 + n)] = buf.subarray(from, from + size);
    at = from + size;
  }
  return parts;
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const start = async (viewport, touch, calm) => {
    const ctx = await b.newContext({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: calm ? 'reduce' : 'no-preference',
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y, container = 'c0') => ({ topic: 't1', type: 'note', container, text, x, y }),
        link = (from, to, label) => ({ topic: 't1', type: 'link', container: 'c3', from, to, label }),
        board = (name) => ({ topic: 't1', name, kind: 'board', filter: {} });
      S.containers = {
        c0: board('Open on Sundays'),
        c1: board('What we heard'),
        c2: board('What we ask for'),
        c3: board('How it fits'),
      };
      S.boardels = {
        a: note('A six-month trial, starting in March', 40, 80),
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A library',
          alt: 'A library',
          nw: 40,
          nh: 24,
          x: 640,
          y: 80,
          w: 240,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 24"><rect width="40" height="24" fill="#8fb3ea"/><rect y="16" width="40" height="8" fill="teal"/><circle cx="32" cy="5" r="3" fill="gold"/></svg>',
        },
        b: note('412 people came on our one test Sunday', 40, 80, 'c1'),
        c: note('Parents want somewhere to go at the weekend', 40, 300, 'c1'),
        d: note('Shift workers cannot come on weekdays', 340, 300, 'c1'),
        e: note(
          '- Open 10 to 4, from March to August\n- Two staff and four volunteers\n- Look at the numbers in July',
          40,
          80,
          'c2',
        ),
        n1: note('Sunday opening', 40, 80, 'c3'),
        n2: note('More families visit', 400, 80, 'c3'),
        n3: note('Children read more', 760, 80, 'c3'),
        n4: note('Two more staff', 40, 360, 'c3'),
        n5: note('Volunteer hosts', 400, 360, 'c3'),
        l1: link('n1', 'n2', 'leads to'),
        l2: link('n2', 'n3', 'leads to'),
        l3: link('n1', 'n4', 'needs'),
        l4: link('n5', 'n4', 'eases'),
      };
      S.layout = {};
      S.placements = {};
      S.recipes = {};
      ['a', 'm', 'b', 'c', 'd', 'e', 'n1', 'n2', 'n3', 'n4', 'n5'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      S.pages = { p1: { topic: 't1', name: 'Library', containers: ['c0', 'c1', 'c2', 'c3'], at: 1 } };
      ['containers', 'boardels', 'layout', 'placements', 'pages', 'recipes'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const { ctx, p } = await start({ width: 1280, height: 900 }, false);
  await p.evaluate(() => {
    const S = __store,
      w = { s: 'wide', n: 0 },
      set = (id, o, page = 'p1') =>
        (S.layouts['lo-' + page + '-slides-' + id] = Object.assign(
          { topic: 't1', page, view: 'slides', el: { c: 'boardels', id }, by: 'you' },
          o,
        ));
    S.layouts = {};
    S.boardels.b.text += ', says [the report](https://example.org/a?b=1&c=2)';
    S.boardels.t1 = {
      topic: 't1',
      type: 'note',
      container: 'c1',
      text: '1. First\n2. Second\n   - Inside',
      x: 700,
      y: 300,
    };
    S.pages.p2 = { topic: 't1', name: 'Next page', parent: 'p1', containers: ['c3'], at: 2 };
    set('a', { lays: [{ ...w, k: 'full' }] });
    set('b', {
      plays: [{ ...w, k: 'press' }],
      spots: [{ s: 'wide', on: 'el', n: 0, j: 0, x: 600, y: 500, w: 400, k: 1.5 }],
      moves: [{ ...w, on: 'el', j: 0, fx: 'wipe', st: 'press', o: 99 }],
    });
    set('e', { lays: [{ ...w, k: 'cards' }], plays: [{ ...w, k: 'auto' }] });
    set('n1', { lays: [{ ...w, k: 'map' }], plays: [{ ...w, k: 'press' }] });
    S.recipes['rc-p1-slides'] = {
      topic: 't1',
      page: 'p1',
      view: 'slides',
      settings: { theme: 'night', go: 'glide' },
      by: 'you',
    };
    ['boardels', 'pages', 'layouts', 'recipes'].forEach(__emit);
  });
  await settle(p);
  const save = async (name) => {
    const f = await p.evaluate(() => __office.file({ kind: 'page', id: 'p1' }, 'pptx'));
    fs.writeFileSync(OUT + '/' + name, Buffer.from(f.bytes));
    return unzip(Buffer.from(f.bytes));
  };
  const parts = await save('slidedeck.pptx'),
    slide = (n) => parts['ppt/slides/slide' + n + '.xml'].toString(),
    /* each shape of a slide: its name without the mark for Morph, its words, and its place in slide units */
    shapes = (n) =>
      [...slide(n).matchAll(/<p:(sp|pic|cxnSp|graphicFrame)>.*?<\/p:\1>/g)].map((m) => {
        const at = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(m[0]).slice(1);
        return {
          kind: m[1],
          id: /<p:cNvPr id="(\d+)"/.exec(m[0])[1],
          name: /name="([^"]*)"/.exec(m[0])[1],
          words: [...m[0].matchAll(/<a:t>([^<]*)/g)].map((x) => x[1]).join(''),
          at: at.map((v) => Math.round(v / 9525)),
          xml: m[0],
        };
      }),
    called = (n, words) => shapes(n).find((s) => s.words.includes(words)),
    near = (a, b, by = 3) => a.every((v, i) => Math.abs(v - b[i]) <= by);

  // ---------- places ----------
  const placed = called(3, '412 people');
  console.log(
    'what was placed by hand is there',
    near(placed.at.slice(0, 3), [600, 500, 400]),
    '| larger',
    /sz="(\d+)"/.exec(placed.xml)[1],
  );
  const link = /<a:hlinkClick r:id="(\w+)"/.exec(placed.xml)[1];
  console.log(
    'its link works',
    new RegExp('Id="' + link + '"[^>]*Target="https://example.org/a\\?b=1&amp;c=2" TargetMode="External"').test(
      parts['ppt/slides/_rels/slide3.xml.rels'].toString(),
    ),
  );
  console.log(
    'each point is its own box',
    ['First', 'Second'].map((w) => /buAutoNum[^>]*/.exec(called(3, w).xml)[0]).join(' | '),
    '| a point inside it',
    /buChar/.test(called(3, 'Second').xml),
  );

  // ---------- the same places as on the screen ----------
  await p.click('#tkTop #tkView');
  await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
  await p.waitForSelector('.slides .big .slide');
  await settle(p);
  for (const n of [1, 2, 3, 4]) {
    await p.click('.sld-strip .sld-thumb:nth-child(' + n + ') .sld-open');
    await p.waitForSelector('.sld-strip .sld-thumb.on:nth-child(' + n + ')');
    await settle(p);
    const seen = await read(p, '.slides .big .slide', (face) => {
      const f = face.getBoundingClientRect(),
        k = f.width / 1280;
      return [...face.querySelectorAll('h3,.sld-cell,.sld-text>.sld-el>p')]
        .filter((e) => !e.closest('.sld-gap') && !e.parentNode.closest('.sld-cell'))
        .map((e) => [e.textContent.trim(), e.getBoundingClientRect()])
        .map(([t, r]) => [t, Math.round((r.left - f.left) / k), Math.round((r.top - f.top) / k)]);
    });
    const off = seen.filter(([t, x, y]) => {
      const s = shapes(n + 1).find((q) => q.words === t.replace(/&/g, '&amp;'));
      return !s || !near(s.at.slice(0, 2), [x, y], 4);
    });
    console.log('slide ' + n + ' is as on the screen', seen.length, off.length ? off : true);
  }

  // ---------- layouts and theme ----------
  const pic = shapes(2).find((s) => s.kind === 'pic');
  console.log('a full picture fills the slide', pic.at.join(), /<a:srcRect [^>]*>/.exec(pic.xml)[0]);
  console.log(
    'the theme is on every slide',
    [2, 3, 4, 5, 6].every((n) => /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="14162B"\/>/.test(slide(n))),
  );
  console.log(
    'the links of a map',
    shapes(5).filter((s) => s.kind === 'cxnSp').length,
    shapes(5)
      .filter((s) => s.name.startsWith('Link words'))
      .map((s) => s.words)
      .join(', '),
  );

  // ---------- motion ----------
  const builds = (n) => {
    const all = shapes(n);
    return [...slide(n).matchAll(/presetID="(\d+)"[^>]*nodeType="(\w+)Effect".*?spid="(\d+)"/g)]
      .map((m) => {
        const s = all.find((x) => x.id === m[3]);
        return (
          m[2] +
          ' ' +
          { 10: 'fade', 22: 'wipe', 42: 'rise', 53: 'grow' }[m[1]] +
          ' ' +
          (s.words.split(' ')[0] || s.kind)
        );
      })
      .join(', ');
  };
  for (const n of [2, 3, 4, 5]) console.log('slide ' + (n - 1) + ' comes in:', builds(n) || 'all at once');
  const names = (n) =>
    shapes(n)
      .map((s) => s.name)
      .filter((x) => x.startsWith('!!el'));
  console.log(
    'Glide is Morph, with a fade where there is none',
    /Requires="p159".*<p159:morph option="byObject"\/>.*<mc:Fallback>.*<p:fade\/>/.test(slide(6)),
    '| the same names on both slides',
    names(5).length,
    JSON.stringify(names(5)) === JSON.stringify(names(6)),
  );
  /* every shape has its own number, and motion names only shapes that are there */
  console.log(
    'the file holds together',
    [2, 3, 4, 5, 6].every((n) => {
      const ids = [...slide(n).matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      return (
        new Set(ids).size === ids.length &&
        [...slide(n).matchAll(/spid="(\d+)"/g)].every((m) => ids.includes(m[1])) &&
        (slide(n).match(/<p:bldP /g) || []).length === (slide(n).match(/grpId="0" nodeType/g) || []).length
      );
    }),
    await p.evaluate(
      (list) => list.every((x) => !new DOMParser().parseFromString(x, 'text/xml').querySelector('parsererror')),
      [2, 3, 4, 5, 6].map(slide),
    ),
  );
  console.log('errors', errs);
  await ctx.close();
  await b.close();
})();
