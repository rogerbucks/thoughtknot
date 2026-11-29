// Board item kinds and templates a plug-in adds (editor spec §45, board_item_plugins). They come through the plug-in
// interface, as diagram types do. A kind a plug-in adds is read, drawn, edited and saved like a built-in one. A
// template it adds starts a board as a built-in one does. What it adds is refused, saying why, when it is not sound.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PLUGIN_API, pluginRegistry } from '../src/plugins.ts';
import { servePlugin } from '../src/plugin-serve.ts';
import { isolatedPlugin } from '../src/plugin-isolated.ts';
import { useBoardPlugins } from '../src/board-plugins.ts';
import { readBoard, writeBoard } from '../src/board.ts';
import { boardEdit } from '../src/board-edit.ts';
import { boardOutline, boardSvg, itemBox } from '../src/board-svg.ts';
import { templateBoard, templateName } from '../src/board-templates.ts';
import { PALETTES } from '../src/palette.ts';

const POLL = { name: 'Poll', like: 'Card', said: 'Poll', size: { w: 240, h: 140 }, hue: 'purple' };
const KANBAN = {
  id: 'acme.polls.kanban',
  name: 'Kanban',
  board: `// graph: kanban · BOARD
(todo:Frame {x: 0, y: 0, w: 300, h: 400, text: 'To do'}),
(p:Poll {x: 20, y: 60, text: 'Which day?'})`,
};

/** A plug-in adding `kinds` and `templates`. */
const plugin = ({ kinds = [POLL], templates = [KANBAN], id = 'acme.polls' } = {}) => ({
  id,
  version: '1.0.0',
  api: PLUGIN_API,
  uses: ['boardkinds', 'boardtemplates'],
  register(points) {
    for (const k of kinds) points.boardkinds.add(k);
    for (const t of templates) points.boardtemplates.add(t);
  },
});

/** A registry with the plug-in installed, its kinds and templates handed to the board as a host does. */
function installed(...plugins) {
  const registry = pluginRegistry();
  for (const p of plugins.length ? plugins : [plugin()]) registry.register(p);
  useBoardPlugins({ kinds: registry.boardKinds(), templates: registry.boardTemplates() });
  return registry;
}

afterEach(() => useBoardPlugins({}));

const TEXT = `// graph: ideas · BOARD
(p:Poll {x: 10, y: 20, text: 'Which day?'}),
(s:Sticky {x: 400, y: 20, text: 'Friday'}),
(p)-[:CONNECTS]->(s)`;

