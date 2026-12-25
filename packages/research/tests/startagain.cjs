// spec/12 When Claude does not say who is looking, the app says so, keeps nothing half open, and can try again.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => (window.__noId = true));
  await p.goto('file://' + OUT + '/index.html');
  const again = p.getByRole('button', { name: 'Try again', exact: true });
  await again.waitFor();
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const banner = () => p.evaluate(() => (document.querySelector('#banner .banner') || {}).textContent || 'none');
  say('says', await banner());
  say('listening to', await p.evaluate(() => __subs.live()));
  say('button is 44 high', (await again.boundingBox()).height >= 44);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/startagain.png' });
  await again.click();
  await settle(p);
  say('still not told', (await banner()).slice(0, 44));
  await p.evaluate(() => (window.__noId = false));
  await again.click();
  await p.locator('.tk-homelist li').first().waitFor();
  await settle(p);
  say('after it is told', await banner());
  say('button left', await again.count());
  say('workspaces shown', (await p.locator('.tk-homelist li').count()) > 0);
  const live = await p.evaluate(() => __subs.live());
  await p.reload();
  await again.waitFor();
  await p.evaluate(() => (window.__noId = false));
  await again.click();
  await p.locator('.tk-homelist li').first().waitFor();
  await settle(p);
  say('same listeners each time', (await p.evaluate(() => __subs.live())) === live);
  say('page errors', errs);
  await b.close();
})();
