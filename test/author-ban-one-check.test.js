// One core check refuses a line that declares an author or a provenance link. Every path a model writes through uses
// it (editor spec §77, author_ban_one_check; H-03). Names are compared after folding: case, and any mark between
// letters, such as `Soft_Ware_Agent`. Each part of a name with a source prefix is judged, such as `tk:Person`. The
// paths are an AI answer's changes, a text graph's answer and an edit through the Cowork script. So are the changes
// that code made from an export sends back. Look-alike letters are folded too: another script's, fullwidth and marked.
// A kind declared under an author kind is refused too. That is a SUBKIND_OF link with an author kind at either end.
// It holds in every path, and for a kind that a given tree holds under one.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  additionDeclaresAuthor,
  declaresAuthor,
  declaresProvenance,
  declaresUnderAuthor,
  declaresUnderAuthorBy,
} from '../packages/core/src/author-ban.ts';
import { boardAnswerIn } from '../packages/core/src/board-ai.ts';
import { kindNamesOf } from '../packages/core/src/kind-names.ts';
import { changesIn } from '../packages/core/src/ai-request.ts';
import { textGraphIn } from '../packages/core/src/text-to-graph.ts';
import { apply, propose } from '../packages/cowork/src/cowork.ts';
import { confirmExport, fromCode, planExport } from '../packages/core/src/export-code.ts';
import { CONFIRM, graphOf } from '../packages/core/test/export-code-fixtures.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUTHORS = ['Person', 'PERSON', 'per_son', 'Soft_Ware_Agent', 'Organisation', 'model', 'STEP'];
const PROVENANCE = ['HAD_PLAN', 'hadPlan', 'Was_Attributed_To', 'associated__with', 'DECIDED_BY', 'decidedBy'];
const TEXT = 'Alice Smith joined.';
const answer = (kind, type = 'KNOWS') =>
  JSON.stringify({
    things: [
      { name: 'alice', kind, text: 'Alice Smith', quote: 'Alice Smith' },
      { name: 'other', kind: 'Employee', text: 'joined', quote: 'joined' },
    ],
    links: [{ from: 'alice', type, to: 'other', quote: 'Alice Smith joined' }],
  });
const textGraph = (kind, type) => textGraphIn(answer(kind, type), { text: TEXT, graph: 'notes', known: [], texts: [] });
const aiChange = (c) =>
  changesIn(JSON.stringify({ changes: [{ certainty: 'likely', reason: 'the text says so', ...c }] }));

describe('the one check folds a name before it judges it (author_ban_one_check)', () => {
  test('an author kind, however it is written, is refused; an ordinary kind is not', () => {
    for (const k of [...AUTHORS, 'tk:Person', 'Thing:Model']) assert.equal(declaresAuthor(k), true, k);
    for (const k of ['Employee', 'Personal_note', 'Modeller', 'Steps']) assert.equal(declaresAuthor(k), false, k);
  });

  test('a provenance link type, however it is written, is refused; an ordinary one is not', () => {
    for (const t of [...PROVENANCE, 'prov:had_plan']) assert.equal(declaresProvenance(t), true, t);
    for (const t of ['KNOWS', 'HAD', 'PLANNED']) assert.equal(declaresProvenance(t), false, t);
  });
});

