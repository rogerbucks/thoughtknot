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
    press(confirm) {
      window.__tkPress(confirm);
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

/** An answer with its error kept by code alone: each side words its own sentence. */
const byCode = (m) => (m.error ? { ...m, error: { code: m.error.code } } : m);

describe('the native store bridge, as the shared cases write it', () => {
  test('the stand-in for the native side gives the answers of every bridge case', () => {
    assert.ok(file.cases.length >= 20, 'the bridge cases were not read');
    const wrong = [];
    for (const c of file.cases) {
      const host = standIn();
      c.steps.forEach((s, i) => {
        const got = (s.press === undefined ? host.handle(s.send) : host.press(s.press)).map(byCode);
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
    const made = [...read('../native/store-bridge.js').matchAll(/(?:ask\(|op: )'(\w+)'/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(made)].sort(), [
      'delete',
      'get',
      'list',
      'set',
      'unwatch',
      'update',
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
});
