// Runs one version of ThoughtKnot on the test copy's own vault. `try-test.mjs` starts this; do not start it by hand.
// Arguments: <folder of the version> <test home> <port>.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { takeWorkspaces } from './try-test.mjs';

const [versionDir, testHome, port] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(versionDir, 'packages/thoughtknot/src', file)));
const vaultRoot = path.join(testHome, 'vault');
// Still here when adding the sample notes stopped part-way. Nobody has used that vault yet, so it starts again.
const unfinished = path.join(testHome, 'adding-sample-notes');
if (fs.existsSync(unfinished)) {
  fs.rmSync(vaultRoot, { recursive: true, force: true });
  takeWorkspaces(testHome, (from) => fs.rmSync(from, { recursive: true, force: true }));
}
const isNew = !fs.existsSync(path.join(vaultRoot, 'research.sqlite'));
const configDir = path.join(testHome, 'config');
const key = fs.readFileSync(path.join(testHome, 'key'), 'utf8').trim();
const { createStudioServer } = await load('server.mjs');
const { AppSettingsStore } = await load('app-settings.mjs');

// The real vault has another key, so this copy could not read it even if it were pointed there.
if (isNew) fs.writeFileSync(unfinished, '');
const app = createStudioServer({
  vaultRoot,
  configDir,
  researchKeyHex: key,
  // Keys saved in Settings are sealed with the test key, not with the one in the Mac's Keychain.
  settingsStore: new AppSettingsStore({
    configDir,
    keyProvider: { getKey: () => Buffer.from(key, 'hex'), setKey: () => {} },
  }),
  accessSecret: 'test',
});
// A version from before the problem log has none.
app.problems?.watchProcess();
if (isNew) await addSampleNotes(app);
fs.rmSync(unfinished, { force: true });

app.server.listen(Number(port), '127.0.0.1', () => console.log(`TEST copy ready on port ${port}, vault ${vaultRoot}`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => app.server.close(() => process.exit(0)));

async function addSampleNotes({ store, coordinator }) {
  const { researchDb: db, researchRepo: repo } = coordinator;
  const topic = (id, name) => {
    const record = { id, name, role: 'container', rev: 1 };
    store.save({ zone: 'research', collection: 'topics', id, record, source: 'host', confirmedByHost: true });
  };
  let order = 0;
  const put = (parent_id, child_id, place = {}) =>
    repo.createPlacement({ id: `sample-${++order}`, parent_id, child_id, order_idx: order, ...place });
  const note = (area, id, title, text, more = {}) =>
    repo.createNode({ id, role: 'element', kind: 'note', title, topic: area, content_json: { text }, ...more });
  const box = (area, id, title, default_layout) => {
    note(area, id, title, '', { role: 'container', default_layout });
    put(area, id);
  };

  topic('garden', 'Garden');
  box('garden', 'beds', 'Garden beds', 'grid');
  box('garden', 'jobs', 'Spring jobs', 'table');
  box('garden', 'map', 'Garden map', 'spatial');
  box('garden', 'diary', 'Diary', 'list');
  for (const [i, name] of ['Roses', 'Tulips', 'Tomatoes', 'Herbs', 'Lawn', 'Pond'].entries()) {
    note(
      'garden',
      `bed-${i}`,
      name,
      `${name} need care in spring. Look twice a week, and feed once a month.\n\nCheck for pests.`,
    );
    put('beds', `bed-${i}`);
    put('map', `bed-${i}`, { x: 40 + (i % 3) * 320, y: 40 + Math.floor(i / 3) * 240, w: 260, h: 160 });
  }
  for (const day of [1, 2, 3]) {
    note('garden', `day-${day}`, `Day ${day}`, `What happened in the garden on day ${day}. `.repeat(8));
    put('diary', `day-${day}`);
  }
  const jobs = [
    ['Fix the gate', 420.5, 'Ann'],
    ['Buy seeds', 35, 'Bo'],
    ['Repair the shed roof', 1280, 'Cy'],
    ['Prune the roses', 0, 'Ann'],
    ['Clean the pond', 90, 'Bo'],
  ];
  for (const [i, [title]] of jobs.entries()) {
    note('garden', `job-${i}`, title, `Notes about: ${title}.`);
    put('jobs', `job-${i}`);
  }

  topic('trip', 'Trip to Tasmania');
  box('trip', 'places', 'Places to see', 'grid');
  for (const [id, title, text] of [
    ['hobart', 'Hobart', 'Two nights. The market is on Saturday.'],
    ['cradle', 'Cradle Mountain', 'Three nights. Take warm clothes, even in January.'],
    ['bruny', 'Bruny Island', 'A day trip. Book the ferry early.'],
  ]) {
    note('trip', id, title, text);
    put('places', id);
  }

  // A version from before tables has no fields, and shows the jobs without them.
  const has = (file) => fs.existsSync(path.join(versionDir, 'packages/thoughtknot/src', file));
  if (!has('core-repo-fields.mjs') || !has('core-repo-field-values.mjs')) return;
  const { createField } = await load('core-repo-fields.mjs');
  const { setFieldValues } = await load('core-repo-field-values.mjs');
  const ctx = { actorKind: 'human', actorId: 'human', now: new Date().toISOString() };
  const field = (name, kind, settings) => {
    const made = createField(db, { name, kind, ...(settings ? { settings } : {}) }, ctx);
    return (made.field ?? made).id;
  };
  const [cost, due, owner] = [
    field('Cost', 'money', { currency: 'AUD' }),
    field('Due', 'date'),
    field('Owner', 'text'),
  ];
  for (const [i, [, amount, who]] of jobs.entries()) {
    const set = { [cost]: amount, [due]: `2027-0${i + 1}-15`, [owner]: who };
    setFieldValues(repo, { changes: [{ node_id: `job-${i}`, expected_rev: repo.getNode(`job-${i}`).rev, set }] }, ctx);
  }
}