describe('a kind declared under an author kind is refused, through the kind tree (author_ban_one_check)', () => {
  const TREE = { Employee: ['Staff'], Staff: ['finance:Per_son'], Loop: ['Loop2'], Loop2: ['Loop'] };
  const broader = (k) => TREE[k] ?? [];

  test('a SUBKIND_OF link with an author kind at either end is refused, however it is written', () => {
    for (const type of ['SUBKIND_OF', 'SubKind_Of', 'tk:subkindof'])
      for (const [a, b] of [
        ['Employee', 'Person'],
        ['Soft_Ware_Agent', 'Employee'],
        ['Employee', 'finance:Person'],
        ['Employee', 'P\u0435rson'],
      ])
        assert.equal(declaresUnderAuthor(type, a, b), true, `${type} ${a} ${b}`);
    assert.equal(declaresUnderAuthor('SUBKIND_OF', 'Employee', 'Staff'), false);
    assert.equal(declaresUnderAuthor('KNOWS', 'Employee', 'Staff'), false);
  });

  test('a kind the tree holds under an author kind, at any depth, declares an author; a loop does not hang', () => {
    assert.equal(declaresAuthor('Employee', broader), true);
    assert.equal(declaresAuthor('Staff', broader), true);
    assert.equal(declaresAuthor('Employee'), false, 'with no tree given, only the name is judged');
    assert.equal(declaresAuthor('Other', broader), false);
    assert.equal(declaresAuthor('Loop', broader), false);
  });

  test('a chain longer than the limit is refused, not walked to its end', () => {
    const deep = (k) => [`K${Number(k.slice(1)) + 1}`];
    assert.equal(declaresAuthor('K0', deep), true);
  });

  test('an addition in GQL that puts a kind under an author kind is refused', () => {
    for (const gql of [
      '(Employee)-[:SUBKIND_OF]->(Person)',
      '(Soft_Ware_Agent)-[:Subkind_Of]->(Employee)',
      '(a)-[:SUBKIND_OF]->(finance:Per_son)',
    ])
      assert.equal(additionDeclaresAuthor(gql), true, gql);
    assert.equal(additionDeclaresAuthor('(Employee)-[:SUBKIND_OF]->(Staff)'), false);
  });

  test('every path refuses a SUBKIND_OF link under an author kind', () => {
    const link = { op: 'add-link', from: 'Employee', type: 'SUBKIND_OF', to: 'Person' };
    assert.ok('unread' in aiChange(link));
    assert.ok(Array.isArray(aiChange({ ...link, to: 'Staff' })));
    const asked = textGraphIn(
      JSON.stringify({
        things: [
          { name: 'Employee', kind: 'Kind', text: 'Alice Smith', quote: 'Alice Smith' },
          { name: 'Person', kind: 'Kind', text: 'joined', quote: 'joined' },
        ],
        links: [{ from: 'Employee', type: 'SUBKIND_OF', to: 'Person', quote: 'Alice Smith joined' }],
      }),
      { text: TEXT, graph: 'notes', known: [], texts: [] },
    );
    assert.ok('unread' in asked, JSON.stringify(asked));
    const note =
      "---\nclassification: Public\n---\n```gql\n// graph: g\n(employee:Thing {name: 'E'}),\n(person:Thing {name: 'P'})\n```\n";
    const ask = { do: 'link', from: 'employee', to: 'person', type: 'SUBKIND_OF' };
    const made = propose(note, ask);
    const done = 'approve' in made ? apply(note, ask, made.approve) : made;
    assert.ok(!('write' in done), JSON.stringify(done));
  });
});

describe('a look-alike letter does not get a name past the check (author_ban_one_check)', () => {
  // each is an author kind or a link type spelled with letters from another script, or in another form of Latin
  const LOOK_ALIKE_KINDS = [
    'P\u0435rson', // Cyrillic e
    '\u0405\u0422\u0415\u0420', // Cyrillic STEP
    '\uFF30\uFF45\uFF52\uFF53\uFF4F\uFF4E', // fullwidth Person
    '\u{1D40C}odel', // mathematical bold M
    'M\u03BFdel', // Greek omicron
    'Pe\u0301rson', // a mark on the e
    'Per\u200Bson', // a zero-width space
    'tk\uFF1APerson', // a fullwidth colon
    'Pers\u0585n', // Armenian o
    'Pers\u03B4n', // another script's letter among Latin ones
  ];
  test('an author kind spelled with look-alike letters is refused', () => {
    for (const k of LOOK_ALIKE_KINDS) assert.equal(declaresAuthor(k), true, JSON.stringify(k));
  });

  test('a provenance type spelled with look-alike letters is refused', () => {
    for (const t of ['H\u0410D_PL\u0410N', '\uFF48\uFF41\uFF44\uFF3F\uFF50\uFF4C\uFF41\uFF4E'])
      assert.equal(declaresProvenance(t), true, JSON.stringify(t));
  });

  test('a word wholly in another script, or Latin with its own accents, is not refused', () => {
    for (const k of [
      '\u0420\u043E\u0441\u0441\u0438\u044F',
      '\u041C\u043E\u0434\u0435\u043B\u044C',
      'Caf\u00E9',
      '\u4EBA\u7269',
      'Employ\u00E9',
    ])
      assert.equal(declaresAuthor(k), false, k);
  });

  test('an addition in GQL with a look-alike or a mark in its kind is refused', () => {
    for (const gql of ['(me:Pe\u0301rson)', '(me:P\u0435rson)', '(a)-[:H\u0410D_PLAN]->(p)'])
      assert.equal(additionDeclaresAuthor(gql), true, JSON.stringify(gql));
  });
});

