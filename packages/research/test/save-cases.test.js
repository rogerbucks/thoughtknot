// The save rules every copy of ThoughtKnot keeps (packages/research/spec/64-native-apps.md). They are the checks on a
// record before it is saved, and the merge of a save made from an older copy. The cases are in
// tests/fixtures/save-cases.json. The Swift core runs the same file (swift/ThoughtKnotCore), so the two cannot drift
// apart unseen. Spec section 81: test_research_app_save_cases proves research_app_save_cases.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const file = JSON.parse(read('../tests/fixtures/save-cases.json'));
const collLine = read('../src/js/02-state.js')
  .split('\n')
  .find((l) => l.startsWith('var COLL='));

/** The page's own rules, lifted out of its two integrity modules. Nothing here is a copy of them. */
const rules = (env) =>
  new Function(
    'env',
    `var window={},S=env.S,render=function(){},toast=function(){},now=function(){return env.now};
     var bkSort=function(x){return x};${collLine}
     var KEYOF={};Object.keys(COLL).forEach(function(k){KEYOF[COLL[k]]=k});
     ${read('../src/js/48-integrity.js')};${read('../src/js/48a-save-races.js')};
     return {validateRec:validateRec,mergeStale:mergeStale,COLL:COLL,KEYOF:KEYOF};`,
  )(env);

/** A case's value with its stand-ins written out: a long text, a record of many fields, a list of many words. */
const expand = (v) => {
  if (Array.isArray(v)) return v.map(expand);
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v.$repeat)) return v.$repeat[0].repeat(v.$repeat[1]);
  if (typeof v.$keys === 'number') return Object.fromEntries(Array.from({ length: v.$keys }, (_, i) => [`k${i}`, i]));
  if (typeof v.$list === 'number') return Array.from({ length: v.$list }, (_, i) => `w${i}`);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x)]));
};

/** What the page's rules answer for one case, in the words the case file uses. */
const answer = (c) => {
  const env = { S: {}, now: file.now };
  const r = rules(env);
  try {
    if (c.call === 'check') {
      env.S.writeSrc = c.source === 'you' ? '' : c.source;
      if (r.KEYOF[c.collection]) env.S[r.KEYOF[c.collection]] = c.stored ? [expand(c.stored)] : [];
      r.validateRec(c.collection, expand(c.record), c.partial);
      return { ok: true };
    }
    return { record: r.mergeStale(c.collection, expand(c.base), expand(c.stored), expand(c.mine), c.partial, c.own) };
  } catch (e) {
    if (!e.integrity) throw e;
    const named = /^Someone else changed (.+) at the same time\./.exec(e.message);
    return named ? { refused: e.integrity, fields: named[1].split(', ').sort() } : { refused: e.integrity };
  }
};

/** The cases of one kind that the page's rules answer otherwise, each with both answers. */
const wrong = (call) =>
  file.cases
    .filter((c) => c.call === call)
    .map((c) => ({ name: c.name, expected: c.expected, got: answer(c) }))
    .filter((r) => {
      try {
        assert.deepEqual(r.got, r.expected);
        return false;
      } catch {
        return true;
      }
    });

describe('the save rules, as the shared cases write them', () => {
  test('the page gives the answer of every case about the checks before a save', () => {
    assert.ok(file.cases.filter((c) => c.call === 'check').length >= 45, 'the check cases were not read');
    assert.deepEqual(wrong('check'), []);
  });

  test('the page gives the answer of every case about a save made from an older copy', () => {
    assert.ok(file.cases.filter((c) => c.call === 'merge').length >= 20, 'the merge cases were not read');
    assert.deepEqual(wrong('merge'), []);
  });

  test('the cases name the collections the page checks', () => {
    assert.deepEqual(file.collections, Object.values(rules({ S: {}, now: 0 }).COLL));
  });

  test('every case has its own name, is a check or a merge, and each kind of refusal is covered', () => {
    const names = file.cases.map((c) => `${c.call}: ${c.name}`);
    assert.equal(new Set(names).size, names.length);
    assert.deepEqual([...new Set(file.cases.map((c) => c.call))].sort(), ['check', 'merge']);
    for (const want of ['schema', 'trust', 'stale']) {
      assert.ok(
        file.cases.some((c) => c.expected.refused === want),
        want,
      );
    }
  });
});
