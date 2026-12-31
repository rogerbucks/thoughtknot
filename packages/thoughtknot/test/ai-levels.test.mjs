// proves: tier1_boundary
import assert from 'node:assert/strict';
import test from 'node:test';
import { ANSWERS, CEILINGS, JOBS, LEVELS, STARTING_JOBS, jobsToAsk, levelOf, mayDo } from '../src/ai-levels.mjs';

const everything = Object.fromEntries(JOBS.map((job) => [job, 'yes']));
const open = { levels: [...LEVELS] };
const read = (...jobs) => ({ jobs, action: 'read' });
const change = (...jobs) => ({ jobs, action: 'change' });
const outside = (level, jobs) => ({ origin: 'connection', level, jobs });
const local = (jobs) => ({ origin: 'app', level: 'secure', jobs });

test('every level has an answer for every job, and starts at or below its ceiling', () => {
  for (const level of LEVELS) {
    assert.deepEqual([Object.keys(CEILINGS[level]), Object.keys(STARTING_JOBS[level])], [[...JOBS], [...JOBS]]);
    for (const job of JOBS) {
      const [most, start] = [CEILINGS[level][job], STARTING_JOBS[level][job]].map((a) => ANSWERS.indexOf(a));
      assert.ok(most >= 0 && start >= 0 && start <= most, `${level} ${job}`);
    }
  }
});

test('no setting takes an AI above its level, and nothing from outside reaches private notes', () => {
  for (const level of [...LEVELS, undefined]) {
    assert.equal(mayDo(outside(level, everything), read('private'), open), 'no', level);
    assert.equal(mayDo(outside(level, everything), read('research', 'private'), open), 'no', level);
  }
  assert.equal(levelOf('secure', 'connection'), 'untrusted');
  assert.equal(levelOf('trusted', undefined), 'untrusted');
  assert.equal(mayDo(outside('untrusted', everything), read('finance'), open), 'no');
  assert.equal(mayDo(outside('untrusted', everything), change('write'), open), 'ask');
  assert.equal(mayDo(outside('trusted', everything), read('finance'), open), 'yes');
});

test('a level, job, setting or action that is missing or unknown gives the least', () => {
  for (const level of [undefined, null, '', 'Trusted', 'admin', 'constructor', 3]) {
    assert.equal(levelOf(level, 'connection'), 'untrusted');
    assert.equal(levelOf(level, 'app'), 'untrusted');
  }
  assert.equal(mayDo(undefined, read('finance'), open), 'no');
  assert.equal(mayDo(outside('trusted'), undefined, open), 'no');
  for (const jobs of [undefined, [], ['other'], ['research', 'toString']]) {
    assert.equal(mayDo(outside('trusted'), { jobs, action: 'read' }, open), 'no');
  }
  assert.equal(mayDo(outside('trusted'), { jobs: ['research'] }, open), 'no');
  for (const jobs of [{ write: 'always' }, { Finance: 'no' }, null, 'no']) {
    assert.equal(mayDo(outside('trusted', jobs), read('research'), open), 'no');
    assert.equal(mayDo(outside('trusted'), read('research'), { ...open, jobs }), 'no');
  }
});

test('a change always needs a kind of work that changes something', () => {
  for (const level of ['trusted', 'untrusted']) {
    assert.equal(mayDo(outside(level, everything), change('research'), open), 'no', level);
    assert.equal(mayDo(outside(level, everything), change('finance'), open), 'no', level);
  }
  assert.equal(mayDo(outside('trusted', { write: 'no', finance: 'yes' }), change('write', 'finance'), open), 'no');
});

test('a request that touches several jobs gets the strictest answer, and says which ones to ask about', () => {
  const ai = outside('trusted');
  assert.equal(mayDo(ai, change('write'), open), 'yes');
  assert.deepEqual(jobsToAsk(ai, change('write'), open), []);
  assert.equal(mayDo(ai, change('write', 'finance'), open), 'ask');
  assert.deepEqual(jobsToAsk(ai, change('write', 'finance'), open), ['finance']);
  assert.equal(mayDo(outside('trusted', { finance: 'no' }), change('write', 'finance'), open), 'no');
  assert.deepEqual(jobsToAsk(outside('trusted', { finance: 'no' }), change('upkeep', 'finance'), open), []);
});

test('a workspace has to accept the level, and can only be stricter', () => {
  const ai = outside('trusted', { finance: 'ask' });
  for (const space of [undefined, {}, { levels: [] }, { levels: ['secure'] }, { levels: 'trusted' }]) {
    assert.equal(mayDo(ai, read('research'), space), 'no');
  }
  const levels = ['trusted'];
  assert.equal(mayDo(ai, read('finance'), { levels, jobs: { finance: 'yes' } }), 'ask');
  assert.equal(mayDo(ai, read('research'), { levels, jobs: { research: 'no' } }), 'no');
});

test('a local AI reads private notes only when that is switched on, and never writes after it has', () => {
  assert.equal(mayDo(local(), read('private'), open), 'no');
  assert.equal(mayDo(local(everything), read('private'), open), 'yes');
  assert.equal(mayDo(local(everything), change('write', 'private'), open), 'no');
  assert.equal(mayDo(local(everything), { ...change('write'), seenPrivate: false }, open), 'ask');
  for (const seenPrivate of [true, undefined, null, 'no', 0]) {
    assert.equal(mayDo(local(everything), { ...change('write'), seenPrivate }, open), 'no');
  }
});
