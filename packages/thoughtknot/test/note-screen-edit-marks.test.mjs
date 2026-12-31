// Requirements: container_layouts, storage_contract
// Highlights in the text box, typed and pressed on the real screen (#3377).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const TEXT = 'Turn the soil in the new bed.';
const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const CORE = '/api/core/research';
const box = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-box'));
const behind = (fx) => {
  const back = fx.all().find((el) => el.classList.contains('tk-edit-back'));
  assert.equal(back.children.map((el) => el._text).join(''), `${box(fx).value}\u200b`, 'the copy has the same words');
  return back.children.filter((el) => el.tagName === 'MARK').map((el) => `${el.dataset.color} ${el._text}`);
};
const note = (fx) => JSON.parse(fx.repo.getNode('diary').content_json).note;
/** What is stored, as the words that each highlight is on now. */
const stored = async (fx) => {
  const { marks } = await fx.api(`${CORE}/marks`);
  return marks.map(({ color, place }) => `${color} ${place ? note(fx).slice(place.start, place.end) : '-'}`);
};
const add = async (fx, words, color = 'pink') => {
  const start = note(fx).indexOf(words);
  const one = {
    id: `mark-${words.replace(/\W/g, '-')}-000`,
    part: 'note',
    start,
    end: start + words.length,
    words,
    color,
  };
  const { rev } = fx.repo.getNode('diary');
  await fx.api(`${CORE}/marks`, { method: 'POST', body: { node_id: 'diary', expected_rev: rev, add: [one] } });
};

