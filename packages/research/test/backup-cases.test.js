// What a backup file reads as, and what importing it would do (packages/research/spec/64-native-apps.md). The cases
// are in tests/fixtures/backup-cases.json. The Swift core runs the same file (swift/ThoughtKnotCore), so the two
// cannot drift apart unseen. Spec section 81: test_research_app_backup_cases proves research_app_backup_cases.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const file = JSON.parse(read('../tests/fixtures/backup-cases.json'));
const line = (path, start) =>
  read(path)
    .split('\n')
    .find((l) => l.startsWith(start));

/** The collections later modules add to the page's list, each as the module's own statement, in the order the page
 * loads them. The page's list is whole only with them: a backup file holds their records too. */
const laterLines = readdirSync(new URL('../src/js/', import.meta.url))
  .filter((name) => name.endsWith('.js'))
  .sort()
  .flatMap((name) => read(`../src/js/${name}`).match(/^COLL\.\w+ ?= ?'\w+';/gm) || []);
const later = laterLines.join('');

/** The page's own reader and planner, lifted out of its modules. Nothing here is a copy of them. The recycle bin and
 * earlier versions of a file are left to a later step, so their two readers stand empty here. */
const page = (env) =>
  new Function(
    'env',
    `var window={},S=env.S,SH=env.SH,render=function(){},toast=function(){},now=function(){return env.now};
     var bkhParse=function(b,out){return out},bkhPlan=function(){return {bad:0,rows:[],left:[]}};
     ${line('../src/js/02-state.js', 'var COLL=')}${later}
     ${line('../src/js/33-sharing.js', 'var KEYOF=')}
     ${line('../src/js/33-sharing.js', 'function pPath')}
     ${line('../src/js/33-sharing.js', 'function sPath')}
     ${line('../src/js/35-workspaces.js', 'function storePath')}
     ${read('../src/js/48-integrity.js')};
     ${read('../src/js/85-backup.js').split('/* ---------- daily snapshots')[0]};
     return {parse:bkParse,plan:bkPlan,COLL:COLL,KEYOF:KEYOF};`,
  )(env);

/** Some lines of a module, from the one that starts so. */
const lines = (path, start, count) => {
  const all = read(path).split('\n');
  const at = all.findIndex((l) => l.startsWith(start));
  return all.slice(at, at + count).join('\n');
};

/** The page's own reader of the recycle bin and earlier versions of a file, lifted out of its modules. */
const history = (env) =>
  new Function(
    'env',
    `var now=function(){return env.now};
     ${line('../src/js/02-state.js', 'var COLL=')}${later}
     ${line('../src/js/33-sharing.js', 'var KEYOF=')}
     ${line('../src/js/85-backup.js', 'function bkId')}
     ${line('../src/js/72a-bin.js', 'var BIN=')}
     ${line('../src/js/72a-bin.js', 'function binOn')}
     ${lines('../src/js/72b-versions.js', 'var VER=', 2)}
     ${line('../src/js/72b-versions.js', 'function verOn')}
     ${line('../src/js/72b-versions.js', 'function verKey')}
     ${line('../src/js/72b-versions.js', 'function verClean')}
     var BKH={sets:['bin','versions']};
     ${
       read('../src/js/85c-backup-history.js')
         .split('/* ---------- reading them back ---------- */')[1]
         .split('/* The ids the store holds now.')[0]
     };
     return bkhParse;`,
  )(env);

