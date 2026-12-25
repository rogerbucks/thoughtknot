// Links and attachments (editor spec §18):
// - every kind of link written in a graph is found, shown as a link, opened by the host and kept safe;
// - a thing's attachments are counted and listed;
// - a link that names nothing is drawn as broken and reported with its fix;
// - a renamed note or file is followed by every link to it inside graph blocks, never in prose.
import { afterEach, test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { isPseudoWord } from '../src/pseudo-words.ts';
import { setLanguage, SOURCE_LANGUAGE } from '../src/words.ts';
import { readNote } from '../src/drawing.ts';
import {
  attachmentsOf,
  brokenLinks,
  leavingWords,
  linkKind,
  refusedWords,
  linksIn,
  linksHeld,
  noteOf,
  renamedLinks,
  applyChanges,
  safeMarkdown,
  withMeant,
} from '../src/links.ts';

const fence = (t) => '```gql\n' + t + '\n```';

afterEach(() => setLanguage(SOURCE_LANGUAGE));

/** A graph whose things hold every kind of link. */
const TRIP = `// graph: trip
(plan:Doc {name: 'Plan', see: '[[Plans|the plans]] and [[Budget#Costs]]', files: '![[photo.png]], [[report.pdf]]'}),
(site:Place {name: 'Site', url: 'Book at https://example.com/rooms.', mail: 'mailto:desk@example.com'}),
(note:Doc {id: '[[Trip plan]]'}),
(plan)-[:CITES {where: '[the map](Maps/Map.md)'}]->(site)`;

describe('every kind of link is found (links_shown)', () => {
  test('wikilinks with an alias or a heading, embeds, Markdown links and images, and bare web and mail addresses', () => {
    const text =
      'See [[Plans|the plans]], [[Budget#Costs]], ![[photo.png]], [map](Maps/My%20Map.md), ![c](https://x.org/c.png) and https://example.com/a, or mailto:me@example.org.';
    const found = linksIn(text);
    assert.deepEqual(
      found.map((l) => [l.written, l.target, l.label, l.embed, l.kind]),
      [
        ['[[Plans|the plans]]', 'Plans', 'the plans', false, 'note'],
        ['[[Budget#Costs]]', 'Budget', 'Budget#Costs', false, 'note'],
        ['![[photo.png]]', 'photo.png', 'photo.png', true, 'file'],
        ['[map](Maps/My%20Map.md)', 'Maps/My Map.md', 'map', false, 'note'],
        ['![c](https://x.org/c.png)', 'https://x.org/c.png', 'c', true, 'web'],
        ['https://example.com/a', 'https://example.com/a', 'https://example.com/a', false, 'web'],
        ['mailto:me@example.org', 'mailto:me@example.org', 'mailto:me@example.org', false, 'mail'],
      ],
    );
    for (const l of found) assert.equal(text.slice(l.start, l.end), l.written, 'each where it is written');
    assert.equal(found[1].opens, 'Budget#Costs', 'the host is handed the heading too');
  });

  test('plain text has none, and text full of openers that never close is read once through, finding none', () => {
    assert.deepEqual(linksIn('Nothing [here] (at all) — not even http:/ or [[ ]]'), []);
    assert.deepEqual(linksIn('[['.repeat(100000) + ']'), []);
    assert.deepEqual(linksIn('[a]('.repeat(100000)), []);
  });
});

describe('only notes, files and web and mail addresses may be opened (safe_to_click)', () => {
  test('a note, a file, a web address and a mail address', () => {
    assert.equal(linkKind('Plans'), 'note');
    assert.equal(linkKind('Folder/Plans.md'), 'note');
    assert.equal(linkKind('Meeting 2026.10.15'), 'note', 'a dot in a note’s name is not an extension');
    assert.equal(linkKind('scans/photo.PNG'), 'file');
    assert.equal(linkKind('HTTPS://example.com'), 'web');
    assert.equal(linkKind('mailto:me@example.org'), 'mail');
  });

  test('any other scheme is refused, however it is disguised', () => {
    for (const t of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'javascript&#58;alert(1)',
      'javascript&#x3A;alert(1)',
      'javascript&colon;alert(1)',
      'data:text/html,<b>x</b>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'obsidian://open?vault=x',
      '//evil.example.com/x',
      'C:\\Windows\\x.exe',
      '&#106;avascript:alert(1)',
      '&#x6A;avascript:alert(1)',
      '&#32;javascript:alert(1)',
    ])
      assert.equal(linkKind(t), 'refused', t);
    assert.equal(linksIn('[x](%6Aavascript:alert(1))')[0]?.kind, 'refused', 'a scheme percent-encoded');
  });

  test('a link that leaves Obsidian is said so plainly before it is opened; one in the vault is not', () => {
    const [web, mail, note] = linksIn('https://example.com/a mailto:me@example.org [[Plans]]');
    assert.equal(leavingWords(web), 'This link leaves Obsidian: it opens https://example.com/a in your web browser.');
    assert.equal(leavingWords(mail), 'This link leaves Obsidian: it writes to me@example.org in your mail app.');
    assert.equal(leavingWords(note), null);
  });

  // proves: words_catalogue
  test('what is said before a link leaves Obsidian, and of a link never opened, is said in the person’s language', () => {
    setLanguage('en-XA');
    const [web, mail, refused] = linksIn('https://example.com/a mailto:me@example.org [x](javascript:alert(1))');
    for (const words of [leavingWords(web), leavingWords(mail), refusedWords(refused)])
      assert.ok(isPseudoWord(words), words);
  });

  test('Markdown for the host to render loads nothing remote, runs no script and holds no HTML', () => {
    assert.equal(safeMarkdown('A ![chart](https://x.org/c.png) here'), 'A [chart](https://x.org/c.png) here');
    assert.equal(safeMarkdown('Ref ![chart][c]'), 'Ref [chart][c]', 'a reference image could be remote');
    assert.equal(safeMarkdown('![[photo.png]] and ![local](scans/a.png)'), '![[photo.png]] and ![local](scans/a.png)');
    assert.equal(safeMarkdown('![[https://x.org/c.png]]'), '[[https://x.org/c.png]]');
    assert.equal(
      safeMarkdown('<img src="https://x.org/t.gif"> <b>bold</b>'),
      '[https://x.org/t.gif](https://x.org/t.gif) &lt;b>bold&lt;/b>',
      'an HTML image is a link to it, never loaded; other HTML is text',
    );
    assert.equal(safeMarkdown('[run](javascript:alert(1))'), '\\[run](javascript:alert(1))');
    assert.equal(
      safeMarkdown('Code `<b>` and `![x](https://x.org)` stays'),
      'Code `<b>` and `![x](https://x.org)` stays',
    );
    assert.equal(safeMarkdown('```\n<b>fenced</b>\n```\n<i>'), '```\n<b>fenced</b>\n```\n&lt;i>');
    assert.equal(safeMarkdown('Maths $E = mc^2$ and a < b'), 'Maths $E = mc^2$ and a < b');
  });
});