async function open(t, words = ['soil']) {
  const fx = await openRealScreen(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  for (const one of words) await add(fx, one);
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-edit');
  return fx;
}
const chooseIn = (fx, words) => {
  const start = box(fx).value.indexOf(words);
  box(fx).setSelectionRange(start, start + words.length);
};
/** Puts `ins` in the place of some words, as the browser does. */
function over(fx, words, ins, inputType = 'insertText') {
  const el = box(fx);
  chooseIn(fx, words);
  const [start, end] = [el.selectionStart, el.selectionEnd];
  el.dispatch('beforeinput', { inputType });
  el.value = el.value.slice(0, start) + ins + el.value.slice(end);
  el.setSelectionRange(start + ins.length, start + ins.length);
  el.oninput({ inputType });
}
const keyIn = (fx, key, more = {}) => {
  let taken = false;
  const ev = { key, ctrlKey: true, preventDefault: () => (taken = true), stopPropagation() {}, ...more };
  box(fx).dispatch('keydown', ev);
  return taken;
};
async function done(fx) {
  await fx.press('edit-done');
  await wait();
}

test('a highlight shows in the box, and moves with the words in the same save', async (t) => {
  const fx = await open(t);
  assert.deepEqual(behind(fx), ['pink soil']);
  over(fx, 'Turn', 'Now dig');
  over(fx, 'soil', 'rich earth');
  assert.deepEqual(behind(fx), ['pink rich earth'], 'before anything is saved');
  let saves = 0;
  fx.before = (method) => void (saves += Number(method !== 'GET'));
  await done(fx);
  assert.equal(saves, 1);
  assert.equal(note(fx), 'Now dig the rich earth in the new bed.');
  assert.deepEqual(await stored(fx), ['pink rich earth']);
  await fx.click(fx.toastButton('Undo'));
  assert.equal(note(fx), TEXT);
  assert.deepEqual(await stored(fx), ['pink soil']);
});

test('saving while typing keeps it right, and all of it is one Undo', async (t) => {
  const fx = await open(t);
  over(fx, 'soil', 'earth');
  await wait(950);
  assert.deepEqual(await stored(fx), ['pink earth']);
  over(fx, 'earth', 'good earth');
  await wait(950);
  assert.deepEqual(await stored(fx), ['pink good earth']);
  await done(fx);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual([note(fx), await stored(fx)], [TEXT, ['pink soil']]);
});

test('one that goes with its words is said, and Undo brings both back', async (t) => {
  const fx = await open(t, ['soil', 'new']);
  over(fx, 'the soil in ', '');
  assert.deepEqual(behind(fx), ['pink new']);
  await wait(950);
  assert.equal((await stored(fx)).length, 2, 'while editing, the words can still be pasted');
  await done(fx);
  assert.match(fx.said(), /Saved\. 1 highlight went with the words you deleted\./);
  assert.deepEqual(await stored(fx), ['pink new']);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual([note(fx), (await stored(fx)).sort()], [TEXT, ['pink new', 'pink soil']]);
});

test('pasting exactly what was cut brings its highlight along', async (t) => {
  const fx = await open(t);
  over(fx, 'soil ', '', 'deleteByCut');
  await wait(950);
  const el = box(fx);
  const at = el.value.indexOf('new');
  el.setSelectionRange(at, at);
  el.dispatch('beforeinput', {});
  el.value = `${el.value.slice(0, at)}soil ${el.value.slice(at)}`;
  el.setSelectionRange(at + 5, at + 5);
  el.oninput({ inputType: 'insertFromPaste' });
  assert.deepEqual(behind(fx), ['pink soil']);
  await done(fx);
  assert.equal(note(fx), 'Turn the in the soil new bed.');
  assert.deepEqual(await stored(fx), ['pink soil']);
});

test('words are highlighted and cleared in the box, with the button and the keys', async (t) => {
  const fx = await open(t, []);
  const button = fx.byKey('mark-highlight');
  await fx.click(button);
  assert.deepEqual(behind(fx), [], 'nothing was selected');
  chooseIn(fx, ' new bed');
  await fx.click(button);
  assert.deepEqual(behind(fx), ['yellow new bed'], 'without the space before it');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.ok(keyIn(fx, 'h', { shiftKey: true }));
  assert.deepEqual(behind(fx), []);
  assert.ok(keyIn(fx, 'z'));
  assert.deepEqual(behind(fx), ['yellow new bed']);
  await done(fx);
  assert.deepEqual([note(fx), await stored(fx)], [TEXT, ['yellow new bed']]);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(await stored(fx), []);
});

test('Undo belongs to the words once something was typed', async (t) => {
  const fx = await open(t, []);
  chooseIn(fx, 'new');
  await fx.click(fx.byKey('mark-highlight'));
  over(fx, 'Turn', 'Dig');
  assert.ok(!keyIn(fx, 'z'), 'the browser takes this one');
  assert.deepEqual(behind(fx), ['yellow new']);
});

test('a middle part taken off leaves two', async (t) => {
  const fx = await open(t, ['the soil in']);
  chooseIn(fx, 'soil');
  await fx.click(fx.byKey('mark-highlight'));
  assert.deepEqual(behind(fx), ['pink the ', 'pink  in']);
  await done(fx);
  assert.equal((await stored(fx)).length, 2);
  assert.doesNotMatch(fx.said(), /went with/);
});

test('opening and closing writes nothing', async (t) => {
  const fx = await open(t);
  const { rev } = fx.repo.getNode('diary');
  fx.before = (method) => assert.equal(method, 'GET');
  await done(fx);
  assert.equal(fx.repo.getNode('diary').rev, rev);
});

test('one that was changed or removed on another screen does not hold up the words', async (t) => {
  const fx = await open(t, ['soil', 'new']);
  const { marks } = await fx.api(`${CORE}/marks`);
  const [soil, bed] = ['soil', 'new'].map((words) => marks.find((one) => one.words === words));
  await fx.api(`${CORE}/marks`, {
    method: 'POST',
    body: {
      node_id: 'diary',
      expected_rev: fx.repo.getNode('diary').rev,
      change: [{ id: bed.id, seen: bed.seen, ...bed.place, words: 'new', color: 'blue' }],
      remove: [{ id: soil.id, seen: soil.seen }],
    },
  });
  over(fx, 'Turn', 'Dig up');
  await done(fx);
  assert.equal(note(fx), 'Dig up the soil in the new bed.');
  assert.deepEqual(await stored(fx), ['blue new'], 'the new colour stays, and the removed one stays away');
});

const change = async (fx, body) =>
  fx.api(`${CORE}/marks`, {
    method: 'POST',
    body: { node_id: 'diary', expected_rev: fx.repo.getNode('diary').rev, ...body },
  });
const markOn = async (fx, words) => (await fx.api(`${CORE}/marks`)).marks.find((one) => one.words === words);
const offline = async (fx) => {
  fx.before = () => {
    throw new Error('Failed to fetch');
  };
  await fx.press('edit-done').catch(() => {});
  await wait();
  fx.before = null;
};
const tryAgain = async (fx) => {
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')));
  await wait();
};

test('trying again keeps a highlight that another screen added', async (t) => {
  const fx = await open(t);
  over(fx, 'Turn', 'Dig');
  await offline(fx);
  await add(fx, 'new', 'blue');
  await tryAgain(fx);
  await done(fx);
  assert.deepEqual((await stored(fx)).sort(), ['blue new', 'pink soil']);
});

test('one that another screen made longer stays longer', async (t) => {
  const fx = await open(t);
  const { id, seen } = await markOn(fx, 'soil');
  await change(fx, { change: [{ id, seen, part: 'note', start: 5, end: 16, words: 'the soil in' }] });
  over(fx, 'Turn', 'Dig up');
  await wait(950);
  assert.deepEqual(behind(fx), ['pink the soil in']);
  over(fx, 'soil', 'earth');
  await done(fx);
  assert.deepEqual([note(fx), await stored(fx)], ['Dig up the earth in the new bed.', ['pink the earth in']]);
});

test('one that another screen added while editing is followed from the next save', async (t) => {
  const fx = await open(t);
  await add(fx, 'new', 'blue');
  over(fx, 'Turn', 'Dig');
  await wait(950);
  assert.deepEqual(behind(fx), ['pink soil', 'blue new']);
  over(fx, 'new', 'old');
  await done(fx);
  assert.deepEqual((await stored(fx)).sort(), ['blue old', 'pink soil']);
});

test('one that another screen removed does not come back with Undo in the box', async (t) => {
  const fx = await open(t);
  const { id, seen } = await markOn(fx, 'soil');
  await change(fx, { remove: [{ id, seen }] });
  over(fx, 'Turn', 'Dig');
  await wait(950);
  assert.deepEqual(behind(fx), [], 'the box shows it at once');
  over(fx, 'Dig', 'Turn', 'historyUndo');
  assert.deepEqual(behind(fx), []);
  await done(fx);
  assert.deepEqual([note(fx), await stored(fx)], [TEXT, []]);
  assert.ok(!fx.all().some((el) => /^Not saved/.test(el._text)));
});

test('taking the other words after trying again shows their highlights', async (t) => {
  const fx = await open(t);
  over(fx, 'Turn', 'Dig');
  await offline(fx);
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: `Later: ${TEXT}` } });
  await fx.ws.load();
  await tryAgain(fx);
  await fx.press('edit-theirs');
  await wait();
  assert.deepEqual(behind(fx), ['pink soil']);
  over(fx, 'soil', 'rich soil here');
  await done(fx);
  assert.deepEqual(await stored(fx), ['pink rich soil here']);
});

