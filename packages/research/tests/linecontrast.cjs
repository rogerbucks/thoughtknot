// WCAG 2.2, 1.4.11 Non-text Contrast (spec/30): what a person has to see to use or understand something has 3 to 1
// against what is beside it. axe-core does not test this. Here every view is measured in light and dark: the edge of
// each field, each icon that stands alone, the keyboard's outline, and the lines and shapes of the drawings.
const { chromium, out: OUT, settle, closeDialogs } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');

/* runs in the page: __lines(parts) lists what falls short, as {what, at, ratio} */
const MEASURE = () => {
  const c2 = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  // any CSS colour as [r, g, b, a]
  const known = {};
  const rgba = (v) => {
    if (known[v]) return known[v];
    c2.clearRect(0, 0, 1, 1);
    c2.fillStyle = '#000';
    c2.fillStyle = v;
    c2.fillRect(0, 0, 1, 1);
    const d = c2.getImageData(0, 0, 1, 1).data;
    return (known[v] = [d[0], d[1], d[2], d[3] / 255]);
  };
  const over = (top, under, a = top[3]) => [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  const lum = (c) => {
    const [r, g, b] = c.slice(0, 3).map((x) => ((x /= 255), x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  // what is painted behind an element: the backgrounds of it and all it sits in
  const ground = (el) => {
    const l = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3]) l.push(c);
      if (c[3] === 1) break;
    }
    return l.reduceRight(
      (under, c) => over(c, under),
      rgba(matchMedia('(prefers-color-scheme:dark)').matches ? '#121212' : '#fff'),
    );
  };
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    // a flat line has no height
    return (r.width > 0 || r.height > 0) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const sign = (el) =>
    el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    [...el.classList]
      .filter((c) => !/\d{3}/.test(c))
      .map((c) => '.' + c)
      .join('');
  const faint = (el) => {
    let o = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= +getComputedStyle(e).opacity;
    return o;
  };
  const best = (cues, under) => Math.max(0, ...cues.map((c) => ratio(over(c, under), under)));

  const field = (el) => {
    const h = el.getBoundingClientRect().height;
    let most = 0;
    // the edge may be drawn by the box around the field
    for (let e = el, n = 0; e && n < 3 && e.getBoundingClientRect().height <= h + 28; e = e.parentElement, n++) {
      const s = getComputedStyle(e),
        out = ground(e.parentElement),
        cues = ['Top', 'Right', 'Bottom', 'Left']
          .filter((k) => parseFloat(s['border' + k + 'Width']) && s['border' + k + 'Style'] !== 'none')
          .map((k) => rgba(s['border' + k + 'Color']));
      // a field needs its edge on every side, or a line under it
      most = Math.max(most, best(cues, out), ratio(ground(e), out));
    }
    return most;
  };
  const icon = (el) => {
    const under = ground(el),
      cues = [];
    el.querySelectorAll('svg *').forEach((x) => {
      const s = getComputedStyle(x),
        o = faint(x);
      if (!x.getBBox) return;
      if (s.stroke !== 'none') cues.push([...rgba(s.stroke).slice(0, 3), rgba(s.stroke)[3] * o]);
      if (s.fill !== 'none') cues.push([...rgba(s.fill).slice(0, 3), rgba(s.fill)[3] * o]);
    });
    return best(cues, under);
  };
  // the outline that the keyboard's place gets, or what else changes then
  const focus = (el) => {
    const look = () => {
      const s = getComputedStyle(el);
      return [s.borderTopColor, s.backgroundColor, s.boxShadow, s.outlineStyle].join('|');
    };
    const was = look(),
      old = getComputedStyle(el),
      bg = old.backgroundColor;
    el.focus({ preventScroll: true, focusVisible: true });
    if (document.activeElement !== el) return Infinity;
    const s = getComputedStyle(el),
      out = ground(el.parentElement);
    let r = 0;
    // the box around a field may carry the outline for it
    const box = getComputedStyle(el.parentElement);
    if (box.outlineStyle !== 'none' && parseFloat(box.outlineWidth) > 0)
      r = ratio(over(rgba(box.outlineColor), out), ground(el.parentElement.parentElement));
    else if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0)
      r = ratio(over(rgba(s.outlineColor), out), parseFloat(s.outlineOffset) < 0 ? ground(el) : out);
    else if (look() !== was) {
      const cues = [s.borderTopColor, s.backgroundColor].map(rgba);
      const sh = /rgba?\([^)]*\)|color\([^)]*\)/.exec(s.boxShadow);
      if (sh) cues.push(rgba(sh[0]));
      r = Math.max(best(cues, out), ratio(over(rgba(s.backgroundColor), out), over(rgba(bg), out)));
    }
    el.blur();
    return r;
  };
  // a line of a drawing, against what it lies on
  const stroke = (el) => {
    const s = getComputedStyle(el),
      under = ground(el.closest('svg')),
      o = faint(el),
      of = (v, k) => (v === 'none' ? [0, 0, 0, 0] : [...rgba(v).slice(0, 3), rgba(v)[3] * o * +k]);
    return best([of(s.stroke, s.strokeOpacity), of(s.fill, s.fillOpacity)], under);
  };

  window.__lines = (drawn) => {
    const bad = {},
      count = {};
    const check = (what, el, fn) => {
      const at = sign(el),
        k = what + ' ' + at;
      count[what] = (count[what] || 0) + 1;
      const r = fn(el);
      if (r < 2.995 && !(k in bad)) bad[k] = { what, at: at + ' in ' + sign(el.parentElement), ratio: r.toFixed(2) };
    };
    const off = (el) => el.disabled || el.closest('[aria-disabled="true"],[inert]');
    document.querySelectorAll('input,textarea,select').forEach((el) => {
      if (/^(hidden|checkbox|radio|range|color|file)$/.test(el.type) || off(el) || !seen(el)) return;
      check('field', el, field);
    });
    const press = [...document.querySelectorAll('button,a[href],[role="button"],[role="menuitem"]')].filter(
      (el) => !off(el) && seen(el),
    );
    press.forEach((el) => {
      const words = el.innerText === undefined ? '' : el.innerText.trim();
      if (!words && el.querySelector('svg')) check('icon', el, icon);
    });
    // one of each kind of control is enough: they share their style
    const kinds = new Set();
    press
      .concat([...document.querySelectorAll('input,select,textarea,[tabindex="0"]')].filter((e) => !off(e) && seen(e)))
      .forEach((el) => {
        if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' && !el.matches('.drag')) return;
        const k = sign(el) + sign(el.parentElement) + el.getAttribute('aria-pressed') + el.getAttribute('aria-current');
        if (kinds.has(k)) return;
        kinds.add(k);
        check('focus', el, focus);
      });
    drawn.forEach(([name, sel]) =>
      document.querySelectorAll(sel).forEach((el) => {
        if (el.closest('defs') || seen(el)) check(name, el, stroke);
      }),
    );
    return { bad: Object.values(bad), count };
  };
};
// A note's own edge is not here: its words show where it is. A shape may have no words, so its outline counts.
const DRAWN = [
  ['link line', '#view svg.board .bedge path.edge'],
  ['arrow head', '#view svg.board marker .ah'],
  ['link dot', '#view .tk-linkdot circle:not(.tk-dothit)'],
  ['group frame', '#view svg.board .grp>rect:first-child'],
  ['item box', '#view svg .nd>rect:first-child'],
  ['card edge', '#view svg.board .pcbg'],
  ['shape', '#view svg.board .shp'],
  ['picked box', '#view svg.board :is(.sel,.msel)>:is(rect:first-child,.shp)'],
  ['relationship line', '#view svg:not(.board) path.edge'],
  ['graph line', '#view .gr-l:not(.dim)'],
  ['graph dot', '#view .gr-n:not(.dim) circle'],
  ['timeline bar', '#view :is(.tl-bar,.tl-dot,.tl-today)'],
  ['plan bar', '#view .gt-bar:not(.gt-ghost)'],
  ['matrix dot', '#view .mx-dot'],
  ['workflow step', '#view .wf-box'],
];
/* one page with every kind of thing a canvas draws, and three with dates, values and steps */
const SEED = () => {
  const S = __store,
    el = (type, x, y, more) => Object.assign({ topic: 't1', type, container: 'c0', x, y }, more),
    it = (ref, name, kind, props, extra) =>
      Object.assign({ topic: 't1', kind, ref, name, status: 'not checked', impact: 'Medium', props }, extra || {}),
    line = (from, to, more) => el('link', 0, 0, Object.assign({ from, to, label: '' }, more)),
    svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>';
  Object.assign(S.items, {
    s1: it('S1', 'Checked', 'standard', {}, { status: 'official' }),
    s2: it('S2', 'Mine', 'standard', {}, { status: 'my link' }),
    a1: it('C1', 'Scope', 'control', { effort: 2, value: 8 }, { start: '2099-03-01', due: '2099-03-05' }),
    a2: it('C2', 'Evidence', 'control', { effort: 9, value: 9 }, { start: '2099-03-03', due: '2099-03-12' }),
    a3: it('C3', 'Sign-off', 'control', { date: '2099-03-20', milestone: true, effort: 1, value: 2 }),
    w1: it('T1', 'Draft', 'term', { actor: 'Author', next: 'T2' }),
    w2: it('T2', 'Review', 'term', { actor: 'Reviewer' }),
  });
  S.relations = {
    r1: { topic: 't1', from: 's1', to: 's2', label: 'supports', status: 'official' },
    r2: { topic: 't1', from: 's2', to: 'i1', label: 'maps to', status: 'my link' },
  };
  S.containers = {
    c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
    c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
    c2: { topic: 't1', name: 'Steps', kind: 'table', filter: { kind: 'term' } },
  };
  S.boardels = {
    a: el('note', 420, 60, { text: 'First' }),
    b: el('note', 420, 200, { text: 'Second' }),
    d: el('note', 720, 60, { shape: 'diamond', text: '' }),
    o: el('note', 720, 200, { shape: 'round', text: '' }),
    pic: el('image', 720, 340, { svg, name: 'Chart', w: 200, h: 100 }),
    g: el('group', 0, 0, { label: 'Pair', members: ['b'] }),
    card: el('card', 1000, 340, { page: 'p1', refK: 'c', refId: 'c1', w: 320, h: 200 }),
    l1: line('a', 'b', { label: 'then' }),
    l2: line('a', 'd', { arrow: 'both' }),
    l3: line('b', 'pic'),
  };
  S.layout = {
    t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 1000, y: 60 },
    t1_c0_s1: { topic: 't1', item: 's1', container: 'c0', x: 1000, y: 150 },
    t1_c0_s2: { topic: 't1', item: 's2', container: 'c0', x: 1000, y: 240 },
  };
  S.pages = {
    p1: { topic: 't1', name: 'Ideas', containers: ['c0', 'c1'], at: 1 },
    p2: { topic: 't1', name: 'Dates', containers: ['c1'], at: 2 },
    p3: { topic: 't1', name: 'Steps', containers: ['c2'], at: 3 },
  };
  ['items', 'relations', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [],
    all = [],
    count = {};
  const LOOKS = [
    ['light', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
    ['dark', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }],
  ];
  const open = async (look, opts) => {
    const p = await (await b.newContext(opts)).newPage();
    p.on('pageerror', (e) => errs.push(look + ': ' + e.message));
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => !!document.querySelector('#tkTop') && !document.querySelector('.tk-homewait'));
    await p.evaluate(MEASURE);
    const keep = async (where) => {
      await settle(p);
      // after a key, a control that gets the focus shows it as it does for a keyboard
      await p.keyboard.press('Shift');
      const r = await p.evaluate((d) => __lines(d), DRAWN);
      for (const x of r.bad) all.push({ look, where, ...x });
      for (const k in r.count) count[k] = (count[k] || 0) + r.count[k];
    };
    // open something over the page, measure it, and put it away
    const over = async (where, press, sel) => {
      await press();
      await p.waitForSelector(sel);
      await keep(where);
      await p.keyboard.press('Escape');
      await closeDialogs(p);
      await settle(p);
    };
    return { p, keep, over };
  };
  // every view, over the sample workspace
  const views = async (look, opts) => {
    const { p, keep, over } = await open(look, opts);
    await p.evaluate(() => {
      __store.topics = {};
      __store.items = {};
      ['topics', 'items'].forEach(__emit);
    });
    await p.waitForSelector('.tk-welcome');
    await p.click('#tkSample');
    await p.waitForSelector('#view svg.board');
    await settle(p);
    await closeDialogs(p);
    await over('share', () => p.click('#tkShare'), 'dialog[open]');
    await over('tools', () => p.click('#tkDockTools'), '#tkStrip, #tkTools:popover-open');
    await over('commands', () => p.keyboard.press('Control+k'), '#tkPalQ');
    const page = await p.evaluate(() => /-p(\w+)/.exec(location.hash)[1]);
    for (const mode of await p.evaluate((id) => __reg.pageViews(id), page)) {
      await p.evaluate(([id, m]) => (__reg.setPageViewOf(id, m), __reg.go('pages')), [page, mode]);
      await keep('page as ' + mode);
    }
    for (const v of await p.evaluate(() => [...new Set(['side', 'tree', 'app'].flatMap((x) => __reg.viewsIn(x)))])) {
      await p.evaluate((v) => __reg.go(v), v);
      await keep(v);
    }
  };
  // every kind of drawing, and a canvas with something picked
  const drawings = async (look, opts) => {
    const { p, keep, over } = await open(look, opts);
    await p.evaluate(SEED);
    const show = async (page, mode) => {
      await p.evaluate(([id, m]) => __reg.setPageViewOf(id, m), [page, mode]);
      await p.waitForFunction(
        (id) => {
          if (location.hash === '#pages-tt1-p' + id) return true;
          location.hash = '#pages-tt1-p' + id;
          return false;
        },
        page,
        { polling: 500 },
      );
      await p.evaluate(() => __reg.go('pages'));
      await settle(p);
    };
    await show('p1', 'whiteboard');
    await p.waitForSelector('#view .pcard');
    await keep('a full canvas');
    await over('a picked note', () => p.click('#view .drag[data-id="a"]', { position: { x: 20, y: 12 } }), '#tkElMenu');
    await p.keyboard.press('Escape');
    await over('several picked', () => p.keyboard.press('Control+a'), '#tkMany');
    await over('pages and notes', () => p.keyboard.press('b'), '#tkSide');
    for (const [page, mode] of [
      ['p1', 'graph'],
      ['p2', 'timeline'],
      ['p2', 'plan'],
      ['p2', 'matrix'],
      ['p3', 'workflow'],
    ]) {
      await show(page, mode);
      await keep('a page as ' + mode);
    }
  };
  await Promise.all(LOOKS.flatMap(([look, opts]) => [views(look, opts), drawings(look, opts)]));
  // the check is tried on faults planted in the page, so a pass means it looked
  const { p } = await open(...LOOKS[0]);
  await p.evaluate(() => {
    const d = document.createElement('div');
    d.style.background = '#fff';
    d.innerHTML =
      '<input type="text" style="border:1px solid #ddd;background:#fff">' +
      '<button style="background:#fff;border:0"><svg width="9" height="9"><path d="M0 4h9" fill="none" stroke="#ccc"/></svg></button>' +
      '<button class="plain" style="outline:none">Words</button><svg width="9" height="9"><path class="gr-l" d="M0 4h9" style="fill:none;stroke:#ddd"/></svg>';
    document.querySelector('#view').prepend(d);
  });
  await p.keyboard.press('Shift');
  const found = (await p.evaluate((d) => __lines(d), DRAWN)).bad.map((x) => x.what);
  console.log('planted faults found', [...new Set(found)].sort().join(', '));

  const by = new Map();
  for (const x of all) {
    const k = [x.what, x.at].join(' | ');
    if (!by.has(k)) by.set(k, `${k} | ${x.ratio} | ${x.look}, ${x.where}`);
    else if (by.get(k).indexOf(x.look) < 0) by.set(k, by.get(k) + `; ${x.look} ${x.ratio}`);
  }
  for (const line of [...by.values()].sort()) console.log('fault', line);
  console.log('faults', by.size);
  const missed = ['field', 'icon', 'focus'].concat(DRAWN.map((d) => d[0])).filter((k) => !count[k]);
  console.log('every kind of line measured', missed.join(', ') || true);
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
