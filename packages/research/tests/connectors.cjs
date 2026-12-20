const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(500);
  const openX = async () => {
    if (await p.isVisible('dialog')) await p.keyboard.press('Escape');
    await p.click('button:text-is("Export")');
    await p.waitForTimeout(150);
  };
  const targets = () =>
    p.evaluate(() =>
      (JSON.parse(localStorage.getItem('rb.user') || '{}').sendTargets || []).map((t) => [t.name, t.server, t.tool]),
    );
  await openX();
  console.log('empty hint', await p.isVisible('dialog :text("Send straight to Apple Notes")'));
  await p.click('dialog button:text-is("Add a send target")');
  await p.waitForTimeout(100);
  console.log('apple preset', await p.inputValue('#s_server'), '|', await p.inputValue('#s_tool'));
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(100);
  console.log('needs tool', await p.textContent('dialog .ferr'));
  await p.selectOption('#s_pre', 'fastmail');
  await p.fill('#s_args', '{"title":"{{title}}","body":"{{text}}",bad');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(100);
  console.log('bad json', await p.textContent('dialog .ferr'));
  await p.selectOption('#s_pre', 'fastmail');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  console.log('saved', JSON.stringify(await targets()));
  await p.click('dialog button:text-is("Send to Fastmail note")');
  await p.waitForTimeout(300);
  const c = await p.evaluate(() => window.__mcp[0]);
  console.log('call', c[0], c[1], Object.keys(c[2]).join(','), typeof c[2].body, c[2].body.length > 0);
  // not connected
  await p.click('dialog button:text-is("Add a send target")');
  await p.selectOption('#s_pre', 'custom');
  await p.fill('#s_name', 'Nowhere');
  await p.fill('#s_server', 'host:none');
  await p.fill('#s_tool', 'make');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  await p.click('dialog button:text-is("Send to Nowhere")');
  await p.waitForTimeout(300);
  console.log('toast', await p.textContent('#toast'));
  await p.click('dialog button[aria-label="Remove Nowhere"]');
  await p.waitForTimeout(200);
  console.log('removed', JSON.stringify(await targets()));
  // a connector data source goes through the same layer
  await p.evaluate(() => {
    window.__mcpReply = 'Pick out: ISO 9001 quality standard';
  });
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Add a data source")');
  await p.fill('#f_name', 'Notes feed');
  await p.selectOption('#f_type', 'connector');
  await p.fill('#f_server', 'Fastmail');
  await p.fill('#f_tool', 'search_notes');
  await p.fill('#f_args', '{"q":"iso"}');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  await p.click('tr:has-text("Notes feed") button:text-is("Run")');
  await p.waitForTimeout(800);
  console.log('feed call', JSON.stringify(await p.evaluate(() => window.__mcp[window.__mcp.length - 1])));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