describe('links and attachments of a thing (links_shown, attachments_at_a_glance)', () => {
  const reading = readNote([TRIP]);

  test('every link in its properties, by property, and a relationship’s own', () => {
    assert.deepEqual(
      linksHeld(reading, 'trip', { thing: 'plan' }).map((p) => [p.property, p.link.target]),
      [
        ['files', 'photo.png'],
        ['files', 'report.pdf'],
        ['see', 'Plans'],
        ['see', 'Budget'],
      ],
    );
    assert.deepEqual(
      linksHeld(reading, 'trip', { link: 0 }).map((p) => [p.property, p.link.target]),
      [['where', 'Maps/Map.md']],
    );
  });

  test('its attachments: the files it links, by name and type, each once', () => {
    assert.deepEqual(attachmentsOf(reading, 'trip', 'plan'), [
      { name: 'photo.png', type: 'image', target: 'photo.png' },
      { name: 'report.pdf', type: 'PDF', target: 'report.pdf' },
    ]);
    assert.deepEqual(attachmentsOf(reading, 'trip', 'site'), [], 'web and mail addresses are no attachments');
  });

  test('a thing whose id is a link to a note stands for that note (node_is_a_note)', () => {
    assert.equal(noteOf(reading, 'trip', '[[Trip plan]]')?.target, 'Trip plan');
    assert.equal(noteOf(reading, 'trip', 'plan'), null);
  });

  test('a thing whose id is a global note id, note: and the note’s name, stands for that note (graph spec §10)', () => {
    const ids = readNote([
      "// graph: spec\n(m:Doc {id: 'note:Graph spec model'}),\n(r:Doc {id: 'note:report.pdf'}),\n(e:Doc {id: 'note:'})",
    ]);
    const note = noteOf(ids, 'spec', 'note:Graph spec model');
    assert.deepEqual(
      [note?.target, note?.opens, note?.label, note?.kind, note?.written],
      ['Graph spec model', 'Graph spec model', 'Graph spec model', 'note', 'note:Graph spec model'],
    );
    assert.equal('note:Graph spec model'.slice(note.targetAt.start, note.targetAt.end), 'Graph spec model');
    assert.equal(noteOf(ids, 'spec', 'note:report.pdf'), null, 'a file is no note');
    assert.equal(noteOf(ids, 'spec', 'note:'), null, 'a note needs its name');
  });

  test('a global note id that names no note is broken, with its fix', () => {
    const ids = readNote(["// graph: spec\n(m:Doc {id: 'note:Graph spec modle'})"]);
    const [broken] = brokenLinks(ids, 'spec', { found: () => false, names: ['Graph spec model'] });
    assert.equal(broken?.problem.fix, 'Create the note Graph spec modle, or change it to [[Graph spec model]].');
    assert.deepEqual(broken?.problem.span, { line: 1, character: 18, end: 34 });
  });
});

