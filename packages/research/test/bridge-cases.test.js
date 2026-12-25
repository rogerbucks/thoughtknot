// The messages of the native store bridge (packages/research/spec/64-native-apps.md). The cases are in
// tests/fixtures/bridge-cases.json. The Swift core answers them in swift/ThoughtKnotCore. This test holds the stand-in
// of tests/native-host.js to the same answers. So the page, which the nativestore scenario runs over that stand-in,
// has met the answers the Swift core gives. Spec section 81: test_research_app_native_bridge proves
// research_app_native_bridge.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const file = JSON.parse(read('../tests/fixtures/bridge-cases.json'));

/** The stand-in, run outside a browser: what it sends back for each message, in order. */
const standIn = () => {
  const sent = [];
  const later = [];
  const window = { __tkNative: { receive: (text) => sent.push(JSON.parse(text)) } };
  vm.runInNewContext(read('../tests/native-host.js'), { window, setTimeout: (f) => later.push(f), JSON, Object });
  return {
    window,
    saved(done) {
      window.__tkSaved(done);
      while (later.length) later.shift()();
      return sent.splice(0);
    },
    press(confirm) {
      window.__tkPress(confirm);
      while (later.length) later.shift()();
      return sent.splice(0);
    },
    answer(a) {
      window.__tkAnswer(a);
      while (later.length) later.shift()();
      return sent.splice(0);
    },
    news(s) {
      if (s.hear) window.__tkHear(s.hear);
      else window.__tkRun(s.run.name, s.run.input);
      while (later.length) later.shift()();
      return sent.splice(0);
    },
    handle(message) {
      window.__tkHost.post(message);
      while (later.length) later.shift()();
      return sent.splice(0);
    },
  };
};

/** A copy as plain data: the script makes its objects in a world of its own. */
const plain = (x) => JSON.parse(JSON.stringify(x));

/** An answer with its error kept by code alone: each side words its own sentence. */
const byCode = (m) => (m.error ? { ...m, error: { code: m.error.code } } : m);

