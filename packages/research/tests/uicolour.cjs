// Colour in the tools: tinted icons, a colour of its own for the pen, the highlighter and note text, and one selector.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const open = async (o) => {
    return start(await b.newContext(o));
  };
  const start = async (ctx) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await seed(p);
    return p;
  };
  const seed = async (p) => {
    await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y, more) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, ...more }),
        ink = (col, y) => ({ topic: 't1', type: 'ink', container: 'c0', pts: [40, y, 160, y], col, w: 3 });
      S.containers = { c0: { topic: 't1', name: 'Plan board', kind: 'board', filter: {} } };
      S.boardels = {
        n1: note('Call the supplier', 40, 60),
        n2: note('Second note', 40, 260),
        n3: note('Bad colour', 340, 60, { hl: true, hlc: 'url(x)', tc: 'red;' }),
        s1: ink('#0F766E', 420),
        s2: ink('#0F766E', 440),
        s3: ink('#BE185D', 460),
      };
      S.items = S.layout = {};
      S.pages = { p1: { topic: 't1', name: 'Plan', containers: ['c0'], at: 1 } };
      ['items', 'layout', 'containers', 'boardels', 'pages'].forEach(__emit);
    });
    // a late address change from the start of the app can replace this one, so it is set until the page shows
    await p.waitForFunction(
      (to) => {
        if (document.querySelector('#view svg.board .drag[data-id="n1"]')) return true;
        location.hash = to;
        return false;
      },
      (await p.evaluate(() => location.hash)).replace('overview', 'pages') + '-pp1',
      { polling: 500 },
    );
    await settle(p);
  };
  // the lowest contrast of the icons shown inside sel, against the ground each one sits on
  const lowest = (p, sel) =>
    p.$$eval(sel + ' .tk-ic', (x) => {
      const rgb = (c) => c.match(/[\d.]+/g).map(Number);
      const lum = (c) =>
        rgb(c)
          .slice(0, 3)
          .map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0.05);
      const ground = (e) => {
        for (; e; e = e.parentElement) {
          const c = getComputedStyle(e).backgroundColor,
            a = rgb(c)[3];
          if (a === undefined || a === 1) return c;
        }
        return 'rgb(255,255,255)';
      };
      return Math.min(
        ...x.map((e) => {
          const a = lum(getComputedStyle(e).stroke),
            g = lum(ground(e));
          return Math.max(a, g) / Math.min(a, g);
        }),
      );
    });
  const rec = (p, id) => p.evaluate((i) => __store.boardels[i], id);
  const bar = async (p, sel) => {
    await settle(p);
    return p.$eval(sel + ' .tk-icbar', (e) => e.getAttribute('fill'));
  };
  const row = (p, name) =>
    p.$$eval(`#tkColours [aria-label="${name}"] .tk-swatch`, (x) => x.map((e) => e.dataset.hex).join(' '));

  const p = await open({ viewport: { width: 1280, height: 800 } });
  // icons: different tints side by side, and every one readable on its ground, light and dark
  const tints = await p.$$eval('#tkDock .tk-ic', (x) => x.map((e) => getComputedStyle(e).stroke));
  console.log('dock tools each have their own tint', new Set(tints).size === tints.length, tints.length);
  for (const theme of ['light', 'dark']) {
    await p.emulateMedia({ colorScheme: theme });
    await p.click('#tkDockTools');
    await p.waitForSelector('#tkStrip');
    const low = [await lowest(p, '#tkDock'), await lowest(p, '#tkStrip'), await lowest(p, '#tkRail')];
    await p.click('#tkDockTools');
    await p.click('#view .drag[data-id="n1"]');
    await p.waitForSelector('#tkElMenu');
    low.push(await lowest(p, '#tkElMenu'));
    await p.keyboard.press('Escape');
    console.log(theme + ': every icon at least 3 to 1', low.every((x) => x >= 3) || low);
  }
  // Settings is a cog: a hole and a toothed rim, both closed lines. Loose rays round a ring read as a sun
  const cog = await p.$eval('#tkRail .tk-i-settings path', (e) => e.getAttribute('d').match(/M[^M]*/g));
  console.log('Settings is a cog, with no loose rays', cog.length === 2 && cog.every((x) => x.endsWith('z')));
  await p.emulateMedia({ colorScheme: 'light' });
  console.log('a colour that is not a colour is not used', await p.$eval('[data-id="n3"]', (e) => !e.style.length));

  // the pen and the highlighter each keep their colour, and show it
  await p.click('#tkDockDraw');
  await p.waitForSelector('#tkDrawDone');
  await p.click('#tkDock .tk-swatch[data-hex="#4338CA"]');
  await p.click('#tkHl');
  await p.waitForSelector('#tkHl[aria-pressed=true]');
  console.log('highlighter starts', await bar(p, '#tkHl'), 'pen stays', await bar(p, '#tkPen'));
  await p.click('#tkDock .tk-swatch[data-hex="#22C55E"]');
  console.log('highlighter now', await bar(p, '#tkHl'), 'pen stays', await bar(p, '#tkPen'));
  await p.click('#tkPen');
  await p.waitForSelector('#tkPen[aria-pressed=true]');
  console.log('back to the pen', await bar(p, '#tkWheel'), await p.$eval('#tkPen', (e) => e.title));
  // a press on the tool in hand opens its colours: the canvas's most used first
  await p.click('#tkPen');
  await p.waitForSelector('#tkColours:popover-open');
  console.log('most used', await row(p, 'Most used on this canvas'));
  console.log('quick', await row(p, 'Quick colours'));
  console.log('selectors', await p.$$eval('#tkColours [role=tab]', (x) => x.map((e) => e.textContent).join(', ')));
  await p.click('#tkColours [aria-label="Most used on this canvas"] .tk-swatch');
  console.log('one press uses it', await bar(p, '#tkPen'), 'highlighter stays', await bar(p, '#tkHl'));
  await p.click('#tkColours [data-tab=sliders]');
  await p.$eval('#tkColours input[aria-label=Hue]', (e) => {
    e.value = 0;
    e.dispatchEvent(new Event('change'));
  });
  console.log('a slider sets it', await bar(p, '#tkPen'), await p.$eval('#tkColNow', (e) => e.textContent));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#tkColours:popover-open'));
  console.log('Escape closes only the selector', await p.$$eval('#tkDrawDone', (x) => x.length));
  await p.click('#tkDrawDone');
  await p.waitForSelector('#tkDockDraw');
  console.log('the Draw button shows the pen colour', await bar(p, '#tkDockDraw'));

  // a note: Note colour uses the highlighter's colour at once, and the selector changes it
  const act = async (id, name) => {
    await p.click(`#view .drag[data-id="${id}"]`);
    await p.waitForSelector('#tkElMenu');
    await p.click(`#tkElMenu [aria-label="${name}"]`);
    await p.waitForSelector('#tkColours:popover-open');
  };
  await act('n1', 'Note colour');
  await p.waitForFunction(() => __store.boardels.n1.hl);
  console.log('highlighted in', (await rec(p, 'n1')).hlc);
  await p.click('#tkColours [data-hex="#EC4899"]');
  await p.waitForFunction(() => __store.boardels.n1.hlc === '#EC4899');
  await settle(p);
  const paint = () => p.$eval('[data-id="n1"]>rect', (e) => getComputedStyle(e).fill);
  console.log('its fill, light', await paint());
  await p.emulateMedia({ colorScheme: 'dark' });
  console.log('its fill, dark', await paint());
  await p.emulateMedia({ colorScheme: 'light' });
  const n0 = await p.evaluate(() => Object.keys(__store.boardels).length);
  await p.mouse.click(900, 500);
  await p.waitForFunction(() => !document.querySelector('#tkColours:popover-open'));
  await settle(p);
  console.log('a press outside only closes it', (await p.evaluate(() => Object.keys(__store.boardels).length)) === n0);
  await act('n1', 'Text colour');
  await p.waitForFunction(() => __store.boardels.n1.tc);
  console.log('text in', (await rec(p, 'n1')).tc, 'highlight stays', (await rec(p, 'n1')).hlc);
  // a pale text colour is darkened until it reads on its note
  await p.click('#tkColours [data-tab=grid]');
  await p.click('#tkColours .tk-cell:nth-child(5)');
  await p.waitForFunction(() => __store.boardels.n1.tc !== '#1D4ED8');
  await settle(p);
  console.log(
    'pale text still reads',
    await p.$eval('[data-id="n1"]', (g) => {
      const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const lum = (e) => {
        const c = getComputedStyle(e)
          .fill.match(/\d+/g)
          .map((v) => f(+v));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05;
      };
      return lum(g.querySelector('rect')) / lum(g.querySelector('text:not(.code)')) >= 4.5;
    }),
  );
  await p.click('#tkNoColour');
  await p.waitForFunction(() => __store.boardels.n1.tc === '');
  await p.keyboard.press('Escape');
  await act('n1', 'Note colour');
  await p.click('#tkNoColour');
  await p.waitForFunction(() => __store.boardels.n1.hl === false);
  console.log('both can be taken off', true);
  // Chrome does not always share what one file:// tab saved with the next, so the next one is given exactly that
  const kept = await p.evaluate(() => Object.entries(localStorage));
  await p.context().addInitScript((all) => all.forEach(([k, v]) => localStorage.setItem(k, v)), kept);
  const again = await start(p.context());
  console.log('kept when the app opens again', await bar(again, '#tkDockDraw'));
  await again.close();

  // a phone: the Colour button is in reach without scrolling, and the selector sits at the bottom
  const m = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await m.tap('#tkToolsBtn');
  await m.tap('#tkStrip [aria-label="Draw"]');
  await m.waitForSelector('#tkWheel');
  console.log(
    'phone: Colour and Done fit',
    await m.$$eval('#tkWheel,#tkDrawDone', (x) => x.every((e) => e.getBoundingClientRect().right <= innerWidth)),
  );
  await m.tap('#tkWheel');
  await m.waitForSelector('#tkColours:popover-open');
  console.log(
    'phone: selector',
    await m.$eval('#tkColours', (e) => {
      const r = e.getBoundingClientRect(),
        s = e.querySelector('.tk-swatch').getBoundingClientRect();
      return JSON.stringify({
        atBottom: Math.round(r.bottom) === innerHeight,
        wide: r.width === innerWidth,
        tap: s.width,
      });
    }),
  );
  // over a note the selector leaves the note in view, wherever the note is
  await m.keyboard.press('Escape');
  await m.tap('#tkDrawDone');
  await m.waitForSelector('#tkToolsBtn');
  for (const id of ['n1', 'n2']) {
    await m.tap(`#view .drag[data-id="${id}"]`);
    await m.waitForSelector('#tkElMenu');
    await m.tap('#tkElMenu [aria-label="Note colour"]');
    await m.waitForSelector('#tkColours:popover-open');
    console.log(
      'phone: the note stays in view',
      await m.evaluate((i) => {
        const c = document.querySelector('#tkColours').getBoundingClientRect(),
          n = document.querySelector(`#view .drag[data-id="${i}"]>rect`).getBoundingClientRect();
        return n.bottom <= c.top || n.top >= c.bottom;
      }, id),
    );
    await m.keyboard.press('Escape');
    await m.waitForFunction(() => !document.querySelector('#tkColours:popover-open'));
    await settle(m);
  }
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
