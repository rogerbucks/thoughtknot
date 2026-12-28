// Portable, with no server (editor spec §40, portable_no_servers). The system works offline, on iOS, macOS and the web,
// and in corporate settings with no server installed.
// - Offline: every way to the network is a trap. A note is read and drawn, and no trap is touched.
// - No server: nothing a corporate install runs listens for connections. No package here holds a server.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { draw, loadEngine, readNote } from '@thoughtknot/core';
import { read, sourceFiles } from './repository/repo.js';

const BLOCK = "// graph: plan\n(a:Step {name: 'Design'}),\n(b:Step {name: 'Build'}),\n(a)-[:THEN]->(b)";
const SERVER =
  /\bcreateServer\b|\.listen\(\s*\d|\bfrom\s+['"]node:(http|https|net|http2)['"]|\bDeno\.serve\b|\bBun\.serve\b/;

describe('portable_no_servers', () => {
  // proves: portable_no_servers
  test('the app works offline: read and drawn with the network shut', async () => {
    const tried = [];
    const saved = {
      fetch: globalThis.fetch,
      WebSocket: globalThis.WebSocket,
      XMLHttpRequest: globalThis.XMLHttpRequest,
    };
    globalThis.fetch = (url) => (tried.push(String(url)), Promise.reject(new Error('offline')));
    globalThis.WebSocket = globalThis.XMLHttpRequest = function () {
      tried.push('socket');
      throw new Error('offline');
    };
    try {
      const engine = await loadEngine();
      const drawn = draw(readNote([BLOCK]).graphs.get('plan'), engine);
      assert.match(drawn.svg, /<svg/);
    } finally {
      Object.assign(globalThis, saved);
    }
    assert.deepEqual(tried, []);
  });

  // proves: portable_no_servers
  test('a corporate install starts no server', () => {
    // @thoughtknot/studio is an optional local-only PWA/MCP bridge, never bundled into corporate installs.
    const shipped = sourceFiles().filter((f) => !f.startsWith('packages/studio/'));
    assert.ok(
      shipped.some((f) => f.startsWith('packages/core/')) && shipped.some((f) => f.startsWith('packages/research/')),
    );
    for (const f of shipped) assert.doesNotMatch(read(f), SERVER, `${f} would start a server`);
  });
});
