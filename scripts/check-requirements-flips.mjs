#!/usr/bin/env node
// Checks a change to the requirements graph against the graph it started from. The graph is the one source of the
// requirements, edited here in pull requests (Roger, 16 Oct 2026: no vault holds them any more). So records, links and
// comments may be added, changed and removed. What a pull request may never do is move a test back:
// - a test's status goes only forward, from planned to partial or written and from partial to written;
// - a test flipped forward must have its file;
// - a test that is partial or written is never removed. The one exception is quality/requirements-removed.json, the
//   closed list of the old editors' tests Roger took out on 25 Dec 2026. A test on it, and no other, may go;
// - a proved requirement's rule is never reworded unless a commit message or the pull request names its id (FLOW-5).
//   So no one softens a rule after its test was written without saying so.
// - when a proved rule is reworded, each written test of the old words is marked partial in that change
//   (test_record_follows_rule). That move back is the one a test may make, so a met rule is never shown for
//   words no test has proved. Partial, because the file is still there and check-requirements.mjs refuses a planned
//   test whose file exists. Planned is accepted too, for a test whose file is gone.
// This refuses exactly those, naming each one.
//
// Usage:
//   node scripts/check-requirements-flips.mjs --base-ref <commit>   the committed copy against the copy at <commit>.
//   node scripts/check-requirements-flips.mjs --merge-base-of <ref>  the committed copy against the copy at the merge base
//                                                                   of <ref> and HEAD: only the branch's own changes.
//   node scripts/check-requirements-flips.mjs --base <file>         the committed copy against a file.
//   --named <text> adds text, such as the pull request's body, to the commit messages that may name a reworded id.
//   --repo <dir> reads the copy and runs git in another repository (the tests use it).
//
// Exits 1 and lists each refused difference. A base that holds no copy (the copy is new) has nothing to compare.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRequirements, requirementsAt } from './requirements-files.mjs';
import {
  FORMER_REQUIREMENTS,
  HAS_FILE,
  REQUIREMENTS,
  TEST_STATUSES,
  filesOf,
  requirementsBlocks,
} from './check-requirements.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The closed list of tests Roger approved taking out, with the rules they proved. */
export const REMOVED_LIST = 'quality/requirements-removed.json';
const { read } = createRequire(import.meta.url)('../packages/graph-spec/src/graph-spec-check.js');
// A test whose file the repository holds, alone or as well as somewhere else.
const IN_REPO = new Set(['repo', 'both']);
// What a written test of a reworded rule may be marked, in the same change.
const REPLANNED = ['planned', 'partial'];

