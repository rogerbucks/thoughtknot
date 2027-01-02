// Gate tests for multi-currency & primary finance currency across settings, rollups, totals, merge, and all 9 layouts.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CoreRepository } from '../src/core-repo.mjs';
import { changeField, createField } from '../src/core-repo-fields.mjs';
import { tryMerge } from '../src/core-repo-field-merge.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { languageSettings, noteForAi, primaryFinanceCurrency, styleNote } from '../src/language-settings.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { readValue } from '../web/field-values.js';
import { flowFor } from '../web/note-flow.js';
import { inWords } from '../web/note-fields-data.js';
import { renderMerge } from '../web/note-field-merge.js';
import { groupsOf } from '../web/note-groups.js';
import { showGroups } from '../web/note-groups-view.js';
import { lineFor } from '../web/note-line.js';
import { renderMeasures } from '../web/note-measures.js';
import { saveOptions } from '../web/note-options.js';
import { pivotRows, renderPivot } from '../web/note-pivot.js';
import { renderNoteTable } from '../web/note-table.js';
import { totalOf } from '../web/note-totals.js';
import { inRegion, makeRegion, region, useRegion } from '../web/region.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const HUMAN = { actorKind: 'human', actorId: 'human' };

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function tempDb(t) {
  const dir = tempDir(t, 'tk-fin-db-');
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  t.after(() => db.close());
  return db;
}

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 40));
  await untilQuiet();
};

test('1. language.json financeCurrency validation, fallback chain, and AI prompt isolation', (t) => {
  const configDir = tempDir(t, 'tk-fin-lang-');
  const device = { language: 'en-AU', timeZone: 'Australia/Brisbane' };

  for (const bad of ['aud', 'AU', 123, 'USDA', '']) {
    assert.throws(
      () => languageSettings(configDir, { region: { financeCurrency: bad }, device }),
      /Primary finance currency must be a 3-letter uppercase ISO currency code/,
      `rejects ${JSON.stringify(bad)}`,
    );
  }

  const saved = languageSettings(configDir, {
    region: { currency: 'GBP', financeCurrency: 'USD' },
    ai: { on: true },
    device,
  });
  assert.equal(saved.region.financeCurrency, 'USD');
  assert.deepEqual(primaryFinanceCurrency({ configDir }), { currency: 'USD', fallback: 'GBP' });

  const noteFromStyle = styleNote(makeRegion({ language: 'en-AU', currency: 'GBP', financeCurrency: 'USD' }));
  const noteFromAi = noteForAi({ configDir });
  assert.match(noteFromStyle, /\(GBP\)/);
  assert.doesNotMatch(noteFromStyle, /USD|financeCurrency/);
  assert.match(noteFromAi, /\(GBP\)/);
  assert.doesNotMatch(noteFromAi, /USD|financeCurrency/);

  const cleared = languageSettings(configDir, { region: { financeCurrency: null }, device });
  assert.equal(cleared.region.financeCurrency, undefined);
  assert.deepEqual(primaryFinanceCurrency({ configDir }), { currency: null, fallback: 'GBP' });

  languageSettings(configDir, { region: { currency: null }, device });
  assert.deepEqual(primaryFinanceCurrency({ configDir }), { currency: null, fallback: 'AUD' });
  assert.deepEqual(primaryFinanceCurrency(null), { currency: null, fallback: 'AUD' });
});

