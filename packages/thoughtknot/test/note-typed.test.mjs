// Dates and numbers typed in the user's own format, and stored in the plain one (#3468).
import assert from 'node:assert/strict';
import test from 'node:test';
import { formulaHint, formulaShown, formulaTyped, readLocal, readingOf } from '../web/note-typed.js';
import { boxValue } from '../web/note-fields-data.js';
import { readValue } from '../web/field-values.js';
import { region, useRegion } from '../web/region.js';
import { openTable, settle } from './note-table-fixture.mjs';

const NUMBER = { kind: 'number' };
const DATE = { kind: 'date' };
const money = (currency) => ({ kind: 'money', settings: { currency } });
const live = (language, set = {}) => useRegion(set, { languages: [language] });
const read = (field, typed) => {
  const { text, isWrong, isUnsure } = readLocal(field, typed);
  return isWrong ? null : `${text}${isUnsure ? '?' : ''}`;
};
const all = (field, cases) => {
  for (const [typed, plain] of cases) assert.equal(read(field, typed), plain, typed);
};

test('a number is read by the signs of the user, and one that means something else elsewhere is marked', () => {
  live('de-DE');
  all(NUMBER, [
    ['1.234,5', '1234.5'],
    ['-3,25', '-3.25'],
    ['1.234.567', '1234567'],
    ['1.234', '1234?'],
    // It is not 1.5 or 15, and the user says which.
    ['1.5', null],
    ['1,5,2', null],
  ]);
  all(money('EUR'), [
    ['1.234,50 €', '1234.50'],
    ['€ 5', '5'],
  ]);
  all(money('AUD'), [['420,50 AU$', '420.50']]);
  live('en-AU');
  all(NUMBER, [
    ['1,234.5', '1234.5'],
    ['1,234', '1234?'],
    ['1,5', null],
    ['1e5', '1e5'],
  ]);
  all(money('AUD'), [
    ['A$5', 'A$5'],
    ['A$1,200.50', 'A$1200.50'],
    ['$5', '5'],
    ['AUD 5', 'AUD 5'],
  ]);
  for (const typed of ['A$5', 'AUD 5', '-A$5'])
    assert.ok(readValue(money('AUD'), readLocal(money('AUD'), typed).text).fits);
  live('en-ZA');
  all(money('ZAR'), [
    ['ZAR 5', 'ZAR 5'],
    ['R5', '5'],
  ]);
  live('de-AT');
  all(money('EUR'), [['€ 1.234,5', '1234.5']]);
  all(NUMBER, [['1 234,5', '1234.5']]);
  live('fr-FR');
  all(NUMBER, [
    ['1 234,5', '1234.5'],
    ['1.5', '1.5'],
  ]);
  live('hi-IN');
  all(NUMBER, [['12,34,567.5', '1234567.5']]);
  live('ar-EG', { digits: 'arab' });
  all(NUMBER, [['١٬٢٣٤٫٥', '1234.5']]);
  live('en-AU', { numbers: '1.234,5' });
  all(NUMBER, [['1.234,5', '1234.5']]);
});

test('a date is read in the order of the user, and in their calendar', () => {
  live('en-AU');
  all(DATE, [
    ['3/4/2027', '2027-04-03?'],
    ['31/12/26', '2026-12-31'],
    ['12/31/2026', '2026-12-31'],
    ['3 Apr 2027', '2027-04-03'],
    ['2027-04-03', '2027-04-03'],
    ['31/2/2027', null],
    ['3/4', null],
    ['soon', null],
  ]);
  assert.equal(readingOf(DATE, '3/4/2027'), '3 April 2027');
  assert.equal(readingOf(DATE, '2027-04-03'), '');
  assert.equal(readingOf(NUMBER, '1,234'), '1234');
  assert.equal(readingOf(NUMBER, '=ROUND(1,234)'), '', 'a formula is not a number');
  live('en-US');
  all(DATE, [['3/4/2027', '2027-03-04?']]);
  live('de-DE');
  all(DATE, [['3. April 2027', '2027-04-03']]);
  live('ja-JP');
  all(DATE, [
    ['2026年12月31日', '2026-12-31'],
    ['3/4/2027', null],
    ['27/4/3', '2027-04-03?'],
    ['31/12/26', '2031-12-26?'],
    ['3/4/27', null],
  ]);
  live('th-TH', { calendar: 'buddhist' });
  all(DATE, [
    // 2569 or 1969? Nothing is guessed.
    ['31/12/69', null],
    ['31 ธันวาคม 2569', '2026-12-31'],
    ['31/12/2569', '2026-12-31'],
    ['31/12/2026', '2026-12-31'],
  ]);
  live('en-GB', { calendar: 'persian' });
  all(DATE, [
    ['10/10/1405', '2026-12-31'],
    ['10/10/05', null],
    ['31 December 2026', '2026-12-31'],
  ]);
});

