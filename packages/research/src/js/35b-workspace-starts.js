/* ---------- ready-made starts for a new workspace (spec/36) ----------
 Each start is a few pages with questions to type over. They are made the way the samples are. */
/* ready-made sets: a page has notes in columns as [key, column, row, text], and groups of them */
var WT_READY = [
  {
    id: 'compare',
    name: 'Compare options and decide',
    about: 'What matters, the options side by side, and the choice',
    pages: [
      {
        key: 'a',
        name: 'What matters',
        notes: [
          ['a1', 0, 0, 'What must every option do?'],
          ['a2', 1, 0, 'What would be good to have?'],
        ],
        groups: [
          ['Must have', ['a1']],
          ['Nice to have', ['a2']],
        ],
      },
      {
        key: 'b',
        name: 'Options',
        notes: [
          ['b1', 0, 0, 'What is good about the first option?'],
          ['b2', 0, 1, 'What counts against it?'],
          ['b3', 1, 0, 'What is good about the second option?'],
          ['b4', 1, 1, 'What counts against it?'],
        ],
        groups: [
          ['First option', ['b1', 'b2']],
          ['Second option', ['b3', 'b4']],
        ],
      },
      { key: 'c', name: 'The choice', notes: [['c1', 0, 0, 'Which option, and why?']] },
    ],
  },
  {
    id: 'research',
    name: 'Research a question',
    about: 'The question, what supports each answer, and what you think now',
    pages: [
      {
        key: 'a',
        name: 'The question',
        notes: [
          ['a1', 0, 0, 'What do you want to find out?'],
          ['a2', 0, 1, 'What will the answer change?'],
          ['a3', 1, 0, 'What do you think the answer is now?'],
        ],
        links: [['a3', 'a1', 'may answer']],
      },
      {
        key: 'b',
        name: 'What the sources say',
        notes: [
          ['b1', 0, 0, 'What supports it, and who says so?'],
          ['b2', 1, 0, 'What speaks against it?'],
        ],
        groups: [
          ['For', ['b1']],
          ['Against', ['b2']],
        ],
      },
      { key: 'c', name: 'What I think now', notes: [['c1', 0, 0, 'What is the answer, and how sure are you?']] },
    ],
  },
  {
    id: 'project',
    name: 'Plan a project',
    about: 'The goal, the risks, and a Kanban for the work',
    pages: [
      {
        key: 'a',
        name: 'Goal and scope',
        notes: [
          ['a1', 0, 0, 'What will be different when it is done?'],
          ['a2', 0, 1, 'What is in?'],
          ['a3', 1, 1, 'What is out?'],
        ],
      },
      { key: 'b', name: 'Risks', notes: [['b1', 0, 0, 'What could stop it, and what would you do?']] },
      { key: 'c', name: 'Work', kind: 'kanban', notes: [] },
    ],
  },
];

/* the changes that make a workspace from a ready-made start */
function wtReadyOps(tid, topic, def) {
  var at = now(),
    ops = [opNew('topics', tid, tid, topic)],
    id = function (key) {
      return tid + key;
    },
    add = function (c, rid, o) {
      ops.push(opNew(c, tid, rid, Object.assign({ topic: tid }, o, { createdAt: at })));
    };
  def.pages.forEach(function (pg, n) {
    smpPageOps(add, id, pg, n);
  });
  return { ops: ops, page: id('apage') };
}
