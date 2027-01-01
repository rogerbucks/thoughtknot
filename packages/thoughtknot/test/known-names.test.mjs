import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { WATCHER_TEMPLATES } from '../src/watcher-config.mjs';
import { BUILTIN_TYPES } from '../src/type-registry-defs.mjs';
import { getContextModes, getLensLabels } from '../src/view-registry.mjs';
import { choiceName, dataName, fieldName, kindName, screenName, watcherName, withSign } from '../web/known-names.js';
import { useRegion } from '../web/region.js';

const isMarked = (text) => /^\[.*\]$/.test(text);

test('every name that comes with the data has words, and English shows it as before', (t) => {
  t.after(() => useRegion({}));
  const derived = computeMissionDerived({
    spend_ongoing: [{ id: 'a', title: 'Rent', monthly: 900, currency: 'AUD' }],
    assets: [{ id: 'b', title: 'Savings', value: 1000, liquid_cash: 1000, currency: 'AUD' }],
  });
  const gates = derived.lenses.cashflow_gates.filter((one) => one.stage === 'cashflow');
  const known = [
    [screenName, Object.values(getLensLabels())],
    [kindName, BUILTIN_TYPES.map((type) => type.label)],
    [
      watcherName,
      WATCHER_TEMPLATES.flatMap((one) => [
        one.name.replace(/^(?:Cyber Alerts|Fastmail Mailbox) · /, ''),
        one.description,
      ]),
    ],
    [fieldName, BUILTIN_TYPES.flatMap((type) => type.fields.map((field) => field.label))],
    [dataName, Object.values(derived.proof_registry).map((proof) => proof.title)],
    [
      dataName,
      ['kpi-net-equity', 'kpi-cash-floor'].flatMap((id) => derived.proof_registry[id].rows.map((r) => r.label)),
    ],
    [dataName, derived.spend_plan.cash_waterfall.stages.map((stage) => stage.label)],
    [dataName, Object.values(derived.connection_atlas.lenses).flatMap((lens) => [lens.title, lens.subtitle])],
    [dataName, Object.keys(derived.connection_atlas.lenses)],
    [dataName, ['Cash crunch in 2027-03', 'Required floor', ...derived.spend_plan.scenarios.map((one) => one.label)]],
    [
      dataName,
      derived.lenses.scenario_assumptions.flatMap((one) => [one.parameter, one.base, one.stress, one.impact_note]),
    ],
    [dataName, gates.flatMap((one) => [one.gate, one.budget_note])],
  ];
  // A layout has its name from the list of layouts (test/one-word.test.mjs).
  const choices = BUILTIN_TYPES.flatMap((type) => type.fields).filter((field) => field.key !== 'default_layout');
  const stored = choices.flatMap((field) => field.enum ?? []);
  const isMoney = (value) => /^[A-Z]{3}$/.test(value);
  for (const [nameOf, names] of known) {
    assert.ok(names.length > 0);
    useRegion({ language: 'en-AU' });
    for (const name of names) assert.equal(nameOf(name), name);
    useRegion({ language: 'en-XA' });
    for (const name of names) assert.ok(isMarked(nameOf(name)), `"${name}" is not in web/known-names.js`);
  }
  for (const [, name] of getContextModes()) assert.match(withSign(screenName, name), /^\S+ \[.*\]$/u);
  for (const value of stored) assert.equal(isMarked(choiceName(value)), !isMoney(value), value);
  useRegion({ language: 'en-AU' });
  for (const value of stored) assert.equal(choiceName(value), value.replaceAll('_', ' '));
});

test('a name that is not one of the app stays as it was typed', (t) => {
  t.after(() => useRegion({}));
  useRegion({ language: 'en-XA' });
  for (const nameOf of [screenName, kindName, fieldName, choiceName, dataName]) {
    for (const own of ['Rosie', 'goals ', 'constructor', '', '3 days late']) assert.equal(nameOf(own), own);
    assert.equal(nameOf(undefined), undefined);
  }
  assert.equal(choiceName('Active'), 'Active');
  assert.equal(kindName('goals'), 'goals');
});
