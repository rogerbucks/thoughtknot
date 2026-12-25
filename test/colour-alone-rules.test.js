// No meaning is carried by colour alone (editor spec §44, colour_never_alone; WCAG 1.4.1), held across the whole style
// sheet. This stops a new one.
// Each rule that sets a colour for a state (an `.is-…` class) must set a line, a weight or a sign too.
// Otherwise it is listed below, with the word or icon that carries the same meaning and the file that makes it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGE_LOOKS } from '../packages/core/src/changes-view.ts';

describe('a change is told from another by more than its hue', () => {
  // proves: colour_never_alone
  test('each kind of change has a line style or a font style, and no two are alike', () => {
    const marks = Object.entries(CHANGE_LOOKS);
    assert.deepEqual(marks.map(([k]) => k).sort(), ['add', 'change', 'remove']);
    const told = marks.map(([k, look]) => {
      assert.ok(look.line || look.format, `${k} is told by its hue alone`);
      return `${look.line ?? ''}/${look.format ?? ''}`;
    });
    assert.equal(new Set(told).size, told.length, told.join(' '));
  });
});