test('one that was taken off is saved at once, and can come back', async (t) => {
  const fx = await open(t);
  chooseIn(fx, 'soil');
  await fx.click(fx.byKey('mark-highlight'));
  await wait(950);
  assert.deepEqual(await stored(fx), []);
  assert.ok(keyIn(fx, 'z'));
  await done(fx);
  assert.deepEqual(await stored(fx), ['pink soil']);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(await stored(fx), ['pink soil']);
});

test('one taken off while it is being saved does not stay behind', async (t) => {
  const fx = await open(t, []);
  chooseIn(fx, 'new');
  await fx.click(fx.byKey('mark-highlight'));
  fx.after = (method) => {
    if (method !== 'POST') return;
    fx.after = null;
    chooseIn(fx, 'new');
    keyIn(fx, 'h', { shiftKey: true });
  };
  await wait(950);
  assert.deepEqual(behind(fx), []);
  await done(fx);
  assert.deepEqual(await stored(fx), []);
});

test('when the answer to a save gets lost, nothing is doubled or forgotten', async (t) => {
  const fx = await open(t);
  over(fx, 'Turn', 'Dig');
  chooseIn(fx, 'new');
  await fx.click(fx.byKey('mark-highlight'));
  let lost = 0;
  fx.after = (method) => {
    if (method !== 'POST' || (lost += 1) > 1) return;
    throw new Error('Failed to fetch');
  };
  await done(fx);
  assert.ok(lost >= 1);
  assert.deepEqual(
    [note(fx), (await stored(fx)).sort()],
    ['Dig the soil in the new bed.', ['pink soil', 'yellow new']],
  );
});

test('the List button keeps a highlight on a numbered line', async (t) => {
  const fx = await open(t);
  over(fx, TEXT, '1. Dig\n2. Sow\n3. Water');
  chooseIn(fx, 'Turn');
  await fx.click(fx.byKey('mark-highlight'));
  chooseIn(fx, 'Sow');
  await fx.click(fx.byKey('mark-highlight'));
  box(fx).setSelectionRange(0, box(fx).value.length);
  await fx.press('mark-list');
  assert.deepEqual(behind(fx), ['yellow Sow']);
  assert.equal(box(fx).value, '- Dig\n- Sow\n- Water');
  await done(fx);
  assert.deepEqual(await stored(fx), ['yellow Sow']);
});

test('with the words of another screen come its highlights', async (t) => {
  for (const [button, words, marks] of [
    ['edit-mine', 'Dig the soil in the new bed.', ['pink soil']],
    ['edit-theirs', 'Later: Turn the soil in the new bed.', ['pink soil']],
  ]) {
    const fx = await open(t);
    fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: `Later: ${TEXT}` } });
    over(fx, 'Turn', 'Dig');
    await wait(950);
    await fx.press(button);
    await wait();
    assert.deepEqual(behind(fx), marks);
    await done(fx);
    assert.deepEqual([note(fx), await stored(fx)], [words, marks], button);
  }
});

