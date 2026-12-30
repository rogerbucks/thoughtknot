// The ThoughtKnot icon shows everywhere a person meets the app, and it is one drawing (#3317).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_ICONS, SERVER_INFO, buildMcpAppHtml } from '../src/mcp-html.mjs';
import { serveStaticOrStudio } from '../src/server-static.mjs';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');
const icon = fs.readFileSync(path.join(PKG_DIR, 'web', 'icon.svg'), 'utf8');
const drawing = (svg) => svg.slice(svg.indexOf('<rect'));

function get(pathname) {
  const out = {};
  const res = {
    writeHead: (status, headers) => Object.assign(out, { status, type: headers['content-type'] }),
    end: (body) => Object.assign(out, { body: Buffer.from(body) }),
  };
  assert.equal(serveStaticOrStudio('GET', pathname, res), true);
  return out;
}

test('both web pages name the tab icon, and the server serves it', () => {
  for (const page of ['/', '/app']) {
    const html = get(page).body.toString('utf8');
    assert.ok(html.includes('<link rel="icon" href="/icon.svg" type="image/svg+xml" />'), page);
  }
  assert.equal(get('/icon.svg').type, 'image/svg+xml');
});

test('every icon in the web manifest exists and has the type it claims', () => {
  const { icons } = JSON.parse(get('/manifest.json').body.toString('utf8'));
  assert.ok(icons.some((i) => i.purpose === 'maskable'));
  for (const i of icons) {
    const res = get(i.src);
    assert.equal(res.status, 200, i.src);
    assert.equal(res.type, i.type, i.src);
    assert.ok(res.body.toString('utf8').includes('<circle'), i.src);
  }
});

test('the Antigravity app header draws the icon inline, with no slot left behind', () => {
  const html = buildMcpAppHtml();
  assert.ok(html.includes(drawing(icon).trim()));
  assert.ok(!html.includes('{{ICON_SVG}}'));
});

test('both plugins point at a bundled logo that is the same drawing', () => {
  for (const name of ['thoughtknot', 'thoughtknot-dev']) {
    const dir = path.join(REPO_ROOT, 'plugins', name);
    const { logo } = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
    assert.equal(drawing(fs.readFileSync(path.join(dir, logo), 'utf8')), drawing(icon), name);
  }
});

test('MCP clients get the same icon inside the message', () => {
  assert.equal(SERVER_INFO.icons, APP_ICONS);
  const [{ src, mimeType }] = APP_ICONS;
  const prefix = `data:${mimeType};base64,`;
  assert.ok(src.startsWith(prefix));
  assert.equal(Buffer.from(src.slice(prefix.length), 'base64').toString('utf8'), icon);
});
