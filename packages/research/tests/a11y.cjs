// The automated WCAG 2.2 AA check (spec/30). axe-core reads every view as a real browser draws it, over the sample
// workspace. It does so on a phone and a desktop, light and dark. A broken rule is printed with where it breaks.
// Text on the canvas is drawn over shapes, so axe cannot judge its contrast, and this check does not either.
const { chromium, out: OUT, settle, closeDialogs } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const audit = (p) =>
    p.evaluate(async (tags) => {
      const r = await window.axe.run(document, { runOnly: tags, resultTypes: ['violations'] });
      return r.violations.flatMap((v) =>
        v.nodes.map((n) => ({
          rule: v.id,
          at: n.target.flat().join(' '),
          html: n.html.slice(0, 200),
          why: (n.any[0] || n.all[0] || n.none[0] || {}).message,
        })),
      );
    }, TAGS);
  // the check is tried on faults planted in the page, so a pass means it looked
  const planted = async (p) => {
    await p.evaluate(() => {
      const d = document.createElement('div');
      d.innerHTML = '<button></button><input type="text"><p style="background:#fff;color:#aaa">pale words</p>';
      document.querySelector('#view').prepend(d);
    });
    return [...new Set((await audit(p)).map((x) => x.rule))].sort().join(', ');
  };
  const LOOKS = [
    ['desktop light', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
    ['desktop dark', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }],
    ['phone light', { viewport: { width: 390, height: 844 }, colorScheme: 'light', hasTouch: true, isMobile: true }],
    ['phone dark', { viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, isMobile: true }],
  ];
  const all = [],
    missed = [];
  await Promise.all(
    LOOKS.map(async ([look, opts]) => {
      const ctx = await b.newContext(opts);
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errs.push(look + ': ' + e.message));
      await p.goto('file://' + OUT + '/index.html');
      await p.waitForFunction(() => !!document.querySelector('#tkTop') && !document.querySelector('.tk-homewait'));
      await p.evaluate(() => {
        __store.topics = {};
        __store.items = {};
        ['topics', 'items'].forEach(__emit);
      });
      await p.waitForSelector('.tk-welcome');
      await p.evaluate(AXE);
      const seen = [];
      const keep = async (where) => {
        await settle(p);
        seen.push(where);
        for (const v of await audit(p)) all.push({ look, where, ...v });
      };
      await keep('welcome');
      await p.click('#tkSample');
      await p.waitForSelector('#view svg.board');
      // a phone's first canvas opens with a guide to the gestures
      await settle(p);
      if (await p.locator('dialog[open]').count()) await keep('guide');
      await closeDialogs(p);
      await keep('canvas');
      const phone = !!opts.isMobile;
      // open something over the canvas, check it, and put it away
      const over = async (where, open, sel) => {
        await open();
        await p.waitForSelector(sel);
        await keep(where);
        await p.keyboard.press('Escape');
        await p.waitForSelector(sel, { state: 'hidden' });
        await settle(p);
      };
      const press = (sel) => () => (phone ? p.tap(sel) : p.click(sel));
      await over('share', press('#tkShare'), 'dialog[open]');
      await over('tools', press(phone ? '#tkToolsBtn' : '#tkDockTools'), '#tkStrip, #tkTools:popover-open');
      if (phone) await over('menu', press('#tkMenuBtn'), '#tkSheet');
      else {
        await over('canvas switcher', press('#tkTop .tk-crumb'), '#tkCrumbMenu');
        await over('commands', () => p.keyboard.press('Control+k'), '#tkPalQ');
      }
      await over('note menu', press('#view .drag[data-id]'), '#tkElMenu');
      const page = await p.evaluate(() => /-p(\w+)/.exec(location.hash)[1]);
      for (const mode of await p.evaluate((id) => __reg.pageViews(id), page)) {
        await p.evaluate(([id, m]) => (__reg.setPageViewOf(id, m), __reg.go('pages')), [page, mode]);
        await keep('page as ' + mode);
      }
      const views = await p.evaluate(() => [...new Set(['side', 'tree', 'app'].flatMap((x) => __reg.viewsIn(x)))]);
      for (const v of views) {
        await p.evaluate((v) => __reg.go(v), v);
        await keep(v);
      }
      const form = async (view, button) => {
        await p.evaluate((v) => __reg.go(v), view);
        await settle(p);
        await over(button, press(`#view button:text-is("${button}")`), 'dialog[open]');
      };
      await form('plan', 'Add action');
      await form('decisions', 'Record a decision');
      missed.push(...views.concat('canvas', 'note menu', 'share').filter((v) => !seen.includes(v)));
      if (look === LOOKS[0][0]) console.log('planted faults found', await planted(p));
      await ctx.close();
    }),
  );
  // every fault, once per rule and place, with the first element that breaks it
  const by = new Map();
  for (const x of all) {
    const k = [x.rule, x.where, x.why].join(' | ');
    if (!by.has(k)) by.set(k, `${k} | ${x.look} | ${x.html}`);
  }
  for (const line of [...by.values()].sort()) console.log('fault', line);
  console.log('faults', by.size);
  console.log('every view checked in every look', missed.length ? missed.join(', ') : true);
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