function parse(text, side) {
  try {
    const store = read(requirementsBlocks(text));
    const graph = store.graph(Object.keys(store.graphs)[0]);
    const name = (key) => graph.nodes.get(key)?.props.id ?? key;
    // a requirement is proved when a written test is its PROVED_BY
    const proved = new Set();
    // each requirement's written tests, by id
    /** @type {Map<string, string[]>} */
    const provers = new Map();
    // each PROVED_BY link, as 'requirement id > test id'
    const links = new Set();
    for (const [from, type, to] of graph.edges) {
      if (type !== 'PROVED_BY') continue;
      links.add(`${name(from)} > ${name(to)}`);
      if (graph.nodes.get(to)?.props.status === 'written') {
        proved.add(name(from));
        provers.set(name(from), [...(provers.get(name(from)) ?? []), name(to)]);
      }
    }
    return {
      graph: { nodes: new Map([...graph.nodes].map(([key, n]) => [name(key), n])), proved, provers, links },
    };
  } catch (e) {
    const at = e.line === undefined ? '' : ` at line ${e.line}`;
    return { problem: { kind: 'unreadable', id: side, message: `the ${side} copy cannot be read${at}: ${e.message}` } };
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The problems with the file of a partial or written test. One is a file the repository lacks. Another is a test that
 * moved out of the repository, which would leave it with no file. `verb` says what the test is, for the message.
 */
function fileProblems(id, was, now, exists, verb) {
  if (!HAS_FILE.includes(now.props.status)) return [];
  if (!IN_REPO.has(now.props.where)) {
    if (!IN_REPO.has(was.props.where)) return [];
    return [
      {
        kind: 'missing-file',
        id,
        message: `${id}: ${verb}, but it moved from ${was.props.where} to ${now.props.where}, so the repository holds no file for it. Keep its file in the repository, or move the test back`,
      },
    ];
  }
  const files = filesOf(now.props.file);
  const missing = files.filter((f) => !exists(f));
  if (!missing.length && files.length) return [];
  return [
    {
      kind: 'missing-file',
      id,
      message: `${id}: ${verb}, but the repository has no ${missing.join(', ') || 'file named for it'}`,
    },
  ];
}

/** The problems with one record present in both copies: a test moved back, or flipped forward without its file. */
function recordProblems(id, was, now, exists, replanned) {
  const problems = [];
  const isTest = was.labels.has('Test') && now.labels.has('Test');
  if (same(was.props.status, now.props.status)) {
    // a written test whose place or file changed must still have its file (the loophole of a moved where or file)
    if (isTest && (!same(was.props.where, now.props.where) || !same(was.props.file, now.props.file)))
      problems.push(...fileProblems(id, was, now, exists, `is ${now.props.status}`));
    return problems;
  }
  const from = TEST_STATUSES.indexOf(was.props.status);
  const to = TEST_STATUSES.indexOf(now.props.status);
  if (isTest && (from === -1 || to === -1)) {
    problems.push({
      kind: 'field',
      id,
      message: `${id}: status went from ${JSON.stringify(was.props.status)} to ${JSON.stringify(now.props.status)}, which is not planned, partial or written`,
    });
    return problems;
  }
  if (!isTest) {
    if (from !== -1 && to !== -1)
      problems.push({
        kind: 'not-a-test',
        id,
        message: `${id}: is not a test, so it has no status to flip`,
      });
    return problems;
  }
  if (to < from && !(replanned.has(id) && REPLANNED.includes(now.props.status)))
    problems.push({
      kind: 'flip-back',
      id,
      message: `${id}: status went from ${was.props.status} to ${now.props.status}: a test only moves forward, from planned to partial or written, and from partial to written`,
    });
  else problems.push(...fileProblems(id, was, now, exists, `flipped to ${now.props.status}`));
  return problems;
}

/** Whether a changed path is one of the files a test names; a name ending in a slash is a folder of tests. */
const touches = (files, changed) =>
  files.some((f) => [...changed].some((c) => (f.endsWith('/') ? c.startsWith(f) : c === f)));

/** The finished waves of a plan: those whose gating requirements are all proved. `proved` and `level` read the base. */
function finishedWaves(plan, proved, levelOf) {
  return plan.waves.filter((w) => {
    const ids = w.workstreams.flatMap((k) => plan.workstreams[k]?.requirements ?? []);
    const gating = ids.filter((r) => [undefined, 'must'].includes(levelOf(r)));
    const decided = gating.length ? gating : ids;
    return decided.length > 0 && decided.every((r) => proved.has(r));
  });
}

/**
 * The differences between two copies of the requirements that a pull request may not make, each as {kind, id,
 * message}. The kinds are:
 * - unreadable;
 * - flip-back: a test's status moved back;
 * - not-a-test: a status flipped on a record that is not a test;
 * - missing-file: a test flipped to partial or written whose file the repository does not hold;
 * - removed: a test that was partial or written taken out. One in `retired` may go;
 * - reworded: a proved requirement whose rule changed, and whose id `named` (the commit messages, the pull request body)
 *   does not hold as a word;
 * - still-proving: a test still written that proved a reworded rule's old words. It must be marked partial (or
 *   planned) in the same change, and that move back is accepted (test_record_follows_rule).
 * - no-evidence: a test flipped to written, or newly named by a PROVED_BY link while written, none of whose files is
 *   part of the change. Only where `changed`, the set of paths the change touches, is given;
 * - reopens-wave: a reworded rule that sits in a finished wave of `plan`, so the wave is reopened. The plan is
 *   {waves, workstreams}, as in waves.json and workstreams.json. The rule belongs in a current workstream.
 * A rule is reworded when its words or its level (must, should, may) change.
 * Empty for every other change: records, links and comments added, changed or removed, and tests moved forward with
 * their files. exists(path) says whether the repository holds a repo-relative path.
 */
export function refusedChanges(
  baseText,
  headText,
  { exists = (rel) => existsSync(join(ROOT, rel)), named = '', changed = null, plan = null, retired = [] } = {},
) {
  const base = parse(baseText, 'base');
  const head = parse(headText, 'head');
  if (base.problem || head.problem) return [base.problem, head.problem].filter(Boolean);

  const was = base.graph.nodes;
  const now = head.graph.nodes;
  const problems = [];
  // the proved requirements whose words changed, and the written tests that proved the old words
  const reworded = [...base.graph.proved].filter((id) => {
    const after = now.get(id)?.props;
    const before = was.get(id)?.props;
    return after?.rule !== undefined && (!same(before?.rule, after.rule) || !same(before?.level, after.level));
  });
  const replanned = new Set(reworded.flatMap((id) => base.graph.provers.get(id) ?? []));
  const mayGo = new Set(retired);
  for (const [id, record] of was)
    if (!now.has(id) && record.labels.has('Test') && HAS_FILE.includes(record.props.status) && !mayGo.has(id))
      problems.push({
        kind: 'removed',
        id,
        message: `${id}: a ${record.props.status} test was removed: a test only moves forward, so it stays`,
      });
  for (const [id, record] of now)
    if (was.has(id)) problems.push(...recordProblems(id, was.get(id), record, exists, replanned));
  const says = (id) => new RegExp(`(^|[^\\w])${id}($|[^\\w])`).test(named);
  for (const id of reworded) {
    for (const t of base.graph.provers.get(id) ?? [])
      if (now.get(t)?.props.status === 'written')
        problems.push({
          kind: 'still-proving',
          id: t,
          message: `${t}: still ${now.get(t)?.props.status}, though the rule it proved, ${id}, was reworded. Mark it partial in the same change, so a met rule is never shown for words no test has proved`,
        });
    if (!says(id))
      problems.push({
        kind: 'reworded',
        id,
        message: `${id}: its rule was reworded, and a written test proves it. Name ${id} in a commit message or the pull request body, so the change is said`,
      });
  }
  if (changed) {
    const flagged = new Set();
    const lacks = (id, why) => {
      const props = now.get(id)?.props;
      if (flagged.has(id) || props?.status !== 'written' || !IN_REPO.has(props.where)) return;
      if (touches(filesOf(props.file), changed)) return;
      flagged.add(id);
      problems.push({
        kind: 'no-evidence',
        id,
        message: `${id}: ${why}, but none of its files is part of this change. Change the test file in the same pull request, so a written test is never shown with no evidence`,
      });
    };
    for (const [id, record] of now)
      if (was.has(id) && record.labels.has('Test') && was.get(id).props.status !== record.props.status)
        lacks(id, `flipped from ${was.get(id).props.status} to written`);
    for (const link of head.graph.links)
      if (!base.graph.links.has(link)) {
        const [req, test] = link.split(' > ');
        lacks(test, `now proves ${req}`);
      }
  }
  if (plan) {
    const finished = finishedWaves(plan, base.graph.proved, (r) => was.get(r)?.props.level);
    for (const id of reworded) {
      const home = finished.find((w) => w.workstreams.some((k) => plan.workstreams[k]?.requirements?.includes(id)));
      if (home)
        problems.push({
          kind: 'reopens-wave',
          id,
          message: `${id}: its rule was reworded, and it sits in ${home.title}, a finished wave, so the change reopens that wave. Move ${id} to a current workstream in requirements/workstreams.json, so a finished wave stays finished`,
        });
    }
  }
  return problems;
}

/** The messages of the commits the branch adds, so the id of a reworded requirement may be named in any of them. */
function repoMessages(repo, args, value) {
  const flag = ['--base-ref', '--merge-base-of'].find((f) => args.includes(f));
  if (!flag) return '';
  try {
    const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const base = flag === '--merge-base-of' ? git('merge-base', value(flag), 'HEAD').trim() : value(flag);
    return git('log', '--format=%B', `${base}..HEAD`);
  } catch {
    return '';
  }
}

function main(args) {
  const value = (flag) => args[args.indexOf(flag) + 1];
  const repo = args.includes('--repo') ? value('--repo') : ROOT;
  const head = readRequirements(repo);
  let base;
  // the files the change touches, where the base is a commit; a base file gives none, so no evidence is asked for
  let changed = null;
  if (args.includes('--base-ref') || args.includes('--merge-base-of')) {
    const flag = args.includes('--base-ref') ? '--base-ref' : '--merge-base-of';
    let ref = value(flag);
    if (!ref || ref.startsWith('-')) {
      console.error(`${flag} needs a commit, such as ${flag} origin/main`);
      return 2;
    }
    const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      // the merge base of the ref and HEAD, so a change the ref gained after the branch point is not read as a revert
      if (flag === '--merge-base-of') ref = git('merge-base', ref, 'HEAD').trim();
      // the commit must resolve; only a commit that holds no copy has nothing to compare
      git('rev-parse', '--verify', '--quiet', `${ref}^{tree}`);
      // a base from before the split holds the one note, and one from before that the graph file
      base = requirementsAt(git, ref);
      if (base === null) {
        console.log(`${REQUIREMENTS}: not in the base, so nothing to compare`);
        return 0;
      }
      changed = new Set(git('diff', '--name-only', '--no-renames', ref).split('\n').filter(Boolean));
    } catch (e) {
      console.error(`cannot read ${REQUIREMENTS} at ${ref}: ${String(e.stderr || e.message).trim()}`);
      return 2;
    }
  } else if (args.includes('--base')) {
    try {
      base = readFileSync(value('--base') ?? '', 'utf8');
    } catch (e) {
      console.error(`cannot read the base file: ${e.message}`);
      return 2;
    }
  } else {
    console.error('needs --base-ref <commit> or --base <file>');
    return 2;
  }
  const named = [args.includes('--named') ? value('--named') : '', repoMessages(repo, args, value)].join('\n');
  const json = (rel) => {
    try {
      return JSON.parse(readFileSync(join(repo, rel), 'utf8'));
    } catch {
      return null;
    }
  };
  const [waves, workstreams] = [json('requirements/waves.json'), json('requirements/workstreams.json')];
  const plan = waves?.waves && workstreams ? { waves: waves.waves, workstreams } : null;
  const retired = json(REMOVED_LIST)?.tests ?? [];
  const problems = refusedChanges(base, head, { named, changed, plan, retired });
  for (const p of problems) console.log(`${p.kind}: ${p.message}`);
  if (!problems.length) console.log(`${REQUIREMENTS}: no test moved back or lost`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
