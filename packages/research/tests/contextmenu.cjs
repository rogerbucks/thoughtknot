// Context menu: right-click and long-press open actions that fit what was pressed; text fields keep the browser menu.
const { chromium, out: OUT } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.layout = { t1_i1: { topic: 't1', item: 'i1', x: 100, y: 100 } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Lead to chase', x: 500, y: 100, by: 'you' },
      k1: { topic: 't1', type: 'link', container: 'main', from: 'i1', to: 'n1', label: 'see', by: 'you' },
    };
    S.containers = { c1: { topic: 't1', name: 'Risk table', kind: 'table', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'First page', containers: ['c1'], at: 1 } };
    ['layout', 'boardels', 'containers', 'pages'].forEach(__emit);
  });
  await p.waitForSelector('svg.board .drag[data-id="n1"]');
  const menu = () => p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent).join(' | '));
  await p.click('svg.board .drag[data-id="i1"]', { button: 'right' });
  console.log('item', await menu());
  console.log('focus on first', await p.evaluate(() => document.activeElement.textContent));
  await p.keyboard.press('ArrowDown');
  console.log('arrow moves to', await p.evaluate(() => document.activeElement.textContent));
  await p.keyboard.press('Escape');
  console.log('escape closes', await p.evaluate(() => !document.querySelector('#ctxmenu')));
  await p.click('svg.board .drag[data-id="n1"]', { button: 'right' });
  console.log('note', await menu());
  await p.keyboard.press('Escape');
  await p.dispatchEvent('g.bedge[data-id="l:k1"]', 'contextmenu', { clientX: 300, clientY: 200 });
  console.log('link', await menu());
  await p.keyboard.press('Escape');
  const svg = await (await p.$('svg.board')).boundingBox();
  await p.mouse.click(svg.x + 800, svg.y + 400, { button: 'right' });
  console.log('empty board', await menu());
  await p.click('#ctxmenu .ctxi:text-is("Pick everything")');
  await p.waitForTimeout(300);
  console.log(
    'picked',
    await p.evaluate(() =>
      [...document.querySelectorAll('svg.board .msel')]
        .map((g) => g.getAttribute('data-id'))
        .sort()
        .join(','),
    ),
  );
  await p.click('svg.board .drag[data-id="n1"]', { button: 'right' });
  console.log(
    'picked note offers',
    await p.$$eval('#ctxmenu .ctxi', (x) =>
      x
        .map((y) => y.textContent)
        .filter((t) => /Hide/.test(t))
        .join(''),
    ),
  );
  await p.click('#ctxmenu .ctxi:has-text("Hide")');
  await p.waitForTimeout(500);
  console.log('hidden by menu', await p.evaluate(() => document.querySelectorAll('svg.board .drag').length));
  const svg2 = await (await p.$('svg.board')).boundingBox();
  await p.mouse.click(svg2.x + 100, svg2.y + 60, { button: 'right' });
  await p.click('#ctxmenu .ctxi:has-text("hidden")');
  await p.waitForTimeout(500);
  console.log('shown by menu', await p.evaluate(() => document.querySelectorAll('svg.board .drag').length));
  // a text field keeps the browser's own menu
  const prevented = await p.evaluate(() => {
    const i = document.querySelector('#sideq') || document.querySelector('input');
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
    i.dispatchEvent(e);
    return e.defaultPrevented || !!document.querySelector('#ctxmenu');
  });
  console.log('text field menu left alone', !prevented);
  // long-press with touch on the note
  await p.evaluate(() => {
    const g = document.querySelector('svg.board .drag[data-id="n1"]'),
      r = g.getBoundingClientRect();
    g.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerType: 'touch',
        clientX: r.x + 20,
        clientY: r.y + 20,
        pointerId: 7,
      }),
    );
  });
  await p.waitForTimeout(800);
  console.log('long-press', await menu());
  await p.evaluate(() =>
    document
      .querySelector('svg.board .drag[data-id="n1"]')
      .dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 7 })),
  );
  await p.waitForTimeout(400);
  console.log('no dialog after long-press', await p.evaluate(() => !document.querySelector('dialog[open]')));
  await p.keyboard.press('Escape');
  // a block on a page
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('[data-ctx="container"]');
  await p.waitForTimeout(900);
  await p.click('[data-ctx="container"] h2', { button: 'right' });
  console.log('page block', await menu());
  await p.click('#ctxmenu .ctxi:text-is("Focus")');
  await p.waitForSelector('.focusv');
  console.log('focus from menu', await p.evaluate(() => location.hash.replace(/-t\w+/, '')));
  await p.click('#sidebody a:text-is("Master data")', { button: 'right' });
  console.log('side bar link', await menu());
  // In the dark theme the menu must be dark with light text, as WCAG 1.4.3 needs 4.5:1.
  await p.keyboard.press('Escape');
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.click('#sidebody a:text-is("Master data")', { button: 'right' });
  console.log(
    'dark menu readable',
    await p.evaluate(() => {
      const rgb = (c) =>
        c
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map(Number);
      const lum = (c) => {
        const [r, g, b] = rgb(c).map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fg = lum(getComputedStyle(document.querySelector('#ctxmenu .ctxi')).color);
      const bg = lum(getComputedStyle(document.querySelector('#ctxmenu')).backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5;
    }),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
