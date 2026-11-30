// Who proposed a change is set by the core from its own record. It is never taken from what an outside program sends
// back (editor spec §77, proposer_set_by_core; H-30). Code made from an export sends changes back. The core makes them a
// proposal under a proposer it names from the export record. A person's name, or any name the code sends, is not used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_PROPOSER, confirmExport, fromCode, planExport } from '../src/export-code.ts';
import { CONFIRM, graphOf } from './export-code-fixtures.js';

const exported = () => {
  const g = graphOf();
  return confirmExport(planExport('mailer', g), g, CONFIRM);
};
const changes = [{ op: 'set', thing: 'welcome', key: 'to', value: "'every member'" }];

test('changes from the code side are proposed under the core’s own proposer, whatever the code says it is', () => {
  const record = exported();
  for (const by of [{ name: 'Roger', kind: 'person' }, { name: 'mailer_app', kind: 'step' }, undefined, 'Roger']) {
    const back = fromCode(record, { kind: 'changes', id: 'from-code-1', at: '2026-11-30T10:00:00Z', changes, by });
    assert.equal(back.kind, 'proposal', JSON.stringify(back));
    assert.deepEqual(back.proposal.provenance.by, CODE_PROPOSER, JSON.stringify(by));
    assert.notEqual(back.proposal.provenance.by.kind, 'person', 'code is never a person');
  }
});

test('the proposer is the same for every export, and is a step, not the person who exported', () => {
  const record = exported();
  assert.equal(CODE_PROPOSER.kind, 'step');
  assert.notEqual(CODE_PROPOSER.name, record.by);
  assert.ok(Object.isFrozen(CODE_PROPOSER));
});
