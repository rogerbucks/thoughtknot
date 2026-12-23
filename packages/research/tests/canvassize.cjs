// The size and the place of a box as numbers, with no dragging: a note, a group frame and a section's card.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
    S.containers = {
      c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Sources', kind: 'list', filter: {} },
    };
    S.boardels = {
      a: note('First', 40, 80),
      b: note('In a group', 440, 100),
      g: { topic: 't1', type: 'group', container: 'c0', label: 'Pair', members: ['b'] },
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0', 'c1'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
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
  const size = (id) =>
    p.evaluate((id) => {
      const r = document.querySelector(`#view .drag[data-id="${id}"] rect`);
      return r.getAttribute('width') + ' by ' + r.getAttribute('height');
    }, id);
  const press = async (...list) => {
    for (const k of list) {
      await p.keyboard.press(k);
      await settle(p);
    }
  };
  // by keyboard: pick the box, then its actions, More actions, Size and place
  const open = async (id) => {
    await press('Escape', 'Escape', 'Home');
    for (let i = 0; i < 8 && (await p.evaluate(() => document.activeElement.dataset.id)) !== id; i++)
      await press('PageDown');
    await press('Space', 'Tab', 'ArrowLeft', 'Enter');
    for (let i = 0; i < 40; i++) {
      if (await p.evaluate(() => document.activeElement.ariaLabel === 'Size and place')) break;
      await p.keyboard.press('ArrowRight');
    }
    await press('Enter');
    await p.waitForSelector('dialog[open] #f_w');
  };
  const set = async (w, h) => {
    if (w) await p.fill('#f_w', w);
    if (h) await p.fill('#f_h', h);
    await p.press('#f_h', 'Enter');
    await p.waitForFunction(() => !document.querySelector('dialog[open]'));
    await settle(p);
  };
  // the keyboard starts on the canvas
  for (let i = 0; i < 80; i++) {
    await p.keyboard.press('Tab');
    if (await p.evaluate(() => document.activeElement.matches('#view .drag'))) break;
  }

  const was = await size('a');
  await open('a');
  console.log(
    'the form',
    await p.$eval('dialog h2', (e) => e.textContent),
    '· its button to fit',
    await p.$$eval('dialog .frow button', (l) => l[0].textContent),
  );
  await set('300');
  console.log(
    'a wider note',
    await size('a'),
    '· its height still follows its words',
    await p.evaluate(() => __store.boardels.a.h == null),
  );
  console.log('the focus is back on it', await p.evaluate(() => document.activeElement.dataset.id));
  await open('a');
  await set('', '150');
  console.log('and higher', await size('a'), '·', await p.$eval('#toast', (e) => e.textContent));
  await press('Control+z', 'Control+z');
  console.log('two Undos give the old size back', (await size('a')) === was);
  await open('a');
  await p.fill('#f_w', '10');
  await p.press('#f_w', 'Enter');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await settle(p);
  console.log('never below the smallest', await size('a'));

  // the place, in the same form: a box alone, and a group with what is in it
  const place = (id) =>
    p.evaluate((id) => document.querySelector(`#view .drag[data-id="${id}"]`).getAttribute('transform'), id);
  const move = async (id, x, y) => {
    await open(id);
    await p.fill('#f_x', x);
    await p.fill('#f_y', y);
    await set();
  };
  await move('a', '60', '300');
  console.log('moved', await place('a'), '· the same size', await size('a'));
  const at = await place('b');
  await move('g', '500', '200');
  console.log('a group moved', await place('g'), '· with its note', (await place('b')) !== at);
  await p.keyboard.press('Control+z');
  await settle(p);
  console.log('Undo', (await place('b')) === at);
  await open('g');
  await set('420', '260');
  console.log('a group frame', await size('g'));
  await open('pc~p1~c~c1');
  await set('400', '220');
  console.log('a section card', await size('pc~p1~c~c1'));
  await open('pc~p1~c~c1');
  await p.click('dialog .frow button:has-text("Fit to content")');
  await settle(p);
  console.log('Fit to content', await size('pc~p1~c~c1'));
  console.log('errors', errs.length, errs.join(' | ').slice(0, 300));
  await b.close();
})();
