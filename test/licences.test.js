// Licences through the whole build chain. Spec §13, Licence:
// - The plugin is MPL-2.0. The graph spec's own text is CC-BY-4.0 (spec_text_licence).
// - Every library bundled into a release, and everything compiled inside one, carries a licence on the allow-list.
// - The notices name them all and ship with every release.
// - Build tools should be on the allow-list too. A GPL tool is allowed only where it runs in CI alone and is never
//   shipped (build_tool_licences).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { exists, read, readJSON, path, walk, jsPackages, jobs, runCommands, workflowFiles } from './repository/repo.js';
import {
  aptInstalls,
  buildTools,
  bundledPackages,
  carriesWasm,
  ciOnlyProblems,
  desktopLibraryProblems,
  licenceAllowed,
  lockedNames,
  recordOf,
} from './repository/licences.js';
import { renderNotices } from '../scripts/notices.mjs';

const record = () => readJSON('licences/bundled.json');

describe('the plugin licence', () => {
  test('the repository is under the Mozilla Public License 2.0 (Roger, 18 Oct 2026)', () => {
    const text = read('LICENSE');
    assert.match(text, /^Mozilla Public License Version 2\.0\n=+\n/);
    assert.match(text, /Exhibit A - Source Code Form License Notice/);
    assert.match(text, /Exhibit B - "Incompatible With Secondary Licenses" Notice/);
  });

  test('every package declares MPL-2.0, the Python library too', () => {
    for (const p of jsPackages()) assert.equal(readJSON(`${p}/package.json`).license, 'MPL-2.0', p);
    assert.match(read('python/graph_spec/pyproject.toml'), /^license = "MPL-2\.0"$/m);
  });
});

describe('the spec text licence (spec_text_licence)', () => {
  const SPEC_NOTES = 'python/graph_spec/conformance/Standards';
  const notice = () => read('LICENSE-SPEC.md');
  const listed = () => [...notice().matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);

  test('LICENSE-SPEC.md puts the spec text under CC-BY-4.0 and links the legal code (Roger, 20 Oct 2026)', () => {
    assert.match(notice(), /Creative Commons Attribution 4\.0 International \(CC-BY-4\.0\)/);
    assert.match(notice(), /https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/legalcode/);
  });

  test('it names the requirements graph and every graph spec note, and each one exists', () => {
    const spec = readdirSync(path(SPEC_NOTES))
      .filter((f) => /^Graph spec (model|requirements|meta-schema)\.md$/.test(f))
      .map((f) => `${SPEC_NOTES}/${f}`);
    assert.equal(spec.length, 3);
    assert.deepEqual(listed().sort(), ['requirements/graph-spec.gql', ...spec].sort());
    for (const f of listed()) assert.ok(exists(f), f);
  });

  test('the README says the spec text is CC-BY-4.0 and the code stays MPL-2.0', () => {
    const licence = /## Licence\n([\s\S]*?)(?=\n## |$)/.exec(read('README.md'))?.[1] ?? '';
    assert.match(licence, /CC-BY-4\.0/);
    assert.match(licence, /\(LICENSE-SPEC\.md\)/);
  });
});

describe('the allow-list', () => {
  test('it reads licence expressions', () => {
    assert.ok(licenceAllowed('MIT'));
    assert.ok(licenceAllowed('(MIT OR Apache-2.0)'));
    assert.ok(licenceAllowed('MIT OR NCSA'));
    assert.ok(licenceAllowed('Apache-2.0 WITH LLVM-exception'));
    assert.ok(licenceAllowed('ISC AND BSD-3-Clause'));
    assert.equal(licenceAllowed('GPL-3.0-only'), false);
    assert.equal(licenceAllowed('MIT AND GPL-3.0-only'), false);
    assert.equal(licenceAllowed(undefined), false);
  });

  test('EPL-2.0 is allowed for Graphviz alone', () => {
    assert.ok(licenceAllowed('EPL-2.0', 'Graphviz'));
    assert.equal(licenceAllowed('EPL-2.0'), false);
    assert.equal(licenceAllowed('EPL-2.0', 'Something else'), false);
  });

  test('the public-domain blessing is allowed for SQLite alone', () => {
    assert.ok(licenceAllowed('blessing', 'SQLite'));
    assert.equal(licenceAllowed('blessing'), false);
    assert.equal(licenceAllowed('blessing', 'Something else'), false);
  });

  test('it finds WebAssembly, as a file or inlined', () => {
    assert.ok(carriesWasm('x.wasm', Buffer.from([0, 0x61, 0x73, 0x6d])));
    assert.ok(carriesWasm('x.js', Buffer.from('const b = "AGFzbQEAAAAB";')));
    assert.equal(carriesWasm('x.js', Buffer.from('export const a = 1;')), false);
  });
});