test('a date with digits missing, a time and a range are refused', () => {
  live('en-AU');
  all(
    DATE,
    ['3 April 202', '202/4/3', '3/4/202', '10:11:12', '09:05:00', '3:4:2027', '10-11 April', '10 11 April'].map(
      (typed) => [typed, null],
    ),
  );
  all(DATE, [
    ['3 April 27', '2027-04-03'],
    ['April 3, 27', '2027-04-03'],
    ['3-Apr-2027', '2027-04-03'],
  ]);
  live('en-AU', { calendar: 'hebrew' });
  all(DATE, [
    ['15/1/5787', null],
    ['15 Nisan 5787', '2027-04-22'],
    ['1 Tishri 5787', '2026-09-12'],
    ['2027/4/22', '2027-04-22'],
  ]);
  live('en-AU', { calendar: 'japanese' });
  all(DATE, [
    ['3 April 9 Reiwa', '2027-04-03'],
    ['3 April 9 Heisei', '1997-04-03'],
    ['3/4/9', null],
  ]);
  live('en-AU', { calendar: 'islamic-umalqura' });
  all(DATE, [
    ['26 Shawwal 1448 AH', '2027-04-03'],
    ['26/10/1448', '2027-04-03'],
  ]);
  live('pt-PT', { calendar: 'buddhist' });
  all(DATE, [
    ['3 de abr. de 2570 BE', '2027-04-03'],
    ['29/2/2570', null],
  ]);
  live('ta', { calendar: 'hebrew' });
  assert.equal(read(DATE, region().day('2027-04-03')), '2027-04-03', 'this month has a number in its name');
  live('en-AU', { calendar: 'roc' });
  all(DATE, [
    ['3 April 116 Minguo', '2027-04-03'],
    ['13/4/116', '2027-04-13'],
    ['116/4/3', '2027-04-03'],
  ]);
});

test('a formula in Arabic or Persian keeps the comma between values', () => {
  const fields = [{ id: 'f1', name: 'Cost', kind: 'number' }];
  for (const language of ['ar-EG', 'ar-SA', 'fa-IR']) {
    live(language);
    assert.equal(formulaTyped('=SUM(1,2)', fields), '=SUM(1,2)');
    assert.equal(formulaTyped('=ROUND([Cost]*2,2)', fields), '=ROUND([f1]*2,2)');
    assert.equal(formulaTyped('=ROUND([Cost]*٢٫٥؛ ٢)', fields), '=ROUND([f1]*2.5, 2)');
    assert.equal(formulaShown('=ROUND([f1]*2.5,2)', fields), '=ROUND([Cost]*2.5,2)');
  }
});

test('a decimal that starts with a zero never becomes thousands', () => {
  live('de-DE');
  all(NUMBER, [
    ['0.125', null],
    ['0,125', '0.125'],
    ['10.125', '10125?'],
  ]);
  live('en-AU');
  all(NUMBER, [
    ['0,125', null],
    ['0.125', '0.125'],
  ]);
});

test('a year of another calendar is not taken for one of ours', () => {
  live('en-AU', { calendar: 'persian' });
  all(DATE, [
    ['1405-10-10', '2026-12-31'],
    ['2026-12-31', '2026-12-31'],
  ]);
  live('th-TH', { calendar: 'buddhist', dateOrder: 'ymd' });
  assert.equal(region().day('2026-12-31', 'figures'), '2569-12-31');
  all(DATE, [['2569-12-31', '2026-12-31']]);
});

test('a date from the browser’s own box is kept in any calendar, and a formula with commas of two kinds is refused', () => {
  live('th-TH', { calendar: 'buddhist' });
  all(DATE, [['1750-05-01', '1750-05-01']]);
  live('de-DE');
  const fields = [{ id: 'f1', name: 'Cost', kind: 'number' }];
  for (const typed of ['=IF([Cost]="x",1,0)', '=IF([Cost],1,5)', '=SUM([Cost],[Cost],1,5)'])
    assert.throws(() => formulaTyped(typed, fields), /Put a semicolon between values/, typed);
  assert.equal(formulaTyped('=IF([Cost]="x";1,5;0)', fields), '=IF([f1]="x",1.5,0)');
  assert.equal(formulaTyped('=ROUND([Cost],2)', fields), '=ROUND([f1],2)');
  assert.match(formulaHint(), /semicolon/);
  live('en-AU');
  assert.equal(formulaHint(), '');
});

