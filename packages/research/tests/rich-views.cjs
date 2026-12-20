// Notes formatted beyond the board (spec/16). The note dialog edits as it looks. Table and list views show a note's
// Markdown formatted. The page outline shows its first line without Markdown marks.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  // wait for a condition, not a fixed pause: on a busy runner a pause can end before the app has caught up
  const settle = (fn) => p.waitForFunction(fn, null, { timeout: 15000 }).catch(() => {});
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace, or its first load can replace the seeded records
  await p.waitForSelector('#sidebody a:text-is("Overview")');
  await p.evaluate(() => {
    const S = __store;
    S.containers = { b1: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Notes page', containers: ['b1'], at: 1, views: { b1: 'table' } } };
    S.boardels = {
      n1: {
        topic: 't1',
        type: 'note',
        container: 'b1',
        text: '**Bold** start <b>tag</b>\n\n- one\n- two',
        x: 40,
        y: 40,
        by: 'you',
      },
      n2: { topic: 't1', type: 'note', text: '# Title\n\n* star bullet', x: 60, y: 60, by: 'you' },
    };
    ['containers', 'pages', 'boardels'].forEach(__emit);
  });
  // 1. Table view: the note's Markdown is formatted, and its tag stays text
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('tr[data-row="n1"]');
  const cell = () =>
    p.evaluate(() => {
      const c = document.querySelector('[data-row="n1"] .md');
      return c
        ? [c.querySelector('strong')?.textContent, c.querySelectorAll('li').length, c.querySelectorAll('b').length]
        : null;
    });
  console.log('table cell', JSON.stringify(await cell()));
  // 2. List view: the same
  await p.evaluate(() => {
    __store.pages.p1.views = { b1: 'list' };
    __emit('pages');
  });
  await p.waitForSelector('li[data-row="n1"]');
  console.log('list item', JSON.stringify(await cell()), await p.textContent('li[data-row="n1"] .md p'));
  // 3. Outline: the first line, without Markdown marks
  const pm = await p.$('.pmodes button:text-is("Outline")');
  if (pm) {
    await pm.click();
    await p.waitForSelector('.pagetree');
  }
  console.log(
    'outline note',
    JSON.stringify(
      await p.$$eval('li.mute', (x) => x.map((li) => li.textContent).filter((t) => t.startsWith('Note: '))),
    ),
  );
  // 4. The note dialog edits as it looks; Save with no change keeps the text exactly
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForSelector('.drag[data-id="n2"]');
  const openDialog = async () => {
    // the board draws again after a dialog closes: let the click wait until the note is drawn and still
    await p.locator('.drag[data-id="n2"]').click({ position: { x: 20, y: 20 } });
    await p.waitForSelector('dialog[open] .rich-dlg .inl.rich');
  };
  await openDialog();
  console.log(
    'dialog',
    JSON.stringify(
      await p.evaluate(() => {
        const d = document.querySelector('dialog');
        return [
          d.querySelector('.inl.rich h1')?.textContent,
          d.querySelectorAll('.inl.rich li').length,
          d.querySelector('textarea#f_text').hidden,
          !!d.querySelector('.rich-bar'),
        ];
      }),
    ),
  );
  await p.click('dialog button[type="submit"]');
  await settle(() => !document.querySelector('dialog').open);
  console.log('unchanged', JSON.stringify(await p.evaluate(() => __store.boardels.n2.text)));
  // 5. Edit in the dialog and save with Ctrl+Enter
  await openDialog();
  await p.click('dialog .inl.rich li');
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('second ');
  await p.keyboard.press('Control+I');
  await p.keyboard.type('point');
  await p.keyboard.press('Control+Enter');
  await settle(() => !document.querySelector('dialog').open && /point/.test(__store.boardels.n2.text));
  console.log(
    'edited',
    JSON.stringify(await p.evaluate(() => __store.boardels.n2.text)),
    await p.evaluate(() => document.querySelector('dialog').open),
  );
  // 6. A new note from the dialog, with its placeholder
  await p.click('button:text-is("Add note")');
  await p.waitForSelector('dialog[open] .inl.rich');
  console.log('placeholder', !!(await p.getAttribute('dialog .inl.rich', 'data-ph')));
  await p.keyboard.type('## ');
  await p.keyboard.type('Fresh');
  await p.click('dialog button[type="submit"]');
  await settle(() => Object.values(__store.boardels).some((n) => n.text === '## Fresh'));
  console.log(
    'new note',
    JSON.stringify(await p.evaluate(() => Object.values(__store.boardels).filter((n) => n.text === '## Fresh').length)),
  );
  console.log('errors', errs);
  await b.close();
})();