describe('what is bundled into a release', () => {
  test('the bundled packages are found from the lockfile', () => {
    assert.deepEqual(
      bundledPackages().map((p) => p.name),
      ['@automerge/automerge', 'marked'],
    );
  });

  test('every bundled package declares an allowed licence', () => {
    for (const p of bundledPackages()) assert.ok(licenceAllowed(p.licence), `${p.name}: ${p.licence}`);
  });

  test('every bundled package has its contents recorded for its exact version, or for its major release', () => {
    const { packages } = record();
    for (const p of bundledPackages()) {
      const entry = recordOf(packages, p);
      assert.ok(entry, `${p.name}@${p.version} is recorded — re-check its contents when it changes`);
      assert.equal(entry.licence, p.licence, `${p.name}: the recorded licence is the declared one`);
    }
  });

  test('a package recorded for its major release ships the licence file recorded, with nothing inside', () => {
    const { packages } = record();
    for (const p of bundledPackages()) {
      const entry = recordOf(packages, p);
      if (!entry || packages[`${p.name}@${p.version}`]) continue;
      const shipped = read(`node_modules/${p.name}/${entry.licenceFile}`).trim();
      assert.equal(shipped, read(`licences/${entry.licenceText}`).trim(), `${p.name}: its licence file changed`);
      const pkg = readJSON(`node_modules/${p.name}/package.json`);
      assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], `${p.name} has no dependencies`);
      assert.equal(pkg.scripts?.install ?? pkg.scripts?.postinstall, undefined, `${p.name} runs nothing on install`);
      const wasm = walk(`node_modules/${p.name}`).some((f) => carriesWasm(f, readFileSync(path(f))));
      assert.equal(wasm, false, `${p.name} compiles nothing in`);
    }
  });

  test('everything compiled inside a bundled package carries an allowed licence', () => {
    for (const [key, entry] of Object.entries(record().packages)) {
      for (const c of entry.inside) assert.ok(licenceAllowed(c.licence, c.name), `${key} → ${c.name}: ${c.licence}`);
    }
  });

  test('the record covers everything a package says it was built from', () => {
    for (const p of bundledPackages()) {
      const entry = recordOf(record().packages, p);
      const recorded = new Set(entry.inside.map((c) => c.provenance));
      const provenance = walk(`node_modules/${p.name}`).filter((f) => f.endsWith('provenance.json'));
      for (const f of provenance) {
        for (const dep of readJSON(f).predicate?.buildDefinition?.resolvedDependencies ?? []) {
          assert.ok(recorded.has(dep.uri), `${p.name}: ${dep.uri} (from ${f}) is not recorded`);
        }
      }
    }
  });

  test('a package with WebAssembly inside has its contents recorded', () => {
    for (const p of bundledPackages()) {
      const wasm = walk(`node_modules/${p.name}`).some((f) => carriesWasm(f, readFileSync(path(f))));
      const entry = recordOf(record().packages, p);
      if (wasm) assert.ok(entry.inside.length > 0, `${p.name} compiles code in; record what`);
    }
  });
});