describe('every path a model writes through uses it (author_ban_one_check)', () => {
  test('an AI answer’s change that adds an author kind or a provenance link is refused', () => {
    for (const kind of AUTHORS) {
      const got = aiChange({ op: 'add-thing', name: 'x', kind });
      assert.ok('unread' in got, `${kind}: ${JSON.stringify(got)}`);
    }
    for (const type of PROVENANCE) {
      const got = aiChange({ op: 'add-link', from: 'a', type, to: 'b' });
      assert.ok('unread' in got, `${type}: ${JSON.stringify(got)}`);
    }
    assert.ok(Array.isArray(aiChange({ op: 'add-thing', name: 'x', kind: 'Employee' })));
  });

  test('a text graph’s answer that holds an author kind or a provenance link is refused', () => {
    for (const kind of AUTHORS) assert.ok('unread' in textGraph(kind), kind);
    for (const type of PROVENANCE) assert.ok('unread' in textGraph('Employee', type), type);
    assert.ok(!('unread' in textGraph('Employee', 'KNOWS')));
  });

  test('an edit through the Cowork script that adds one is never written', () => {
    const note =
      "---\nclassification: Public\n---\n```gql\n// graph: g\n(a:Thing {name: 'A'}),\n(b:Thing {name: 'B'})\n```\n";
    for (const ask of [
      { do: 'new', text: 'Someone', kind: 'Per_son' },
      { do: 'link', from: 'a', to: 'b', type: 'Had_Plan' },
    ]) {
      const made = propose(note, ask);
      const done = 'approve' in made ? apply(note, ask, made.approve) : made;
      assert.ok(!('write' in done), `${JSON.stringify(ask)}: ${JSON.stringify(done)}`);
    }
  });

  test('changes that code made from an export sends back are refused when one declares an author', () => {
    const g = graphOf();
    const record = confirmExport(planExport('mailer', g), g, CONFIRM);
    const back = (gql) =>
      fromCode(record, {
        kind: 'changes',
        id: 'from-code-1',
        at: '2026-11-30T10:00:00Z',
        changes: [{ op: 'add', gql }],
      });
    for (const gql of [
      '(me:Person)',
      "(me:Soft_Ware_Agent {name: 'x'})",
      '(me:Thing&Model)',
      '(a)-[:WAS_ATTRIBUTED_TO]->(me)',
      '(a)-[:hadPlan]->(p)',
      // the security review of 5 Dec 2026: GQL whitespace after the colon, a type with no colon, SUBKIND_OF
      "(z:\x1fPerson {name: 'Z'})",
      '(a)-[:\x1eWAS_ATTRIBUTED_TO]->(c)',
      '(Employee)-[:\x1cSUBKIND_OF]->(Person)',
      '(Employee)-[:SUBKIND_OF]->(Person)',
      '(a)-[WAS_ATTRIBUTED_TO]->(c)',
      '(a)-[\u180eWAS_ATTRIBUTED_TO]->(c)',
      '(a)-[:DECIDED_BY]->(p)',
    ])
      assert.equal(back(gql).kind, 'refused', JSON.stringify(gql));
    assert.equal(back("(n:Employee {name: 'Person'})").kind, 'proposal', 'a name in a text is not a kind');
  });

  test('neither reader keeps a list of its own', () => {
    for (const f of ['packages/core/src/ai-request.ts', 'packages/core/src/text-to-graph.ts']) {
      const text = readFileSync(join(ROOT, f), 'utf8').toLowerCase();
      assert.doesNotMatch(text, /'softwareagent'|'had_plan'/, f);
    }
  });
});