test('an amount is written in its box with the signs that it is read with', () => {
  for (const language of 'en-DE en-BE en-SE en-DK en-FI en-NO en-PL fr-CH de-AT en-ZA de-CH pt-PT es-ES en-AU'.split(
    ' ',
  )) {
    live(language);
    for (const plain of ['1234.50', '-0.75', '1234']) {
      const box = boxValue(money('EUR'), plain);
      const { fits, value } = readValue(money('EUR'), readLocal(money('EUR'), box).text);
      assert.deepEqual([fits, Number(value)], [true, Number(plain)], `${language}: ${box}`);
      assert.equal(readingOf(money('EUR'), box), '', `${language}: ${box} is sure`);
    }
  }
  live('en-DE');
  all(money('EUR'), [
    ['1234,60', '1234.60?'],
    ['1.250', '1.250?'],
    ['1,250', '1250?'],
  ]);
  assert.equal(readingOf(money('EUR'), '1.250'), '1.250');
});

test('a date can be typed back in the words that the app shows it in', () => {
  for (const language of 'en-AU en-US de es pt-BR fr it nl pl ru uk cs fi sv tr el hu ko-KR ja-JP zh-CN th-TH fa-IR hi-IN id vi he-IL ca-ES eu-ES mn-MN ar-EG ar-SA bg hr lt lv sk ro'.split(
    ' ',
  )) {
    live(language);
    for (const day of ['2027-04-03', '2026-12-31', '2027-05-20']) {
      for (const style of ['long', 'medium'])
        assert.equal(
          read(DATE, region().day(day, style))?.replace('?', ''),
          day,
          `${language}: ${region().day(day, style)}`,
        );
    }
  }
});

test('where a comma is the decimal sign, a formula has semicolons between its values', () => {
  const fields = [{ id: 'f1', name: 'Cost, net 1.5' }];
  live('de-DE');
  const typed = '=ROUND([Cost, net 1.5]*1,5; 2)+IF(1>2;"a,b;c";0,5)';
  const stored = '=ROUND([f1]*1.5, 2)+IF(1>2,"a,b;c",0.5)';
  assert.equal(formulaTyped(typed, fields), stored);
  assert.equal(formulaShown(stored, fields), typed);
  assert.equal(formulaTyped('=ROUND([Cost, net 1.5],2)', fields), '=ROUND([f1],2)');
  assert.throws(() => formulaTyped('=[Cost, net 1.5]*1.5', fields), /Write decimals with a comma/);
  live('en-AU');
  assert.equal(formulaTyped('=ROUND([Cost, net 1.5]*1.5,2)', fields), '=ROUND([f1]*1.5,2)');
});

/** Types over a cell, and gives what stands beside the box before it is saved. */
async function typeOver(fx, row, name, text) {
  await fx.key(fx.cell(row, name), text[0]);
  const box = fx.box(row, name);
  box.value = text;
  box.oninput();
  const line = fx.cell(row, name).querySelector('.tk-reading');
  const shown = line.hidden ? '' : line._text;
  await fx.key(box, 'Enter');
  await settle();
  return shown;
}

test('a table takes what is typed and pasted the user’s way, and stores it as before', async (t) => {
  t.after(() => live('en-AU'));
  const fx = await openTable(t);
  live('de-DE');
  await fx.ws.load();
  await settle();
  assert.equal(await typeOver(fx, 'gate', 'Cost', '1.234,5'), '');
  assert.equal(fx.props('gate').Cost, 1234.5);
  assert.equal(await typeOver(fx, 'gate', 'Cost', '1.234'), '= 1234');
  assert.equal(fx.props('gate').Cost, 1234);
  assert.equal(await typeOver(fx, 'gate', 'Due', '3.4.2027'), '= 3. April 2027');
  assert.equal(fx.props('gate').Due, '2027-04-03');

  await typeOver(fx, 'gate', 'Cost', '1.5');
  assert.equal(fx.props('gate').Cost, 1234, 'nothing is guessed');
  await typeOver(fx, 'gate', 'Cost', '=1,5*2');
  assert.match(JSON.stringify(fx.props('gate')), /=1\.5\*2/);

  await fx.paste(fx.cell('gate', 'Cost'), '1.200,50 AU$\t4.5.2027');
  assert.equal(fx.props('gate').Cost, 1200.5);
  assert.equal(fx.props('gate').Due, '2027-05-04');
  assert.ok(fx.all().some((el) => /“4\.5\.2027” was read as 4\. Mai 2027/.test(el._text)));
});

test('a value that is opened and left alone is not saved again', async (t) => {
  t.after(() => live('en-AU'));
  const fx = await openTable(t);
  live('de-DE');
  await fx.ws.load();
  await settle();
  const { rev } = fx.repo.getNode('gate');
  await fx.key(fx.cell('gate', 'Cost'), 'Enter');
  assert.equal(fx.box('gate', 'Cost').value, '420,50');
  await fx.key(fx.box('gate', 'Cost'), 'Enter');
  assert.equal(fx.repo.getNode('gate').rev, rev);
});