describe('files the research app copies from a dev package', () => {
  test('each such package is recorded for its exact locked version, with nothing it carries left out', () => {
    const { packages, copiedFromDev } = record();
    const locked = buildTools();
    assert.deepEqual(copiedFromDev.packages, ['harfbuzzjs', 'bidi-js']);
    for (const name of copiedFromDev.packages) {
      const p = locked.find((t) => t.name === name);
      assert.ok(p, `${name} is a dev package in the lockfile`);
      const entry = packages[`${name}@${p.version}`];
      assert.ok(entry, `${name}@${p.version} is recorded — re-check its contents when it changes`);
      assert.equal(entry.licence, p.licence, `${name}: the recorded licence is the declared one`);
      const wasm = walk(`node_modules/${name}`).some((f) => carriesWasm(f, readFileSync(path(f))));
      if (wasm) assert.ok(entry.inside.length > 0, `${name} compiles code in; record what`);
    }
  });

  test('a primary font named for the PDF and Word export is recorded with an allowed licence', () => {
    const { primary } = readJSON('packages/research/pdf-fonts.json');
    if (!primary) return;
    const key = Object.keys(record().packages).find((k) => k.slice(0, k.lastIndexOf('@')) === primary.name);
    assert.ok(key, `${primary.name} is recorded in licences/bundled.json`);
    assert.equal(record().packages[key].licence, primary.licence, `${primary.name}: the recorded licence`);
    assert.ok(licenceAllowed(primary.licence, primary.name), `${primary.name}: ${primary.licence}`);
  });

  test('each screen font the research app builds into its page is recorded with an allowed licence', () => {
    const pins = readJSON('packages/research/ui-fonts.json');
    for (const f of pins.fonts) {
      const component = f.family === 'Noto Sans' ? 'Noto fonts' : f.family;
      const key = Object.keys(record().packages).find((k) => k.slice(0, k.lastIndexOf('@')) === component);
      assert.ok(key, `${f.family} is recorded in licences/bundled.json`);
      assert.equal(record().packages[key].licence, 'OFL-1.1', `${f.family}: the recorded licence`);
      assert.ok(licenceAllowed('OFL-1.1', component), `${f.family}: OFL-1.1`);
    }
  });

  test('a licence allowed for one component is refused for any other', () => {
    assert.equal(licenceAllowed('OFL-1.1', 'Noto fonts'), true);
    assert.equal(licenceAllowed('OFL-1.1'), false);
    assert.equal(licenceAllowed('OFL-1.1', 'HarfBuzz'), false);
    assert.equal(licenceAllowed('CC0-1.0', 'dlmalloc'), false, 'the Rust crate of the same name is not covered');
  });
});

