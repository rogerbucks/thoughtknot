// Requirements: storage_contract, vault_encryption
// Photos, sounds, videos and other files in notes (#3345): kept sealed, played in parts, and opened only by the user.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FILE_LIMITS, assertFits, cleanName, kindOfFile } from '../src/media-files.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { wordsOf } from '../src/export-words.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { createTimelineTrack } from '../src/core-repo-timelines.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { partOf } from '../src/server-core-file-routes.mjs';
import { createStudioServer } from '../src/server.mjs';
import { queryStoredFileRefs, readStoredFile } from '../src/stored-files.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { createVaultBackup, restoreVaultBackup } from '../src/vault-backup.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const SECRET = crypto.randomBytes(24).toString('hex');
const PASS = crypto.randomBytes(24).toString('hex');
const RESEARCH = '/api/core/research';
const png = (more = 'zucchini') => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from(more)]);
const wav = (size) => Buffer.concat([Buffer.from('RIFF____WAVE'), crypto.randomBytes(size)]);

async function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-media-'));
  const vaultRoot = path.join(dir, 'vault');
  const srv = createStudioServer({
    spaces: null,
    vaultRoot,
    configDir: path.join(dir, 'config'),
    accessSecret: SECRET,
    researchKeyHex: 'd4'.repeat(32),
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => srv.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  const signIn = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: SECRET }),
  });
  const cookie = signIn.headers.get('set-cookie').split(';')[0];
  const { csrf } = await signIn.json();
  const ask = (at, { headers = {}, ...more } = {}) =>
    fetch(`${base}${at}`, { ...more, headers: { cookie, 'x-thoughtknot-csrf': csrf, ...headers } });
  const add = async (buf, name, { type = 'application/octet-stream', at = RESEARCH, id = null } = {}) => {
    const headers = { 'content-type': type, 'x-thoughtknot-name': encodeURIComponent(name) };
    const r = await ask(`${at}/files?topic=garden${id ? `&id=${encodeURIComponent(id)}` : ''}`, {
      method: 'POST',
      headers,
      body: buf,
    });
    return { status: r.status, ...(await r.json()) };
  };
  const filesIn = (zone) =>
    fs.readdirSync(path.join(vaultRoot, zone, 'media')).map((n) => path.join(vaultRoot, zone, 'media', n));
  return { dir, vaultRoot, srv, base, ask, add, filesIn };
}

