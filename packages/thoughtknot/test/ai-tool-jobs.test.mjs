// proves: security_contract
// Each tool, type of record and route has a kind of work, or no AI can use it (#3584).
import assert from 'node:assert/strict';
import test from 'node:test';
import { JOBS, mayDo } from '../src/ai-levels.mjs';
import {
  FINANCE_SUMS,
  ONLY_FOR_THE_WINDOW,
  OTHER_SUMS,
  ROUTE_CHANGES,
  TOOLS_WITH_A_KIND,
  TYPES_BY_JOB,
  jobOfType,
  kindOfWork,
} from '../src/ai-tool-jobs.mjs';
import { OPEN_TO_ASSISTANTS } from '../src/mcp-core-dispatch.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { BUILTIN_TYPES } from '../src/type-registry-defs.mjs';

const sorted = (list) => [...list].sort();
const short = (tool, args) => {
  const kind = kindOfWork(tool, args);
  return kind && `${kind.action} ${kind.jobs.join('+')}`;
};

test('nothing is without a kind: a new tool, type, sum or route fails here until it has one', () => {
  assert.deepEqual(
    sorted(THOUGHTKNOT_TOOLS.map(({ name }) => name)),
    sorted([...TOOLS_WITH_A_KIND, ...ONLY_FOR_THE_WINDOW]),
  );
  assert.deepEqual(sorted(BUILTIN_TYPES.map(({ id }) => id)), sorted(Object.values(TYPES_BY_JOB).flat()));
  assert.deepEqual(sorted(Object.keys(computeMissionDerived({}))), sorted([...FINANCE_SUMS, ...OTHER_SUMS]));
  assert.deepEqual(sorted(Object.keys(ROUTE_CHANGES)), sorted(OPEN_TO_ASSISTANTS));
  for (const { name, _meta } of THOUGHTKNOT_TOOLS) {
    const isForTheWindow = _meta?.ui?.visibility?.join() === 'app' && name !== 'thoughtknot_core_request';
    assert.equal(ONLY_FOR_THE_WINDOW.includes(name), isForTheWindow, name);
  }
});

test('what is not known is refused', () => {
  for (const [tool, args] of [
    ['thoughtknot_new', {}],
    ['constructor', {}],
    ['thoughtknot_list', null],
    ['thoughtknot_list', {}],
    ['thoughtknot_list', { collection: 'something_new' }],
    ['thoughtknot_list', { collection: ['contracts'] }],
    ['thoughtknot_search', { collection: 'something_new' }],
    ['thoughtknot_get_derived', { sections: ['schedule', 'new_sum'] }],
    ['thoughtknot_core_request', { path: '/new-route' }],
    ['thoughtknot_core_request', { path: '/bin' }],
    ['thoughtknot_core_request', { path: '/nodes/../fields' }],
    ['thoughtknot_core_request', { path: '/nodes/%2e%2e/fields' }],
    ['thoughtknot_core_request', { path: '//nodes' }],
    ['thoughtknot_core_request', {}],
    ...ONLY_FOR_THE_WINDOW.map((name) => [name, {}]),
  ]) {
    assert.equal(kindOfWork(tool, args), null, `${tool} ${JSON.stringify(args)}`);
  }
  assert.equal(jobOfType('toString'), null);
});