describe('the notices', () => {
  test('every licence text the record names is present', () => {
    for (const [key, entry] of Object.entries(record().packages)) {
      for (const item of [entry, ...entry.inside]) {
        assert.ok(item.licenceText && exists(`licences/${item.licenceText}`), `${key}: ${item.name ?? key} text`);
        assert.ok(read(`licences/${item.licenceText}`).trim(), `${item.licenceText} is not empty`);
      }
    }
  });

  test('THIRD_PARTY_NOTICES.md is generated from the record and is up to date', () => {
    const expected = renderNotices(record(), (f) => read(`licences/${f}`));
    assert.equal(read('THIRD_PARTY_NOTICES.md'), expected, 'run: node scripts/notices.mjs');
  });

  test('the notices name every bundled library and what is inside it', () => {
    const notices = read('THIRD_PARTY_NOTICES.md');
    for (const [key, entry] of Object.entries(record().packages)) {
      assert.ok(notices.includes(key), key);
      for (const c of entry.inside) assert.ok(notices.includes(`${c.name} ${c.version}`), `${c.name} ${c.version}`);
    }
  });

  test('where a licence asks for it, the notices say where the source is', () => {
    const notices = read('THIRD_PARTY_NOTICES.md');
    for (const entry of Object.values(record().packages)) {
      for (const c of entry.inside.filter((c) => /EPL/.test(c.licence))) {
        assert.match(c.source ?? '', /^https:\/\//, `${c.name} names its source`);
        assert.ok(notices.includes(c.source), `${c.name}: the source link is in the notices`);
      }
    }
  });
});

describe('build tools, which are not shipped', () => {
  test('each carries an allowed licence, or a reviewed exception', () => {
    const exceptions = record().buildToolExceptions;
    const problems = buildTools()
      .filter((t) => !licenceAllowed(t.licence))
      .filter((t) => exceptions[t.name]?.licence !== t.licence || !exceptions[t.name]?.reason)
      .map((t) => `${t.name}@${t.version}: ${t.licence}`);
    assert.deepEqual(problems, []);
  });

  test('no exception is left over once its tool is gone', () => {
    const names = new Set(buildTools().map((t) => t.name));
    for (const name of Object.keys(record().buildToolExceptions)) assert.ok(names.has(name), name);
  });
});

describe('a GPL tool, allowed only where it runs in CI alone and is never shipped (build_tool_licences)', () => {
  const tools = () => record().ciOnlyTools.tools;
  const installs = () =>
    workflowFiles().flatMap((f) => aptInstalls(f.replace('.github/workflows/', ''), jobs(read(f))));

  test('the allowance is named and documented, and Valgrind, GPL-3.0 by its manual, is its one entry', () => {
    assert.match(record().ciOnlyTools.about, /GPL tool is allowed only where it runs in CI alone and is never shipped/);
    assert.deepEqual(Object.keys(tools()), ['valgrind']);
    assert.equal(tools().valgrind.licence, 'GPL-3.0');
    assert.equal(tools().valgrind.licenceSource, 'https://valgrind.org/docs/manual/manual-intro.html');
    assert.deepEqual(ciOnlyProblems(record(), lockedNames()), []);
    assert.equal(licenceAllowed('GPL-3.0'), false, 'the allow-list itself is unchanged: GPL is not on it');
  });

  test('cannot cover anything bundled, inside what is bundled, or in node_modules, dev or not', () => {
    const planted = structuredClone(record());
    const entry = { ...tools().valgrind };
    for (const name of ['@automerge/automerge', 'hashbrown', 'esbuild', 'ESLint', 'valgrind'])
      planted.ciOnlyTools.tools[name] = entry;
    const said = ciOnlyProblems(planted, lockedNames()).join('\n');
    assert.match(said, /^@automerge\/automerge: bundled/m, 'a bundled package');
    assert.match(said, /^hashbrown: bundled/m, 'what a bundled package carries inside');
    assert.match(said, /^esbuild: in the lockfile/m, 'a dev package in node_modules');
    assert.match(said, /^ESLint: in the lockfile/m, 'in any case');
    assert.doesNotMatch(said, /^valgrind/m, 'the real entry stays allowed');
    planted.ciOnlyTools.tools.valgrind = { ...entry, licence: 'MIT', jobs: [] };
    assert.equal(ciOnlyProblems(planted, lockedNames()).filter((p) => p.startsWith('valgrind')).length, 2);
  });

  /** The desktop app's Linux libraries, by name, and the one job that may install them. */
  const desktop = () => record().desktopBuildLibraries;
  const isDesktopLibrary = ({ job, name }) => job === desktop().job && !!desktop().libraries[name];

  test('every package a workflow installs with apt-get is on the allowance, in exactly the jobs it names', () => {
    const found = installs().filter((i) => !isDesktopLibrary(i));
    for (const { job, name } of found) assert.ok(tools()[name], `${job} installs ${name}, not on the allowance`);
    for (const [name, t] of Object.entries(tools())) {
      const where = found.filter((i) => i.name === name).map((i) => i.job);
      assert.deepEqual(where.sort(), [...t.jobs].sort(), name);
    }
  });

  test('an install is found in every form apt takes, every package on its line, flags anywhere among them', () => {
    const planted = {
      a: ['      - run: sudo apt install valgrind'],
      b: ['      - run: sudo apt-get -y install valgrind gdb && echo done'],
      c: ['      - run: apt-get install --no-install-recommends -y valgrind'],
    };
    assert.deepEqual(
      aptInstalls('x.yml', planted).map((i) => `${i.job} ${i.name} ${i.bare}`),
      ['x.yml a valgrind false', 'x.yml b valgrind false', 'x.yml b gdb false', 'x.yml c valgrind true'],
    );
  });

  test('the developer-only image installs only what the allowance names for it, and asks for no recommended packages', () => {
    const images = walk('docker').filter((f) => f.endsWith('.Dockerfile'));
    assert.deepEqual(images, ['docker/benchmarks.Dockerfile']);
    for (const image of images) {
      const found = aptInstalls(image, { image: read(image).split('\n') });
      assert.ok(found.length > 0, `the control: ${image}'s installs are found`);
      for (const { name, bare } of found) {
        assert.ok(tools()[name]?.images?.includes(image), `${image} installs ${name}, not on the allowance for it`);
        assert.ok(bare, `${image} installs ${name} with --no-install-recommends`);
      }
    }
  });

  test('every install asks for no recommended packages, so nothing else GPL comes in unlisted', () => {
    const found = installs();
    assert.ok(found.length > 0, 'the control: the installs are found');
    for (const i of found) assert.ok(i.bare, `${i.job} installs ${i.name} with --no-install-recommends`);
  });

  test('never in a job that builds, tests or releases what ships, nor in ordinary CI', () => {
    const installing = new Set(installs().map((i) => i.job));
    assert.ok(installing.size > 0, 'the control: the installs are found');
    for (const f of workflowFiles()) {
      const file = f.replace('.github/workflows/', '');
      for (const [job, lines] of Object.entries(jobs(read(f)))) {
        const SHIPS = /npm run build|npm test|gh release|git archive/;
        const builds = runCommands(lines.join('\n')).some((r) => SHIPS.test(r));
        // the desktop app's job may install its listed Linux libraries, and nothing else
        const others = installs().filter((i) => i.job === `${file} ${job}` && !isDesktopLibrary(i));
        if (builds || file === 'ci.yml') assert.deepEqual(others, [], `${file} ${job}`);
      }
    }
  });
});

describe("the desktop app's Linux libraries: one job, named, and none of them GPL (Roger, 22 Oct 2026)", () => {
  const record = () => readJSON('licences/bundled.json');
  const allowance = () => record().desktopBuildLibraries;
  const installs = () =>
    workflowFiles().flatMap((f) => aptInstalls(f.replace('.github/workflows/', ''), jobs(read(f))));

  test('the allowance is these three, in desktop-app.yml build alone, each with its licence and reason', () => {
    assert.deepEqual(Object.keys(allowance().libraries).sort(), ['libwebkit2gtk-4.1-dev', 'webkit2gtk-driver', 'xvfb']);
    assert.equal(allowance().job, 'desktop-app.yml build');
    assert.deepEqual(desktopLibraryProblems(record(), lockedNames()), []);
    const where = installs().filter((i) => allowance().libraries[i.name]);
    assert.ok(where.length > 0, 'the control: the installs are found');
    for (const i of where) {
      assert.equal(i.job, allowance().job, `${i.name} is installed only in ${allowance().job}`);
      assert.ok(i.bare, `${i.job} installs ${i.name} with --no-install-recommends`);
    }
  });

  test('a GPL library, one with no reason, or one shipped is refused', () => {
    const planted = structuredClone(record());
    planted.desktopBuildLibraries.libraries.readline = { licence: 'GPL-3.0', licenceSource: 'https://x', reason: 'r' };
    planted.desktopBuildLibraries.libraries.esbuild = { licence: 'MIT', licenceSource: 'https://x', reason: '' };
    planted.desktopBuildLibraries.job = 'ci.yml test';
    const said = desktopLibraryProblems(planted, lockedNames()).join('\n');
    assert.match(said, /^readline: a GPL licence/m);
    assert.match(said, /^esbuild: why it is needed/m);
    assert.match(said, /^esbuild: in the lockfile/m);
    assert.match(said, /a job of desktop-app\.yml alone/);
  });
});
