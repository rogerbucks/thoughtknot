// A look carries more than a colour (editor spec §77, look_signs_every_painter). A rule may give what it finds a shape,
// an icon, a weight and a size, as well as a badge and a line. They reach the marks, the legend and the glyphs every
// painter reads, from one table. Each is checked against its own words, and a clash names the part.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readNote } from '../src/drawing.ts';
import { readStyle } from '../src/style.ts';
import { ruleLegend, ruleLooks, signGlyphs } from '../src/rule-looks.ts';

const TASKS = `// graph: work
(t1:Task {name: 'Roof', status: 'late'}),
(t2:Task {name: 'Walls', status: 'done'})`;

function styled(...lines) {
  const texts = [TASKS, ['// graph: work_style · STYLE work', ...lines].join('\n')];
  const reading = readNote(texts);
  const { style, problems } = readStyle(texts, 'work', reading);
  return { style, problems, graph: reading.world.work };
}

describe('look_signs_every_painter', () => {
  test('a rule may carry a shape, an icon, a weight and a size, and each reaches the thing it finds', () => {
    const { style, problems, graph } = styled(
      `(late:Look {when: 'status == "late"', shape: 'diamond', icon: 'heart', weight: 'heavy', size: 'large', means: 'Late'})`,
    );
    assert.deepEqual(problems, [], 'a shape, an icon or a weight is a second sign, so nothing is missing');
    const mark = ruleLooks(style, graph, 'work').things.get('t1');
    assert.equal(mark?.shape, 'diamond');
    assert.equal(mark?.icon, 'heart');
    assert.equal(mark?.weight, 'heavy');
    assert.equal(mark?.size, 'large');
    assert.equal(ruleLooks(style, graph, 'work').things.get('t2'), undefined);
  });

  test('the glyphs every painter shows come from one table: the badge, then the shape, then the icon', () => {
    assert.equal(signGlyphs({ badge: 'clock', shape: 'circle', icon: 'sun' }), '⏱○☼');
    assert.equal(signGlyphs({ tag: '②', shape: 'square' }), '②□');
    assert.equal(signGlyphs({}), '');
  });

  test('the legend shows each sign beside what it means', () => {
    const { style } = styled(
      `(late:Look {when: 'status == "late"', shape: 'triangle', weight: 'light', size: 'small', means: 'Late'})`,
    );
    const [row] = ruleLegend(style);
    assert.equal(row.shape, 'triangle');
    assert.equal(row.weight, 'light');
    assert.equal(row.size, 'small');
  });

  test('a word that is not one of them is a problem with the nearest as its fix', () => {
    const { problems } = styled(`(late:Look {when: 'status == "late"', shape: 'squar', badge: 'flag', means: 'Late'})`);
    assert.equal(problems.length, 1);
    assert.match(problems[0].fix, /square/);
    assert.equal(problems[0].severity, 'error');
  });

  test('a look that is not a rule may not carry them, as it may not carry a badge', () => {
    const { problems } = styled(
      `(roof:Look {view: 'plan', thing: 't1', colour: 'red', shape: 'circle', means: 'Roof'})`,
    );
    assert.match(problems[0]?.message ?? '', /is for a rule/);
  });

  test('two rules that set one shape of one thing clash, naming the part', () => {
    const { style, graph } = styled(
      `(a:Look {when: 'status == "late"', shape: 'circle', means: 'A'}),`,
      `(b:Look {when: 'status == "late"', shape: 'square', means: 'B'})`,
    );
    const { clashes, things } = ruleLooks(style, graph, 'work');
    assert.equal(things.get('t1')?.shape, 'circle', 'the first written wins');
    assert.match(clashes[0]?.message ?? '', /both set the shape of t1/);
  });
});