/** The page's reader and planner with the recycle bin and earlier versions of a file, all lifted from its modules. */
const restoring = (env) =>
  new Function(
    'env',
    `var window={},S=env.S,SH=env.SH,render=function(){},toast=function(){},now=function(){return env.now};
     ${line('../src/js/02-state.js', 'var COLL=')}${later}
     ${line('../src/js/33-sharing.js', 'var KEYOF=')}
     ${line('../src/js/33-sharing.js', 'function pPath')}
     ${line('../src/js/33-sharing.js', 'function sPath')}
     ${line('../src/js/35-workspaces.js', 'function storePath')}
     ${read('../src/js/48-integrity.js')};
     ${lines('../src/js/21za-one-store.js', 'function oneIsNote', 3)}
     ${line('../src/js/72a-bin.js', 'var BIN=')}
     ${line('../src/js/72a-bin.js', 'function binOn')}
     ${lines('../src/js/72a-bin.js', 'function binPathParts', 3)}
     ${lines('../src/js/72b-versions.js', 'var VER=', 2)}
     ${line('../src/js/72b-versions.js', 'function verOn')}
     ${line('../src/js/72b-versions.js', 'function verKey')}
     ${line('../src/js/72b-versions.js', 'function verStore')}
     ${line('../src/js/72b-versions.js', 'function verPath')}
     ${line('../src/js/72b-versions.js', 'function verClean')}
     var BKH={sets:['bin','versions']};
     ${lines('../src/js/85c-backup-history.js', 'function bkhPath', 3)}
     ${
       read('../src/js/85c-backup-history.js')
         .split('/* ---------- reading them back ---------- */')[1]
         .split('/* The ids the store holds now.')[0]
     };
     ${'/* What a restore adds' + read('../src/js/85c-backup-history.js').split('/* What a restore adds')[1].split('/* Adds the rows.')[0]};
     ${read('../src/js/85-backup.js').split('/* ---------- daily snapshots')[0]};
     return {parse:bkParse,plan:bkPlan,COLL:COLL,KEYOF:KEYOF,path:bkhPath};`,
  )(env);

/** A copy of the page's history plan, in the words the case file uses. */
const historyRow = (x) => {
  const parts = x.path.split('/');
  const id = parts.pop();
  const last = parts.pop();
  const shared = last.startsWith('shared_');
  return { set: shared ? last.slice(7) : last, home: shared ? 's' : 'p', id, data: x.data };
};

/** A case's value with its stand-in written out: a long text. */
const expand = (v) => {
  if (Array.isArray(v)) return v.map(expand);
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v.$repeat)) return v.$repeat[0].repeat(v.$repeat[1]);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x)]));
};

/** A step of the page's plan, in the words the case file uses. */
const step = (op) => {
  const parts = op.set.split('/');
  const id = parts.pop();
  const last = parts.pop();
  const shared = last.startsWith('shared_');
  return {
    collection: shared ? last.slice(7) : last,
    home: shared ? 's' : 'p',
    id,
    data: op.data,
    replaces: Boolean(op.undo.set),
  };
};

/** What the page answers for one case, in the words the case file uses. */
const answer = (c) => {
  if (c.call === 'history') {
    const out = history({ now: file.now })(expand(c.file), { bad: 0 });
    return JSON.parse(JSON.stringify({ bin: out.bin, versions: out.versions, bad: out.bad }));
  }
  const seen = !c.sharedHidden;
  const env = {
    S: { me: file.me, srcRuns: [] },
    SH: { ready: true, owner: seen, p: {}, s: {} },
    now: c.now ?? file.now,
  };
  const r = (c.call === 'restore' ? restoring : page)(env);
  for (const k of Object.keys(r.COLL)) {
    env.S[k] = [];
    env.SH.p[k] = [];
    env.SH.s[k] = [];
  }
  for (const x of c.stored || []) {
    const o = { id: x.id, ...x.data };
    env.S[r.KEYOF[x.collection]].push(o);
    env.SH[x.home][r.KEYOF[x.collection]].push(o);
  }
  try {
    const b = r.parse(c.text === undefined ? JSON.stringify(expand(c.file)) : expand(c.text));
    if (c.call === 'read') {
      const rows = Object.entries(b.collections).map(([k, v]) => [k, v.map((x) => `${x.home}:${x.id}`)]);
      return { createdAt: b.createdAt, user: b.user, bad: b.bad, rows: Object.fromEntries(rows) };
    }
    if (c.call === 'restore') {
      b.have = { bin: {}, versions: {} };
      for (const h of c.held || []) b.have[h.set][r.path(h.set, h.home, h.id)] = 1;
      for (const set of c.unread || []) b.have[set] = null;
    }
    const p = r.plan(b, false);
    const order = Object.values(r.COLL);
    const steps = p.ops.map(step).sort((a, z) => order.indexOf(a.collection) - order.indexOf(z.collection));
    const planned = { add: p.add, change: p.chg, same: p.same, bad: p.bad, steps };
    if (c.call !== 'restore') return planned;
    const h = p.hist;
    const history = { bin: h.bin, versions: h.versions, bad: h.bad, left: h.left, rows: h.rows.map(historyRow) };
    return JSON.parse(JSON.stringify({ ...planned, history }));
  } catch (e) {
    if (!e.integrity) throw e;
    return { refused: e.integrity };
  }
};