describe('a link that names nothing is broken, with its fix (broken_links_problems)', () => {
  const block = `// graph: trip
(plan:Doc {name: 'Plan', see: '[[Plnas]] and [[Budget]]', pic: '![[photo.jpg]]', web: 'https://example.com'})`;
  const reading = readNote([block]);
  const vault = { found: (t) => t === 'Budget', names: ['Plans', 'Budget', 'photo.png', 'Other'] };

  test('each is reported where it is written, with the note to create or the name it most likely meant', () => {
    const broken = brokenLinks(reading, 'trip', vault);
    assert.deepEqual(
      broken.map((b) => [b.link.target, b.meant, b.problem.severity, b.problem.line, b.problem.span]),
      [
        ['photo.jpg', ['photo.png'], 'warning', 2, { line: 1, character: 67, end: 76 }],
        ['Plnas', ['Plans'], 'warning', 2, { line: 1, character: 33, end: 38 }],
      ],
    );
    const [pic, plan] = broken;
    assert.equal(plan.problem.message, '[[Plnas]] names no note or file in the vault, so it is drawn as broken.');
    assert.equal(plan.problem.fix, 'Create the note Plnas, or change it to [[Plans]].');
    assert.equal(pic.problem.fix, 'Put photo.jpg in the vault, or change it to [[photo.png]].');
    assert.deepEqual(plan.problem.replace, { written: 'Plnas', with: ['Plans'] });
  });

  test('picking what it meant writes it in place of what was written, and nothing else', () => {
    const [, plan] = brokenLinks(reading, 'trip', vault);
    assert.equal(withMeant(block, plan, 'Plans'), block.replace('[[Plnas]]', '[[Plans]]'));
  });

  test('with nothing near, the fix is to create the note alone', () => {
    const broken = brokenLinks(reading, 'trip', { found: () => false, names: [] });
    assert.equal(broken.find((b) => b.link.target === 'Plnas')?.problem.fix, 'Create the note Plnas.');
    assert.equal(broken.length, 3, 'a web address is never broken in the vault');
  });

  test('one link written many times is found at each place in turn, and what it meant is worked out once', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `(t${i}:Doc {see: '[[Plnas]]'})`);
    const many = readNote([`// graph: trip\n${lines.join(',\n')}`]);
    let asked = 0;
    const names = new Proxy(['Plans'], {
      get: (t, k) => {
        if (k === Symbol.iterator || k === 'filter') asked++;
        return Reflect.get(t, k);
      },
    });
    const broken = brokenLinks(many, 'trip', { found: () => false, names });
    assert.deepEqual(
      broken.map((b) => b.problem.line),
      lines.map((_, i) => i + 2),
    );
    assert.equal(asked, 1, 'the names looked through once for the one target');
  });
});