test('2. computeMissionDerived primaryCurrency overrides detectCurrency across all 4 rollups and falls back cleanly', () => {
  const stores = {
    assets: [
      { id: 'a1', title: 'USD Cash', category: 'cash', currency: 'USD', gross_value: 1000, debt: 0, liquid: true },
      { id: 'a2', title: 'EUR Bond', category: 'bond', currency: 'EUR', gross_value: 500, debt: 0 },
    ],
    spend_ongoing: [{ id: 'o1', title: 'Hosting', currency: 'USD', amount: 100, frequency: 'monthly' }],
    spend_one_off: [{ id: 'x1', title: 'Audit', currency: 'USD', amount: 250, month: '2027-02' }],
    contracts: [{ id: 'c1', title: 'Vendor', currency: 'USD', amount: 1200, end_date: '2027-06-01' }],
  };

  const overridden = computeMissionDerived(stores, { primaryCurrency: 'GBP', today: '2027-01-15' });
  assert.equal(overridden.assets.currency, 'GBP');
  assert.equal(overridden.spend_plan.currency, 'GBP');
  assert.equal(overridden.spend_12m.currency, 'GBP');
  assert.equal(overridden.contracts.currency, 'GBP');

  const detected = computeMissionDerived(stores, { today: '2027-01-15' });
  assert.equal(detected.assets.currency, 'USD');
  assert.equal(detected.spend_plan.currency, 'USD');
  assert.equal(detected.spend_12m.currency, 'USD');
  assert.equal(detected.contracts.currency, 'USD');

  const emptyStores = { assets: [], spend_ongoing: [], spend_one_off: [], contracts: [] };
  const fallback = computeMissionDerived(emptyStores, { fallbackCurrency: 'EUR', today: '2027-01-15' });
  assert.equal(fallback.assets.currency, 'EUR');
  assert.equal(fallback.spend_plan.currency, 'EUR');
  assert.equal(fallback.spend_12m.currency, 'EUR');
  assert.equal(fallback.contracts.currency, 'EUR');

  const defaultFallback = computeMissionDerived(emptyStores, { today: '2027-01-15' });
  assert.equal(defaultFallback.assets.currency, 'AUD');
  assert.equal(defaultFallback.spend_plan.currency, 'AUD');
  assert.equal(defaultFallback.spend_12m.currency, 'AUD');
  assert.equal(defaultFallback.contracts.currency, 'AUD');
});