test('a file is what its first bytes say, whatever it is called', () => {
  const kind = (text, said) => kindOfFile(Buffer.from(text, 'latin1'), said).mime;
  assert.equal(kind('<html><script>', 'image/png'), 'application/octet-stream');
  assert.equal(kind('<svg xmlns="http://www.w3.org/2000/svg">', 'image/svg+xml'), 'application/octet-stream');
  assert.equal(kind('\xff\xd8\xff\xe0'), 'image/jpeg');
  assert.equal(kind('____ftypM4A ____'), 'audio/mp4');
  assert.equal(kind('____ftypisom____'), 'video/mp4');
  assert.equal(kind('____ftypisom____', 'audio/mp4'), 'audio/mp4', 'some recorders write a sound like this');
  assert.equal(kind('____ftypqt  ____', 'audio/mp4'), 'video/quicktime');
  assert.equal(kind('\x1a\x45\xdf\xa3', 'audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(kind('\x1a\x45\xdf\xa3', 'text/html'), 'video/webm');
  assert.equal(kind('\xff\xfb\x90'), 'audio/mpeg');
  assert.equal(kind('%PDF-1.7'), 'application/pdf');
  assert.equal(cleanName('../../a\\b\r\nx\u202egnp.exe'), 'bxgnp.exe');
  assert.equal(cleanName(''), 'file');
  const long = `${'a'.repeat(199)}\u{1F33B}b`;
  assert.equal(encodeURIComponent(cleanName(long)).slice(199), '%F0%9F%8C%BB');
  assert.equal(cleanName('\ud800x'), 'x');
});

test('a file that is too big is refused in words that say how big it can be', () => {
  assertFits('image', FILE_LIMITS.image);
  assert.throws(() => assertFits('image', FILE_LIMITS.image + 1), /A photo can be up to 25 MB\. This one is 26 MB\./);
});

test('a part of a file is found, and one that is not there is said to be missing', () => {
  assert.equal(partOf(undefined, 10), null);
  assert.equal(partOf('bytes=0-1,4-5', 10), null);
  assert.deepEqual(partOf('bytes=2-4', 10), { start: 2, end: 4 });
  assert.deepEqual(partOf('bytes=7-', 10), { start: 7, end: 9 });
  assert.deepEqual(partOf('bytes=-3', 10), { start: 7, end: 9 });
  assert.equal(partOf('bytes=10-', 10), false);
});

test('a photo is kept sealed with its item, is shown from there, and can be undone', async (t) => {
  const fx = await start(t);
  const { status, node } = await fx.add(png(), 'Raised beds "2026".png', { type: 'image/png' });
  assert.deepEqual([status, node.kind, node.title, node.topic], [201, 'media', 'Raised beds "2026"', 'garden']);
  const [file] = fx.filesIn('research');
  assert.ok(!fs.readFileSync(file).includes('zucchini'), 'it can be read on the disk');
  // Backups and emptying the bin find files by this.
  assert.deepEqual(queryStoredFileRefs(fx.srv.coordinator.researchDb), [`media/${path.basename(file)}`]);

  const shown = await fx.ask(`${RESEARCH}/files/${node.id}`);
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), png());
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.equal(shown.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.match(shown.headers.get('content-disposition'), /^inline; filename\*=UTF-8''Raised%20beds%20%222026%22\.png$/);
  assert.equal((await fetch(`${fx.base}${RESEARCH}/files/${node.id}`)).status, 403, 'someone not signed in');

  await fx.ask(`${RESEARCH}/nodes/${node.id}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 404);
});

test('a sound plays in parts, and what can carry a script is only saved', async (t) => {
  const fx = await start(t);
  const sound = wav(5 * 1024 * 1024);
  const { node } = await fx.add(sound, 'Rain.wav');
  const part = await fx.ask(`${RESEARCH}/files/${node.id}`, { headers: { range: 'bytes=100-' } });
  assert.equal(part.status, 206);
  const got = Buffer.from(await part.arrayBuffer());
  assert.equal(part.headers.get('content-range'), `bytes 100-${100 + got.length - 1}/${sound.length}`);
  assert.ok(got.length < sound.length && got.equals(sound.subarray(100, 100 + got.length)));
  const past = await fx.ask(`${RESEARCH}/files/${node.id}`, { headers: { range: `bytes=${sound.length}-` } });
  assert.equal(past.status, 416);
  for (const [text, name] of [
    ['<svg onload="alert(1)">', 'plan.svg'],
    ['%PDF-1.7', 'plan.pdf'],
    ['<script>', 'plan.png'],
  ]) {
    const { node: item } = await fx.add(Buffer.from(text), name, { type: 'image/png' });
    const r = await fx.ask(`${RESEARCH}/files/${item.id}`);
    assert.match(r.headers.get('content-disposition'), /^attachment/, name);
  }
});

test('a file that is sent again with the same id is stored once, and never takes the place of another item', async (t) => {
  const app = await start(t);
  const one = Buffer.from('one file');
  const first = await app.add(one, 'One.txt', { id: 'node-a1' });
  const again = await app.add(one, 'One.txt', { id: 'node-a1' });
  assert.deepEqual([first.node.id, again.node.id, again.node.rev], ['node-a1', 'node-a1', first.node.rev]);
  assert.equal((await app.add(Buffer.from('another'), 'Two.txt', { id: 'node-a1' })).status, 409);
  assert.equal((await app.add(one, 'One.txt', { id: '../x' })).status, 400);
  // The user found it and put it in the Bin, before the page sent it again.
  const headers = { 'content-type': 'application/json' };
  assert.ok((await app.ask(`${RESEARCH}/nodes/node-a1`, { method: 'DELETE', headers, body: '{}' })).ok);
  const binned = await app.add(one, 'One.txt', { id: 'node-a1' });
  assert.equal(binned.status, 409);
  assert.match(JSON.stringify(binned), /in the Bin now/);
  assert.equal(app.filesIn('research').length, 1);
});

test('an empty file and one without an item are refused', async (t) => {
  const fx = await start(t);
  assert.equal((await fx.add(Buffer.alloc(0), 'a.png')).status, 400);
  assert.equal((await fx.ask(`${RESEARCH}/files/nothing`)).status, 404);
  assert.equal(
    (await fx.ask(`${RESEARCH}/files`, { method: 'POST', headers: { 'x-thoughtknot-csrf': 'no' } })).status,
    403,
  );
});

test('a private file needs the open private vault, and an assistant can open none', async (t) => {
  const fx = await start(t);
  const at = '/api/core/private';
  assert.equal((await fx.add(png(), 'a.png', { at })).status, 403);
  await fx.srv.store.keyRing.initAsync(PASS);
  const { status, node } = await fx.add(png(), 'a.png', { at });
  assert.equal(status, 201);
  assert.ok(!fs.readFileSync(fx.filesIn('private')[0]).includes('zucchini'));
  assert.equal((await fx.ask(`${at}/files/${node.id}`)).status, 200);
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 404, 'it is not in the other vault');
  fx.srv.store.keyRing.lock();
  assert.equal((await fx.ask(`${at}/files/${node.id}`)).status, 403);

  const { node: open } = await fx.add(png(), 'b.png');
  const { coordinator } = fx.srv;
  for (const ask of [
    { method: 'GET', path: `/files/${open.id}` },
    { method: 'POST', path: '/files', body: {} },
  ]) {
    // The door for assistants is closed before the route is reached, and the route refuses the app window beside one.
    for (const [isAppWindow, code] of [
      [false, 'not_found'],
      [true, 'forbidden'],
    ]) {
      const { result } = await dispatchMcpCoreRequest(1, ask, { coordinator, isAppWindow });
      assert.deepEqual([result.structuredContent.ok, result.structuredContent.code], [false, code]);
    }
  }
});

test('the same file is stored once, and goes when the bin is emptied and nothing uses it any more', async (t) => {
  const fx = await start(t);
  const { node: one } = await fx.add(png(), 'a.png');
  const { node: two } = await fx.add(png(), 'the same.png');
  assert.equal(fx.filesIn('research').length, 1);
  const { researchDb: db } = fx.srv.coordinator;
  const dirs = {
    zoneDir: path.join(fx.vaultRoot, 'research'),
    blobsDir: path.join(fx.vaultRoot, 'blobs', 'research'),
  };
  const headers = { 'content-type': 'application/json' };
  const isThere = [];
  for (const { id } of [one, two]) {
    await fx.ask(`${RESEARCH}/nodes/${id}`, { method: 'DELETE', headers, body: '{}' });
    emptyBin(db, { asAt: listBin(db).as_at, ...dirs });
    isThere.push(fx.filesIn('research').length);
  }
  assert.deepEqual(isThere, [1, 0]);
});

/** Another window empties the bin at the worst moment, or the item can't be saved. */
test('a file is never said to be kept when it is not, and one without an item goes again', async (t) => {
  const fx = await start(t);
  const { researchDb: db, researchRepo: repo } = fx.srv.coordinator;
  const dirs = {
    zoneDir: path.join(fx.vaultRoot, 'research'),
    blobsDir: path.join(fx.vaultRoot, 'blobs', 'research'),
  };
  const { node: old } = await fx.add(png(), 'a.png');
  await fx.ask(`${RESEARCH}/nodes/${old.id}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const { createNode } = Object.getPrototypeOf(repo);
  const create = t.mock.method(repo, 'createNode', function (...args) {
    emptyBin(db, { asAt: listBin(db).as_at, ...dirs });
    assert.equal(fx.filesIn('research').length, 0);
    return createNode.apply(this, args);
  });
  const { status, node } = await fx.add(png(), 'b.png');
  assert.equal(status, 201);
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 200);

  create.mock.mockImplementation(() => {
    throw new Error('database is locked');
  });
  assert.notEqual((await fx.add(png('lost'), 'c.png')).status, 201);
  assert.equal(fx.filesIn('research').length, 1);
  assert.notEqual((await fx.add(png(), 'b again.png')).status, 201);
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 200, 'a file in use went');
  create.mock.restore();

  // When it can't be read for a moment and can't be written either, the copy that other items use stays.
  const [kept] = fx.filesIn('research');
  const { readFileSync, renameSync } = fs;
  const fail =
    (real) =>
    (at, ...more) => {
      if (more.concat(at).includes(kept)) throw new Error('disk');
      return real(at, ...more);
    };
  const broken = [
    t.mock.method(fs, 'readFileSync', fail(readFileSync)),
    t.mock.method(fs, 'renameSync', fail(renameSync)),
  ];
  assert.notEqual((await fx.add(png(), 'c.png')).status, 201);
  for (const one of broken) one.mock.restore();
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 200, 'a good copy went');

  fs.truncateSync(kept, 40);
  assert.equal((await fx.add(png(), 'd.png')).status, 201);
  fx.srv.store.keyRing.lock();
  const { original } = JSON.parse(repo.getNode(node.id).representations);
  assert.ok(readStoredFile(fx.srv.store, 'research', original).equals(png()), 'the damaged copy stayed');
});

