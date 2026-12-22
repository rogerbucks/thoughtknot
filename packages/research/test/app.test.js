// The research app's own checks (packages/research). The built page is generated, never committed. The standard, the app
// and the board must agree (rebuild.py --check), and the generator's unit tests must pass. Each browser scenario in
// tests/ must print what tests/expected/ holds. The scenarios drive the built page over a mock of the artifact
// runtime (tests/mock.js). They run in the Chrome that THOUGHTKNOT_CHROME names, or the first one on the PATH.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build, ensureBuilt, appDocs, docText, claimNumbers, numberRegistry, appScript } from '../build.mjs';
import { Linter } from 'eslint';
import globals from 'globals';
import { findChrome } from '../../../scripts/chrome.mjs';
import { chromium } from 'playwright-core';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCENARIOS = join(HERE, 'tests');

/** A scenario's printout with what changes from run to run (trailing spaces, times, generated ids) made constant. */
export const steady = (out) =>
  out
    .replace(/[ \t]+$/gm, '')
    .replace(/\d{13}/g, 'TIME')
    .replace(/(?<![0-9a-z])(?=[a-z]*\d)(?=\d*[a-z])[0-9a-z]{10}(?![0-9a-z])/g, 'ID');

// Spec section 81. test_research_app_build proves research_app_one_file and research_app_standard_kept.
// test_research_app_scenarios proves research_app_scenarios. test_research_app_claude_skill proves
// research_app_claude_skill. test_research_app_own_requirements proves research_app_own_requirements.
// test_research_app_spec_standalone proves research_app_spec_standalone.
// test_research_app_desktop proves research_app_desktop.
describe('the research app', () => {
  // The accessible PDF loads its fonts and shaper from the folder beside its page (spec/33), never another site.
  test('the PDF module fetches only its own pdf/ folder', () => {
    const calls = readFileSync(join(HERE, 'src', 'js', '34c-pdf.js'), 'utf8').match(/fetch\([^)]*\)/g) ?? [];
    assert.deepEqual(calls, ["fetch('pdf/'+name)"]);
  });

  test('app/index.html is generated, not committed, and is what src/ builds', () => {
    const tracked = execFileSync('git', ['ls-files', '--', 'app/index.html'], { cwd: HERE, encoding: 'utf8' });
    assert.equal(tracked.trim(), '', 'app/index.html is generated: git rm --cached it');
    const page = readFileSync(ensureBuilt(), 'utf8');
    assert.equal(page, build(), 'the same sources build the same page');
    assert.doesNotMatch(page, /<script[^>]*\ssrc=/i, 'one page: no script is loaded from elsewhere');
  });

  test('the standard, the app and the board agree (rebuild.py --check)', () => {
    ensureBuilt();
    execFileSync('python3', [join(HERE, 'rebuild.py'), '--check'], { stdio: 'pipe' });
  });

  test('a Markdown table cell escapes a backslash before a pipe, so a cell cannot end early', () => {
    const src = readFileSync(join(HERE, 'src/js/34-export.js'), 'utf8');
    const def = /function xCell\(t\)\{.*?\}(?=\n|function )/.exec(src)?.[0];
    assert.ok(def, '34-export.js defines xCell');
    const xCell = new Function(`${def}; return xCell;`)();
    assert.equal(xCell('a|b'), 'a\\|b');
    assert.equal(xCell('a\\|b'), 'a\\\\\\|b');
    assert.equal(xCell('one\ntwo'), 'one two');
  });
  test('the Claude skill names every collection the app saves, the private store and every field of a capture', () => {
    const skill = readFileSync(join(HERE, 'skill/thoughtknot-research/SKILL.md'), 'utf8');
    const js = readdirSync(join(HERE, 'src/js'))
      .map((f) => readFileSync(join(HERE, 'src/js', f), 'utf8'))
      .join('\n');
    const coll = /var COLL=\{([^}]*)\}/.exec(js)[1];
    const names = [...coll.matchAll(/:'([a-z]+)'/g), ...js.matchAll(/COLL\.[a-z]+='([a-z]+)'/g)].map((m) => m[1]);
    assert.ok(names.includes('captures'), 'the app saves captures');
    for (const n of names) assert.match(skill, new RegExp(`^\\| ${n} \\|`, 'm'), `the skill names ${n}`);
    assert.match(js, /'data\/users\/'\+S\.me\+'\/rb\/'\+c/, 'the app keeps private records where the skill says');
    assert.ok(skill.includes('data/users/<user id>/rb/captures/<new id>'));
    for (const field of ['topic', 'text', 'via', 'by', 'state', 'createdAt'])
      assert.match(skill, new RegExp(`"${field}":`), `a capture has ${field}`);
    assert.match(skill, /"state": "new"/);
    assert.match(skill, /"by": "claude"/);
    assert.match(skill, /Never mark anything official/);
  });
  test('the app shows its own requirements with their tests, status and where to propose a change', () => {
    const dir = join(HERE, '../../requirements/editor');
    const reqs = readdirSync(dir)
      .map((n) => readFileSync(join(dir, n), 'utf8'))
      .join('\n');
    const ids = [...reqs.matchAll(/^\((\w+):Requirement \{section: '81'/gm)].map((m) => m[1]);
    assert.ok(ids.length >= 5, 'section 81 has its requirements');
    const doc = JSON.parse(appDocs()).find((d) => d.path === 'REQUIREMENTS.md');
    assert.ok(doc, 'the app docs carry REQUIREMENTS.md');
    for (const id of ids)
      assert.match(doc.text, new RegExp(`^\\| \`${id}\` \\| (must|should|may) \\| .+ \\| \`test_`, 'm'), id);
    assert.match(doc.text, /\| written \|$/m);
    assert.ok(
      /https:\/\/github\.com\/rogerbucks\/thoughtknot\/edit\/main\/requirements\/editor\/81-[\w-]+\.md/.test(doc.text),
    );
    assert.match(readFileSync(join(HERE, 'src/js/46-docs.js'), 'utf8'), /'REQUIREMENTS\.md':'Requirements'/);
  });
  test('the spec stands alone: no work streams, source modules, repository paths or pull requests', () => {
    const files = [
      'SPEC.md',
      ...readdirSync(join(HERE, 'spec'))
        .filter((f) => f.endsWith('.md'))
        .map((f) => 'spec/' + f),
      ...readdirSync(join(HERE, 'spec/09-tests')).map((f) => 'spec/09-tests/' + f),
    ];
    const banned = [
      [/\bstreams? [A-Z]\b/, 'a work-stream letter'],
      [/\b\d\d-[a-z][a-z-]*(\.js|`)/, 'a source module'],
      [/\b(src|tests?|apps|packages)\/|\b(BACKLOG|DEVELOPING)\.md|check_spec|build\.(py|mjs)/, 'a repository path'],
      [/\bPR #?\d+|pull request #?\d+/i, 'a pull request'],
    ];
    const found = [];
    for (const f of files) {
      readFileSync(join(HERE, f), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const [re, what] of banned) if (re.test(line)) found.push(`${f}:${i + 1} names ${what}`);
        });
    }
    assert.deepEqual(found, []);
  });

  test('each spec area and each test is its own file, so parallel work never edits a shared table', () => {
    const spec = readdirSync(join(HERE, 'spec')).filter((f) => f.endsWith('.md'));
    const nums = spec.map((f) => f.slice(0, 2));
    assert.deepEqual(
      nums.filter((n, i) => nums.indexOf(n) !== i),
      [],
      'no two spec files share a number',
    );
    const index = docText('SPEC.md');
    for (const f of spec) {
      assert.match(readFileSync(join(HERE, 'spec', f), 'utf8'), /^---\ncovers: ".+"\n---\n/, `${f} starts with covers`);
      assert.ok(index.includes(`](spec/${f}) | `), `the index lists ${f}`);
    }
    assert.doesNotMatch(readFileSync(join(HERE, 'SPEC.md'), 'utf8'), /^\| \d\d \|/m, 'SPEC.md keeps no hand-made rows');
    const scenarios = readdirSync(SCENARIOS)
      .filter((f) => f.endsWith('.cjs') && f !== 'pw.cjs')
      .map((f) => f.slice(0, -4));
    const proofs = readdirSync(join(HERE, 'spec/09-tests')).map((f) => f.replace(/\.md$/, ''));
    assert.deepEqual(proofs.sort(), scenarios.sort(), 'one proof file per browser scenario');
    const tests = docText('spec/09-acceptance-tests.md');
    for (const n of scenarios) assert.match(tests, new RegExp(`^\\| ${n} \\| .+ \\|$`, 'm'), n);
  });

  test('no two source modules share a number, so their load order is never left to chance', () => {
    const nums = readdirSync(join(HERE, 'src/js')).map((f) => /^(\d\d[a-z]{0,2})-/.exec(f)?.[1] ?? f);
    assert.deepEqual(
      nums.filter((n, i) => nums.indexOf(n) !== i),
      [],
    );
  });

  test('each module has its own claim file, and no two claims share a number', () => {
    const claims = readdirSync(join(HERE, 'numbers')).map((f) => f.replace(/\.md$/, ''));
    const taken = claims.flatMap(claimNumbers);
    assert.deepEqual(
      taken.filter((n, i) => taken.indexOf(n) !== i),
      [],
      'no number is claimed twice',
    );
    const mods = readdirSync(join(HERE, 'src/js'))
      .map((f) => /^(\d\d[a-z]{0,2})-/.exec(f)?.[1])
      .filter(Boolean);
    assert.deepEqual(
      mods.filter((n) => !taken.includes(n)),
      [],
      'every module has a claim',
    );
    for (const id of claims) {
      const t = readFileSync(join(HERE, 'numbers', `${id}.md`), 'utf8');
      assert.match(t, /^---\nspec: "(\d\d)?"\nstatus: (claimed|open PR)\n---\n\n\S/, `${id} has spec, status and text`);
    }
    assert.match(docText('DEVELOPING.md'), /^\| 85 \| Backup and restore \| 18 \| merged \| [^|]* \|$/m);
    assert.doesNotMatch(readFileSync(join(HERE, 'DEVELOPING.md'), 'utf8'), /^\| \d\d[a-z]{0,2} \|/m);
    assert.equal(numberRegistry().split('\n').length, claims.length + 2);
    assert.match(
      numberRegistry(),
      /^\| 45 \| .* \| merged \| [^|]*commentsUI[^|]* \|$/m,
      'Takes over lists wrapped names',
    );
  });

  test('the joined app declares each name once and uses no undeclared names', () => {
    // every module shares one closure, so a second declaration of a name silently replaces the first everywhere
    const config = {
      languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser } },
      rules: { 'no-redeclare': 'error', 'no-undef': 'error', 'no-dupe-keys': 'error' },
    };
    const js = appScript();
    const starts = [];
    let line = 1;
    for (const f of readdirSync(join(HERE, 'src/js'))
      .filter((x) => x.endsWith('.js'))
      .sort()) {
      starts.push([line, f]);
      line += readFileSync(join(HERE, 'src/js', f), 'utf8')
        .replace(/\n+$/, '')
        .split('\n').length;
    }
    const where = (n) => {
      const [first, f] = starts.filter(([l]) => l <= n).pop();
      return `${f}:${n - first + 1}`;
    };
    const found = new Linter().verify(js, config).map((m) => `${where(m.line)} ${m.message}`);
    assert.deepEqual(found, []);
  });

  test('the desktop app asks only for shortcuts and the menu bar, and captures on Alt+Shift+N', () => {
    const page = build();
    const tag = /<script type="application\/json" id="claude-artifacts-manifest">(.*?)<\/script>/.exec(page);
    assert.ok(tag, 'the page has a claude-artifacts-manifest tag');
    assert.deepEqual(JSON.parse(tag[1]).permissions.sort(), ['menu-bar', 'shortcuts']);
    const src = readFileSync(join(HERE, 'src/js/79-desktop.js'), 'utf8');
    assert.match(src, /var DESK_KEY='Alt\+Shift\+N';/);
  });

  test('the Obsidian sync core runs on its own, so the Obsidian plugin can load the same file', () => {
    const src = readFileSync(join(HERE, 'src/js/80-vault-core.js'), 'utf8');
    const vt = new Function(`${src}; return { vtNote, vtRead, vtMerge, vtHash, vtFields, vtZip, vtCrc };`)();
    const rec = {
      name: 'Access control',
      kind: 'term',
      aka: ['AC'],
      definition: 'Who may use what.',
      props: { tier: 2 },
    };
    const note = vt.vtNote(rec, {
      id: 'i1',
      ws: 't1',
      status: 'official',
      links: [{ label: 'depends on', name: 'NIST' }],
    });
    const back = vt.vtRead(note);
    assert.deepEqual(back.fields, vt.vtFields(rec), 'a note reads back as the record it was written from');
    assert.equal(back.sync, vt.vtHash(vt.vtFields(rec)));
    assert.deepEqual(back.links, [{ label: 'depends on', name: 'NIST' }]);
    // Obsidian's property editor rewrites a list as a block and drops the quotes; the values still read the same.
    const edited = note
      .replace('aliases: ["AC"]', 'aliases:\n  - AC\n  - Access')
      .replace('name: "Access control"', 'name: Access control');
    assert.deepEqual(vt.vtRead(edited).fields.aka, ['AC', 'Access']);
    assert.equal(vt.vtRead(edited).fields.name, 'Access control');
    assert.equal(vt.vtRead('# no id here'), null);
    const base = vt.vtFields(rec);
    const app = vt.vtFields({ ...rec, definition: 'App wording.' });
    const vault = vt.vtFields({ ...rec, owner: 'NIST', props: { tier: 3 } });
    assert.deepEqual(vt.vtMerge(base, app, vault), { take: { owner: 'NIST', 'props.tier': 3 }, clash: {} });
    assert.deepEqual(vt.vtMerge(base, app, { ...vault, definition: 'Vault wording.' }).clash, {
      definition: 'Vault wording.',
    });
    assert.deepEqual(vt.vtMerge(null, app, vault).take, {}, 'with no known base every difference is a clash');
    assert.equal(vt.vtCrc(new TextEncoder().encode('hello')), 0x3610a686);
    const zip = vt.vtZip([{ path: 'a.md', text: 'x' }]);
    assert.deepEqual([...zip.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  });
  test('named sharing builds each copy and checks each change on its own (spec/37)', () => {
    const src = readFileSync(join(HERE, 'src/js/33a-grants.js'), 'utf8');
    const ns = new Function(`${src}; return { nsProject, nsCheckOp, nsCan, NS_RULES };`)();
    const g = { id: 'g1', person: 'u2', ws: 't1', role: 'editor', client: 'c1' };
    const cands = [
      { c: 'topics', o: { id: 't1', name: 'W', instance: { url: 'https://x' } } },
      { c: 'items', o: { id: 'a', topic: 't1', name: 'A', status: 'official', vault: { path: 'p' } } },
      { c: 'items', o: { id: 'h', topic: 't1', name: 'Held' } },
      { c: 'items', o: { id: 'o', topic: 't2', name: 'Other client' } },
      { c: 'relations', o: { id: 'r', topic: 't1', from: 'a', to: 'z' } },
      { c: 'pages', o: { id: 'p1', topic: 't1', name: '.Plan' } },
      { c: 'plans', o: { id: 'pl', topic: 't1', action: 'x' } },
    ];
    const pr = ns.nsProject(g, cands, { held: (c, o) => o.id === 'h' });
    const by = Object.fromEntries(pr.docs.map((d) => [d.c + '/' + d.id, d.data]));
    assert.deepEqual(Object.keys(by).sort(), ['items/a', 'items/z', 'relations/r', 'topics/t1']);
    assert.equal(by['topics/t1'].instance, undefined, 'a copy link never goes');
    assert.equal(by['items/a'].vault, undefined, 'a vault path never goes');
    assert.deepEqual(by['items/z'], {
      topic: 't1',
      name: 'Private item',
      kind: 'locked',
      locked: true,
      status: 'not checked',
    });
    assert.deepEqual([pr.held, pr.internal, pr.walled, pr.locked], [1, 2, 1, 1]);
    const have = by;
    const ok = (op, gr = g) => ns.nsCheckOp({ grant: 'g1', at: 5, ...op }, gr, have);
    assert.deepEqual(ok({ kind: 'edit', c: 'items', id: 'a', fields: { name: 'B', rev: 9, uid: 'x' } }).data, {
      name: 'B',
      status: 'not checked',
    });
    assert.match(ok({ kind: 'edit', c: 'items', id: 'a', fields: { status: 'official' } }).why, /trust label/);
    assert.match(ok({ kind: 'edit', c: 'items', id: 'a', fields: { verifiedAt: 1 } }).why, /cannot set: verifiedAt/);
    assert.match(ok({ kind: 'edit', c: 'items', id: 'z', fields: { name: 'mine' } }).why, /private/);
    assert.match(ok({ kind: 'add', c: 'relations', id: 'n', fields: { from: 'a', to: 'z' } }).why, /outside the share/);
    assert.match(ok({ kind: 'edit', c: 'topics', id: 't1', fields: { name: 'X' } }).why, /cannot be changed/);
    assert.match(ok({ kind: 'edit', c: 'items', id: 'a', fields: { name: 'X' }, grant: 'g2' }).why, /another share/);
    const viewer = { ...g, role: 'viewer' },
      commenter = { ...g, role: 'commenter' };
    assert.match(
      ok({ kind: 'add', c: 'comments', id: 'c1', fields: { text: 'hi', target: 'a' } }, viewer).why,
      /only view/,
    );
    const cm = ok({ kind: 'add', c: 'comments', id: 'c1', fields: { text: 'hi', target: 'a', uid: 'u9' } }, commenter);
    assert.deepEqual(cm.data, { text: 'hi', target: 'a', topic: 't1', uid: 'u2', by: 'u2', createdAt: 5 });
    assert.match(ok({ kind: 'edit', c: 'items', id: 'a', fields: { name: 'X' } }, commenter).why, /only comment/);
    assert.match(ok({ kind: 'approve', c: 'items', id: 'a' }).why, /vocabulary owner/);
    assert.deepEqual(ok({ kind: 'approve', c: 'items', id: 'a' }, { ...g, role: 'owner' }).data, {
      vocabApproved: { by: 'u2', at: 5 },
    });
    assert.throws(() => ns.nsProject({ ...g, person: '' }, cands), /name a person/);
    assert.equal(ns.nsCan('commenter', 'edit'), false);
    assert.deepEqual(
      ns.NS_RULES[0],
      { path: '', read: 'admin', write: 'admin' },
      'nobody below Editor reads the shared area',
    );
  });
  test("the board generator's unit tests pass", () => {
    execFileSync('python3', ['-m', 'unittest', '-q', 'test_rebuild'], { cwd: join(HERE, 'test'), stdio: 'pipe' });
  });
});

test('the page carries its own screen fonts and loads no font or style from elsewhere', () => {
  const page = build();
  assert.doesNotMatch(page, /<link\b[^>]*\bhref="https?:/i, 'no stylesheet or font link to another site');
  assert.doesNotMatch(page, /@import\s+url\(\s*["']?https?:/i, 'no CSS import from another site');
  const pins = JSON.parse(readFileSync(join(HERE, 'ui-fonts.json'), 'utf8'));
  for (const f of pins.fonts)
    for (const w of f.weights) {
      const file = readFileSync(join(HERE, 'src', 'fonts', `${f.id}-${w}.ttf`)).toString('base64');
      assert.ok(page.includes(`font-family:"${f.family}";font-weight:${w};`), `${f.family} ${w} is declared`);
      assert.ok(page.includes(file), `${f.id}-${w}.ttf is inside the page`);
    }
});

test('no scenario waits a fixed time: each waits on a condition, or on settle', () => {
  const fixed = readdirSync(SCENARIOS)
    .filter((f) => f.endsWith('.cjs') && f !== 'pw.cjs')
    .flatMap((f) =>
      readFileSync(join(SCENARIOS, f), 'utf8')
        .split('\n')
        .map((l, i) => [f, i + 1, l])
        .filter(([, , l]) => /\bwaitForTimeout\s*\(|\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(l))
        .map(([f, n]) => `${f}:${n}`),
    );
  assert.deepEqual(fixed, [], 'wait on a selector, a store value or settle(page), never a fixed time');
});

// Scenarios test the interface people get. The classic-layout list only shrinks, as each scenario moves over.
test('scenarios run on the default interface, and the classic-layout list only shrinks', () => {
  const classic = JSON.parse(readFileSync(join(HERE, 'tests/classic-ui.json'), 'utf8'));
  const known = readdirSync(join(HERE, 'tests')).filter((f) => f.endsWith('.cjs'));
  assert.deepEqual(
    classic.filter((n) => !known.includes(n + '.cjs')),
    [],
    'classic-ui.json names a missing scenario',
  );
  assert.ok(classic.length <= 37, 'classic-ui.json grew: write a new scenario for the default interface');
  assert.match(
    readFileSync(join(HERE, 'tests/mock.js'), 'utf8'),
    /if \(window\.__classicUi && !window\.__appDefault && /,
    'only listed scenarios start classic',
  );
});

test('views and Claude tools are added through the registry, never by editing a shared list', () => {
  const shared = readdirSync(join(HERE, 'src/js'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('10a-'))
    .flatMap((f) =>
      readFileSync(join(HERE, 'src/js', f), 'utf8')
        .split('\n')
        .map((l, i) => [f, i + 1, l])
        .filter(([, , l]) =>
          /\bVIEWNAMES\.push\s*\(|\b(chatTools|viewLabel)\s*=\s*function\b|\bPMODE_VIEW\.\w+\s*=|\bPMODES\s*=/.test(l),
        )
        .map(([f, n]) => `${f}:${n}`),
    );
  assert.deepEqual(shared, [], 'use regView, regPlanView, regTool or editTool');
});

// Styles live in src/css, one file per area or module. The style tags still made in code may only go away.
test('nothing is held back: no "show more" button, no "and N more", and no list cut short (spec/30)', () => {
  // Use growList or capRows (10b-long-lists.js): the list shows everything and draws the rest as the person scrolls.
  // These modules are being changed by other open work. Take a name off once its list grows by itself; never add one.
  const WAITING = ['55c-matrix-tray.js', '89zb-browse.js', '89zc-browse-panel.js'];
  const banned = [
    [/\b(?:show|load|view|see) (?:more|all (?:'|\d)|the rest|the next)\b/i, 'a button for the rest'],
    [/\+ ?['"`] ?more(?: (?:not|are|left|hidden)\b[^'"`]*)?[.)]?['"`]/i, 'a count of what is missing'],
    [
      /\bshowing the first\b|\b(?:rows|items|notes|things) not shown\b|['"`][^'"`]*\(?['"`] ?\+ ?\w+ ?\+ ?['"`] not shown/i,
      'a list cut short',
    ],
    [
      /\.slice\(0, ?(?:[1-9]\d+|[4-9]|[A-Z][A-Z_]+)\) ?\.map\(function ?\(\w+(?:, ?\w+)?\) ?\{ ?return h\(/,
      'a list cut short in silence',
    ],
    [/\b(?:ctxRow|ctxList|growList|capRows|fullList)\((?:[^()]|\([^()]*\))*?\.slice\(0/, 'a list cut short in silence'],
  ];
  const found = [];
  for (const f of readdirSync(join(HERE, 'src/js')).filter((f) => !WAITING.includes(f))) {
    const code = readFileSync(join(HERE, 'src/js', f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, ' ')
      .replace(/\s+/g, ' ');
    for (const [re, what] of banned) {
      const m = re.exec(code);
      if (m) found.push(`${f}: ${what}: ${code.slice(Math.max(0, m.index - 40), m.index + 60)}`);
    }
  }
  assert.deepEqual(found, []);
});

test('styles live in src/css, and no new module makes its own style tag', () => {
  const OLD_STYLE_TAGS = [
    '37-box-edit.js',
    '44b-search-marks.js',
    '77-rich-edit.js',
    '78-rich-views.js',
    '86b-reader.js',
    '89e-ui-kit.js',
    '89g-ui-nav-2.js',
    '89l-ui-board-5.js',
    '89o-ui-ask-3.js',
  ];
  const tags = readdirSync(join(HERE, 'src/js')).filter((f) =>
    /createElement\('style'\)|\bh\('style'/.test(readFileSync(join(HERE, 'src/js', f), 'utf8')),
  );
  assert.deepEqual(
    tags.filter((f) => !OLD_STYLE_TAGS.includes(f)),
    [],
    'put the styles in src/css/NN-name.css instead',
  );
  assert.equal(existsSync(join(HERE, 'src/styles.css')), false, 'styles.css moved to src/css');
  const shell = readFileSync(join(HERE, 'src/shell.html'), 'utf8');
  assert.deepEqual(shell.match(/<style>/g), ['<style>'], 'the shell holds only the marker the build fills');
  assert.ok(readdirSync(join(HERE, 'src/css')).every((f) => /^\d\d[a-z]?-[\w-]+\.css$/.test(f)));
});

const run = promisify(execFile);
// Each scenario drives its own page over its own mock store, so they run side by side, on half the cores by default.
// THOUGHTKNOT_RESEARCH_SLOTS sets how many run at once. The default is half the cores, as other test files share them.
const SLOTS = Math.max(1, Number(process.env.THOUGHTKNOT_RESEARCH_SLOTS) || Math.floor(availableParallelism() / 2));

describe('the research app in a real browser', { concurrency: SLOTS }, () => {
  ensureBuilt();
  let chrome, why;
  try {
    chrome = findChrome(process.env.THOUGHTKNOT_CHROME);
  } catch {
    why = 'no Chrome found here (set THOUGHTKNOT_CHROME): the scenarios run in CI';
    if (process.env.GITHUB_ACTIONS) throw new Error('CI must run the research app scenarios, and found no Chrome');
    console.warn(why);
  }
  // One Chrome for all the scenarios: each connects to it and opens its own contexts. Starting one Chrome per
  // scenario cost a second or more each and crowded a loaded machine until some crashed.
  let server;
  before(async () => {
    if (!why) server = await chromium.launchServer({ executablePath: chrome });
  });
  after(async () => {
    await server?.close();
  });
  // RESEARCH_SCENARIOS, a comma list, runs only those: the CI plan sets it when a change reaches only some scenarios
  const only = (process.env.RESEARCH_SCENARIOS || '').split(',').filter(Boolean);
  const names = readdirSync(SCENARIOS)
    .filter((f) => f.endsWith('.cjs') && f !== 'pw.cjs')
    .map((f) => f.slice(0, -4))
    .filter((n) => !only.length || only.includes(n))
    .sort();
  for (const name of names)
    test(`scenario ${name} prints what it should`, { skip: why ?? false, timeout: 180_000 }, async () => {
      const { stdout: out } = await run(process.execPath, [join(SCENARIOS, `${name}.cjs`)], {
        encoding: 'utf8',
        timeout: 170_000,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, THOUGHTKNOT_CHROME: chrome, THOUGHTKNOT_PW_WS: server?.wsEndpoint() ?? '' },
      }).catch((e) => {
        // A one-line reporter shows only the first line, so lead with the scenario's own error.
        const err = String(e.stderr || ''),
          why = String(e.stdout || '').match(/^CRASH (.*)$/m) || err.match(/^\s*((?:\w*Error\b|\w+\.\w+: ).*)$/m),
          last = err.trim().split('\n').pop();
        const said = e.killed
          ? `stopped at the time limit (${e.signal || 'killed'})`
          : why
            ? why[1]
            : last || e.message.split('\n')[0];
        // the whole error output goes to the log, so a failure in CI can be read there
        if (err) console.error(`--- ${name} error output ---\n${err}`);
        // and name the step that timed out, as Playwright's call log gives it
        const step = `${e.stdout || ''}\n${err}`.replace(/\x1b\[\d+m/g, '').match(/^\s*- (waiting for .*)$/m);
        throw new Error(`${name}: ${said}${step ? ` (${step[1]})` : ''}`, { cause: e });
      });
      const want = join(SCENARIOS, 'expected', `${name}.txt`);
      assert.ok(existsSync(want), `no expected output for ${name}`);
      assert.equal(steady(out), readFileSync(want, 'utf8'));
    });
});