test('3. currencyFromItem formatting via region().money and server createField validation', (t) => {
  inRegion({ language: 'en-AU' }, () => {
    const field = { id: 'f_item', key: 'Amount', name: 'Amount', kind: 'money', settings: { currencyFromItem: true } };
    const nodeUsd = { id: 'n_usd', properties_json: JSON.stringify({ currency: 'USD', Amount: 100 }) };
    const nodeJpy = { id: 'n_jpy', properties_json: JSON.stringify({ currency: 'JPY', Amount: 100 }) };
    const nodeEur = { id: 'n_eur', properties_json: JSON.stringify({ currency: 'EUR', Amount: 100 }) };

    const shownUsd = inWords(field, '100', nodeUsd);
    const shownJpy = inWords(field, '100', nodeJpy);
    const shownEur = inWords(field, '100', nodeEur);

    assert.equal(shownUsd, region().money('100', 'USD'));
    assert.equal(shownJpy, region().money('100', 'JPY'));
    assert.equal(shownEur, region().money('100', 'EUR'));
    assert.doesNotMatch(shownJpy, /\$/);
    assert.doesNotMatch(shownEur, /\$/);
    assert.match(shownJpy, /100/);
    assert.match(shownEur, /100/);

    const fixedAud = { id: 'f_aud', key: 'Fixed', name: 'Fixed', kind: 'money', settings: { currency: 'AUD' } };
    assert.deepEqual(readValue(fixedAud, '$42.50'), { empty: false, fits: true, value: '42.5' });
    assert.deepEqual(readValue({ ...field, settings: { ...field.settings, currency: 'EUR' } }, '€42.50'), {
      empty: false,
      fits: true,
      value: '42.5',
    });
  });

  const db = tempDb(t);
  const perItem = createField(db, { name: 'Item Amount', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  assert.equal(perItem.kind, 'money');
  assert.equal(perItem.settings.currencyFromItem, true);

  for (const badBool of ['yes', 1, null]) {
    assert.throws(
      () =>
        createField(
          db,
          { name: `Bad-${String(badBool)}`, kind: 'money', settings: { currencyFromItem: badBool } },
          HUMAN,
        ),
      /currencyFromItem must be a boolean/,
    );
  }
  for (const badCur of ['aud', 'AU', '', undefined]) {
    assert.throws(
      () =>
        createField(
          db,
          {
            name: `BadCur-${String(badCur)}`,
            kind: 'money',
            settings: badCur === undefined ? {} : { currency: badCur },
          },
          HUMAN,
        ),
      /Money needs a currency/,
    );
  }

  const fixed = createField(db, { name: 'Fixed AUD', kind: 'money', settings: { currency: 'AUD' } }, HUMAN);
  assert.deepEqual(fixed.settings, { currency: 'AUD' });
});

test('4. tryMerge and renderMerge refuse merging fixed-currency with currencyFromItem: true Money fields', (t) => {
  const db = tempDb(t);
  const fixedAud = createField(db, { name: 'Fixed AUD', kind: 'money', settings: { currency: 'AUD' } }, HUMAN);
  const itemCur1 = createField(db, { name: 'Item Cur 1', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  const itemCur2 = createField(db, { name: 'Item Cur 2', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);

  assert.throws(() => tryMerge(db.db, fixedAud.id, { from: itemCur1.id }), /handle currencies differently/);
  assert.throws(() => tryMerge(db.db, itemCur1.id, { from: fixedAud.id }), /handle currencies differently/);
  const ok = tryMerge(db.db, itemCur2.id, { from: itemCur1.id });
  assert.equal(ok.notes, 0);

  const doc = makeFakeDoc();
  const ctxOnlyIncompatible = { doc, local: { fields: [fixedAud, itemCur1] } };
  const boxFromItem = renderMerge(ctxOnlyIncompatible, { merge: {} }, itemCur1);
  assert.equal(boxFromItem.querySelector(`[data-k="into-${fixedAud.id}"]`), null);
  assert.ok(boxFromItem.querySelector('.tk-nm-note'));

  const boxFromFixed = renderMerge(ctxOnlyIncompatible, { merge: {} }, fixedAud);
  assert.equal(boxFromFixed.querySelector(`[data-k="into-${itemCur1.id}"]`), null);
  assert.ok(boxFromFixed.querySelector('.tk-nm-note'));

  const ctxWithCompat = { doc, local: { fields: [fixedAud, itemCur1, itemCur2] } };
  const boxCompat = renderMerge(ctxWithCompat, { merge: {} }, itemCur1);
  assert.equal(boxCompat.querySelector(`[data-k="into-${fixedAud.id}"]`), null);
  assert.ok(boxCompat.querySelector(`[data-k="into-${itemCur2.id}"]`));
});

test('5. totalOf never sums across currencies, orders primary first then alphabetical, and handles mixed vs single-currency', () => {
  inRegion({ language: 'en-AU', currency: 'USD', financeCurrency: 'EUR' }, () => {
    const field = { id: 'f_cost', key: 'Cost', name: 'Cost', kind: 'money', settings: { currencyFromItem: true } };
    const mkNode = (id, amount, currency) => ({
      id,
      role: 'element',
      kind: 'note',
      properties_json: JSON.stringify({ Cost: amount, currency }),
    });
    const mixed = [
      mkNode('n1', 10, 'EUR'),
      mkNode('n2', 30, 'EUR'),
      mkNode('n3', 100, 'AUD'),
      mkNode('n4', 200, 'AUD'),
      mkNode('n5', 50, 'USD'),
    ];

    const expected = {
      sum: { EUR: 40, AUD: 300, USD: 50 },
      average: { EUR: 20, AUD: 150, USD: 50 },
      middle: { EUR: 20, AUD: 150, USD: 50 },
      lowest: { EUR: 10, AUD: 100, USD: 50 },
      highest: { EUR: 30, AUD: 200, USD: 50 },
    };

    for (const [kind, perCur] of Object.entries(expected)) {
      const res = totalOf(field, kind, mixed);
      assert.deepEqual(res.currencies, ['EUR', 'AUD', 'USD'], `${kind} orders primary first then alphabetical`);
      assert.equal(res.size, undefined, `${kind} omits combined size when mixed`);
      assert.equal(res.currency, undefined, `${kind} omits single currency when mixed`);
      assert.ok(res.text.includes(' · '), `${kind} joins currency groups`);
      for (const cur of ['EUR', 'AUD', 'USD']) {
        assert.equal(res.byCurrency[cur].size, perCur[cur], `${kind} ${cur}`);
      }
    }

    const single = totalOf(field, 'sum', [mkNode('n1', 10, 'EUR'), mkNode('n2', 30, 'EUR')]);
    assert.deepEqual(single.currencies, ['EUR']);
    assert.equal(single.size, 40);
    assert.equal(single.currency, 'EUR');
    assert.equal(single.text, region().money('40', 'EUR'));
  });
});

async function openMixedVault(t, layout) {
  useRegion({ currency: 'AUD' }, { languages: ['en-AU'] });
  const fx = await openRealScreen(t, 'garden');
  const cost = createField(fx.db, { name: 'Cost', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  const second = createField(fx.db, { name: 'Second', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  const due = createField(fx.db, { name: 'Due', kind: 'date' }, HUMAN);
  const category = createField(
    fx.db,
    {
      name: 'Category',
      kind: 'choice',
      choices: [
        { id: 'ops', name: 'Ops' },
        { id: 'capex', name: 'Capex' },
      ],
    },
    HUMAN,
  );

  const items = [
    { id: 'item-aud', title: 'AUD One', cur: 'AUD', cost: 100, second: 50, due: '2027-01-15', cat: 'ops' },
    { id: 'item-usd-a', title: 'USD One', cur: 'USD', cost: 200, second: 80, due: '2027-02-10', cat: 'capex' },
    { id: 'item-usd-b', title: 'USD Two', cur: 'USD', cost: 40, second: 20, due: '2027-02-20', cat: 'ops' },
  ];
  for (const [i, item] of items.entries()) {
    fx.repo.createNode({
      id: item.id,
      role: 'element',
      kind: 'note',
      title: item.title,
      topic: 'garden',
      properties_json: {
        currency: item.cur,
        [cost.key]: item.cost,
        [second.key]: item.second,
        [due.key]: item.due,
        [category.key]: item.cat,
      },
    });
    fx.repo.createPlacement({ id: `garden>${item.id}`, parent_id: 'garden', child_id: item.id, order_idx: 10 + i });
  }

  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
  await fx.ws.load();
  await settle();

  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const words = (el) =>
    fx
      .all(el)
      .map((one) => one._text)
      .filter(Boolean)
      .join(' ');
  const warnings = () => fx.all(root()).filter((el) => el.classList.contains('tk-mixed-currency-warning'));
  return { fx, fields: { cost, second, due, category }, root, words, warnings };
}

test('6. all 9 layouts never mix currencies and show .tk-mixed-currency-warning banner', async (t) => {
  // Confirm imported renderer symbols are wired and callable.
  for (const fn of [renderNoteTable, renderPivot, renderMeasures, lineFor, flowFor, showGroups]) {
    assert.equal(typeof fn, 'function');
  }

  // 6a. Table (renderNoteTable)
  {
    const { fx, root, words, warnings } = await openMixedVault(t, 'table');
    assert.ok(warnings().length >= 1, 'table shows .tk-mixed-currency-warning');
    const text = words(root());
    assert.doesNotMatch(text, /340/, 'table never sums AUD 100 + USD 240');
    const footText = words(fx.all(root()).find((el) => el.tagName === 'TFOOT'));
    assert.ok(footText.includes(' · '), 'table footer separates currencies');
  }

  // 6b. Pivot (renderPivot)
  {
    const { root, words, warnings } = await openMixedVault(t, 'pivot');
    assert.ok(warnings().length >= 1, 'pivot shows .tk-mixed-currency-warning');
    const text = words(root());
    assert.doesNotMatch(text, /340/, 'pivot never sums AUD + USD');
    assert.ok(text.includes(' · '), 'pivot separates currencies in mixed total cell');
  }

  // 6c. Chart bars (renderMeasures mode 'chart')
  {
    const { fx, root, words, warnings } = await openMixedVault(t, 'chart');
    assert.ok(warnings().length >= 1, 'chart bars show .tk-mixed-currency-warning');
    const bars = fx.all(root()).filter((el) => el.classList.contains('tk-chart-bar-row'));
    const barText = bars.map(words).join(' ');
    assert.match(barText, /AUD One/, 'primary AUD item shown');
    assert.doesNotMatch(barText, /USD One|USD Two/, 'secondary USD items excluded from bar chart');
  }

  // 6d. Line (lineFor)
  {
    const { fx, root, words, warnings } = await openMixedVault(t, 'chart');
    await saveOptions(fx.ws.inner(), 'garden', ({ measures }) => ({ measures: { ...measures, style: 'line' } }));
    await settle();
    assert.ok(warnings().length >= 1, 'line shows .tk-mixed-currency-warning');
    const chartText = words(fx.all(root()).find((el) => el.classList.contains('tk-chart')));
    assert.doesNotMatch(chartText, /200|240|340/, 'line excludes USD amounts when primary is AUD');
  }

  // 6e. Flow (flowFor)
  {
    const { fx, fields, root, words, warnings } = await openMixedVault(t, 'chart');
    await saveOptions(fx.ws.inner(), 'garden', ({ measures }) => ({
      measures: { ...measures, style: 'flow', target: fields.category.id },
    }));
    await settle();
    assert.ok(warnings().length >= 1, 'flow shows .tk-mixed-currency-warning');
    const chartText = words(fx.all(root()).find((el) => el.classList.contains('tk-chart')));
    assert.doesNotMatch(chartText, /200|240|340/, 'flow excludes USD amounts when primary is AUD');
  }

  // 6f. Blocks (renderMeasures mode 'blocks')
  {
    const { fx, root, warnings } = await openMixedVault(t, 'blocks');
    assert.ok(warnings().length >= 1, 'blocks show .tk-mixed-currency-warning');
    const blockIds = fx
      .all(root())
      .filter((el) => el.classList.contains('tk-block'))
      .flatMap((b) =>
        fx
          .all(b)
          .map((one) => one.dataset?.nodeId)
          .filter(Boolean),
      );
    assert.deepEqual(blockIds, ['item-aud'], 'blocks only render primary currency items');
  }

  // 6g. Scatter (renderMeasures mode 'scatter')
  {
    const { fx, root, warnings } = await openMixedVault(t, 'scatter');
    assert.ok(warnings().length >= 1, 'scatter shows .tk-mixed-currency-warning');
    const pointIds = fx
      .all(root())
      .filter((el) => el.classList.contains('tk-point'))
      .flatMap((p) =>
        fx
          .all(p)
          .map((one) => one.dataset?.nodeId)
          .filter(Boolean),
      );
    assert.deepEqual(pointIds, ['item-aud'], 'scatter only plots primary currency items');
  }

  // 6h. Dashboard (renderMeasures mode 'dashboard')
  {
    const { fx, root, words, warnings } = await openMixedVault(t, 'dashboard');
    assert.ok(warnings().length >= 1, 'dashboard shows .tk-mixed-currency-warning');
    const dashTotals = fx
      .all(root())
      .filter((el) => el.classList.contains('tk-dash-total'))
      .map(words)
      .join(' | ');
    assert.doesNotMatch(dashTotals, /340/, 'dashboard totals never sum across currencies');
    assert.ok(dashTotals.includes(' · '), 'dashboard totals separate currencies');
  }

  // 6i. Generic layout (showGroups on board)
  {
    const { root, words, warnings } = await openMixedVault(t, 'board');
    assert.ok(warnings().length >= 1, 'generic board layout shows .tk-mixed-currency-warning via showGroups');
    const text = words(root());
    assert.doesNotMatch(text, /340/, 'generic layout never adds currencies');
  }
});

test('7. fixed-currency USD Money stays USD under AUD region in scatter, line, and flow; plain number gets no currency', async (t) => {
  useRegion({ currency: 'AUD' }, { languages: ['en-AU'] });
  const fx = await openRealScreen(t, 'garden');
  const usd = createField(fx.db, { name: 'Price', kind: 'money', settings: { currency: 'USD' } }, HUMAN);
  const num = createField(fx.db, { name: 'Units', kind: 'number' }, HUMAN);
  const due = createField(fx.db, { name: 'Due', kind: 'date' }, HUMAN);
  const cat = createField(fx.db, { name: 'Group', kind: 'choice', choices: [{ id: 'a', name: 'Alpha' }] }, HUMAN);
  const nodes = [
    { id: 'n1', title: 'One', properties: { [usd.key]: 100, [num.key]: 100, [due.key]: '2027-01-10', [cat.key]: 'a' } },
    { id: 'n2', title: 'Two', properties: { [usd.key]: 200, [num.key]: 200, [due.key]: '2027-02-10', [cat.key]: 'a' } },
  ];
  for (const [i, item] of nodes.entries()) {
    fx.repo.createNode({ id: item.id, role: 'element', kind: 'note', title: item.title, topic: 'garden', properties_json: item.properties }); // prettier-ignore
    fx.repo.createPlacement({ id: `garden>${item.id}`, parent_id: 'garden', child_id: item.id, order_idx: 10 + i });
  }
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'scatter' });
  await fx.ws.load();
  await saveOptions(fx.ws.inner(), 'garden', ({ measures }) => ({
    measures: { ...measures, across: usd.id, up: num.id },
  }));
  await settle();

  const textOf = (el) =>
    fx
      .all(el)
      .map((one) => one._text)
      .filter(Boolean)
      .join(' ');
  const usd100 = region().money('100', 'USD');
  const usd300 = region().money('300', 'USD');

  const root = fx.all().find((el) => el.classList.contains('is-root'));
  const scatterText = textOf(root);
  assert.ok(scatterText.includes(usd100), 'scatter shows USD amount');
  assert.doesNotMatch(scatterText, /A\$/);
  const scaleMarks = (side) =>
    fx
      .all(root)
      .filter((el) => el.classList.contains('tk-scale') && el.classList.contains(side))
      .map(textOf);
  const acrossMarks = scaleMarks('is-across');
  assert.ok(acrossMarks.some((m) => m.includes('USD') || m.includes('US$')));
  assert.doesNotMatch(acrossMarks.join(' '), /A\$/);
  const upMarks = scaleMarks('is-up');
  assert.ok(upMarks.length > 0);
  assert.doesNotMatch(upMarks.join(' '), /\$|USD|AUD/);

  const doc = makeFakeDoc();
  const dbNodes = nodes.map((n) => fx.repo.getNode(n.id));
  const collectText = (el) => {
    const out = [];
    const walk = (one) => {
      if (one._text) out.push(one._text);
      for (const ch of one.children ?? []) walk(ch);
    };
    walk(el);
    return out.join(' ');
  };

  const lineUsd = collectText(lineFor(doc, { nodes: dbNodes, field: usd, fields: [due, usd], measures: { by: due.id }, isCut: false })); // prettier-ignore
  assert.ok(lineUsd.includes(usd100), 'line shows USD amount');
  assert.doesNotMatch(lineUsd, /A\$/);
  const lineNum = collectText(lineFor(doc, { nodes: dbNodes, field: num, fields: [due, num], measures: { by: due.id }, isCut: false })); // prettier-ignore
  assert.doesNotMatch(lineNum, /\$|USD|AUD/);

  const flowUsd = collectText(flowFor(doc, { title: 'Test', nodes: dbNodes, field: usd, fields: [cat, usd], measures: { target: cat.id }, isCut: false })); // prettier-ignore
  assert.ok(flowUsd.includes(usd300), 'flow shows USD sum');
  assert.doesNotMatch(flowUsd, /A\$/);
  const flowNum = collectText(flowFor(doc, { title: 'Test', nodes: dbNodes, field: num, fields: [cat, num], measures: { target: cat.id }, isCut: false })); // prettier-ignore
  assert.doesNotMatch(flowNum, /\$|USD|AUD/);
});

test('8. pivotRows zeroes shade when mixed currencies exist and preserves shade for single currency', () => {
  inRegion({ language: 'en-AU', currency: 'AUD' }, () => {
    const cat = { id: 'f_cat', key: 'Cat', name: 'Cat', kind: 'choice', choices: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }; // prettier-ignore
    const cost = { id: 'f_cost', key: 'Cost', name: 'Cost', kind: 'money', settings: { currencyFromItem: true } };
    const mkNode = (id, c, amount, cur) => ({
      id,
      role: 'element',
      kind: 'note',
      properties_json: JSON.stringify({ Cat: c, Cost: amount, currency: cur }),
    });
    const pivot = { down: { field: cat, part: null }, across: null, of: cost, how: 'sum' };

    const mixed = pivotRows(pivot, [mkNode('n1', 'a', 100, 'AUD'), mkNode('n2', 'b', 10000, 'JPY')]);
    const mixedInside = mixed.lines.slice(0, -1).map((l) => l.cells[0]);
    assert.ok(mixedInside.every((cell) => cell.shade === 0));

    const single = pivotRows(pivot, [mkNode('n1', 'a', 100, 'AUD'), mkNode('n2', 'b', 200, 'AUD')]);
    const singleInside = single.lines.slice(0, -1).map((l) => l.cells[0]);
    assert.equal(singleInside[0].shade, 0.5);
    assert.equal(singleInside[1].shade, 1);
  });
});

test('9. numberGroups (groupsOf) with currencyFromItem separates USD 100 and JPY 100 and skips shared range bucketing', () => {
  inRegion({ language: 'en-AU', currency: 'AUD' }, () => {
    const field = { id: 'f_amt', key: 'Amt', name: 'Amt', kind: 'money', settings: { currencyFromItem: true } };
    const mkNode = (id, amt, cur) => ({
      id,
      role: 'element',
      kind: 'note',
      properties_json: JSON.stringify({ Amt: amt, currency: cur }),
    });

    const sameVal = groupsOf({ field, part: null }, [mkNode('u1', 100, 'USD'), mkNode('j1', 100, 'JPY')]);
    assert.equal(sameVal.length, 2);
    assert.deepEqual(
      sameVal.map((g) => g.key),
      ['JPY|100', 'USD|100'],
    );
    assert.deepEqual(
      sameVal.map((g) => g.name),
      [region().money('100', 'JPY'), region().money('100', 'USD')],
    );

    const manyMixed = Array.from({ length: 10 }, (_, i) => mkNode(`m${i}`, (i + 1) * 10, i % 2 === 0 ? 'USD' : 'JPY'));
    const unbucketed = groupsOf({ field, part: null }, manyMixed);
    assert.equal(unbucketed.length, 10);
    assert.ok(unbucketed.every((g) => g.key.includes('|')));

    const manySingle = Array.from({ length: 10 }, (_, i) => mkNode(`s${i}`, (i + 1) * 10, 'JPY'));
    const bucketed = groupsOf({ field, part: null }, manySingle);
    assert.ok(bucketed.length < 10);
    assert.ok(bucketed.every((g) => g.name.includes('¥') || g.name.includes('JP¥') || g.name.includes('JPY')));
  });
});

test('10. tryMerge includes clash.currency for currencyFromItem and renderMerge formats clash labels in that currency', (t) => {
  useRegion({ currency: 'AUD' }, { languages: ['en-AU'] });
  const db = tempDb(t);
  const repo = new CoreRepository(db);
  const fromField = createField(db, { name: 'Fee A', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  const intoField = createField(db, { name: 'Fee B', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  repo.createNode({
    id: 'n-jpy',
    role: 'element',
    kind: 'note',
    title: 'Tokyo',
    topic: 'garden',
    properties_json: { currency: 'JPY', [fromField.key]: 100, [intoField.key]: 200 },
  });

  const preview = tryMerge(db.db, intoField.id, { from: fromField.id });
  assert.equal(preview.clashes.length, 1);
  assert.equal(preview.clashes[0].currency, 'JPY');

  const doc = makeFakeDoc();
  const view = { merge: { ...preview, intoId: intoField.id, picks: new Map() }, draw: () => {} };
  const box = renderMerge({ doc, local: { fields: [fromField, intoField] } }, view, fromField);
  const labels = [];
  const walk = (el) => {
    if (el._text) labels.push(el._text);
    for (const ch of el.children ?? []) walk(ch);
  };
  walk(box);
  const joined = labels.join(' ');
  assert.ok(joined.includes(region().money('100', 'JPY')));
  assert.ok(joined.includes(region().money('200', 'JPY')));
});

test('11. totalOf excludes explicit invalid currency from AUD primary bucket and increments leftOut', () => {
  inRegion({ language: 'en-AU', currency: 'AUD' }, () => {
    const field = { id: 'f_cost', key: 'Cost', name: 'Cost', kind: 'money', settings: { currencyFromItem: true } };
    const mkNode = (id, amount, cur) => ({
      id,
      role: 'element',
      kind: 'note',
      properties_json: JSON.stringify({ Cost: amount, currency: cur }),
    });
    const res = totalOf(field, 'sum', [mkNode('n1', 100, 'AUD'), mkNode('n2', 50, 'US')]);
    assert.deepEqual(res.currencies, ['AUD']);
    assert.equal(res.byCurrency.AUD.size, 100);
    assert.equal(res.leftOut, 1);
  });
});

test('12. changeField refuses currencyFromItem true->false on mismatched live currencies and allows false->true', (t) => {
  const db = tempDb(t);
  const repo = new CoreRepository(db);
  const perItem = createField(db, { name: 'PerItem', kind: 'money', settings: { currencyFromItem: true } }, HUMAN);
  repo.createNode({
    id: 'n-jpy',
    role: 'element',
    kind: 'note',
    title: 'Yen',
    topic: 'garden',
    properties_json: { currency: 'JPY', [perItem.key]: 500 },
  });

  assert.throws(
    () => changeField(db, perItem.id, perItem.rev, { settings: { currencyFromItem: false, currency: 'AUD' } }, HUMAN),
    /Items use different currencies/,
  );

  const fixed = createField(db, { name: 'Fixed', kind: 'money', settings: { currency: 'AUD' } }, HUMAN);
  repo.createNode({
    id: 'n-aud',
    role: 'element',
    kind: 'note',
    title: 'Dollar',
    topic: 'garden',
    properties_json: { currency: 'AUD', [fixed.key]: 100 },
  });
  const updated = changeField(db, fixed.id, fixed.rev, { settings: { currencyFromItem: true } }, HUMAN);
  assert.equal(updated.settings.currencyFromItem, true);
});
