// Runs one version of ThoughtKnot on a made-up vault with thousands of notes, and counts what its server does.
// `speed.mjs` starts this. Arguments: <folder of the version> <folder for the vault>.
import crypto from 'node:crypto';
import fs from 'node:fs';
import inspector from 'node:inspector';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stepsIn } from './steps.mjs';

const [versionDir, dir] = process.argv.slice(2);
const app = path.join(versionDir, 'packages/thoughtknot');
const load = (file) => import(pathToFileURL(path.join(app, 'src', file)));
process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

// Every read and write of the vault goes through a statement, so these are counted there.
const counts = { queries: 0, rows: 0 };
const Database = createRequire(path.join(app, 'package.json'))('better-sqlite3-multiple-ciphers');
const probe = new Database(':memory:');
const statement = Object.getPrototypeOf(probe.prepare('SELECT 1'));
probe.close();
for (const way of ['get', 'all', 'run']) {
  const real = statement[way];
  statement[way] = function counted(...given) {
    const out = real.apply(this, given);
    counts.queries += 1;
    if (way !== 'run') counts.rows += Array.isArray(out) ? out.length : out ? 1 : 0;
    return out;
  };
}
const iterate = statement.iterate;
statement.iterate = function* counted(...given) {
  counts.queries += 1;
  for (const row of iterate.apply(this, given)) {
    counts.rows += 1;
    yield row;
  }
};

const { createStudioServer } = await load('server.mjs');
const secret = crypto.randomUUID();
const { server, store, coordinator } = createStudioServer({
  vaultRoot: path.join(dir, 'vault'),
  configDir: path.join(dir, 'config'),
  accessSecret: secret,
  researchKeyHex: crypto.randomBytes(32).toString('hex'),
  dbPollMs: 0,
});
await fillVault();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const signIn = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ secret }),
});
const cookie = signIn.headers.get('set-cookie').split(';')[0];

const session = new inspector.Session();
session.connect();
const ask = (method, params) =>
  new Promise((resolve, reject) => session.post(method, params, (err, out) => (err ? reject(err) : resolve(out))));
await ask('Profiler.enable');
await ask('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
const mine = pathToFileURL(app).href;

// To read the counts also starts them again.
process.on('message', async () => {
  const { result } = await ask('Profiler.takePreciseCoverage');
  process.send({ ...counts, steps: stepsIn(result, mine) });
  Object.assign(counts, { queries: 0, rows: 0 });
});
process.on('disconnect', () => process.exit(0));
process.send({ base, cookie });

/** 3,000 notes in ten topics, a table of 1,000, a canvas of 300 and one small note. All of it is made up. */
async function fillVault() {
  const { researchDb: db, researchRepo: repo } = coordinator;
  let nth = 0;
  const put = (parent_id, child_id, more = {}) =>
    repo.createPlacement({ id: `place-${(nth += 1)}`, parent_id, child_id, order_idx: nth, ...more });
  const note = (topic, id, title, text, more = {}) =>
    repo.createNode({ id, role: 'element', kind: 'note', title, topic, content_json: { text }, ...more });
  const holder = (topic, id, title, default_layout) => {
    note(topic, id, title, '', { role: 'container', default_layout });
    put(topic, id);
  };
  db.db.exec('PRAGMA synchronous = OFF');
  for (let i = 0; i < 10; i += 1) {
    const record = { id: `topic-${i}`, name: `Topic ${i}`, role: 'container', rev: 1 };
    store.save({
      zone: 'research',
      collection: 'topics',
      id: record.id,
      record,
      source: 'host',
      confirmedByHost: true,
    });
  }
  const { createField } = await load('core-repo-fields.mjs');
  const { setFieldValues } = await load('core-repo-field-values.mjs');
  const ctx = { actorKind: 'human', actorId: 'human', now: new Date().toISOString() };
  const field = (name, kind, settings) => {
    const made = createField(db, { name, kind, ...(settings ? { settings } : {}) }, ctx);
    return (made.field ?? made).id;
  };
  const fields = [field('Cost', 'money', { currency: 'AUD' }), field('Due', 'date'), field('Owner', 'text')];
  const words = ['river', 'stone', 'apple', 'cloud', 'paper', 'green', 'light', 'north'];
  const word = (i) => words[i % words.length];
  for (let i = 0; i < 3000; i += 1) {
    const text = `A made-up note about ${word(i)} and ${word(i * 3 + 1)}. `.repeat(1 + (i % 4));
    note(`topic-${i % 10}`, `note-${i}`, `${word(i * 7)} ${i}`, text);
  }
  holder('topic-0', 'table', 'Large table', 'table');
  for (let i = 0; i < 1000; i += 1) put('table', `note-${i}`);
  for (let i = 0; i < 1000; i += 100) {
    const changes = Array.from({ length: 100 }, (_, n) => {
      const node_id = `note-${i + n}`;
      const day = String(1 + ((i + n) % 28)).padStart(2, '0');
      const values = [((i + n) * 37) % 1000, `2027-03-${day}`, word((i + n) * 5)];
      const set = Object.fromEntries(fields.map((id, x) => [id, values[x]]));
      return { node_id, expected_rev: repo.getNode(node_id).rev, set };
    });
    setFieldValues(repo, { changes }, ctx);
  }
  holder('topic-1', 'canvas', 'Large canvas', 'spatial');
  for (let i = 0; i < 300; i += 1)
    put('canvas', `note-${1000 + i}`, { x: 40 + (i % 20) * 300, y: 40 + Math.floor(i / 20) * 220, w: 240, h: 140 });
  holder('topic-2', 'small', 'Small note', 'flow');
  for (let i = 0; i < 5; i += 1) put('small', `note-${2000 + i}`);
  // The log of changes is not what is measured.
  fs.writeFileSync(path.join(dir, 'filled'), '');
}
