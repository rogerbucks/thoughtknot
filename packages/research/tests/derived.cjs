// Derived notes (spec/28). A recipe makes a new note from a source note, such as a C-level summary for a slide.
// A recipe is a prompt for Claude or a template with no AI. The new note is saved as not checked and follows its source.
// It goes out of date when the source or the recipe changes. Only a person's Confirm marks it checked.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', '84b-derived.js'), 'utf8');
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
    // Claude's answer to a derive prompt: the recipe's name and the first source's text, so the test can see both
    window.__answers = [
      [
        'You derive a short piece of writing',
        (t) => {
          const name = /RECIPE: ([^.]*)\./.exec(t)[1];
          const srcs = JSON.parse(/\nSources: (\[.*\])\n/.exec(t)[1]);
          return JSON.stringify({ text: '[' + name + '] ' + srcs[0].text.slice(0, 40) });
        },
      ],
    ];
    __store.boardels = {
      n1: {
        topic: 't1',
        type: 'note',
        text: 'The cloud move cuts hosting cost by 30%. It needs a new identity provider. Staff need training.',
        x: 60,
        y: 60,
        by: 'you',
      },
      n2: {
        topic: 't1',
        type: 'note',
        text: 'Retention is seven years. Ask legal about backups.',
        x: 60,
        y: 400,
        by: 'you',
      },
    };
    __emit('boardels');
  });
  await p.waitForTimeout(700);
  const all = () => p.evaluate(() => JSON.parse(JSON.stringify(__store.boardels)));
  const derivedFrom = async (src) => {
    const els = await all();
    return Object.keys(els)
      .filter((k) => els[k].der && els[k].der.from.includes(src))
      .map((k) => Object.assign({ id: k }, els[k]));
  };
  const show = (n) =>
    [n.text, n.by, n.der.recipe, n.der.by, n.der.state, n.der.from.join(','), !!n.der.vAt, n.x > 0].join(' | ');
  const openNote = async (id) => {
    await p
      .locator(`#view g.note[data-id="${id}"]`)
      .first()
      .click({ position: { x: 30, y: 8 } });
    await p.waitForSelector('#derpanel');
  };
  const panel = () =>
    p.evaluate(() => [
      [...document.querySelectorAll('#derpanel .pill')].map((x) => x.textContent),
      [...document.querySelectorAll('#derpanel button')].map((x) => x.textContent),
    ]);
  const board = (id) =>
    p.evaluate((i) => {
      const g = document.querySelector(`#view g.note[data-id="${i}"]`);
      const m = g && g.querySelector('.dermark');
      return [g && g.getAttribute('data-der'), m ? m.textContent : ''];
    }, id);
  const close = async () => {
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
  };

  // 1. a C-level summary of a long note, made by Claude: a new note beside it, linked, saved as not checked
  await openNote('n1');
  console.log('source panel', JSON.stringify(await panel()));
  await p.selectOption('#derpanel select[aria-label="Recipe"]', 'p-clevel');
  await p.click('#derpanel button:has-text("Make derived note")');
  await p.waitForTimeout(900);
  const [d1] = await derivedFrom('n1');
  console.log('made', show(d1));
  const links = Object.values(await all()).filter((e) => e.type === 'link' && e.from === d1.id);
  console.log('linked', JSON.stringify(links.map((l) => [l.to, l.label])));
  await close();
  console.log('board', JSON.stringify(await board(d1.id)), 'source unmarked', JSON.stringify(await board('n1')));

  // 2. a template recipe needs no AI: the first sentence of the other note
  await openNote('n2');
  await p.selectOption('#derpanel select[aria-label="Recipe"]', 'p-first');
  await p.click('#derpanel button:has-text("Make derived note")');
  await p.waitForTimeout(900);
  const [d2] = await derivedFrom('n2');
  console.log('template', show(d2));
  await close();

  // 3. Confirm needs the tick; then it is checked, by a person, with a date
  await openNote(d1.id);
  console.log('derived panel', JSON.stringify(await panel()));
  await p.click('#derpanel button:has-text("Check and confirm")');
  await p.waitForSelector('.derorig');
  console.log('sources shown', await p.textContent('.derorig'));
  await p.click('#dlg button[type="submit"]');
  console.log('no tick', await p.textContent('#dlg .ferr'));
  await p.check('#f_ok');
  await p.click('#dlg button[type="submit"]');
  await p.waitForTimeout(800);
  console.log('confirmed', show((await derivedFrom('n1'))[0]));
  await close();
  console.log('board checked', JSON.stringify(await board(d1.id)));

  // 4. the rule itself: Claude saves only not checked; nobody marks checked without Confirm; bad shapes are refused
  const rule = await p.evaluate((src) => {
    const pick = (re) => re.exec(src)[0];
    const code = [
      pick(/var DER_STATES=.*\n/),
      pick(/var DER_BY=.*\n/),
      pick(/function derCheck\(o\)\{[\s\S]*?\n\}\n/),
    ].join('');
    const env = { src: 'you', ok: false, old: null };
    const derCheck = new Function(
      'env',
      'var S={get derOk(){return env.ok}};function writeSrc(){return env.src}function recNow(){return {der:env.old}}' +
        'function same(a,b){return JSON.stringify(a===undefined?null:a)===JSON.stringify(b===undefined?null:b)}' +
        'function IntegrityError(m){return new Error(m)}' +
        code +
        'return derCheck;',
    )(env);
    const d = (o) => Object.assign({ from: ['n1'], recipe: 'p-clevel', state: 'auto', by: 'claude' }, o);
    const tryIt = (src, ok, der, old) => {
      env.src = src;
      env.ok = ok;
      env.old = old || null;
      try {
        derCheck({ id: 'x', der: der });
        return 'saved';
      } catch (e) {
        return e.message;
      }
    };
    return [
      tryIt('ai', false, d()),
      tryIt('ai', false, d({ by: 'template' })),
      tryIt('ai', false, d({ state: 'checked' })),
      tryIt('you', false, d({ state: 'checked' })),
      tryIt('you', true, d({ state: 'checked' })),
      tryIt('sync', false, d({ state: 'checked', vAt: '2026-12-20' }), d({ state: 'checked', vAt: '2026-12-20' })),
      tryIt('sync', false, d({ state: 'checked', vAt: '2026-12-21' })),
      tryIt('you', false, d({ from: [] })),
      tryIt('you', false, d({ state: 'official' })),
    ];
  }, SRC);
  console.log('rule', JSON.stringify(rule));

  // 5. the source changes: the derived note goes out of date, and Rebuild makes it again as not checked
  await p.evaluate(() => {
    __store.boardels.n1.text = 'The cloud move cuts hosting cost by 40%. It needs a new identity provider.';
    __emit('boardels');
  });
  await p.waitForTimeout(500);
  console.log('board stale', JSON.stringify(await board(d1.id)));
  await p.goto('file://' + OUT + '/index.html#outputs');
  await p.waitForTimeout(600);
  const outs = () =>
    p.evaluate(() => {
      const s = [...document.querySelectorAll('#view section')].find((x) => /Derived notes/.test(x.textContent));
      return [
        s.querySelector('.sowhat').textContent,
        [...s.querySelectorAll('tr[data-der]')].map((r) => r.querySelector('.pill').textContent),
      ];
    });
  console.log('outputs', JSON.stringify(await outs()));
  await p.click('#view button:has-text("Rebuild 1 out of date")');
  await p.waitForTimeout(900);
  console.log('rebuilt', show((await derivedFrom('n1'))[0]));
  console.log('outputs after', JSON.stringify(await outs()));

  // 6. a hand edit shows as edited, not checked; Rebuild all leaves it alone once its source changes
  await p.evaluate((id) => {
    __store.boardels[id].text = 'My own words';
    __store.boardels.n2.text = 'Retention is ten years. Ask legal about backups.';
    __emit('boardels');
  }, d2.id);
  await p.waitForTimeout(500);
  console.log('outputs edited', JSON.stringify(await outs()));
  await p.click('#view button:has-text("Rebuild 1 out of date")');
  await p.waitForTimeout(600);
  console.log('toast', await p.textContent('#toast'));
  console.log('kept', (await all())[d2.id].text);

  // 7. recipes of one's own: a template with an unknown token is refused, a good one is listed and used
  await p.click('#view button:has-text("Recipes")');
  await p.waitForSelector('#derrecipes');
  await p.click('#derrecipes button:has-text("Add recipe")');
  await p.fill('#f_name', 'Ask line');
  await p.selectOption('#f_mode', 'template');
  await p.fill('#f_text', 'Ask: {{owner}}');
  await p.click('#dlg button[type="submit"]');
  console.log('bad token', await p.textContent('#dlg .ferr'));
  await p.fill('#f_text', 'Ask: {{title}}');
  await p.click('#dlg button[type="submit"]');
  await p.waitForSelector('#derrecipes');
  console.log(
    'recipes',
    JSON.stringify(
      await p.evaluate(() => [...document.querySelectorAll('#derrecipes tr[data-recipe] b')].map((x) => x.textContent)),
    ),
  );
  const own = await p.evaluate(() => __store.topics.t1.recipes.map((r) => [r.name, r.mode, r.text, r.words]));
  console.log('saved', JSON.stringify(own));

  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
