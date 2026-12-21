// How far a change to one app reaches, for the CI plan (scripts/ci-plan.mjs, ES§13, ci_runs_what_changed). An app is
// a package under packages/ that no other package imports or names. A change to such an app runs its own tests and the
// repository's checks in test/, but not the other apps' tests. The repository checks that drive a browser run only when
// they name the app. A new package gets this without any setting: it counts as an app until another package uses it.
//
// The plan also says which slow checks a change needs:
// - the code scan, only when code changed (a doc or a picture alone cannot add a security problem);
// - the performance checks, only when a hot path changed (HOT_PATHS);
// - the research app's browser scenarios, only the ones a change to scenario files alone names.
// A run of everything, the nightly and a release, runs them all.

/** A file whose text starts or drives a browser: such a test is slow, and runs only for an app it names. */
export const BROWSER = /launchChrome|chromium|playwright|puppeteer|THOUGHTKNOT_CHROME|withBrowser|inBrowser/;

/** A path the code scan reads: the code, the Python library and the workflows. */
export const CODE = /\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|py|vue|svelte|html)$|^\.github\/(workflows|actions)\//;

/**
 * The paths that run the performance checks, as regular expressions over a changed path. The architecture review keeps
 * this list: performance tests run on a pull request only when a hot path changes.
 */
export const HOT_PATHS = [
  // the research app's store, board, pages, model, integrity and shell: the code every view runs through
  /^packages\/research\/src\/js\/(00|02|04|1[0-8]|2[0-3]|25|30|32|35|36|48|50|72|90)[a-z]?-/,
  /^packages\/research\/(build\.mjs|src\/shell\.html|src\/styles\.css|perf\/)/,
];

const JS_TEST = /\.test\.(js|mjs)$/;
const REPOSITORY_TEST = /^test\/[^/]+\.test\.(js|mjs)$/;
const SUPPORT = /^test\/.+\.(js|mjs|cjs)$/;

/** The package folder a path is in, such as `packages/research/`, or null. */
export const packageOf = (path) => /^packages\/[^/]+\//.exec(path)?.[0] ?? null;

/**
 * Whether a package is an app: no other package lists it as a dependency, and no other package's code names it.
 * `read(path)` is a file's text.
 */
export function isApp(pkg, tracked, read) {
  let name = null;
  try {
    name = JSON.parse(read(`${pkg}package.json`)).name ?? null;
  } catch {
    return false;
  }
  const folder = pkg.slice('packages/'.length);
  const names = [pkg, `../${folder}`, ...(name ? [name] : [])];
  const others = tracked.filter((f) => f.startsWith('packages/') && !f.startsWith(pkg));
  const manifests = others.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f));
  if (name && manifests.some((f) => read(f).includes(`"${name}"`))) return false;
  const code = others.filter((f) => /^packages\/[^/]+\/(src|bin|page)\/.+\.(ts|tsx|js|mjs|cjs)$/.test(f));
  return !code.some((f) => names.some((n) => read(f).includes(n)));
}

/**
 * The tests a change to an app runs. They are the app's own tests and the repository's tests in test/ that drive no
 * browser. A browser test runs too when it, or the test support it uses, names the app. `reach(path)` is the tests
 * that reach a file.
 */
export function appTests(pkg, tracked, read, reach) {
  const own = tracked.filter((f) => f.startsWith(pkg) && JS_TEST.test(f));
  const repository = tracked.filter((f) => REPOSITORY_TEST.test(f));
  const quick = repository.filter((f) => !BROWSER.test(read(f)) || read(f).includes(pkg));
  const support = tracked.filter((f) => SUPPORT.test(f) && !JS_TEST.test(f) && read(f).includes(pkg));
  const viaSupport = support.flatMap((f) => reach(f)).filter((f) => REPOSITORY_TEST.test(f));
  return [...new Set([...own, ...quick, ...viaSupport])];
}

/** Whether the code scan runs: when any changed path is code. */
export const needsCodeScan = (changed) => changed.some((f) => CODE.test(f));

/** Whether the performance checks run: when any changed path is a hot path. */
export const needsPerf = (changed, hot = HOT_PATHS) => changed.some((f) => hot.some((h) => h.test(f)));

const RESEARCH_SCENARIO =
  /^packages\/research\/(?:tests\/([\w-]+)\.cjs|tests\/expected\/([\w-]+)\.txt|spec\/09-tests\/([\w-]+)\.md)$/;

/**
 * The research app's browser scenarios a change needs, by name, when every change to the app is a scenario, its
 * expected output or its proof. A scenario is a tests/<name>.cjs with an expected output; any other file there, such
 * as the shared browser helper, is support. Empty means all of them: any other change to the app may reach every one.
 */
export function researchScenarios(changed, tracked) {
  const app = changed.filter((f) => f.startsWith('packages/research/'));
  const scenario = (n) => n && tracked.includes(`packages/research/tests/expected/${n}.txt`);
  const names = app.map((f) => RESEARCH_SCENARIO.exec(f)).map((m) => m && (m[1] ?? m[2] ?? m[3]));
  if (!app.length || !names.every(scenario)) return [];
  return [...new Set(names)].sort();
}