test('a new title takes the place of the old name, and an assistant can not give an item another file', async (t) => {
  const fx = await start(t);
  const { coordinator } = fx.srv;
  const { node } = await fx.add(png(), 'Zebra payslip.png');
  const { node: other } = await fx.add(png('other'), 'Other.png');
  assert.equal(coordinator.researchRepo.updateNode(node.id, node.rev, { title: 'Photo 3/4' }).title, 'Photo 3/4');
  const mcp = async (ask) => (await dispatchMcpCoreRequest(1, ask, { coordinator })).result.structuredContent;
  assert.ok(!JSON.stringify(await mcp({ method: 'GET', path: `/nodes/${node.id}` })).includes('Zebra'));
  const { data } = await mcp({ method: 'GET', path: '/search?q=zebra' });
  assert.equal(data.count, 0);
  const shown = await fx.ask(`${RESEARCH}/files/${node.id}`);
  assert.match(shown.headers.get('content-disposition'), /''Photo%203-4\.png$/);
  const patch = { representations: JSON.parse(other.representations) };
  const at = `/nodes/${node.id}`;
  const refused = await mcp({ method: 'PATCH', path: at, body: { patch, expected_rev: node.rev + 1 } });
  assert.deepEqual([refused.ok, refused.code], [false, 'forbidden']);
  const words = { patch: { content_json: { filename: '\ud800.png' } }, expected_rev: node.rev + 1 };
  await mcp({ method: 'PATCH', path: at, body: words });
  assert.equal((await fx.ask(`${RESEARCH}/files/${node.id}`)).status, 200);
});

