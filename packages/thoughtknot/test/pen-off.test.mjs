// Requirements: #3337
// The pen, the highlighter and the eraser are put away when another note, layout or screen comes, with the line saved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const isDrawing = (fx) => fx.ws.inner().inkController.getState().drawMode;
const lines = (fx) => fx.db.db.prepare('SELECT count(*) AS n FROM ink_strokes').get().n;
const start = (fx) => {
  const surface = fx.all().find((el) => el.classList.contains('tk-stage2-body'));
  const at = (x) => ({ target: surface, pointerId: 1, clientX: x, clientY: 40, button: 0 });
  surface.dispatch('pointerdown', at(20));
  for (let x = 25; x < 90; x += 5) surface.dispatch('pointermove', at(x));
  return () => surface.dispatch('pointerup', at(90));
};

test('the pen is put away by another note and another layout, and by nothing else', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  await fx.press('pen');
  assert.equal(isDrawing(fx), true);
  start(fx)();
  await rest();
  await fx.ws.load();
  assert.equal(isDrawing(fx), true, 'it stays for the next line, and when the page is read again');
  ctx.applyTemporaryOverride({ gap: 4 });
  assert.equal(isDrawing(fx), true, 'and in the same layout');
  ctx.applyTemporaryOverride({ layout_mode: 'table' });
  assert.equal(isDrawing(fx), false);
  await fx.press('pen');
  assert.equal(isDrawing(fx), true, 'it can be taken up again');
  ctx.openNote('jobs');
  await rest();
  assert.equal(isDrawing(fx), false);
});

test('the line that is being drawn is saved first, on the note that it was drawn on', async (t) => {
  for (const leave of [
    (fx) => fx.ws.inner().openNote('jobs'),
    (fx) => fx.ws.inner().applyTemporaryOverride({ layout_mode: 'table' }),
    (fx) => fx.ws.stopDrawing(),
  ]) {
    const fx = await openRealScreen(t, 'garden');
    const was = lines(fx);
    await fx.press('pen');
    const lift = start(fx);
    leave(fx);
    lift();
    await rest();
    assert.equal(isDrawing(fx), false);
    assert.equal(fx.ws.inner().hostEl.classList.contains('has-pens'), false);
    assert.equal(lines(fx), was + 1);
    const on = fx.db.db.prepare("SELECT to_id FROM edges WHERE kind = 'annotates' ORDER BY rowid DESC").get().to_id;
    assert.notEqual(on, 'jobs');
  }
});

test('the eraser is put away by another layout', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const { ink } = fx.ws.inner().local;
  // Taking it up does not draw the page again.
  ink.isRubbing = true;
  assert.equal(ink.isRubbing, true);
  fx.ws.inner().applyTemporaryOverride({ layout_mode: 'table' });
  assert.equal(ink.isRubbing, false);
});

test('ink over a screen of the app ends when another screen or the notes come', async () => {
  const doc = makeFakeDoc();
  const window = { ...PAGE_WORDS };
  const code = fs.readFileSync(new URL('../web/mcp-stage2-host.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, { window, document: doc, Math, Date, JSON, Promise });
  const el = (tag = 'div') => doc.createElement(tag);
  const overlay = el('svg');
  const dialog = el('dialog');
  let lens = 'dashboard';
  const saved = [];
  const host = window.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
    doc,
    callTool: async (_name, args) => {
      if (/annotate/.test(args.path)) saved.push(JSON.stringify(args.body));
      return { structuredContent: { ok: true, data: {} } };
    },
    getLens: () => lens,
    setStatus() {},
    els: { globalInkOverlay: overlay, globalInkBar: el(), btnGlobalInk: el('button'), notesOverlayDialog: dialog },
  });
  const isOn = () => overlay.classList.contains('drawing');
  const pull = () => {
    const at = (x) => ({ clientX: x, clientY: 50, pointerId: 1, preventDefault() {}, stopPropagation() {} });
    overlay.dispatch('pointerdown', at(20));
    overlay.dispatch('pointermove', at(80));
  };
  host.toggleGlobalInk(true);
  host.syncGlobalInkForLens('dashboard', []);
  assert.equal(isOn(), true, 'the same screen is drawn again');
  pull();
  lens = 'mission';
  host.syncGlobalInkForLens('mission', []);
  await rest(5);
  assert.equal(isOn(), false);
  assert.equal(saved.length, 1);
  assert.match(saved[0], /dashboard/, 'the line is on the screen that it was drawn on');
  host.toggleGlobalInk(true);
  host.openNotesOverlay();
  host.closeNotesOverlay();
  assert.equal(isOn(), false);
});

test('both apps put the pen away on the way out, and save the line first', () => {
  const read = (file) => fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
  const web = read('app.js');
  const leaving = web.slice(web.indexOf('function syncPublisherView('), web.indexOf('el.canvasWrap.hidden = isPub'));
  assert.match(leaving, /stage2Workspace\?\.stopDrawing\(\)/, 'before the note screen is hidden');
  assert.match(web, /void saveStroke\(\);\n\s+setTool\('select'\);/);
  assert.match(
    read('mcp-app.js'),
    /__TK_RENDER_QUICK_CANVAS__ = \(\) => \{[^}]*if \(state\.tool === 'ink'\) setTool\('select'\);/,
  );
});