describe('renames follow inside graph blocks, never in prose (renames_follow)', () => {
  const block = `// graph: trip
(plan:Doc {see: '[[Plans]], [[Plans|the plans]], [[Projects/Plans.md#Costs]]', map: '[m](Plans.md)'}),
// see [[Plans]]
(other:Doc {see: '[[Plans and more]]'})`;
  const note = ['Prose links [[Plans]] stay.', '', fence(block), '', 'And [[Plans]] here.'].join('\n');

  test('every link to the renamed note in a block is rewritten, keeping its alias, heading and form', () => {
    const changed = applyChanges(note, renamedLinks(note, 'Projects/Plans.md', 'Projects/Trip plans.md'));
    assert.equal(
      changed,
      [
        'Prose links [[Plans]] stay.',
        '',
        fence(`// graph: trip
(plan:Doc {see: '[[Trip plans]], [[Trip plans|the plans]], [[Projects/Trip plans.md#Costs]]', map: '[m](Trip%20plans.md)'}),
// see [[Trip plans]]
(other:Doc {see: '[[Plans and more]]'})`),
        '',
        'And [[Plans]] here.',
      ].join('\n'),
    );
  });

  test('a link that still finds another file is left; a new name a block cannot hold is left, to be reported broken', () => {
    assert.deepEqual(
      renamedLinks(note, 'Projects/Plans.md', 'Projects/Trip plans.md', () => true),
      [],
      'it still names a file',
    );
    assert.deepEqual(renamedLinks(note, 'Projects/Plans.md', "Projects/Roger's plans.md"), []);
  });

  test('a new name holding a percent sign is written percent-encoded first, where a Markdown link writes it', () => {
    const changed = applyChanges(note, renamedLinks(note, 'Projects/Plans.md', 'Projects/100% plans.md'));
    assert.ok(changed.includes("map: '[m](100%25%20plans.md)'"), changed);
    assert.ok(changed.includes("see: '[[100% plans]]"), 'a wikilink is written as the name is');
    const written = "// graph: t\n(p:Doc {see: '[x](100%25%20plna)'})";
    const [plan] = brokenLinks(readNote([written]), 't', { found: () => false, names: ['100% plan'] });
    assert.deepEqual(plan?.problem.replace, { written: '100%25%20plna', with: ['100%25%20plan'] });
    assert.equal(withMeant(written, plan, '100% plan'), "// graph: t\n(p:Doc {see: '[x](100%25%20plan)'})");
  });

  test('a rename into another folder writes the new path where a link was written as a path', () => {
    const changes = renamedLinks(note, 'Projects/Plans.md', 'Archive/Plans.md');
    assert.ok(applyChanges(note, changes).includes('[[Archive/Plans.md#Costs]]'));
    assert.ok(
      applyChanges(note, changes).includes("see: '[[Plans]], [[Plans|the plans]]"),
      'a name alone still finds it',
    );
  });
});