describe('the native store bridge, as the shared cases write it', () => {
  test('the stand-in for the native side gives the answers of every bridge case', () => {
    assert.ok(file.cases.length >= 20, 'the bridge cases were not read');
    const wrong = [];
    for (const c of file.cases) {
      const host = standIn();
      c.steps.forEach((s, i) => {
        const did =
          s.hear || s.run
            ? host.news(s)
            : s.send
              ? host.handle(s.send)
              : s.answer
                ? host.answer(s.answer)
                : s.saved !== undefined
                  ? host.saved(s.saved)
                  : host.press(s.press);
        const got = did.map(byCode);
        try {
          assert.deepEqual(got, s.expect);
        } catch {
          wrong.push({ name: c.name, step: i, expected: s.expect, got });
        }
      });
    }
    assert.deepEqual(wrong, []);
  });

  // test_research_app_device_rule_views proves research_app_device_rule_views.
  test('the stand-in and the mock store hold the rule on a rev to the collections the core names', () => {
    const named = JSON.parse(read('../tests/fixtures/backup-cases.json')).collections;
    assert.deepEqual([...standIn().window.__tkCollections].sort(), [...named].sort());
    // every scenario checks the page's saves against the same rule, over the mock store (tests/mock.js, deviceRule)
    const mock = read('../tests/mock.js');
    const app = /var APP = \[([^\]]*)\]/
      .exec(mock)[1]
      .match(/'[a-z]+'/g)
      .map((x) => x.slice(1, -1));
    assert.deepEqual(app.sort(), [...named].sort());
    assert.match(mock, /deviceRule\('set', path, c, id, o\);/);
    assert.match(mock, /deviceRule\('update', path, c, id, o\);/);
    assert.match(read('../tests/pw.cjs'), /console\.log\('DEVICE RULE: /);
  });

  test('the stand-in starts from the person and the records the bridge cases name', () => {
    const w = standIn().window;
    const seed = Object.entries(w.__tkStore).flatMap(([c, rows]) =>
      Object.entries(rows).map(([id, data]) => ({ path: `${c}/${id}`, data })),
    );
    assert.deepEqual(JSON.parse(JSON.stringify(seed)), file.seed);
    assert.equal(w.__tkHome, `data/users/${file.person.id}/rb/`);
  });

  // test_research_app_native_confirm proves research_app_native_confirm: the Swift core answers these same cases.
  test('a save that makes something official is held until the Confirm button, and a page cannot press it', () => {
    const path = 'data/users/n1/rb/items/i1';
    const official = { status: 'official', verifiedAt: '2026-12-24', rev: 2 };
    const host = standIn();
    assert.deepEqual(host.handle({ v: 1, id: 1, op: 'update', path, data: official }), []);
    assert.equal(host.window.__tkStore['data/users/n1/rb/items'].i1.status, 'not checked');
    assert.equal(host.window.__tkAsks.length, 1);
    // no message a page can send presses the button
    for (const op of ['confirm', 'press', 'approve'])
      assert.deepEqual(host.handle({ v: 1, id: 2, op, path, confirm: true, press: true }).map(byCode), [
        { id: 2, ok: false, error: { code: 'invalid_argument' } },
      ]);
    assert.equal(host.window.__tkStore['data/users/n1/rb/items'].i1.status, 'not checked');
    assert.deepEqual(host.press(true), [{ id: 1, ok: true }]);
    assert.equal(host.window.__tkStore['data/users/n1/rb/items'].i1.status, 'official');
    const pressed = file.cases.filter((c) => c.steps.some((s) => s.press !== undefined));
    assert.ok(pressed.length >= 8, 'the shared cases must hold the Confirm button');
    assert.ok(
      pressed.some((c) => c.steps.some((s) => s.press === false)),
      'and a Cancel',
    );
  });

  // test_research_app_device_store proves research_app_device_store: the Swift store on the device answers these
  // same cases in swift/ThoughtKnotCore.
  test('a save that does not follow the stored copy is refused as stale, and the stored copy stays', () => {
    const path = 'data/users/n1/rb/items/i1';
    const ask = (host, op, data) => host.handle({ v: 1, id: 1, op, path, data }).map(byCode);
    const stale = [{ id: 1, ok: false, error: { code: 'aborted' } }];
    const host = standIn();
    const held = { ...host.window.__tkStore['data/users/n1/rb/items'].i1 };
    assert.equal(held.rev, 1);
    assert.deepEqual(ask(host, 'set', { ...held, name: 'Same rev' }), stale);
    assert.deepEqual(ask(host, 'set', { ...held, name: 'Older', rev: 0 }), stale);
    assert.deepEqual(ask(host, 'update', { name: 'No rev' }), stale);
    assert.deepEqual({ ...host.window.__tkStore['data/users/n1/rb/items'].i1 }, held);
    assert.deepEqual(ask(host, 'update', { name: 'Next', rev: 2 }), [{ id: 1, ok: true }]);
    assert.equal(host.window.__tkStore['data/users/n1/rb/items'].i1.name, 'Next');
    const refusedInCases = file.cases.filter((c) =>
      c.steps.some((s) => s.expect.some((m) => m.error?.code === 'aborted')),
    );
    assert.ok(refusedInCases.length >= 5, 'the shared cases must hold the stale saves');
  });

  test('the bridge cases cover each call the bridge script makes, a refusal and a listener', () => {
    const names = file.cases.map((c) => c.name);
    assert.equal(new Set(names).size, names.length);
    const sends = file.cases.flatMap((c) => c.steps.filter((s) => s.send).map((s) => s.send));
    const made = [...read('../native/store-bridge.js').matchAll(/(?:ask\(\s*|op: )'(\w+)'/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(made)].sort(), [
      'ask',
      'claude',
      'delete',
      'dictate',
      'get',
      'list',
      'mic',
      'models',
      'save',
      'set',
      'tool',
      'unwatch',
      'update',
      'upload',
      'watch',
      'whoami',
    ]);
    for (const op of made)
      assert.ok(
        sends.some((s) => s.op === op),
        op,
      );
    const answers = file.cases.flatMap((c) => c.steps.flatMap((s) => s.expect));
    assert.ok(answers.some((a) => a.ok === false));
    assert.ok(answers.some((a) => a.watch !== undefined && a.docs));
    assert.ok(answers.some((a) => a.watch !== undefined && 'doc' in a));
    // requests to Claude: answered, failed and refused, and an app that cannot ask it
    const steps = file.cases.flatMap((c) => c.steps);
    assert.ok(steps.some((s) => s.answer?.text && s.expect[0]?.text === s.answer.text));
    assert.ok(steps.some((s) => s.answer?.error && s.expect[0]?.ok === false));
    const refused = steps.filter((s) => s.send?.op === 'ask' && s.expect[0]?.ok === false);
    assert.deepEqual([...new Set(refused.map((s) => s.expect[0].error.code))].sort(), [
      'image_rejected',
      'invalid_request',
      'rate_limited',
    ]);
    const host = standIn();
    host.window.__tkNoClaude = true;
    assert.deepEqual(host.handle({ v: 1, id: 1, op: 'claude' }), [{ id: 1, ok: true, limits: null }]);
  });

  // with test/swift-run.test.js, test_research_app_native_shell proves research_app_native_shell
  test('to a native app the bridge script sends each message as JSON text, and takes the answer as JSON text', async () => {
    const posted = [];
    const window = { webkit: { messageHandlers: { thoughtknot: { postMessage: (m) => posted.push(m) } } } };
    vm.runInNewContext(read('../native/store-bridge.js'), { window, setTimeout, JSON, Object, Promise, String });
    const db = await window.claude.use('db');
    const asked = db.doc('data/users/n1/rb/items/i1').get();
    assert.equal(posted.length, 1);
    assert.equal(typeof posted[0], 'string');
    const sent = JSON.parse(posted[0]);
    assert.deepEqual({ ...sent, id: 0 }, { id: 0, op: 'get', path: 'data/users/n1/rb/items/i1', v: 1 });
    window.__tkNative.receive(JSON.stringify({ id: sent.id, ok: true, doc: { id: 'i1', data: { name: 'Made up' } } }));
    const snap = await asked;
    assert.equal(snap.exists, true);
    assert.deepEqual(snap.data(), { name: 'Made up' });
  });

  // test_research_app_mac_claude proves research_app_mac_claude
  test('the bridge script asks Claude in one message and gives the page one whole answer, or none where the app has no Claude', async () => {
    const page = () => {
      const posted = [];
      const window = { __tkHost: { post: (m) => posted.push(m) } };
      vm.runInNewContext(read('../native/store-bridge.js'), {
        window,
        setTimeout,
        JSON,
        Object,
        Promise,
        String,
        Array,
        AbortController,
      });
      const answer = (more) => window.__tkNative.receive({ id: posted.at(-1).id, ok: true, ...more });
      return { window, posted, answer };
    };
    const without = page();
    const none = without.window.claude.use('sample');
    without.answer({ limits: null });
    assert.equal(await none, null);

    const { window, posted, answer } = page();
    const found = window.claude.use('sample');
    answer({ limits: { maxPromptBytes: 10 } });
    const sample = await found;
    assert.deepEqual(plain(await sample.limits()), { maxPromptBytes: 10 });
    const heard = [];
    const asked = sample('Made up?', { modelTier: 'quick', onText: (t) => heard.push(plain(t)) });
    while (posted.at(-1).op !== 'ask') await Promise.resolve();
    assert.deepEqual(plain({ ...posted.at(-1), id: 0 }), {
      id: 0,
      op: 'ask',
      turns: [{ role: 'user', content: 'Made up?' }],
      tier: 'quick',
      web: false,
      images: [],
      json: false,
      live: true,
      tools: [],
      v: 1,
    });
    answer({ text: 'Yes', truncated: false, tier: 'quick', sources: [] });
    assert.deepEqual(plain(await asked), { text: 'Yes', truncated: false, modelTierApplied: 'quick' });
    assert.deepEqual(heard, [{ text: 'Yes', delta: 'Yes' }]);
  });

  // test_research_app_local_ai proves research_app_local_ai
  test('the bridge script lists the models of this Mac, and names the one that a request is for', async () => {
    const posted = [];
    const window = { __tkHost: { post: (m) => posted.push(m) } };
    const world = { window, setTimeout, JSON, Object, Promise, String, Array, AbortController };
    vm.runInNewContext(read('../native/store-bridge.js'), world);
    const tell = (m) => window.__tkNative.receive(m);
    const listed = (await window.claude.use('models')).list();
    assert.equal(posted.at(-1).op, 'models');
    tell({ id: posted.at(-1).id, ok: true, models: ['small:1b'] });
    assert.deepEqual(plain(await listed), ['small:1b']);
    const found = window.claude.use('sample');
    tell({ id: posted.at(-1).id, ok: true, limits: {} });
    const asked = (await found)('Hi', { model: 'small:1b', json: true });
    asked.catch(() => {});
    for (let turn = 0; posted.at(-1).op !== 'ask'; turn++) {
      assert.ok(turn < 1000);
      await new Promise((ok) => setImmediate(ok));
    }
    assert.deepEqual([posted.at(-1).model, posted.at(-1).json], ['small:1b', true]);
  });

  // test_research_app_mac_claude_tools proves research_app_mac_claude_tools
  test('the bridge script shows an answer as it is written, and runs a function of the page for Claude', async () => {
    const posted = [];
    const window = { __tkHost: { post: (m) => posted.push(m) } };
    const world = { window, setTimeout, JSON, Object, Promise, String, Array, AbortController };
    vm.runInNewContext(read('../native/store-bridge.js'), world);
    const tell = (m) => window.__tkNative.receive(m);
    const until = async (op, n = 1) => {
      for (let turn = 0; posted.filter((m) => m.op === op).length < n; turn++) {
        assert.ok(turn < 1000, 'the script never sent ' + op);
        await new Promise((ok) => setImmediate(ok));
      }
      return plain(posted.filter((m) => m.op === op).at(-1));
    };
    const found = window.claude.use('sample');
    tell({ id: posted.at(-1).id, ok: true, limits: {} });
    const sample = await found;
    const heard = [];
    let signal;
    const tools = [
      { name: 'read', description: 'Reads', execute: (x, more) => ((signal = more.signal), { got: x.part }) },
      { name: 'fail', description: 'Fails', execute: () => Promise.reject(new Error('Not there.')) },
    ];
    const asked = sample('Hi', { tools, onText: (t) => heard.push(plain(t)) });
    asked.catch(() => {});
    const m = await until('ask');
    assert.equal(m.live, true);
    assert.deepEqual(m.tools, [
      { name: 'read', description: 'Reads' },
      { name: 'fail', description: 'Fails' },
    ]);
    tell({ ask: m.id, text: 'Let' });
    tell({ ask: m.id, text: 'Let me' });
    tell({ ask: 999, text: 'Not mine' });
    tell({ ask: m.id, run: 1, name: 'read', input: { part: 'all' } });
    assert.deepEqual(await until('tool'), { op: 'tool', run: 1, result: '{"got":"all"}', v: 1 });
    tell({ ask: m.id, run: 2, name: 'fail', input: {} });
    assert.deepEqual(await until('tool', 2), { op: 'tool', run: 2, error: 'Not there.', v: 1 });
    tell({ ask: m.id, run: 3, name: 'nowhere', input: {} });
    assert.equal(typeof (await until('tool', 3)).error, 'string');
    assert.equal(signal.aborted, false);
    tell({ id: m.id, ok: true, text: 'Let me see.', truncated: false, tier: 'default', sources: [] });
    assert.equal((await asked).text, 'Let me see.');
    assert.equal(signal.aborted, true);
    assert.deepEqual(heard, [
      { text: 'Let', delta: 'Let' },
      { text: 'Let me', delta: ' me' },
      { text: 'Let me see.', delta: ' see.' },
    ]);
  });

  // test_research_app_native_files proves research_app_native_files: the Swift core answers the same cases.
  test('the page hands a file to the app as its name and bytes, and asks about the microphone alone', async () => {
    const posted = [];
    const window = { __tkHost: { post: (m) => posted.push(m) } };
    const world = { window, JSON, Object, Promise, String, Array, ArrayBuffer, Uint8Array, TextEncoder, btoa };
    vm.runInNewContext(read('../native/store-bridge.js'), world);
    const tell = (m) => window.__tkNative.receive(m);
    const posts = async (n) => {
      for (let turn = 0; posted.length < n; turn++) {
        assert.ok(turn < 1000);
        await new Promise((ok) => setImmediate(ok));
      }
      return posted[n - 1];
    };
    const D = await window.claude.use('downloads');
    // text, bytes and a file of the page's all cross as base64 text
    const text = D.save({ filename: 'Notes.md', data: 'Héllo' });
    assert.deepEqual(plain(await posts(1)), { id: 1, op: 'save', name: 'Notes.md', data: 'SMOpbGxv', v: 1 });
    tell({ id: 1, ok: true, status: 'saved' });
    assert.deepEqual(plain(await text), { status: 'saved' });
    const bytes = D.save({ filename: 'a.zip', data: new Uint8Array([80, 75, 3, 4]) });
    assert.equal((await posts(2)).data, 'UEsDBA==');
    tell({ id: 2, ok: false, error: { code: 'declined', message: '' } });
    await assert.rejects(bytes, (e) => e.code === 'declined');
    const blob = D.save({ filename: 'b.bin', data: new Blob([new Uint8Array([1, 2, 3])]) });
    assert.equal((await posts(3)).data, 'AQID');
    tell({ id: 3, ok: true, status: 'saved' });
    await blob;
    // a long file is not cut where the bytes are joined
    const long = new Uint8Array(100000).fill(65);
    D.save({ filename: 'long.txt', data: long }).catch(() => {});
    assert.equal(Buffer.from((await posts(4)).data, 'base64').length, 100000);
    await assert.rejects(D.save({ filename: 'x', data: 5 }), (e) => e.code === 'invalid_argument');
    const P = await window.claude.use('permissions');
    assert.equal(await P.state('camera'), 'unavailable');
    const mic = P.state('microphone');
    assert.equal((await posts(5)).op, 'mic');
    tell({ id: 5, ok: true, state: 'prompt' });
    assert.equal(await mic, 'prompt');
    // the stand-in holds a file until the app's own panel is answered: no message of a page answers it
    const host = standIn();
    assert.deepEqual(host.handle({ v: 1, id: 1, op: 'save', name: 'a.txt', data: 'YQ==' }), []);
    for (const op of ['saved', 'save-done', 'panel'])
      assert.deepEqual(host.handle({ v: 1, id: 2, op, saved: true, token: 1, path: 'x' }).map(byCode).length, 1);
    assert.equal(host.window.__tkSaving.length, 1);
    assert.deepEqual(host.saved(true), [{ id: 1, ok: true, status: 'saved' }]);
  });

  // test_research_app_kept_files proves research_app_kept_files: the Swift core answers the same cases.
  test("the page hands a picture to the app under a new id, and shows it again at the app's own address", async () => {
    const posted = [];
    const window = { __tkHost: { post: (m) => posted.push(m) } };
    const crypto = { getRandomValues: (a) => a.fill(7) };
    const world = {
      window,
      JSON,
      Object,
      Promise,
      String,
      Number,
      Array,
      ArrayBuffer,
      Uint8Array,
      TextEncoder,
      btoa,
      crypto,
    };
    vm.runInNewContext(read('../native/store-bridge.js'), world);
    const A = await window.claude.use('assets');
    const kept = A.upload(new File([new Uint8Array([137, 80, 78, 71])], 'Diagram.PNG', { type: 'IMAGE/PNG' }));
    for (let turn = 0; !posted.length; turn++) {
      assert.ok(turn < 1000);
      await new Promise((ok) => setImmediate(ok));
    }
    const m = plain(posted[0]);
    assert.match(m.file, /^f[a-z0-9]{20}$/);
    assert.deepEqual(m, {
      id: 1,
      op: 'upload',
      file: m.file,
      name: 'Diagram.PNG',
      type: 'image/png',
      data: 'iVBORw==',
      v: 1,
    });
    window.__tkNative.receive({ id: 1, ok: true, bytes: 4 });
    assert.deepEqual(plain(await kept), { id: m.file, url: 'tkfile://f/' + m.file, sizeBytes: 4 });
    // the stand-in keeps what the script sends, so the page's own upload meets the rules of the core
    const host = standIn();
    assert.deepEqual(host.handle(m), [{ id: 1, ok: true, bytes: 4 }]);
    // the page takes that address for a picture's, and no other address of that kind
    const safe = /function imgSafeUrl\(u\)\{[^\n]*\}/.exec(read('../src/js/42-images.js'))[0];
    const imgSafeUrl = vm.runInNewContext('(' + safe + ')');
    assert.equal(imgSafeUrl('tkfile://f/' + m.file), 'tkfile://f/' + m.file);
    for (const u of [
      'tkfile://f/../x',
      'tkfile://g/' + m.file,
      'tkfile://f/' + m.file + '/x',
      'tkfile://f/short',
      'file:///etc/hosts',
      'javascript:1',
    ])
      assert.equal(imgSafeUrl(u), '', u);
    assert.equal(imgSafeUrl('https://example.org/a.png'), 'https://example.org/a.png');
  });

  // test_research_app_dictation_bridge proves research_app_dictation.
  test('the bridge script gives the page dictation only where the app can listen, and passes on what the app heard', async () => {
    const page = () => {
      const posted = [];
      const window = { __tkHost: { post: (m) => posted.push(m) } };
      vm.runInNewContext(read('../native/store-bridge.js'), {
        window,
        setTimeout,
        JSON,
        Object,
        Promise,
        String,
        Array,
      });
      const answer = (more, ok = true) => window.__tkNative.receive({ id: posted.at(-1).id, ok, ...more });
      return { window, posted, answer };
    };
    // an app that cannot listen: the page gets nothing, and so shows no microphone for dictation
    const none = page();
    const asked = none.window.claude.use('dictation');
    assert.deepEqual({ ...none.posted[0], id: 0 }, { id: 0, op: 'dictate', do: 'can', v: 1 });
    none.answer({ can: false });
    assert.equal(await asked, null);

    const p = page();
    const wanted = p.window.claude.use('dictation');
    p.answer({ can: true });
    const d = await wanted;
    const got = [];
    const offPartial = d.onPartial((e) => got.push(['partial', e.text]));
    d.onFinal((e) => got.push(['final', e.text]));
    d.onState((e) => got.push(['state', e.state, e.reason]));
    assert.equal(d.active(), false);
    const started = d.start();
    assert.deepEqual({ ...p.posted.at(-1), id: 0 }, { id: 0, op: 'dictate', do: 'start', v: 1 });
    p.answer({});
    await started;
    const tell = (dictation) => p.window.__tkNative.receive(JSON.stringify({ dictation }));
    tell({ state: 'listening' });
    assert.equal(d.active(), true);
    tell({ partial: 'Made up' });
    offPartial();
    tell({ partial: 'Made up words' });
    tell({ final: 'Made up words.' });
    tell({ state: 'idle', reason: 'stopped' });
    assert.equal(d.active(), false);
    // a state the page does not know, and anything that is not an object, changes nothing
    tell({ state: 'recording' });
    tell('listening');
    assert.equal(d.active(), false);
    assert.deepEqual(got, [
      ['state', 'listening', undefined],
      ['partial', 'Made up'],
      ['final', 'Made up words.'],
      ['state', 'idle', 'stopped'],
    ]);
    // a start the app refuses reaches the page with its code, as the page's own words for it need
    const refused = d.start();
    p.answer({ error: { code: 'rate_limited', message: 'busy' } }, false);
    await assert.rejects(refused, (e) => e.code === 'rate_limited');
  });
});
