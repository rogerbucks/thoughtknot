// The files in packages/thoughtknot/translations (#3472). What is said below is also printed with no arguments.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { parse } from 'espree';

const HELP = `node scripts/translations.mjs state            how much of each language is there, and what is wrong with it
node scripts/translations.mjs todo de          the English that has no German yet, or has changed since
node scripts/translations.mjs add de words.json   adds { "feeds.updated": "Aktualisiert: {when}" }`;

const APP = path.join(import.meta.dirname, '..', 'packages', 'thoughtknot');
const WEB = path.join(APP, 'web');
const DIR = path.join(APP, 'translations');
const STARTS = 'app.js';

/** Something that takes any use, for the parts of a browser that a screen touches as it loads. */
const anything = () =>
  new Proxy(function () {}, {
    get: (_of, key) => {
      if (key === Symbol.toPrimitive) return () => '';
      if (key === Symbol.iterator) return function* () {};
      if (key === 'then') return undefined;
      return key === 'length' ? 0 : anything();
    },
    apply: () => anything(),
    construct: () => anything(),
    set: () => true,
  });

/** Every word of the app with its English, by loading each screen that lists some. For a program of its own only. */
export async function allWords() {
  const own = { window: globalThis, localStorage: { getItem: () => null, setItem() {} } };
  own.sessionStorage = own.localStorage;
  for (const name of ['document', 'matchMedia', 'addEventListener', 'location', 'EventSource', 'MutationObserver']) {
    own[name] = anything();
  }
  for (const [name, value] of Object.entries(own)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  const load = (name) => import(pathToFileURL(path.join(WEB, name)).href);
  const words = await load('words.js');
  await load('known-names.js');
  for (const name of fs.readdirSync(WEB).filter((file) => file.endsWith('.js') && file !== STARTS)) {
    if (fs.readFileSync(path.join(WEB, name), 'utf8').includes('wordsFor(')) await load(name);
  }
  // Loading this one would start the app, so only its lists are read.
  const code = fs.readFileSync(path.join(WEB, STARTS), 'utf8');
  for (const { type, declarations } of parse(code, { ecmaVersion: 'latest', sourceType: 'module' }).body) {
    if (type !== 'VariableDeclaration') continue;
    for (const { init } of declarations) {
      if (init?.callee?.name === 'wordsFor') vm.runInNewContext(code.slice(init.start, init.end), { ...words });
    }
  }
  return { ...words, source: globalThis.__TK_WORDS__.source };
}

const fileOf = (language) => path.join(DIR, `${language}.json`);
const read = (language) =>
  fs.existsSync(fileOf(language))
    ? JSON.parse(fs.readFileSync(fileOf(language), 'utf8'))
    : { checkedOn: '', words: {} };

async function main([what, language, from]) {
  if (!['state', 'todo', 'add'].includes(what) || (what !== 'state' && !language)) return console.log(HELP);
  const { source, stampOf, translationFaults } = await allWords();
  const isGood = (words, key) => source.has(key) && words[key]?.[0] === stampOf(source.get(key));
  if (what === 'state') {
    for (const name of fs.readdirSync(DIR).filter((file) => file.endsWith('.json'))) {
      const { checkedOn, words } = read(name.slice(0, -5));
      const good = [...source.keys()].filter((key) => isGood(words, key)).length;
      const faults = translationFaults(
        Object.fromEntries(
          Object.entries(words).flatMap(([key, [, said]]) => (isGood(words, key) ? [[key, said]] : [])),
        ),
      );
      if (faults.length) {
        console.error(faults.join('\n'));
        process.exitCode = 1;
      }
      console.log(`${name.slice(0, -5)}: ${good} of ${source.size}, ${checkedOn ? `checked ${checkedOn}` : 'draft'}`);
    }
    return;
  }
  const { checkedOn, words } = read(language);
  if (what === 'todo') {
    const todo = [...source].filter(([key]) => !isGood(words, key));
    // The program ends right after this, so it waits until a slow reader has all of it.
    const text = `${JSON.stringify(Object.fromEntries(todo), null, 1)}\n`;
    return new Promise((done) => process.stdout.write(text, () => done()));
  }
  const added = JSON.parse(fs.readFileSync(from, 'utf8'));
  const faults = translationFaults(added);
  if (faults.length) {
    console.error(faults.join('\n'));
    process.exitCode = 1;
    return;
  }
  for (const [key, entry] of Object.entries(added)) words[key] = [stampOf(source.get(key)), entry];
  // A line for each, in order, so that two people can add words at once. What English no longer says is left out.
  const lines = Object.keys(words)
    .filter((key) => source.has(key))
    .sort()
    .map((key) => `    ${JSON.stringify(key)}: ${JSON.stringify(words[key])}`);
  fs.writeFileSync(
    fileOf(language),
    `{\n  "checkedOn": ${JSON.stringify(checkedOn)},\n  "words": {\n${lines.join(',\n')}\n  }\n}\n`,
  );
  console.log(`${language}: ${lines.length} of ${source.size}`);
}

if (process.argv[1] === import.meta.filename) {
  await main(process.argv.slice(2));
  process.exit(process.exitCode);
}
