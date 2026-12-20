// Display and accessibility choices (spec/10). Each follows the device by default and can be set for this app.
// A pause on one device keeps them.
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
  const errs = [];
  const ctx = await b.newContext({
    viewport: { width: 1366, height: 900 },
    reducedMotion: 'reduce',
    colorScheme: 'dark',
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  // a new page load each time: a change of hash alone would keep the page
  const go = async (hash) => {
    await p.goto('file://' + OUT + '/index.html' + hash);
    await p.reload();
    await p.waitForSelector('#view section');
    await p.waitForTimeout(300);
  };
  // a motion property no transition can hide: the reduce rule forces transition: none
  const state = () =>
    p.evaluate(() => {
      const bd = document.body,
        probe = document.body.appendChild(document.createElement('div'));
      probe.style.transition = 'opacity 1s';
      const cs = getComputedStyle(probe);
      return (
        [
          'transition ' + cs.transitionDuration,
          'theme ' + (document.documentElement.getAttribute('data-theme') || 'device'),
          'bg ' + getComputedStyle(bd).backgroundColor,
          ['wide-spacing', 'link-lines', 'strong-focus', 'big-targets', 'disp-paused']
            .filter((c) => bd.classList.contains(c))
            .join(' ') || '-',
          'button ' + document.querySelector('#dispToggle')?.textContent,
        ].join(' | ') + (probe.remove() || '')
      );
    });
  const pick = async (label, value) => {
    await p.selectOption(`#view .setrow:has(b:text-is("${label}")) select`, value);
    await p.waitForTimeout(300);
  };
  await go('#settings');
  // only this section's own heading, so new sections elsewhere in Settings do not change this output
  console.log('section', await p.$$eval('#view h2', (x) => x.map((y) => y.textContent).find((t) => /Display/.test(t))));
  console.log(
    'motion options',
    await p.$$eval('#view .setrow:has(b:text-is("Motion")) option', (x) => x.map((o) => o.textContent)),
  );
  console.log('device default', await state());
  // the device asks for less motion and dark; this app can say otherwise
  await pick('Motion', 'full');
  await pick('Light or dark', 'light');
  await pick('Text spacing', 'wide');
  await pick('Links', 'underline');
  await pick('Keyboard focus', 'strong');
  await pick('Click and tap targets', 'large');
  console.log('own choices', await state());
  console.log(
    'saved',
    await p.evaluate(() => {
      const u = JSON.parse(localStorage.getItem('rb.user'));
      return [u.motion, u.theme, u.spacing, u.links, u.focus, u.targets].join(' ');
    }),
  );
  console.log('target height', await p.$eval('header .btn', (x) => x.getBoundingClientRect().height >= 44));
  // pause on this device: back to the device's settings, choices kept
  await p.keyboard.press('Alt+Shift+A');
  await p.waitForTimeout(300);
  console.log('paused', await state());
  console.log('still saved', await p.evaluate(() => JSON.parse(localStorage.getItem('rb.user')).theme));
  console.log(
    'switch',
    await p.$eval('#view .setrow:has(b:text-is("Use my display choices on this device")) input', (x) => x.checked),
  );
  // the pause belongs to the device, not to the person's settings
  console.log(
    'pause stored',
    await p.evaluate(() =>
      [localStorage.getItem('rb.dispPause'), 'dispPause' in JSON.parse(localStorage.getItem('rb.user'))].join(' '),
    ),
  );
  await p.click('#dispToggle');
  await p.waitForTimeout(300);
  console.log('resumed', await state());
  await p.keyboard.press('Alt+Shift+A');
  await p.waitForTimeout(200);
  await go('#overview');
  console.log('pause survives reload', await state());
  await p.keyboard.press('Alt+Shift+A');
  await p.waitForTimeout(200);
  // the Standard preset puts every choice back on the device
  await go('#settings');
  await p.click('button:text-is("Standard")');
  await p.waitForTimeout(400);
  console.log('standard', await state());
  // the browser's own text size is followed
  await ctx.addInitScript(() => {
    const set = () => document.documentElement && (document.documentElement.style.fontSize = '20px');
    if (!set()) new MutationObserver((r, o) => set() && o.disconnect()).observe(document, { childList: true });
  });
  await go('#settings');
  console.log(
    'browser text 20px',
    await p.evaluate(() =>
      [document.body.classList.contains('ts-zoom'), document.body.style.getPropertyValue('--tz')].join(' '),
    ),
  );
  console.log(
    'text size option',
    await p.$eval('#view .setrow:has(b:text-is("Text size")) option', (x) => x.textContent),
  );
  console.log('errors', errs);
  await b.close();
})();
