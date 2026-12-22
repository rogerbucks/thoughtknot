/* ---------- More sample workspaces (spec/39). ---------- */
/* Each is a small made-up workspace for one kind of work, in the shape of the first sample (89t). Like that one it is
   private, nothing in it is official or decided, and it is added as one change with one Undo. */
var SMP_MORE = [
  {
    id: 'compare',
    about: 'Compare options side by side, then decide',
    name: 'Sample: choosing a cargo bike',
    w5: {
      who: 'Anyone who has to pick one of several options',
      what: 'Choosing between three made-up cargo bikes',
      when: '',
      where: '',
      why: 'To see how ThoughtKnot compares options',
      how: 'Open The options, then view that page as a Matrix',
    },
    kinds: [{ id: 'option', label: 'Options', prefix: 'O', meaning: 'One of the things to choose between.' }],
    pages: [
      {
        key: 'a',
        name: 'What matters',
        notes: [
          ['a1', 0, 0, 'The bikes are made up. Start with what matters, then look at the options.'],
          ['a2', 0, 1, 'Must carry two children and the shopping'],
          ['a3', 1, 1, 'Must fit through a gate 90 cm wide'],
          ['a4', 0, 2, 'Nice to have: folds away'],
        ],
        links: [['a2', 'i1', 'is the test for']],
        items: [
          ['i1', 0, 3.6],
          ['i2', 1, 3.6],
        ],
      },
      {
        key: 'b',
        name: 'The options',
        notes: [
          ['b1', 0, 0, 'Each option has the same fields: price, load, width and range.'],
          ['b2', 1, 0, 'View this page as a Matrix to see them side by side.'],
        ],
        links: [],
        items: [
          ['i3', 0, 1.4],
          ['i4', 1, 1.4],
          ['i5', 0, 2.6],
        ],
      },
      {
        key: 'c',
        name: 'Try and buy',
        notes: [['c1', 0, 0, 'The to-dos for trying each bike have dates.']],
        links: [],
      },
    ],
    items: [
      ['i1', 'thesis', 'H1', 'A long bike suits us best', 'medium', 'It carries the most for its width'],
      ['i2', 'assumption', 'A1', 'We ride at most 25 km a day', 'high', 'Made up for this sample'],
      [
        'i3',
        'option',
        'O1',
        'Longtail',
        '',
        '',
        { Price: '3,200', 'Load kg': '180', 'Width cm': '70', 'Range km': '60' },
      ],
      [
        'i4',
        'option',
        'O2',
        'Front box',
        '',
        '',
        { Price: '4,100', 'Load kg': '200', 'Width cm': '86', 'Range km': '50' },
      ],
      [
        'i5',
        'option',
        'O3',
        'Folding',
        '',
        '',
        { Price: '2,400', 'Load kg': '110', 'Width cm': '60', 'Range km': '40' },
      ],
    ],
    todos: [
      ['Measure the gate', 'A bike that does not fit is ruled out', 'High', 0, 1],
      ['Ride each bike with a full load', 'Tests the main need', 'High', 3, 10],
      ['Ask about servicing', 'Shows the cost after the first year', 'Medium', 5, 12],
    ],
    decision: {
      question: 'Which bike should we buy?',
      context: 'Compare the three on the page The options, then decide.',
      options: [
        { text: 'Longtail', pro: 'Carries a lot and is narrow', con: 'Long to park' },
        { text: 'Front box', pro: 'Children sit in front', con: 'Only just fits the gate' },
        { text: 'Folding', pro: 'Cheapest, and folds', con: 'Carries the least' },
      ],
    },
    question: ['How long does the battery last before it needs replacing?', 'It changes the cost over five years.'],
  },
  {
    id: 'study',
    about: 'Study a text: its ideas, its words and your doubts',
    name: 'Sample: studying a book',
    w5: {
      who: 'Anyone reading to understand a subject',
      what: 'Notes on a made-up book about how towns grow',
      when: '',
      where: '',
      why: 'To see how ThoughtKnot keeps ideas, words and doubts apart',
      how: 'Open The main idea, then add what you think',
    },
    pages: [
      {
        key: 'a',
        name: 'The main idea',
        notes: [
          ['a1', 0, 0, 'The book, How Towns Grow, is made up.'],
          ['a2', 0, 1, 'Chapter 1: towns grow where two roads meet'],
          ['a3', 1, 1, 'Chapter 2: a market keeps people there'],
          ['a4', 0, 2, 'Chapter 3: a railway can move the centre'],
        ],
        links: [
          ['a2', 'a3', 'leads to'],
          ['a4', 'a2', 'contradicts'],
        ],
        items: [
          ['i1', 0, 3.6],
          ['i2', 1, 3.6],
        ],
      },
      {
        key: 'b',
        name: 'Words and doubts',
        notes: [
          ['b1', 0, 0, 'Is the book only about old towns?'],
          ['b2', 0, 1, 'No numbers are given for chapter 2'],
          ['b3', 1, 1, 'Which towns broke the rule?'],
        ],
        groups: [['Doubts', ['b1', 'b2', 'b3']]],
        links: [],
        items: [
          ['i3', 0, 2.6],
          ['i4', 1, 2.6],
        ],
      },
      {
        key: 'c',
        name: 'Reading plan',
        notes: [['c1', 0, 0, 'The to-dos have a date for each chapter.']],
        links: [],
      },
    ],
    items: [
      ['i1', 'thesis', 'H1', 'Crossroads decide where towns grow', 'low', 'One chapter argues against it'],
      ['i2', 'assumption', 'A1', 'Trade matters more than safety', 'low', 'The book says so and gives no source'],
      ['i3', 'term', 'T1', 'Crossroads town', '', 'A town that began where two roads meet.'],
      ['i4', 'term', 'T2', 'Railway shift', '', 'When a new station moves the centre of a town.'],
    ],
    todos: [
      ['Read chapters 1 and 2', 'They hold the main argument', 'High', 0, 3],
      ['Read chapter 3', 'It argues the other way', 'Medium', 4, 6],
      ['Write a one-page summary', 'Shows what was understood', 'Medium', 7, 9],
    ],
    decision: {
      question: 'Is the main idea right?',
      context: 'Weigh the chapters on the page The main idea.',
      options: [
        { text: 'Yes, mostly', pro: 'Two chapters support it', con: 'No numbers' },
        { text: 'Only for old towns', pro: 'Explains the railway', con: 'Narrower than the book claims' },
      ],
    },
    question: ['Which real towns moved their centre after a railway came?', 'It would test chapter 3.'],
  },
];
function smpMoreOf(id) {
  return (S.topics || []).find(function (t) {
    return t.sample === id && obMine(t);
  });
}
/* asking again opens the one already there */
function smpMoreOpen(m) {
  var t = smpMoreOf(m.id);
  if (t) {
    uiOpenWorkspace(t.id);
    return Promise.resolve(t.id);
  }
  if (OB.busy || OB.open) return Promise.resolve('');
  if (!S.db) return Promise.reject(new Error('Your workspaces are still opening. Try again in a moment.'));
  OB.busy = true;
  var tid = uid();
  return opsRun(smpOps(tid, now(), m), 'Sample workspace added').then(
    function () {
      OB.busy = false;
      obGo(tid, tid + 'apage');
      return tid;
    },
    function (e) {
      OB.busy = false;
      throw e;
    },
  );
}
(function () {
  var card = obCard;
  obCard = function () {
    var el = card.apply(this, arguments);
    el.querySelector('.tk-obacts').before(
      h(
        'div',
        { class: 'tk-obmore', id: 'tkSamplesMore' },
        h('h3', { text: 'More samples' }),
        h(
          'ol',
          { class: 'tk-homecard' },
          SMP_MORE.map(function (m) {
            return h(
              'li',
              null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'tk-obsample',
                  'data-sample': m.id,
                  onclick: guard(function () {
                    return smpMoreOpen(m);
                  }),
                },
                icon('boards', 16),
                h(
                  'span',
                  { class: 'tk-homename' },
                  h('b', { text: m.name.charAt(8).toUpperCase() + m.name.slice(9) }),
                  h('span', { text: m.about }),
                ),
              ),
            );
          }),
        ),
      ),
    );
    return el;
  };
  var cmds = uiCommands;
  uiCommands = function () {
    var out = cmds.apply(this, arguments);
    SMP_MORE.forEach(function (m) {
      out.push({
        label: m.name,
        hint: 'Sample workspace',
        icon: 'boards',
        run: guard(function () {
          return smpMoreOpen(m);
        }),
      });
    });
    return out;
  };
})();