// the security review of 5 Dec 2026, M1: a kind is declared by an ElementType, and judged by its name, not its id
describe('a kind is judged by its ElementType name, not its id (author_ban_one_check)', () => {
  const NAMES = new Map([
    ['t_person', 'Person'],
    ['t_emp', 'Employee'],
    ['t_staff', 'Staff'],
  ]);
  const ET = (id, name) => `(${id}:ElementType {name: '${name}'})`;
  const BLOCK = `// graph: g\n${ET('t_person', 'Person')},\n${ET('t_emp', 'Employee')},\n(a:Thing {name: 'A'})\n`;
  const GRAPH = `---\nclassification: Public\n---\n\`\`\`gql\n${BLOCK}\`\`\`\n`;

  test('a SUBKIND_OF link between ids is refused when an end is named as an author kind, and not otherwise', () => {
    assert.equal(declaresUnderAuthor('SUBKIND_OF', 't_emp', 't_person'), false, 'ids alone say nothing');
    assert.equal(declaresUnderAuthorBy(NAMES, 'SUBKIND_OF', 't_emp', 't_person'), true);
    assert.equal(declaresUnderAuthorBy(NAMES, 'SUBKIND_OF', 't_person', 't_emp'), true);
    assert.equal(declaresUnderAuthorBy(NAMES, 'SUBKIND_OF', 't_emp', 't_staff'), false);
    assert.equal(declaresUnderAuthorBy(NAMES, 'KNOWS', 't_emp', 't_person'), false);
    assert.equal(declaresUnderAuthorBy(undefined, 'SUBKIND_OF', 't_emp', 't_person'), false);
  });

  test('the names a note’s graph holds are read by id', () => {
    assert.deepEqual(
      [...kindNamesOf(GRAPH, 'g')],
      [
        ['t_person', 'Person'],
        ['t_emp', 'Employee'],
      ],
    );
    assert.equal(kindNamesOf(GRAPH, 'other').size, 0);
  });

  test('an AI answer cannot add an ElementType named as an author kind, or rename one to it, or link under it', () => {
    const add = (name, text) => ({ op: 'add-thing', name, kind: 'ElementType', properties: { name: text } });
    assert.ok('unread' in aiChange(add('t_p', 'Person')), 'a kind named Person');
    assert.ok('unread' in aiChange(add('t_p', 'Per_son')), 'folded');
    assert.ok('unread' in aiChange(add('t_p', 'Pеrson')), 'look-alike');
    assert.ok('unread' in aiChange(add('t_p', 'tk:Model')), 'a source prefix');
    assert.ok(Array.isArray(aiChange(add('t_s', 'Staff'))), 'an ordinary kind is not refused');
    assert.ok(
      Array.isArray(aiChange({ op: 'add-thing', name: 'n', kind: 'Employee', properties: { name: 'Person' } })),
    );
    const held = (c) =>
      changesIn(JSON.stringify({ changes: [{ certainty: 'likely', reason: 'the text says so', ...c }] }), NAMES);
    assert.ok('unread' in held({ op: 'set', thing: 't_emp', key: 'name', value: 'Person' }), 'a rename');
    assert.ok(Array.isArray(held({ op: 'set', thing: 't_emp', key: 'name', value: 'Worker' })));
    assert.ok(Array.isArray(held({ op: 'set', thing: 'a', key: 'name', value: 'Person' })), 'a thing is not a kind');
    assert.ok('unread' in held({ op: 'add-link', from: 't_emp', type: 'SUBKIND_OF', to: 't_person' }));
    assert.ok(Array.isArray(held({ op: 'add-link', from: 't_emp', type: 'SUBKIND_OF', to: 't_staff' })));
    // the answer's own ElementTypes are held too: one declared, then joined by id under one the graph holds
    const together = changesIn(
      JSON.stringify({
        changes: [
          { op: 'add-thing', name: 't_x', kind: 'ElementType', properties: { name: 'Employee' } },
          { op: 'add-link', from: 't_x', type: 'SUBKIND_OF', to: 't_person' },
        ].map((c) => ({ certainty: 'likely', reason: 'the text says so', ...c })),
      }),
      NAMES,
    );
    assert.ok('unread' in together, JSON.stringify(together));
  });

  test('a text graph cannot declare an ElementType named as an author kind, or join one by id', () => {
    const f = {
      text: TEXT,
      graph: 'g',
      known: [
        { key: 't_person', names: ['t_person'] },
        { key: 't_emp', names: ['t_emp'] },
      ],
      texts: [BLOCK],
    };
    const read = (things, links = []) => textGraphIn(JSON.stringify({ things, links }), f);
    const quote = 'Alice Smith';
    const person = read([{ name: 't_p', kind: 'ElementType', text: 'Person', quote }]);
    assert.ok('unread' in person);
    // an ordinary kind may be refused for another reason (the graph library), but never for the author wording
    const staff = read([{ name: 't_s', kind: 'ElementType', text: 'Staff', quote }]);
    assert.notEqual(staff.unread, person.unread);
    assert.ok(
      'unread' in read([], [{ from: 't_emp', type: 'SUBKIND_OF', to: 't_person', quote: 'Alice Smith joined' }]),
      'a link between ids the graph names',
    );
  });

  test('a board answer cannot name an ElementType as an author kind, or join one by id', () => {
    const basis = { certainty: 'likely', reason: 'why', read: ['s1'] };
    const board = (things, links = []) => boardAnswerIn(JSON.stringify({ things, links }), ['s1', 's2'], new Set());
    assert.ok('unread' in board([{ item: 's1', kind: 'ElementType', name: 'Person', ...basis }]));
    assert.ok(!('unread' in board([{ item: 's1', kind: 'ElementType', name: 'Staff', ...basis }])));
    const two = [
      { item: 's1', kind: 'ElementType', name: 'Employee', ...basis },
      { item: 's2', kind: 'ElementType', name: 'Person', ...basis },
    ];
    assert.ok('unread' in board(two), 'one named Person');
    two[1].name = 'Staff';
    assert.ok(!('unread' in board(two, [{ from: 's1', to: 's2', type: 'SUBKIND_OF', ...basis }])), 'neither is one');
  });

  test('the Cowork script writes no ElementType named as an author kind, and no link under one', () => {
    const done = (note, ask) => {
      const made = propose(note, ask);
      return 'approve' in made ? apply(note, ask, made.approve) : made;
    };
    assert.ok(!('write' in done(GRAPH, { do: 'link', from: 't_emp', to: 't_person', type: 'SUBKIND_OF' })));
    assert.ok(!('write' in done(GRAPH, { do: 'link', from: 't_person', to: 't_emp', type: 'SUBKIND_OF' })));
    assert.ok(!('write' in done(GRAPH, { do: 'new', text: 'Person', kind: 'ElementType' })));
  });

  test('changes that code sends back are refused when they declare an author kind by its ElementType name', () => {
    const g = graphOf();
    const record = confirmExport(planExport('mailer', g), g, CONFIRM);
    const back = (gql) =>
      fromCode(record, {
        kind: 'changes',
        id: 'from-code-1',
        at: '2026-11-30T10:00:00Z',
        changes: [{ op: 'add', gql }],
      });
    assert.equal(back(ET('t_person', 'Person')).kind, 'refused');
    assert.equal(back(ET('t_person', 'Per​son')).kind, 'refused');
    assert.equal(back(ET('t_staff', 'Staff')).kind, 'proposal');
    assert.equal(additionDeclaresAuthor('(t_emp)-[:SUBKIND_OF]->(t_person)', NAMES), true);
    assert.equal(additionDeclaresAuthor('(t_emp)-[:SUBKIND_OF]->(t_person)'), false, 'no name held, none judged');
    assert.equal(additionDeclaresAuthor('(t_emp)-[:SUBKIND_OF]->(t_staff)', NAMES), false);
    assert.equal(additionDeclaresAuthor("(n:Employee {name: 'Person'})"), false, 'a name in a thing is not a kind');
  });
});