test('one that has to be placed by hand is not lost by taking the other words', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Something else.' } });
  over(fx, 'Turn', 'Dig');
  await wait(950);
  await fx.press('edit-theirs');
  await wait();
  chooseIn(fx, 'else');
  await fx.click(fx.byKey('mark-highlight'));
  await wait(950);
  await done(fx);
  assert.deepEqual([note(fx), (await stored(fx)).sort()], ['Something else.', ['pink -', 'yellow else']]);
});

test('words that could not be saved keep their highlights when they are tried again', async (t) => {
  const fx = await open(t);
  over(fx, 'soil', 'earth');
  fx.before = () => {
    throw new Error('Failed to fetch');
  };
  await fx.press('edit-done').catch(() => {});
  await wait();
  fx.before = null;
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')));
  await wait();
  assert.deepEqual(behind(fx), ['pink earth']);
  await done(fx);
  assert.deepEqual([note(fx), await stored(fx)], ['Turn the earth in the new bed.', ['pink earth']]);
});

test('a highlight that the server refuses does not stop the words from being saved', async (t) => {
  const fx = await open(t, ['Turn the soil in the new bed.']);
  over(fx, 'new', 'x'.repeat(20_001));
  await wait(950);
  assert.ok(note(fx).includes('xxx'));
  await done(fx);
  assert.match(fx.said(), /A highlight was not saved\. A highlight can be on 20,000 letters at most\./);
  assert.ok(!fx.all().some((el) => /^Not saved/.test(el._text)));
});

/** A ring on a word. Its lines are drawn by the browser, so here it is about what is kept. */
const ringOn = async (fx, words) => {
  const start = note(fx).indexOf(words);
  const strokes = [
    {
      path_json: [
        [0, 0],
        [1, 1],
      ],
      color: '#111111',
      width: 2,
    },
  ];
  const on = { id: 'ring-00001', part: 'note', start, end: start + words.length, words, box: [0.1, 0.1, 0.2, 0.1] };
  await fx.api(`${CORE}/ink/annotate`, { method: 'POST', body: { target_id: 'diary', strokes, on } });
  await fx.ws.load();
};
const rings = async (fx) =>
  (await fx.api(`${CORE}/marks`)).drawings.map(({ place, words }) => (place ? words : `${words}?`));
const openWithRing = async (t) => {
  const fx = await openRealScreen(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  await add(fx, 'bed');
  await ringOn(fx, 'soil');
  await fx.select('diary');
  return fx;
};

test('a ring moves with its words in the same save as a highlight, and is not one', async (t) => {
  const fx = await openWithRing(t);
  await fx.press('item-edit');
  assert.deepEqual(behind(fx), ['pink bed']);
  over(fx, 'Turn', 'Now dig');
  over(fx, 'soil', 'soft soil');
  chooseIn(fx, 'soft soil');
  await fx.click(fx.byKey('mark-highlight'));
  await done(fx);
  assert.deepEqual([await rings(fx), (await stored(fx)).sort()], [['soft soil'], ['pink bed', 'yellow soft soil']]);
});

test('a ring goes with its words, is counted apart, and Undo brings both back', async (t) => {
  const fx = await openWithRing(t);
  await fx.press('item-edit');
  over(fx, 'soil ', '', 'deleteContentBackward');
  await done(fx);
  assert.deepEqual(await rings(fx), []);
  assert.match(fx.said(), /1 drawing went with the words you deleted/);
  assert.doesNotMatch(fx.said(), /highlight/);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual([await rings(fx), note(fx)], [['soil'], TEXT]);
});

test('a ring whose words changed elsewhere waits to be placed, and can be placed or removed', async (t) => {
  const fx = await openWithRing(t);
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Dig a new bed.' } });
  await fx.ws.load();
  assert.equal(fx.byKey('marks-lost').getAttribute('aria-label'), '1 drawing to place', 'also where the item is shown');
  await fx.press('item-open');
  assert.equal(fx.byKey('marks-lost').getAttribute('aria-label'), '1 highlight and 1 drawing to place');
  await fx.press('marks-lost');
  await fx.press('mark-ring-00001');
  await fx.press('hl-remove');
  await wait();
  assert.match(fx.said(), /Drawing removed/);
  assert.deepEqual([await rings(fx), fx.byKey('marks-lost').getAttribute('aria-label')], [[], '1 highlight to place']);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(await rings(fx), ['soil?']);
});
