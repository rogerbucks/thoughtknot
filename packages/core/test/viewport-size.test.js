// How tall a drawing may be in a note, as the settings hold it (editor spec ES§24, drawing_height_setting). It is a share of
// the window, so what follows the drawing stays in reach.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { tallestOf } from '../src/settings-aids.ts';
import { DEFAULT_SETTINGS, OPTIONS, settingsFrom } from '../src/settings.ts';

beforeEach(() => {
  globalThis.activeWindow = { innerHeight: 1000, innerWidth: 1200 };
});

describe('the setting', () => {
  test('is offered under Drawing, three quarters of the window by default, with half and no limit', () => {
    const o = OPTIONS.find((x) => x.key === 'drawingHeight');
    assert.equal(o.section, 'Drawing');
    assert.deepEqual(
      o.choices.map((c) => c.value),
      ['half', 'most', 'none'],
    );
    assert.equal(DEFAULT_SETTINGS.drawingHeight, 'most');
    assert.equal(settingsFrom({ drawingHeight: 'tall' }).drawingHeight, 'most', 'an unknown one is the default');
  });

  test('each choice is the share of the window a drawing may take', () => {
    assert.equal(tallestOf('half'), 0.5);
    assert.equal(tallestOf('most'), 0.75);
    assert.equal(tallestOf('none'), null);
  });
});