test('a backup holds every file, still sealed, and gives back the same bytes', async (t) => {
  const fx = await start(t);
  const files = [png(), wav(100_000), Buffer.from('%PDF-1.7 zucchini')];
  const ids = [];
  for (const [i, buf] of files.entries()) ids.push((await fx.add(buf, `file ${i}`)).node.id);
  const backupDir = path.join(fx.dir, 'backup');
  const { researchDb } = fx.srv.coordinator;
  createVaultBackup({ vaultRoot: fx.vaultRoot, backupDir, studioDb: researchDb });
  const root = path.join(fx.dir, 'restored');
  restoreVaultBackup(backupDir, root, { keyProvider: researchDb.keyProvider });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: root, keyHex: 'd4'.repeat(32) });
  const store = new SqliteVaultStore(root, { coordinator, autoLockMs: 0 });
  t.after(() => (store.close?.(), coordinator.close()));
  for (const [i, id] of ids.entries()) {
    const { original } = JSON.parse(coordinator.researchRepo.getNode(id).representations);
    assert.ok(readStoredFile(store, 'research', original).equals(files[i]));
    assert.ok(!fs.readFileSync(path.join(root, 'research', original)).includes('zucchini'));
  }
});

test('another file takes the place of one, and the earlier one can be opened, put back and is in the backup', async (t) => {
  const fx = await start(t);
  const { node } = await fx.add(png('first'), 'Plan.png', { type: 'image/png' });
  const markOf = (one) => path.basename(JSON.parse(one.representations).original).slice(0, 16);
  const put = async (buf, name, { rev = node.rev, id = node.id } = {}) => {
    const headers = { 'content-type': 'application/octet-stream', 'x-thoughtknot-name': encodeURIComponent(name) };
    const r = await fx.ask(`${RESEARCH}/files/${id}?rev=${rev}`, { method: 'PUT', headers, body: buf });
    return { status: r.status, ...(await r.json()) };
  };
  const read = async (query = '') => {
    const r = await fx.ask(`${RESEARCH}/files/${node.id}${query}`);
    return r.status === 200 ? Buffer.from(await r.arrayBuffer()) : r.status;
  };
  assert.match((await put(png('first'), 'Plan.png')).error, /the file that is here already/);
  assert.match((await put(wav(50), 'Song.wav')).error, /This item is a photo, and "Song\.wav" is not/);
  assert.equal(fx.filesIn('research').length, 1, 'what was refused is not kept');
  const jpg = Buffer.from('\xff\xd8\xffsecond', 'latin1');
  const now = await put(jpg, 'Newer.jpg');
  assert.deepEqual([now.status, now.node.title, now.node.id], [200, 'Plan', node.id]);
  assert.equal((await put(png('third'), 'Third.png')).status, 409, 'someone else was first');
  const inExport = wordsOf({ ...now.node, content: JSON.parse(now.node.content_json) });
  assert.deepEqual([inExport.parts, inExport.kept], [[], {}], 'a copy of everything has nothing about it as words');
  assert.deepEqual(await read(), jpg);
  assert.deepEqual(await read(`?v=${markOf(node)}`), png('first'));
  assert.deepEqual(await read(`?v=${markOf(now.node)}`), jpg);
  const other = await fx.add(png('of another item'), 'Other.png');
  assert.equal(await read(`?v=${markOf(other.node)}`), 404, 'only a file of this item');
  assert.equal(await read('?v=../../x'), 404);
  // A file from an older vault is named after its title, and that can have a full stop in it.
  const old = `media/${'ab'.repeat(6)}-v.2.png`;
  fs.writeFileSync(path.join(fx.vaultRoot, 'research', old), png('old'));
  const user = { actorKind: 'human', actorId: 'human', now: new Date().toISOString() };
  const named = { representations: { original: old } };
  fx.srv.coordinator.researchRepo.updateNode(other.node.id, 1, named, user);
  const dotted = await fx.ask(`${RESEARCH}/files/${other.node.id}?v=${path.basename(old).slice(0, 16)}`);
  assert.equal(dotted.status, 200);

  const { changes } = await (await fx.ask(`${RESEARCH}/history?note=${node.id}`)).json();
  assert.equal(changes[0].label, 'Replaced the file of "Plan"');
  assert.deepEqual(changes[0].parts, [
    {
      ...{ name: 'File', was: '', now: '', isLook: false, title: 'Plan' },
      file: {
        id: node.id,
        was: { mark: markOf(node), ending: 'PNG', size: png('first').length },
        now: { mark: markOf(now.node), ending: 'JPG', size: jpg.length },
      },
    },
  ]);
  const db = fx.srv.coordinator.researchDb;
  const json = { 'content-type': 'application/json' };
  await fx.ask(`${RESEARCH}/nodes/${other.node.id}`, { method: 'DELETE', headers: json, body: '{}' });
  emptyBin(db, {
    asAt: listBin(db).as_at,
    zoneDir: path.join(fx.vaultRoot, 'research'),
    blobsDir: path.join(fx.vaultRoot, 'blobs', 'research'),
  });
  assert.equal(fx.filesIn('research').length, 2, 'the file of the other item went');
  assert.deepEqual(await read(`?v=${markOf(node)}`), png('first'), 'and this one did not');
  const backupDir = path.join(fx.dir, 'backup');
  createVaultBackup({ vaultRoot: fx.vaultRoot, backupDir, studioDb: db });
  const kept = fs.readdirSync(backupDir, { recursive: true }).map(String);
  assert.ok(
    kept.some((one) => one.includes(markOf(node))),
    'and it is in the backup',
  );
  const undone = await fx.ask(`${RESEARCH}/steps/undo`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ step: changes[0].step }),
  });
  assert.equal(undone.status, 200);
  assert.deepEqual(await read(), png('first'));

  await fx.ask(`${RESEARCH}/nodes/${node.id}`, { method: 'DELETE', headers: json, body: '{}' });
  assert.equal(await read(), 404);
  assert.deepEqual(await read(`?v=${markOf(now.node)}`), jpg, 'the history shows it while it is in the bin');

  // Two recordings of the same length, of a kind that only its own words tell from a video.
  const sound = (letter) => Buffer.concat([Buffer.from('\x1a\x45\xdf\xa3', 'latin1'), Buffer.from(letter.repeat(40))]);
  const song = (await fx.add(sound('a'), 'Song.webm', { type: 'audio/webm' })).node;
  const headers = { 'content-type': 'audio/webm', 'x-thoughtknot-name': 'Song.webm' };
  const at = `${RESEARCH}/files/${song.id}`;
  const again = await fx.ask(`${at}?rev=1`, { method: 'PUT', headers, body: sound('b') });
  assert.equal(again.status, 200);
  assert.match((await fx.ask(`${at}?v=${markOf(song)}`)).headers.get('content-type'), /^audio\//);
  const [{ parts }] = (await (await fx.ask(`${RESEARCH}/history?note=${song.id}`)).json()).changes;
  assert.deepEqual([parts[0].file.was.ending, parts[0].file.was.size], ['WEBM', 44]);
  const track = { id: 'tl', container_id: song.id, name: 'Birds', audio_node_id: song.id, duration_ms: 900 };
  createTimelineTrack(db, track, user);
  const third = await fx.ask(`${at}?rev=2`, { method: 'PUT', headers, body: sound('c') });
  assert.match((await third.json()).error, /This sound is on a timeline/);
  assert.deepEqual(await read(`?v=${markOf(now.node)}`), jpg, 'and the other one can still be opened');
});
