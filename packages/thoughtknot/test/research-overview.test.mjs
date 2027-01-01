// proves: security_contract
// The one view of the research steps (#3573): from thesis to hypothesis, for the user only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { joinSteps } from '../src/research-links.mjs';
import { readOverview } from '../src/research-overview.mjs';
import { setResearch, setSteps } from '../src/research-steps.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';

const BY_ME = { ...ME, txId: undefined };

test('theses come first, each with how it stands, and what is challenged says so', (t) => {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const [id, step] of [
    ['guess', 'hypothesis'],
    ['view', 'thesis'],
  ]) {
    v.add(id);
    user(() => setResearch(v.repo, { id, rev: 1, change: { step } }, BY_ME));
  }
  v.add('dry');
  user(() => joinSteps(v.repo, { kind: 'contradicts', from: 'dry', to: 'guess', why: 'No rain' }, BY_ME));
  const seen = user(() => readOverview(v.db));
  assert.deepEqual(
    seen.notes.map(({ id, state, isChallenged }) => [id, state, isChallenged]),
    [
      ['view', 'draft', false],
      ['guess', 'testing', true],
    ],
  );
  v.add('idea');
  user(() => setResearch(v.repo, { id: 'idea', rev: 1, change: { step: 'hypothesis' } }, BY_ME));
  writingAs({ kind: 'assistant', name: 'Sara' }, () =>
    v.repo.createEdge(
      { from_id: 'dry', to_id: 'idea', kind: 'supports', properties_json: { why: 'I saw it' } },
      { actorKind: 'ai', actorId: 'mcp' },
    ),
  );
  const idea = () => user(() => readOverview(v.db)).notes.find(({ id }) => id === 'idea');
  assert.equal(idea().state, 'untested', 'an assistant’s link counts for nothing until the user has looked');
  user(() => setSteps(v.db, false));
  assert.deepEqual(readOverview(v.db), { isOn: false });
});
