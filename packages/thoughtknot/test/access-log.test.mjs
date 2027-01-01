// proves: security_contract
// What History says about a change to an assistant (#3584).
import assert from 'node:assert/strict';
import test from 'node:test';
import { accessChanges } from '../src/access-log.mjs';

const one = (more) => ({
  id: 'con-1',
  kind: 'plugin',
  name: 'Antigravity',
  level: 'trusted',
  jobs: {},
  isOn: true,
  spaces: ['a'],
  ...more,
});
const list = (connection) => ({ spaces: [{ code: 'a', levels: ['trusted'] }], connections: [connection] });
const said = (was, now) => accessChanges(list(one(was)), list(one(now)), 'a').map((x) => [x.name, x.before, x.after]);

test('a new workspace for an assistant says how far it is trusted', () => {
  const found = said({ spaces: [] }, {});
  assert.ok(found.some(([name, before, after]) => /how far/.test(name) && before === '' && after === 'Trusted'));
});

test('taking one kind of work away is not written as a new yes for the others', () => {
  const okay = { code: 'a', until: '2027-01-01T01:00:00Z', jobs: ['tables', 'write'] };
  const found = said({ okays: [okay] }, { okays: [{ ...okay, jobs: ['write'] }], jobs: { tables: 'no' } });
  assert.deepEqual(found, [['Antigravity: make tables', 'Yes', 'No']]);
});
