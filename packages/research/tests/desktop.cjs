// Desktop app: outside the Claude desktop app the header offers Install app; once installed and opened there, the
// app sets its icon, registers Alt+Shift+N to open capture from anywhere, and adds a menu bar item.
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
  const lines = [];
  const open = async (init) => {
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(init);
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForTimeout(400);
    return p;
  };
  // 1. Outside the app, with install available
  const p1 = await open(() => {
    window.__asked = 0;
    window.__desktop = {
      install: {
        state: () => Promise.resolve(window.__asked ? 'installed' : 'available'),
        request: () => {
          window.__asked++;
          return Promise.resolve();
        },
        open: () => {
          window.__opened = 1;
        },
      },
    };
  });
  lines.push('outside: ' + (await p1.textContent('#deskBtn')));
  await p1.click('#deskBtn');
  await p1.waitForTimeout(200);
  lines.push('after install: ' + (await p1.textContent('#deskBtn')));
  await p1.click('#deskBtn');
  lines.push('opened: ' + (await p1.evaluate(() => window.__opened || 0)));
  // 2. No desktop at all: no button
  const p2 = await open(() => {
    window.__desktop = null;
  });
  lines.push('no desktop button: ' + (await p2.locator('#deskBtn').count()));
  // 3. Inside the app
  const p3 = await open(() => {
    window.__log = [];
    window.__desktop = {
      app: { dock: { setIcon: (i) => window.__log.push('icon ' + i.slice(0, 22)) } },
      window: { show: () => window.__log.push('show') },
      globalShortcut: {
        register: (k, cb) => {
          window.__log.push('key ' + k);
          window.__fire = cb;
          return Promise.resolve(true);
        },
      },
      tray: {
        set: (t) => {
          window.__log.push('tray ' + t.menu.map((m) => m.label).join(' | ') + ' / tip: ' + t.toolTip);
          window.__menu = t.menu;
          return Promise.resolve();
        },
      },
    };
  });
  lines.push('inside button: ' + (await p3.locator('#deskBtn').count()));
  await p3.evaluate(() => window.__fire());
  await p3.waitForTimeout(200);
  lines.push('shortcut opens capture: ' + (await p3.evaluate(() => document.querySelector('dialog').open)));
  lines.push(...(await p3.evaluate(() => window.__log)));
  lines.push('errors: ' + errs.length);
  await b.close();
  console.log(lines.join('\n'));
})();