describe('an item kind a plug-in adds', () => {
  test('is listed as added, and refused, saying why, when it is not sound', () => {
    assert.deepEqual(
      installed()
        .boardKinds()
        .map((k) => k.name),
      ['Poll'],
    );
    for (const [kind, why] of [
      [{ ...POLL, name: 'Sticky' }, /built-in/],
      [{ ...POLL, name: 'poll' }, /capital/],
      [{ ...POLL, like: 'Ink' }, /like/],
      [{ ...POLL, said: '' }, /said/],
      [{ ...POLL, size: { w: -1, h: 10 } }, /size/],
      [{ ...POLL, hue: '#ff0000' }, /hue/],
    ])
      assert.throws(() => pluginRegistry().register(plugin({ kinds: [kind], templates: [] })), why, kind.name);
    const registry = pluginRegistry();
    registry.register(plugin());
    assert.throws(() => registry.register(plugin({ id: 'acme.other', templates: [] })), /Poll.*acme\.polls/);
  });

  test('is read from a board with no problem, and is a problem once no plug-in adds it', () => {
    assert.match(
      readBoard(TEXT)
        .problems.map((p) => p.code)
        .join(),
      /GN901/,
    );
    installed();
    const { board, problems } = readBoard(TEXT);
    assert.deepEqual(problems, []);
    assert.equal(board.items[0].as, 'Poll');
    assert.equal(board.items[0].kind, 'Card');
  });

  test('is drawn like the kind it is like, in its own size and hue, and said by its own name', () => {
    installed();
    const board = readBoard(TEXT).board;
    assert.deepEqual(itemBox(board.items[0]), { x: 10, y: 20, w: 240, h: 140 });
    const svg = boardSvg(board, PALETTES.light);
    const from = svg.indexOf('<g data-item="p"');
    const poll = from < 0 ? '' : svg.slice(from, svg.indexOf('</g>', from) + 4); // the item's group, found without a regex
    assert.match(poll, /<rect x="10" y="20" width="240" height="140" rx="8"/);
    assert.ok(poll.includes(`fill="${PALETTES.light.fill('purple')}"`), 'its own hue');
    assert.match(poll, /<title>Poll: Which day\?/);
    assert.match(
      boardOutline(board)
        .map((l) => l.said)
        .join('\n'),
      /Poll: Which day\?/,
    );
  });

  test('is edited like a built-in kind: moved, sized and written over, it keeps its own kind', () => {
    installed();
    let text = TEXT;
    for (const change of [
      { kind: 'move', id: 'p', x: 50, y: 60 },
      { kind: 'size', id: 'p', w: 300, h: 200 },
      { kind: 'text', id: 'p', text: 'Which week?' },
    ]) {
      const r = boardEdit(text, change);
      assert.ok('text' in r, JSON.stringify(r));
      text = r.text;
    }
    const p = readBoard(text).board.items[0];
    assert.deepEqual([p.as, p.x, p.y, p.w, p.h, p.text], ['Poll', 50, 60, 300, 200, 'Which week?']);
  });

  test('is saved by its own name: a board written again names it as it was written', () => {
    installed();
    const written = writeBoard(readBoard(TEXT).board);
    assert.match(written, /\(p:Poll \{x: 10, y: 20, text: 'Which day\?'\}\)/);
    assert.deepEqual(readBoard(written).problems, []);
    const added = boardEdit(TEXT, { kind: 'add', item: { ...readBoard(TEXT).board.items[0], id: 'q' } });
    assert.match(added.text, /\(q:Poll \{/);
  });
});

describe('a template a plug-in adds', () => {
  test('starts a board as a built-in template does, its items of the plug-in’s kinds too', () => {
    installed();
    assert.equal(templateName('acme.polls.kanban'), 'Kanban');
    const board = templateBoard('acme.polls.kanban', 'Plan');
    assert.equal(board.name, 'Plan');
    assert.deepEqual(
      board.items.map((i) => [i.id, i.as ?? i.kind]),
      [
        ['todo', 'Frame'],
        ['p', 'Poll'],
      ],
    );
  });

  test('is refused, saying why, when its name is taken or its board cannot be read', () => {
    for (const [template, why] of [
      [{ ...KANBAN, id: 'mindmap' }, /not named acme\.polls\./],
      [{ ...KANBAN, name: '' }, /name/],
      [{ ...KANBAN, board: '(a:Nonsense {x: 0, y: 0})' }, /board/],
    ])
      assert.throws(() => pluginRegistry().register(plugin({ templates: [template] })), why, template.id);
  });
});

describe('a plug-in run apart, in a worker', () => {
  test('adds its item kinds and templates as one run in the host does', async () => {
    // the worker's port, its messages copied as a worker's are
    const later = (run) => void Promise.resolve().then(run);
    const copied = (m, to) => {
      const data = structuredClone(m);
      later(() => to()?.({ data }));
    };
    const scope = { onmessage: null, postMessage: (m) => copied(m, () => port.onmessage) };
    const port = {
      onmessage: null,
      onerror: null,
      postMessage: (m) => copied(m, () => scope.onmessage),
      terminate() {},
    };
    later(() => servePlugin(scope, plugin()));
    const clock = { setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (t) => clearTimeout(t) };
    const iso = await isolatedPlugin(port, { clock });
    const registry = pluginRegistry();
    registry.register(iso.plugin);
    iso.stop();
    assert.deepEqual(registry.boardKinds(), [POLL]);
    assert.deepEqual(registry.boardTemplates(), [KANBAN]);
  });
});
