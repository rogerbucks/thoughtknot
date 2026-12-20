// Note languages and translation (spec/21): Claude translates on request and by itself, always as auto, not checked.
// Only a person's Confirm marks a translation verified, and a change to the note puts every translation out of date.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', '84a-translate.js'), 'utf8');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  p.on('dialog', (d) => {
    errs.push('dialog ' + d.type());
    d.dismiss();
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    __store.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Check the access policy', x: 60, y: 60, by: 'you' },
      n2: { topic: 't1', type: 'note', text: 'Ask about retention', x: 60, y: 300, by: 'you' },
    };
    __emit('boardels');
  });
  await p.waitForTimeout(700);
  const note = (id) => p.evaluate((i) => JSON.parse(JSON.stringify(__store.boardels[i])), id);
  const tr = async (id) => {
    const n = await note(id);
    return [
      n.lang || '',
      Object.keys(n.tr || {})
        .sort()
        .map((c) => [c, n.tr[c].state, n.tr[c].by, n.tr[c].text, !!n.tr[c].vAt].join(' ')),
    ];
  };
  const openNote = async (id) => {
    await p.locator(`#view g.note[data-id="${id}"]`).first().click({ position: { x: 30, y: 8 } });
    await p.waitForSelector('#trpanel');
  };
  const panel = () =>
    p.evaluate(() => [
      document.querySelector('#trpanel h3').textContent,
      [...document.querySelectorAll('#trpanel tbody tr')].map((r) =>
        [r.getAttribute('data-lang'), r.querySelector('.pill').textContent].join(' '),
      ),
      [...document.querySelectorAll('#trpanel > p')].map((x) => x.textContent).join(' | '),
    ]);
  const board = (id) =>
    p.evaluate(
      (i) => {
        const g = document.querySelector(`#view g.note[data-id="${i}"]`);
        const m = g.querySelector('.trmark');
        return [g.getAttribute('data-tr'), m ? m.textContent : '', g.textContent.includes('[de]')];
      },
      id,
    );

  // 1. translate one note on request: saved as Claude's, auto, not checked, and its language is recorded
  await openNote('n1');
  console.log('empty panel', JSON.stringify(await panel()));
  await p.selectOption('#trpanel select[aria-label="Translate into"]', 'de');
  await p.click('#trpanel button:has-text("Translate")');
  await p.waitForTimeout(800);
  console.log('translated', JSON.stringify(await tr('n1')));
  console.log('panel', JSON.stringify(await panel()));
  await p.keyboard.press('Escape');

  // 2. a reader who reads German sees the translation on the board, marked with its code
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForTimeout(400);
  await p.selectOption('#set-trread', 'de');
  await p.waitForTimeout(300);
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(700);
  console.log('board shows', JSON.stringify(await board('n1')), 'untranslated', JSON.stringify(await board('n2')));

  // 3. confirming needs the tick; then it is verified, by a person, with a date
  await openNote('n1');
  await p.click('#trpanel tr[data-lang="de"] button:has-text("Check and confirm")');
  await p.waitForSelector('.trorig');
  console.log('original shown', await p.textContent('.trorig'));
  await p.click('#dlg button[type="submit"]');
  console.log('no tick', await p.textContent('#dlg .ferr'));
  await p.check('#f_ok');
  await p.click('#dlg button[type="submit"]');
  await p.waitForTimeout(800);
  console.log('confirmed', JSON.stringify(await tr('n1')));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log('board verified', JSON.stringify(await board('n1')));

  // 4. the rule itself: Claude can only save auto; nobody verifies without Confirm; sync keeps a checked one
  const rule = await p.evaluate((src) => {
    const pick = (re) => re.exec(src)[0];
    const code = [
      pick(/var TR_STATES=.*\n/),
      pick(/function trCode\(x\)\{.*\n/),
      pick(/function trCheck\(o\)\{[\s\S]*?\n\}\n/),
    ].join('');
    const env = { src: 'you', ok: false };
    const trCheck = new Function(
      'env',
      'var S={get trOk(){return env.ok}};function writeSrc(){return env.src}function recNow(){return {tr:{}}}' +
        'function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}' +
        'function IntegrityError(m){return new Error(m)}' +
        code +
        'return trCheck;',
    )(env);
    const tryIt = (src, ok, t) => {
      env.src = src;
      env.ok = ok;
      try {
        trCheck({ id: 'n1', tr: { de: t } });
        return 'saved';
      } catch (e) {
        return e.message;
      }
    };
    const v = { text: 'x', state: 'verified', by: 'you', src: 'a' };
    return [
      tryIt('ai', false, { text: 'x', state: 'auto', by: 'claude', src: 'a' }),
      tryIt('ai', false, v),
      tryIt('ai', false, { text: 'x', state: 'edited', by: 'claude', src: 'a' }),
      tryIt('you', false, v),
      tryIt('you', true, v),
      tryIt('sync', false, v),
      tryIt('sync', false, Object.assign({ vAt: '2026-12-20' }, v)),
      tryIt('you', false, { text: 'x', state: 'official', by: 'you', src: 'a' }),
    ];
  }, SRC);
  console.log('rule', JSON.stringify(rule));
  // a bad language code is refused by the save itself
  await openNote('n1');
  await p.click('#trpanel tr[data-lang="de"] button:has-text("Edit")');
  await p.fill('#f_lang', 'not a code');
  await p.click('#dlg button[type="submit"]');
  console.log('bad code', await p.textContent('#dlg .ferr'));
  await p.keyboard.press('Escape');

  // 5. the note changes elsewhere: the translation goes out of date and the board shows the original again
  await p.evaluate(() => {
    __store.boardels.n1.text = 'Check the access policy and the audit log';
    __emit('boardels');
  });
  await p.waitForTimeout(500);
  console.log('board after change', JSON.stringify(await board('n1')));
  await openNote('n1');
  console.log('panel after change', JSON.stringify(await panel()));
  await p.keyboard.press('Escape');

  // 6. the workspace turns on French: Claude translates both notes by itself, once, in one call
  const calls = await p.evaluate(() => window.__trCalls);
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForTimeout(400);
  await p.fill('#set-trauto', 'fr, xx-not-a-code, FR');
  await p.press('#set-trauto', 'Tab');
  await p.waitForTimeout(400);
  console.log('saved list', await p.inputValue('#set-trauto'));
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(3000);
  console.log('auto n1', JSON.stringify(await tr('n1')));
  console.log('auto n2', JSON.stringify(await tr('n2')));
  console.log('auto calls', (await p.evaluate(() => window.__trCalls)) - calls);

  // 7. a person fixes a translation by hand: edited, not checked, until confirmed
  await openNote('n2');
  await p.click('#trpanel tr[data-lang="fr"] button:has-text("Edit")');
  await p.fill('#f_text', 'Demander la durée de conservation');
  await p.click('#dlg button[type="submit"]');
  await p.waitForTimeout(800);
  console.log('edited', JSON.stringify(await tr('n2')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
