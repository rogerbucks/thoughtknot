// spec/65: a model on this Mac is tried on questions that the person already answered, before it gets a job.
// Spec section 81: test_research_app_local_trial proves research_app_local_trial.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');
(async () => {
  for (const f of ['tests/native-host.js', 'native/store-bridge.js'])
    fs.copyFileSync(path.join(__dirname, '..', f), path.join(OUT, path.basename(f)));
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="native-host.js"></script><script src="store-bridge.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__tkModels = ['small:1b'];
  });
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const press = async (name, scope = '.tk-mi') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await settle(p);
  await p.evaluate(() => {
    __tkPut(__tkHome + 'items/h1', {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'Garden diary',
      definition: 'The beds flood in June.',
      status: 'not checked',
      ext: { ref: 'obsidian://open?vault=Home&file=Garden%20diary', feed: 'f', hash: '1' },
    });
    __tkPut(__tkHome + 'missions/m1', {
      topic: 't1',
      name: 'Plan the garden',
      goal: 'A garden that needs an hour a week.',
      parts: [{ id: 'p1', name: 'Beds', about: '' }],
      createdAt: 1,
      rev: 1,
    });
    __tkPut(__tkHome + 'missions/q1', {
      topic: 't1',
      mission: 'm1',
      part: 'p1',
      at: 1,
      text: 'Raised or level beds?',
      state: 'answered',
      pick: 'a',
      opts: [
        { id: 'a', name: 'Raised' },
        { id: 'b', name: 'Level' },
      ],
      known: [],
      createdAt: 2,
      rev: 1,
    });
    const more = (id, o) =>
      __tkPut(
        __tkHome + 'missions/' + id,
        Object.assign({ topic: 't1', mission: 'm1', part: 'p1', known: [], createdAt: 3, rev: 1 }, o),
      );
    const opts = [
      { id: 'a', name: 'Bark' },
      { id: 'b', name: 'Straw' },
    ];
    more('q2', { at: 2, text: 'Bark or straw?', state: 'answered', pick: 'b', opts });
    /* not used: one is open, one has the person's own words, and one was written from the private note */
    more('q3', { at: 3, text: 'Open?', state: 'open', opts });
    more('q4', { at: 4, text: 'Own words?', state: 'answered', pick: '', own: 'Neither', opts });
    more('q5', { at: 5, text: 'Private?', state: 'answered', pick: 'a', priv: ['h1'], opts });
    location.hash = '#mission';
  });
  await p.waitForFunction(() => /Plan the garden|Raised or level/.test(document.body.innerText));
  await settle(p);
  await press('Mission');

  // a model is tried on the questions that have an answer, and it is never told that answer
  const tried = async (picks) => {
    await press('Try it', '#dlg');
    await p.waitForFunction(() => __tkClaude.length === 1);
    const got = await p.evaluate(() => [
      __tkClaude[0].model,
      JSON.parse(__tkClaude[0].turns[0].content.split('\n').pop()),
    ]);
    await p.evaluate((x) => __tkAnswer(x), picks.error ? picks : { text: JSON.stringify({ picks }) });
    await settle(p);
    return got;
  };
  await press('Which AI helps');
  await p.waitForSelector('#tkMiTry');
  say(
    'asked',
    await tried([
      { n: 1, choice: 'raised' },
      { n: 2, choice: 'Gravel' },
    ]),
  );
  say('compared', await p.locator('.tk-mitry p, .tk-mitry li').allTextContents());
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/trial.png' });
  await tried({ error: { code: 'upstream_error', message: 'small:1b does not answer on this Mac.' } });
  say('failed', [await p.textContent('#toast'), await p.locator('.tk-mitry').count()]);
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  say('phone', await p.evaluate(() => ({ wide: dlg.scrollWidth > dlg.clientWidth })));
  say('errors', errs);
  await b.close();
})();