/** The cases of one kind that the page answers otherwise, each with both answers. */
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

describe('a backup file, as the shared cases write it', () => {
  test('the page reads every backup file of the cases as they say', () => {
    assert.ok(file.cases.filter((c) => c.call === 'read').length >= 20, 'the read cases were not read');
    assert.deepEqual(wrong('read'), []);
  });

  test('the page plans every import of the cases as they say', () => {
    assert.ok(file.cases.filter((c) => c.call === 'plan').length >= 15, 'the plan cases were not read');
    assert.deepEqual(wrong('plan'), []);
  });

  // test_research_app_backup_history proves research_app_backup_history.
  test('the page reads the recycle bin and the earlier versions of every case as they say', () => {
    assert.ok(file.cases.filter((c) => c.call === 'history').length >= 15, 'the history cases were not read');
    assert.deepEqual(wrong('history'), []);
  });

  // test_research_app_history_plan proves research_app_history_plan.
  test('the page plans what a restore adds to the recycle bin and the versions as every case says', () => {
    assert.ok(file.cases.filter((c) => c.call === 'restore').length >= 15, 'the restore cases were not read');
    assert.deepEqual(wrong('restore'), []);
  });

  // test_research_app_restore_every_kind proves research_app_restore_every_kind.
  test('the backup cases name the collections the page keeps', () => {
    assert.equal(laterLines.length, file.later.length, 'a module adds a collection the cases do not name');
    assert.deepEqual([...file.collections, ...file.later], Object.values(page({ S: {}, SH: {}, now: 0 }).COLL));
  });

  // test_research_app_import_write proves research_app_import_write. The Swift core writes a plan into its store
  // (swift/ThoughtKnotCore, writeImport). It rests on these three facts of the page and of the shared cases.
  test('what the import writer of the Swift core rests on still holds in the page and the cases', () => {
    const source = read('../src/js/85-backup.js');
    // a restored record carries the time of the restore, and that time is compared, so a second restore puts it back
    assert.match(source, /function bkSame\(a,b\)\{.*\['rev','updatedAt','_home','id'\]\.forEach/);
    assert.match(source, /data\.restoredAt=now\(\)/);
    // the cases hold a file with one record twice, which the writer keeps as its later copy
    const twice = file.cases.filter((c) => {
      const steps = c.expected.steps || [];
      return new Set(steps.map((s) => `${s.collection}/${s.home}/${s.id}`)).size < steps.length;
    });
    assert.ok(twice.length >= 1, 'no case plans one record twice');
    // and a record of the shared store, which the writer leaves out
    assert.ok(
      file.cases.some((c) => (c.expected.steps || []).some((s) => s.home === 's')),
      'no case plans a shared record',
    );
    const swift = read('../../../swift/ThoughtKnotCore/Sources/ThoughtKnotCore/ImportPlan.swift');
    assert.match(swift, /public func writeImport\(/);
    assert.match(swift, /guard step\.home == "p" else \{\s*leftShared \+= 1/);
  });

  test('every backup case has its own name, and a refusal, a skipped row and lost trust are each covered', () => {
    const names = file.cases.map((c) => `${c.call}: ${c.name}`);
    assert.equal(new Set(names).size, names.length);
    assert.deepEqual([...new Set(file.cases.map((c) => c.call))].sort(), ['history', 'plan', 'read', 'restore']);
    for (const call of ['read', 'plan']) {
      const of = file.cases.filter((c) => c.call === call);
      assert.ok(
        of.some((c) => c.expected.refused === 'schema'),
        call,
      );
      assert.ok(
        of.some((c) => c.expected.bad > 0),
        call,
      );
    }
    const kept = (c) => (c.expected.steps || []).map((s) => s.data.status);
    const asked = (c) => JSON.stringify(c.file || '').includes('"official"');
    assert.ok(file.cases.some((c) => asked(c) && kept(c).includes('not checked') && !kept(c).includes('official')));
    assert.ok(file.cases.some((c) => asked(c) && kept(c).includes('official')));
  });
});
