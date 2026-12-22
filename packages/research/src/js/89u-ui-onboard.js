/* ---------- getting started (spec/39). ---------- */
/* Each step ticks itself from what the person has really done, never from a click on the step. What cannot be read
   from the records (Claude was asked, the list was hidden) is kept on the sample's own workspace record. So it follows
   the person to every device and goes when the sample goes. */
var OB = { busy: false, open: null, then: null };
function obMine(t) {
  return !!t && t._home !== 'g' && (t._home !== 's' || t.sharedBy === S.me);
}
function obSample() {
  return (S.topics || []).find(function (t) {
    return t.sample && obMine(t);
  });
}
/* the sample opens at its first canvas once the store has sent it back */
function obGo(tid, pid, then) {
  OB.open = { t: tid, p: pid };
  OB.then = then || null;
  render();
}
function obArrived() {
  var o = OB.open;
  return (
    !!o &&
    !!topicOf(o.t) &&
    (S.pgs || []).some(function (p) {
      return p.id === o.p;
    })
  );
}
function obOpenSample() {
  var t = obSample();
  if (t) {
    uiOpenWorkspace(t.id);
    return Promise.resolve(t.id);
  }
  /* being saved, or saved and not back from the store yet: a second click adds no second one */
  if (OB.busy || OB.open) return Promise.resolve('');
  if (!S.db) return Promise.reject(new Error('Your workspaces are still opening. Try again in a moment.'));
  OB.busy = true;
  var tid = uid();
  return opsRun(smpOps(tid, now()), 'Sample workspace added').then(
    function () {
      OB.busy = false;
      obGo(tid, tid + 'apage');
      return tid;
    },
    function (e) {
      OB.busy = false;
      if (window.console) console.warn('sample workspace', e && e.message);
      throw new Error(
        'The sample could not be saved. If someone shared the app with you to view only, ask them for Contributor access.',
      );
    },
  );
}
function obRemove(t) {
  askConfirm(
    'Remove the sample',
    'Remove "' + t.name + '" and everything in it, with anything you added? It stays in the recycle bin for 30 days.',
    'Remove',
    function () {
      var list = [];
      Object.keys(COLL).forEach(function (k) {
        if (k === 'topics' || k === 'prov') return;
        inTopic(k, t.id).forEach(function (o) {
          list.push({ k: k, o: o });
        });
      });
      list.push({ k: 'topics', o: t });
      return opsRun(dropOps(list), 'Sample workspace removed').then(function () {
        if (S.topicId === t.id) S.topicId = null;
        save();
        go('home');
      });
    },
  );
}
/* ---------- the steps ---------- */
function obNote(f) {
  var t = obSample();
  if (!t) return Promise.resolve();
  return patch('topics', t.id, { onboard: Object.assign({}, t.onboard, f) });
}
/* something the person put on a canvas of the sample themselves */
function obAdded(t, type) {
  return (S.els || []).some(function (e) {
    return e.topic === t.id && e.type === type && e.createdAt !== t.createdAt;
  });
}
function obOnCanvas(t, then) {
  return function () {
    obGo(t.id, (kidsIn(t.id)[0] || {}).id, then);
  };
}
function kidsIn(tid) {
  return (S.pgs || [])
    .filter(function (p) {
      return p.topic === tid && !p.parent;
    })
    .sort(function (a, b) {
      return (a.at || 0) - (b.at || 0);
    });
}
function obSteps(t) {
  var touch = matchMedia('(pointer:coarse)').matches;
  return [
    {
      id: 'open',
      text: 'Look around the sample',
      hint: 'Three small canvases about a made-up garden.',
      done: !!uiSeenBoards()[t.id],
      run: obOnCanvas(t),
    },
    {
      id: 'note',
      text: 'Add a note',
      hint: touch ? 'Tap an empty place on a canvas, then type.' : 'Press Note in the bar under a canvas, then type.',
      done: obAdded(t, 'note'),
      run: obOnCanvas(t),
    },
    {
      id: 'link',
      text: 'Link two notes',
      hint: 'Select a note, then drag its dot to another note.',
      done: obAdded(t, 'link'),
      run: obOnCanvas(t),
    },
    {
      id: 'ask',
      text: 'Ask Claude something',
      hint: 'Try "What is missing from this canvas?" Claude shows a plan before it changes anything.',
      done: !!(t.onboard && t.onboard.asked),
      run: obOnCanvas(t, function () {
        if (UI.askOpen) UI.askOpen();
      }),
    },
    {
      id: 'decide',
      text: 'Make a decision',
      hint: 'Pick a site for the garden and say why. Only you can decide.',
      done: (S.decs || []).some(function (d) {
        return d.topic === t.id && d.status === 'decided';
      }),
      run: function () {
        S.topicId = t.id;
        save();
        pick();
        go('decisions');
      },
    },
    {
      id: 'own',
      text: 'Start your own workspace',
      hint: 'One workspace for each subject you research.',
      done: S.topics.some(function (x) {
        return obMine(x) && !x.sample;
      }),
      run: newTopic,
    },
  ];
}
function obStep(st) {
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'tk-obstep' + (st.done ? ' done' : ''), 'data-step': st.id, onclick: guard(st.run) },
      h('span', { class: 'tk-obtick' }, st.done ? icon('done', 16) : null),
      h('span', { class: 'tk-homename' }, h('b', { text: st.text }), h('span', { text: st.done ? 'Done' : st.hint })),
    ),
  );
}
function obCard(t) {
  var steps = obSteps(t),
    n = steps.filter(function (x) {
      return x.done;
    }).length;
  return h(
    'section',
    { class: 'tk-obsteps', id: 'tkSteps' },
    h('h2', { text: 'Getting started: ' + n + ' of ' + steps.length + ' done' }),
    h('ol', { class: 'tk-homecard' }, steps.map(obStep)),
    h(
      'div',
      { class: 'tk-obacts' },
      tbtn(
        'Hide these steps',
        'quiet',
        guard(function () {
          return obNote({ hidden: true }).then(function () {
            toast('Hidden. To see the steps again, search for "Getting started".');
            render();
          });
        }),
        'tkStepsHide',
      ),
      tbtn(
        'Remove the sample',
        'quiet',
        function () {
          obRemove(t);
        },
        'tkSampleRemove',
      ),
    ),
  );
}
/* someone who only sees what others shared with them */
function obNewHere() {
  return h(
    'section',
    { class: 'tk-homecard tk-homerow', id: 'tkNewHere' },
    h(
      'span',
      { class: 'tk-homename' },
      h('b', { text: 'New to ThoughtKnot?' }),
      h('span', { text: 'Try things out in a sample workspace that only you can see.' }),
    ),
    tbtn('Explore a sample', 'secondary', guard(obOpenSample), 'tkSample'),
  );
}
function obPoint(ic, title, text) {
  return h('li', null, icon(ic, 22), h('span', null, h('b', { text: title }), h('span', { text: text })));
}
uiWelcome = function () {
  return h(
    'section',
    { class: 'tk-homecard tk-welcome' },
    h('h2', { text: 'Welcome to ThoughtKnot' }),
    h('p', { text: 'A place to research a subject and see how it fits together.' }),
    h(
      'ul',
      { class: 'tk-obpoints' },
      obPoint('boards', 'Lay it out', 'Put notes on a canvas and link them.'),
      obPoint('check', 'Know what is true', 'See what is not checked yet. Only you make something official.'),
      obPoint('ask', 'Get help', 'Ask Claude. It shows a plan, and you confirm it.'),
    ),
    tbtn('Explore a sample', 'primary', guard(obOpenSample), 'tkSample'),
    tbtn('Start a workspace', 'secondary', newTopic),
    h('p', {
      class: 'tk-obsmall',
      text: 'The sample is made up and only you can see it. Remove it whenever you like.',
    }),
  );
};
(function () {
  exampleTopic = obOpenSample;
  var home = uiHomeView;
  uiHomeView = function () {
    var root = home.apply(this, arguments);
    if (!S.loaded.topics || !S.topics.length) return root;
    var t = obSample(),
      card = t ? (t.onboard && t.onboard.hidden ? null : obCard(t)) : S.topics.some(obMine) ? null : obNewHere();
    /* below Carry on, above the list of workspaces */
    if (card) root.insertBefore(card, root.lastElementChild);
    return root;
  };
  VIEWS.home = uiHomeView;
  var cmds = uiCommands;
  uiCommands = function () {
    var t = obSample(),
      out = cmds.apply(this, arguments);
    out.push({
      label: t ? 'Getting started' : 'Explore a sample workspace',
      hint: 'Help',
      icon: 'help',
      run: guard(function () {
        if (!t) return obOpenSample();
        return obNote({ hidden: false }).then(function () {
          go('home');
        });
      }),
    });
    return out;
  };
  var ask = askRun;
  askRun = function () {
    var t = obSample();
    if (S.sample && t && T && T.id === t.id && !(t.onboard && t.onboard.asked))
      obNote({ asked: true }).catch(function () {});
    return ask.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    if (obArrived() && !S.dragging) {
      var o = OB.open;
      OB.open = null;
      uiOpenWorkspace(o.t, o.p);
    }
    var r = drawn.apply(this, arguments);
    var then = OB.then;
    if (then && !OB.open && uiBoard()) {
      OB.then = null;
      if (!dlg.open) requestAnimationFrame(then);
    }
    return r;
  };
})();
