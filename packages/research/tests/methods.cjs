const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
// Methods: standards, frameworks, processes, procedures and workflows the research itself uses (spec/24).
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
  await p.addInitScript(() => {
    window.__seedMethods = () => {
      const s = window.__store;
      Object.assign(s.items, {
        m2: { topic: 't1', kind: 'term', ref: 'T1', name: 'Identify', code: 'ID', status: 'not checked' },
        m3: { topic: 't1', kind: 'term', ref: 'T2', name: 'Protect', code: 'PR', status: 'not checked' },
        m4: {
          topic: 't1',
          kind: 'procedure',
          ref: 'E1',
          name: 'Vendor review',
          status: 'not checked',
          note: 'How we review a vendor:\n1. Collect the contract\n2. Check where data is kept\n- Sign off',
        },
        m5: { topic: 't1', kind: 'workflow', ref: 'W1', name: 'Onboarding', status: 'not checked' },
      });
      s.relations = Object.assign(s.relations || {}, {
        r1: { topic: 't1', from: 'm3', to: 'i1', label: 'is part of', status: 'my link' },
        r2: { topic: 't1', from: 'i1', to: 'm2', label: 'contains', status: 'my link' },
      });
      window.__emit('items');
      window.__emit('relations');
    };
  });
  await p.goto('file://' + OUT + '/index.html#methods');
  await p.waitForFunction(() => window.__methods);
  await p.evaluate(() => window.__seedMethods());
  await p.waitForTimeout(400);
  console.log('tab', await p.textContent('#tabs a[href="#methods"]'), '|', await p.textContent('.sowhat'));
  const steps = (id) =>
    p.$$eval(`section.muse:has(h3:text-is("${id}")) tr.mstep td:nth-child(2)`, (x) => x.map((y) => y.textContent));
  // a framework used as a lens: its parts become the headings, in code order
  await p.click('button:text-is("Use a method")');
  await p.selectOption('#f_item', 'i1');
  await p.selectOption('#f_role', 'lens');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('lens parts', JSON.stringify(await steps('NIST CSF')));
  // a procedure: steps from the list in its note, role follow by default
  await p.click('button:text-is("Use a method")');
  await p.selectOption('#f_item', 'm4');
  console.log('default role', await p.inputValue('#f_role'));
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('procedure steps', JSON.stringify(await steps('Vendor review')));
  // a person marks step 1 done with evidence, then confirms it
  const card = 'section.muse:has(h3:text-is("Vendor review"))';
  await p.selectOption(`${card} select[aria-label="State of step 1"]`, 'done');
  await p.waitForTimeout(300);
  await p.fill(`${card} input[aria-label="Evidence for step 1"]`, 'Contract v2 on file');
  await p.press(`${card} input[aria-label="Evidence for step 1"]`, 'Tab');
  await p.waitForTimeout(300);
  await p.click(`${card} tr.mstep:nth-child(1) button:text-is("Confirm")`);
  await p.waitForTimeout(400);
  console.log('progress', await p.textContent(`${card} .mprog`));
  // Claude records a step: evidence is needed, and it stays not checked
  const tool = (n, a) =>
    p.evaluate(
      ([n, a]) =>
        window.__methods.tool(n, a).then(
          (r) => r,
          (e) => 'refused: ' + e.message,
        ),
      [n, a],
    );
  console.log('ai no evidence', await tool('record_step', { method: 'Vendor review', step: 2, state: 'done' }));
  console.log(
    'ai with evidence',
    await tool('record_step', { method: 'Vendor review', step: 2, state: 'done', evidence: 'Data map, row 4' }),
  );
  console.log('ai changes confirmed', await tool('record_step', { method: 'Vendor review', step: 1, state: 'open' }));
  // Claude cannot confirm, even by writing the record directly
  console.log(
    'ai confirm',
    await p.evaluate(() => {
      const l = JSON.parse(JSON.stringify(window.__methods.uses()));
      l.forEach((u) => u.steps.forEach((s) => (s.checked = true)));
      return window.__methods
        .asAi(() => window.__methods.save(l))
        .then(
          () => 'saved',
          (e) => 'refused: ' + e.message,
        );
    }),
  );
  // Claude starts a workflow with no steps and drafts them
  console.log('ai use', await tool('use_method', { method: 'Onboarding' }));
  console.log(
    'ai draft',
    await tool('draft_steps', { method: 'Onboarding', steps: ['Create account', 'Grant access'] }),
  );
  console.log('ai draft again', await tool('draft_steps', { method: 'Onboarding', steps: ['X'] }));
  const got = JSON.parse(await tool('get_methods', {}));
  console.log(
    'get_methods',
    JSON.stringify(got.map((u) => [u.method, u.role, u.progress.done, u.progress.total, u.progress.confirmed])),
  );
  await p.waitForTimeout(300);
  console.log(
    'claude pill',
    await p.textContent('section.muse:has(h3:text-is("Vendor review")) tr.mstep:nth-child(2) td:nth-child(5)'),
  );
  // stop using one
  await p.click('section.muse:has(h3:text-is("Onboarding")) button:text-is("Stop using")');
  await p.click('dialog button:text-is("Stop using")');
  await p.waitForTimeout(400);
  console.log('in use', JSON.stringify(await p.$$eval('section.muse h3', (x) => x.map((y) => y.textContent))));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
