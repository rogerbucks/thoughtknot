// proves: ui_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers';
import vm from 'node:vm';
import '../web/known-names.js';

const WEB = path.resolve(import.meta.dirname, '..', 'web');

function makeEl(tag) {
  return {
    tagName: tag,
    className: '',
    textContent: '',
    value: '',
    style: {},
    dataset: {},
    attrs: {},
    children: [],
    isConnected: true,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
  };
}

function loadUi() {
  const window = { __TK_REGION__: globalThis.__TK_REGION__, __TK_WORDS__: globalThis.__TK_WORDS__ };
  const quietTimer = () => ({ unref() {} });
  const sandbox = { window, document: { createElement: makeEl }, setTimeout: quietTimer, clearTimeout: () => {} };
  for (const file of ['mm-feeds.js', 'mm-references.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(WEB, file), 'utf8'), sandbox, { filename: file });
  }
  return window;
}

function all(node, match, out = []) {
  if (match(node)) out.push(node);
  for (const child of node.children) all(child, match, out);
  return out;
}
const textOf = (root) =>
  all(root, (n) => n.textContent)
    .map((n) => n.textContent)
    .join(' | ');
const buttonNamed = (root, name) => all(root, (n) => n.tagName === 'button' && n.textContent === name)[0];
const settle = () => new Promise((resolve) => setImmediate(resolve));

const LISTS = (status, count) => [
  {
    source: 'cve',
    label: 'All CVEs',
    status,
    count,
    progress: 'Reading',
    error: '',
    last_ok_at: count ? '2026-12-30T00:00:00Z' : '',
  },
];
const record = (n) => ({
  record_id: `CVE-2026-${n}`,
  title: 'Router fault',
  vendor: 'Acme',
  product: 'Router',
  summary: 'A test fault.',
  score: 9.8,
  flagged: true,
  published: '2026-12-01',
  url: 'https://www.cve.org/',
  reference_id: null,
});

function open(answers) {
  const { __TK_FEEDS__: api } = loadUi();
  const calls = [];
  const said = [];
  const root = makeEl('div');
  const callTool = async (name, args) => {
    calls.push([name, args]);
    return { structuredContent: answers(name, args) };
  };
  api.renderSecurityList(root, {
    callTool,
    setStatus: (s) => said.push(s),
    onSnapshot: async () => {},
    onSelect: () => {},
    sources: [],
    activeTopic: 'workspace-main',
  });
  return { root, calls, said };
}

test('Before the download, the list says what it costs and starts only when asked', async () => {
  const { root, calls } = open((name) => ({
    lists: LISTS(name.endsWith('action') ? 'queued' : 'idle', 0),
    records: [],
  }));
  await settle();
  assert.match(textOf(root), /790 MB.*not in your backups/);
  buttonNamed(root, 'Download the list').onclick();
  await settle();
  assert.equal(JSON.stringify(calls.at(-1)), '["thoughtknot_list_action",{"action":"refresh"}]');
  assert.match(textOf(root), /Downloading the security list/);
  assert.equal(buttonNamed(root, 'Download the list'), undefined);
});

test('Search, filters, paging, details and saving use the list tools', async () => {
  const { root, calls, said } = open((name, args) => {
    if (name.endsWith('action')) return { status: 'saved', reference_id: 'ref_000000000001' };
    if (args.recordId)
      return { record: { ...record(1001), history: [{ changed_at: '2026-12-29', before: { score: 5 } }] } };
    return { lists: LISTS('ok', 2), hasMore: !args.offset, records: [record(args.offset ? 1002 : 1001)] };
  });
  await settle();
  assert.match(textOf(root), /CVE-2026-1001.*9\.8 Critical.*Known exploited/);

  buttonNamed(root, 'Show more').onclick();
  await settle();
  assert.equal(calls.at(-1)[1].offset, 1);
  assert.match(textOf(root), /CVE-2026-1001.*CVE-2026-1002/);

  all(root, (n) => n.className === 'tk-list-head')[0].onclick();
  await settle();
  assert.match(textOf(root), /2026-12-29: changed score/);
  buttonNamed(root, 'Save to References').onclick();
  await settle();
  assert.match(said.at(-1), /not checked/);
  assert.match(textOf(root), /In your References/);

  const box = all(root, (n) => n.type === 'search')[0];
  buttonNamed(root, 'Known exploited').onclick();
  await settle();
  assert.equal(calls.at(-1)[1].exploitedOnly, true);
  assert.equal(all(root, (n) => n.type === 'search')[0], box, 'the search box is not rebuilt while typing');
});

test('References hides archived alerts, and lists them to restore under Archived', () => {
  const { __TK_REFERENCES__: api } = loadUi();
  const calls = [];
  let root;
  const source = (id, status) => ({ id, title: id, trust_status: 'not checked', classification: { status } });
  const ctx = {
    sources: [source('kept', 'reference'), source('old-alert', 'archived')],
    callTool: async (name, args) => calls.push([name, args]),
    setStatus: () => {},
    onSnapshot: async () => {},
    onRerender: () => {
      root = makeEl('div');
      api.renderReferencesLens(root, ctx);
    },
  };
  ctx.onRerender();
  assert.match(textOf(root), /kept/);
  assert.doesNotMatch(textOf(root), /old-alert/);
  const usage = all(root, (n) => n.tagName === 'select')[0];
  usage.value = 'archived';
  usage.onchange();
  assert.match(textOf(root), /old-alert/);
  buttonNamed(root, 'Restore').onclick();
  assert.equal(calls[0][1].referenceId, 'old-alert');
  buttonNamed(root, 'Security list').onclick();
  assert.equal(all(root, (n) => n.attrs['aria-label'] === 'Security list').length, 1);
});
