// The note "diary" with a table in its words, for pressing in tests (#3456).
import { openRealScreen } from './note-screen-fixture.mjs';
export { makeFakeDoc } from './fake-dom.mjs';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openWords(t, note) {
  const fx = await openRealScreen(t, 'jobs');
  fx.doc.createTextNode = (words) => Object.assign(fx.doc.createElement('#text'), { textContent: words });
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note } });
  await fx.ws.load();
  await fx.ws.focusContainer('diary');
  await wait();
  return Object.assign(fx, {
    stored: () => JSON.parse(fx.repo.getNode('diary').content_json).note,
    press: async (key) => (await fx.click(fx.byKey(key)), wait()),
    pressCell: async (cell) => {
      const el = fx.all().find((one) => one.dataset.cell === cell);
      el.closest('.tk-tree-host').dispatch('click', { target: el });
      await wait(120);
    },
    typeIn: async (cell, text) => {
      const el = fx.byKey(`tt-${cell}`);
      el.focus();
      el._text = text;
      el.oninput();
    },
    undo: async () => (await fx.pressKey('z'), wait(200)),
  });
}