test('the kind comes from the tool and from what it names', () => {
  for (const [tool, args, wanted] of [
    ['thoughtknot_search', { query: 'roses' }, 'read research'],
    ['thoughtknot_search', { query: 'roses', collection: 'contracts' }, 'read research+finance'],
    ['thoughtknot_get', { collection: 'assets', id: 'a' }, 'read research+finance'],
    ['thoughtknot_get', { collection: 'items', id: 'a' }, 'read research'],
    ['thoughtknot_get_derived', {}, 'read research'],
    ['thoughtknot_get_derived', { section: 'spend_12m' }, 'read research+finance'],
    ['thoughtknot_core_query', { query: 'kind:contracts limit:20' }, 'read research+finance'],
    ['thoughtknot_core_query', { query: { kind: 'note' } }, 'read research'],
    ...[
      { where: [{ field: 'kind', op: '=', value: 'contracts' }], limit: 20 },
      { where: [{ field: 'kind', op: 'in', value: ['note', 'assets'] }] },
      '{"where":[{"field":"kind","op":"=","value":"contracts"}]}',
    ].flatMap((query) => [
      ['thoughtknot_core_query', { query }, 'read research+finance'],
      ['thoughtknot_core_request', { method: 'POST', path: '/nodes/query', body: { query } }, 'read research+finance'],
    ]),
    [
      'thoughtknot_core_request',
      { method: 'POST', path: '/nodes/query', body: { grammar: 'kv_v1', query: 'kind:contracts limit:20' } },
      'read research+finance',
    ],
    [
      'thoughtknot_core_query',
      { query: { where: [{ field: 'title', op: '=', value: 'contracts' }] } },
      'read research',
    ],
    ['thoughtknot_core_request', { path: '/search?q=roses&focus_kind=contracts' }, 'read research+finance'],
    ['thoughtknot_core_request', { path: '/search?kind=contracts&kind=note' }, 'read research+finance'],
    ['thoughtknot_core_query', { query: { kind: 'note', text: 'assets' } }, 'read research'],
    ['thoughtknot_core_query', { query: 'contracts limit:20' }, 'read research'],
    ['thoughtknot_core_query', { query: 'kind~contracts' }, 'read research+finance'],
    ['thoughtknot_core_request', { path: '/search?q=contracts' }, 'read research'],
    ['thoughtknot_core_request', { path: '/search?q=roses&kind=contracts' }, 'read research+finance'],
    [
      'thoughtknot_core_request',
      { method: 'PATCH', path: '/nodes/n1', body: { patch: { title: 'Sign the contracts' } } },
      'change write',
    ],
    [
      'thoughtknot_core_request',
      { method: 'PATCH', path: '/nodes/n1', body: { patch: { properties_json: '{"_legacy_collection":"assets"}' } } },
      'change write+finance',
    ],
    ['thoughtknot_core_query', { query: '{"kind":"\\u0063ontracts"}' }, 'read research+finance'],
    ['thoughtknot_propose_record', { collection: 'contracts' }, 'change write+finance'],
    ['thoughtknot_cite_reference', { targetCollection: 'spend_ongoing' }, 'change write+finance'],
    ['thoughtknot_make_table', {}, 'change tables'],
    ['thoughtknot_make_table', { into: 'n1' }, 'change tables+write'],
    ['thoughtknot_draft_mission', {}, 'read research'],
    ['thoughtknot_draft_mission', { save: true }, 'change write'],
    ['thoughtknot_run_watcher', {}, 'change upkeep'],
    ['thoughtknot_intake_run', {}, 'change upkeep+write'],
    ['thoughtknot_core_request', { path: '/nodes?limit=5' }, 'read research'],
    ['thoughtknot_core_request', { path: '/nodes?kind=%63ontracts' }, 'read research+finance'],
    ['thoughtknot_core_request', { method: 'POST', path: '/nodes/query', body: {} }, 'read research'],
    ['thoughtknot_core_request', { method: 'POST', path: '/search', body: { q: 'roses' } }, 'read research'],
    ['thoughtknot_link', { note: 'n1' }, 'read research'],
    ['thoughtknot_link', { note: 'n1', words: 'the roses' }, 'change write'],
    ['thoughtknot_core_request', { method: 'post', path: '/nodes', body: { kind: 'assets' } }, 'change write+finance'],
    ['thoughtknot_core_request', { method: 'DELETE', path: '/fields/f1' }, 'change tables'],
    ...[{ changes: [{ set: { '*fact:status': 'open' } }] }, '{"changes":[{"set":{"\\u002afact:status":"open"}}]}'].map(
      (body) => ['thoughtknot_core_request', { method: 'POST', path: '/fields/values', body }, 'change tables+write'],
    ),
    [
      'thoughtknot_core_request',
      { method: 'POST', path: '/fields/values', body: { changes: [{ set: { f1: 'open' } }] } },
      'change tables',
    ],
    ['thoughtknot_core_request', { method: 'DELETE', path: '/nodes/query' }, 'change write'],
  ]) {
    assert.equal(short(tool, args), wanted, `${tool} ${JSON.stringify(args)}`);
  }
});

test('every answer has known kinds, and says when finance can come along', () => {
  for (const tool of TOOLS_WITH_A_KIND) {
    const kind = kindOfWork(tool, { collection: 'items', targetCollection: 'items', path: '/nodes' });
    assert.ok(['read', 'change'].includes(kind.action), tool);
    assert.ok(kind.jobs.length > 0 && kind.jobs.every((job) => JOBS.includes(job) && job !== 'private'), tool);
    assert.deepEqual(kind.mayMeet, ['finance'], tool);
  }
  assert.deepEqual(kindOfWork('thoughtknot_list', { collection: 'contracts' }).mayMeet, []);
});

test('with the levels: a trusted AI without Finance reads notes, and no contract', () => {
  const ai = { origin: 'connection', level: 'trusted', jobs: { finance: 'no' } };
  const space = { levels: ['trusted'] };
  const may = (tool, args, who = ai) => mayDo(who, kindOfWork(tool, args), space);
  assert.equal(may('thoughtknot_list', { collection: 'items' }), 'yes');
  assert.equal(may('thoughtknot_list', { collection: 'contracts' }), 'no');
  assert.equal(may('thoughtknot_propose_record', { collection: 'contracts' }), 'no');
  assert.equal(may('thoughtknot_backup_now', {}), 'no');
  const withFinance = { ...ai, jobs: { finance: 'yes' } };
  assert.equal(may('thoughtknot_list', { collection: 'contracts' }, withFinance), 'yes');
  // An AI that has no level can change nothing without the user, and make no table.
  const anyone = { origin: 'connection' };
  const open = { levels: ['trusted', 'untrusted'] };
  assert.equal(mayDo(anyone, kindOfWork('thoughtknot_propose_note', {}), open), 'ask');
  assert.equal(mayDo(anyone, kindOfWork('thoughtknot_make_table', {}), open), 'no');
});
