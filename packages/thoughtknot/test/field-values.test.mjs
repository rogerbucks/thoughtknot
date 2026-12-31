// Requirements: container_layouts
// What the values of fields mean, by kind, and how a start, an end and a duration move together (#3346).
import assert from 'node:assert/strict';
import test from 'node:test';
import { dateOf, dayOf, exactNumber, linkDates, readValue, storedNumber, storedValue } from '../web/field-values.js';

const read = (kind, raw, more = {}) => {
  const { fits, value } = readValue({ kind, ...more }, raw);
  return fits ? value : `not: ${value}`;
};

test('a number keeps its own digits, however it is written', () => {
  const same = [
    ['0.335', '0.335'],
    [0.335, '0.335'],
    ['1,234.50', '1234.5'],
    ['-0', '0'],
    ['\u22123', '-3'],
    ['.5', '0.5'],
    ['007', '7'],
    [1e21, '1000000000000000000000'],
    [1.5e-7, '0.00000015'],
    ['12345678901234567890.12', '12345678901234567890.12'],
  ];
  for (const [raw, exact] of same) assert.equal(exactNumber(raw), exact, String(raw));
  for (const raw of ['', '.', '1,23', '1.2.3', 'abc', '12 34', NaN, Infinity, null, true, '9'.repeat(61)]) {
    assert.equal(exactNumber(raw), null, String(raw));
  }
  assert.equal(storedNumber('0.335'), 0.335);
  assert.equal(storedNumber('12345678901234567890.12'), '12345678901234567890.12');
});

test('each kind reads what fits it, and keeps the rest as text', () => {
  const aud = { settings: { currency: 'AUD' } };
  assert.equal(read('money', '$1,200.50', aud), '1200.5');
  assert.equal(read('money', '-A$5', aud), '-5');
  assert.equal(read('money', '5 aud', aud), '5');
  assert.equal(read('money', '€5', aud), 'not: €5');
  assert.equal(read('money', 'US$5', aud), 'not: US$5');
  assert.equal(read('money', '5 kr', { settings: { currency: 'SEK' } }), '5');
  assert.equal(read('percent', '12.5 %'), '12.5');
  assert.equal(read('yesno', 'Yes'), true);
  assert.equal(read('yesno', false), false);
  assert.equal(read('yesno', 'maybe'), 'not: maybe');
  const sizes = { choices: [{ id: 'S', name: 'Small' }] };
  assert.equal(read('choice', 'S', sizes), 'S');
  assert.equal(read('choice', 'small', sizes), 'S');
  assert.equal(read('choice', 'Big', sizes), 'not: Big');
  assert.equal(read('date', '2028-02-29'), '2028-02-29');
  for (const raw of ['2027-02-29', '2027-13-01', '1 May', 20270501]) assert.equal(read('date', raw), `not: ${raw}`);
  assert.equal(read('duration', '3 days'), '3');
  for (const raw of [0, -1, 1.5, 'long']) assert.equal(read('duration', raw), `not: ${raw}`);
  assert.equal(read('text', 5), '5');
  assert.equal(read('from-a-newer-app', 'x'), 'x');
  assert.equal(read('number', '  '), null);
  const number = { kind: 'number' };
  assert.equal(storedValue(number, readValue(number, '1,000')), 1000);
});

test('a date has no time in it, so it is the same everywhere', () => {
  assert.equal(dateOf(dayOf('2026-12-31') + 1), '2027-01-01');
  assert.equal(dayOf('1970-01-01'), 0);
});

test('a duration counts both ends, and the three dates move together', () => {
  const MON = '2027-01-04';
  const WED = '2027-01-06';
  const THU = '2027-01-07';
  const none = { start: null, end: null, duration: null };
  const link = (was, set) => linkDates({ ...none, ...was }, set);
  const full = { start: MON, end: WED, duration: 3 };
  assert.deepEqual(link({ start: MON }, { duration: 1 }), { start: MON, end: MON, duration: 1 });
  assert.deepEqual(link({ start: MON }, { duration: 3 }), full);
  assert.deepEqual(link({ start: MON }, { end: WED }), full);
  assert.deepEqual(link(full, { start: '2027-01-05' }), { start: '2027-01-05', end: THU, duration: 3 });
  assert.deepEqual(link(full, { end: THU }), { start: MON, end: THU, duration: 4 });
  assert.deepEqual(link(full, { duration: 4 }), { start: MON, end: THU, duration: 4 });
  assert.deepEqual(link(full, { end: THU, duration: 3 }), { start: '2027-01-05', end: THU, duration: 3 });
  assert.deepEqual(link({ end: WED }, { duration: 3 }), full);
  assert.match(link(full, { end: '2027-01-01' }).error, /before the start/);
  assert.deepEqual(link(full, { start: null }), { ...none, end: WED });
  assert.deepEqual(link(full, { end: null }), { ...none, start: MON });
  assert.deepEqual(link(full, { duration: null }), { ...none, start: MON });
  // An older app moved the end alone, so the duration is worked out from the dates first.
  assert.deepEqual(link({ ...full, end: THU }, { start: '2027-01-05' }), {
    start: '2027-01-05',
    end: '2027-01-08',
    duration: 4,
  });
  const backwards = { start: '2027-01-10', end: '2027-01-01' };
  assert.equal(link(backwards, { start: '2026-12-20' }).end, '2027-01-01');
  assert.match(link({ duration: 90_000 }, { start: '9999-01-01' }).error, /too far/);
});
