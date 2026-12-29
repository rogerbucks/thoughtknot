// Navigator actions: drag and drop, the copy key, Cut and Paste, Move to, reorder keys, the row menu and Undo.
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Other workspace', createdAt: 9, w5: {} };
    S.containers = { c1: { topic: 't1', name: 'Alpha board', kind: 'board', filter: {} } };
    S.boardels = { n1: { topic: 't1', type: 'note', container: 'c1', text: 'A note', x: 10, y: 10, by: 'you' } };
    S.pages = {
      p1: { topic: 't1', name: 'Alpha', parent: '', at: 1, containers: ['c1'] },
      p2: { topic: 't1', name: 'Beta', parent: '', at: 2, containers: [] },
      p3: { topic: 't1', name: 'Gamma', parent: '', at: 3, containers: [] },
    };
    ['topics', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForSelector('#sidebody .trow[data-key="p:p3"]');
  const order = () =>
    p.evaluate(() => {
      const pg = __store.pages,
        name = (id) => pg[id].name;
      const walk = (par) =>
        Object.keys(pg)
          .filter((id) => pg[id].topic === 't1' && (pg[id].parent || '') === par)
          .sort((a, b) => pg[a].at - pg[b].at)
          .map((id) => {
            const k = walk(id);
            return name(id) + (k ? ' [' + k + ']' : '');
          })
          .join(', ');
      return walk('');
    });
  const drop = (from, to, where, copy) =>
    p.evaluate(
      ([from, to, where, copy]) => {
        const mac = /Mac|iP/.test(navigator.platform);
        const src = document.querySelector(`#sidebody .trow[data-key="${from}"]`),
          dst = document.querySelector(`#sidebody .trow[data-key="${to}"]`),
          r = dst.getBoundingClientRect(),
          y = r.top + r.height * (where === 'before' ? 0.1 : where === 'after' ? 0.9 : 0.5),
          dt = new DataTransfer(),
          ev = (n, el) =>
            el.dispatchEvent(
              new DragEvent(n, {
                bubbles: true,
                cancelable: true,
                dataTransfer: dt,
                clientX: r.left + 20,
                clientY: y,
                altKey: mac && copy,
                ctrlKey: !mac && copy,
              }),
            );
        ev('dragstart', src);
        ev('dragover', dst);
        const shown = dst.className;
        ev('drop', dst);
        ev('dragend', src);
        return shown;
      },
      [from, to, where, copy],
    );
  console.log('rows draggable', await p.$$eval('#sidebody .trow[draggable="true"]', (x) => x.length));
  console.log('start', await order());
  console.log('drop marker', await drop('p:p3', 'p:p1', 'before', false));
  await settle(p);
  console.log('Gamma before Alpha', await order());
  await drop('p:p2', 'p:p1', 'in', false);
  await settle(p);
  console.log('Beta inside Alpha', await order());
  await p.click('#toast button');
  await settle(p);
  console.log('undo', await order());
  await drop('p:p1', 'p:p2', 'in', true);
  await settle(p);
  console.log('copy key copies', await order());
  const copy = await p.evaluate(() => {
    const pg = Object.values(__store.pages).find((x) => x.name === 'Alpha (copy)'),
      cs = pg.containers,
      notes = Object.values(__store.boardels).filter((e) => e.container === cs[0]);
    return [cs.length, cs[0] !== 'c1', notes.map((n) => n.text).join(','), __store.containers[cs[0]].name].join(' ');
  });
  console.log('copy has its own board', copy);
  // a page cannot go inside itself
  await drop('p:p2', 'p:p2', 'in', false);
  await settle(p);
  console.log('no drop on itself', await order());
  // keys on a focused row: Alt+Up reorders, Ctrl+X then Ctrl+V moves inside
  await p.focus('#sidebody .trow[data-key="p:p3"] a');
  await p.keyboard.press('Alt+ArrowDown');
  await settle(p);
  console.log('Alt+Down', await order());
  await p.focus('#sidebody .trow[data-key="p:p3"] a');
  await p.keyboard.press('ControlOrMeta+x');
  await p.focus('#sidebody .trow[data-key="p:p1"] a');
  // the message says when a move can be taken back, so Undo waits for the paste's own
  await p.evaluate(() => (document.querySelector('#toast').textContent = ''));
  await p.keyboard.press('ControlOrMeta+v');
  await p.waitForFunction(() => /^Moved/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('cut and paste', await order());
  // a change from elsewhere draws the list again: the row in use keeps the keyboard
  await p.evaluate(() => {
    __store.pages.p2.name = 'Beta two';
    __emit('pages');
  });
  await p.waitForSelector('#sidebody .trow[data-key="p:p2"] a:text-is("Beta two")');
  await settle(p);
  console.log(
    'the row in use after the list is drawn again',
    await p.evaluate(() => document.activeElement.closest('.trow')?.dataset.key || 'lost'),
  );
  await p.evaluate(() => {
    __store.pages.p2.name = 'Beta';
    __emit('pages');
  });
  await p.waitForSelector('#sidebody .trow[data-key="p:p2"] a:text-is("Beta")');
  await settle(p);
  await p.keyboard.press('ControlOrMeta+z');
  await p.waitForFunction(() => !__store.pages.p3.parent);
  await settle(p);
  console.log('Ctrl+Z', await order());
  // the row menu
  await p.click('#sidebody .trow[data-key="p:p2"] a', { button: 'right' });
  console.log(
    'page row menu',
    await p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent.replace(/\u2318/g, 'Ctrl+')).join(' | ')),
  );
  await p.click('#ctxmenu .ctxi:text-is("Move to…")');
  await p.selectOption('#f_to', 'w:t2');
  await p.click('dialog .btn.primary');
  await p.waitForSelector('dialog .btn.primary:text-is("Move")');
  console.log('cross-workspace preview', await p.textContent('dialog p'));
  await p.click('dialog .btn.primary:text-is("Move")');
  await settle(p);
  console.log(
    'Beta in other workspace',
    await p.evaluate(() => __store.pages.p2.topic + ' ' + (__store.pages.p2.parent || 'top')),
  );
  await p.click('#sidebody .trow[data-key="pc:p1:c1"] a', { button: 'right' });
  console.log(
    'container row menu',
    await p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent.replace(/\u2318/g, 'Ctrl+')).join(' | ')),
  );
  await p.keyboard.press('Escape');
  await drop('pc:p1:c1', 'p:p3', 'in', false);
  await settle(p);
  console.log(
    'container moved',
    await p.evaluate(() => [__store.pages.p1.containers.join(','), __store.pages.p3.containers.join(',')].join(' | ')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
