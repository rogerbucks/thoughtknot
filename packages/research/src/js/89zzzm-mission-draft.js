/* Missions (spec/65), part 8: Claude's draft on the screen. Each suggestion has a tick, and one press adds what is ticked,
   as one change with one Undo. Leaving the draft keeps it until the person adds it, drops it or closes the app. */
function miMine(m) {
  return MI.draft && MI.draft.mission === m.id ? MI.draft : null;
}
function miShowDraft() {
  Object.assign(MI, { show: true, how: 'in', focus: true });
  render();
}
function miDropDraft() {
  Object.assign(MI, { draft: null, show: false, how: 'out', focus: true });
  render();
}
function miTicked(d) {
  return d.groups.reduce(function (n, g) {
    return (
      n +
      g.rows.filter(function (r) {
        return r.on;
      }).length
    );
  }, 0);
}
function miCount(n, d) {
  var one = { choices: 'choice', facts: 'fact' }[d.kind] || (MI_MORE[d.kind] ? MI_MORE[d.kind].one : 'question');
  return n + ' ' + one + (n === 1 ? '' : 's');
}

/* ---------- adding it ---------- */
function miTakeOps(m, d) {
  var ops = [],
    q = d.q && recNow('missions', d.q),
    parts = m.parts.slice(),
    on = function (g) {
      return g.rows.filter(function (r) {
        return r.on;
      });
    };
  if (MI_MORE[d.kind]) return MI_MORE[d.kind].take(m, d, on(d.groups[0]));
  if (d.q) {
    if (!q) throw new Error('That question is not here any more.');
    if (d.kind === 'facts') {
      var facts = on(d.groups[0]).map(function (r) {
        return r.text + ' (' + (r.title || 'web page') + ') ' + r.url;
      });
      return [opUpd('missions', q, { known: arr(q.known).concat(facts).slice(0, 40) })];
    }
    var opts = arr(q.opts)
        .concat(
          on(d.groups[0]).map(function (r) {
            return r.opt;
          }),
        )
        .slice(0, 12),
      f = { opts: opts };
    return [opUpd('missions', q, Object.assign(f, miSug(opts, d.pick, d.who), miPriv(d, q.priv)))];
  }
  d.groups.forEach(function (g) {
    var rows = on(g),
      p = parts.find(function (x) {
        return d.part ? x.id === d.part : x.name.toLowerCase() === g.name.toLowerCase();
      });
    if (!rows.length) return;
    if (!p) {
      if (d.part) throw new Error('That part is not here any more.');
      parts.push((p = Object.assign({ id: uid(), name: g.name, about: g.about }, miPriv(d))));
    }
    var last = miOf(m, p.id).pop(),
      at = last ? last.at || 0 : 0;
    rows.forEach(function (r) {
      var rec = { mission: m.id, part: p.id, at: ++at, state: 'open', text: r.text, why: r.why, known: r.known };
      ops.push(miNew(uid(), Object.assign(rec, { opts: r.opts }, miSug(r.opts, r, d.who), miPriv(d))));
    });
  });
  return parts.length === m.parts.length ? ops : [opUpd('missions', m, { parts: parts })].concat(ops);
}
/* the suggested choice, when it is one of those that are there */
function miSug(opts, x, who) {
  var o = opts.find(function (o2) {
    return o2.name === x.suggest;
  });
  return o ? { sug: o.id, who: who, sure: x.sure, from: x.from } : {};
}
function miTake(m, d) {
  var n = miTicked(d);
  if (!n) throw new Error('Tick what you want to add.');
  return miRun(miTakeOps(m, d), 'Add what ' + d.who + ' suggested', 'Added ' + miCount(n, d) + '.').then(function (ok) {
    if (!ok) return;
    MI.draft = null;
    if (MI_MORE[d.kind]) return MI_MORE[d.kind].then(m, d);
    if (d.q) return miAt({ lv: d.kind === 'facts' ? 3 : 2 }, 'out');
    if (d.part) return miAt({ part: d.part, lv: 1 }, 'out');
    miAt({ lv: 0 }, 'out');
  });
}

/* ---------- the draft on the screen ---------- */
function miDraftLine(d, r, i, say) {
  var id = 'tkMiD' + i,
    box = h('input', { type: 'checkbox', id: id }),
    good = r.opt ? [r.opt.says, r.opt.good, r.opt.risk ? 'But: ' + r.opt.risk : ''].filter(Boolean).join(' ') : r.why;
  box.checked = r.on;
  box.addEventListener('change', function () {
    r.on = box.checked;
    say();
  });
  return h(
    'li',
    null,
    h('label', { for: id }, box, h('b', { text: r.text })),
    good ? h('p', { class: 'tk-mimute', text: good }) : null,
    r.url ? h('p', { class: 'tk-mimute' }, ext(r.url, r.title || r.url)) : null,
    arr(r.opts).length || arr(r.known).length ? miDraftMore(r) : null,
  );
}
function miDraftMore(r) {
  var pick = r.opts.some(function (o) {
    return o.name === r.suggest;
  });
  return h(
    'details',
    null,
    h('summary', { text: r.opts.length + (r.opts.length === 1 ? ' choice' : ' choices') + (pick ? '. Suggests: ' + r.suggest : '') }),
    pick ? h('p', { class: 'tk-mimute', text: [r.sure, r.from].filter(Boolean).join(' ') }) : null,
    r.opts.map(function (o) {
      return h(
        'p',
        null,
        h('b', { text: o.name }),
        ' ' + [o.says, o.good ? 'Gain: ' + o.good : '', o.risk ? 'Risk: ' + o.risk : ''].filter(Boolean).join(' '),
      );
    }),
    r.known.map(function (k) {
      return h('p', { class: 'tk-mimute', text: 'Known: ' + k });
    }),
  );
}
function miDraftView(at) {
  var m = at.m,
    d = miMine(m),
    i = 0,
    add_ = tbtn(
      '',
      'primary',
      guard(function () {
        return miTake(miRec(m.id), d);
      }),
      'tkMiTake',
    ),
    say = function () {
      var n = miTicked(d);
      add_.textContent = n ? 'Add ' + miCount(n, d) : 'Nothing is ticked';
      add_.disabled = !n;
    };
  say();
  return [
    h('p', { class: 'tk-miwhere', text: d.who + ' suggests. Nothing is saved yet' }),
    miHead(miCount(d.n, d) + (d.kind === 'plan' ? ' in ' + d.groups.length + (d.groups.length === 1 ? ' part' : ' parts') : '')),
    d.say ? h('p', { class: 'tk-miwhy', text: d.say }) : null,
    d.groups.map(function (g) {
      return h(
        'section',
        { class: 'tk-midraft' },
        g.name ? h('h3', { text: g.name }) : null,
        g.about ? h('p', { class: 'tk-mimute', text: g.about }) : null,
        h(
          'ul',
          null,
          g.rows.map(function (r) {
            return miDraftLine(d, r, i++, say);
          }),
        ),
      );
    }),
    miTools([
      add_,
      tbtn('Ask for something else', 'quiet', function () {
        miSteer(m, d);
      }),
      tbtn('Drop it', 'quiet', miDropDraft),
    ]),
  ];
}
function miSteer(m, d) {
  openForm(
    'What should be different?',
    [{ id: 'steer', label: 'Say it in your own words, such as “fewer parts” or “think about cost”', type: 'textarea' }],
    'Ask again',
    function (v) {
      if (!v.steer) throw new Error('Say what should be different.');
      MI.show = false;
      /* the form closes first: what is private may ask its own question */
      setTimeout(
        guard(function () {
          return miAskFor(d.kind, v.steer, d);
        }),
      );
    },
  );
}
/* asks for the mission, part or question in view, or for those of an earlier draft */
function miAskFor(kind, steer, d) {
  var at = miNow(),
    q = d ? recNow('missions', d.q) : at.q,
    pid = d ? d.part : MI.part;
  return miSuggest(at.m, {
    kind: kind,
    steer: steer,
    sc: miSc(at.m, d ? d.sc : MI.sc),
    q: ['choices', 'facts', 'challenge'].indexOf(kind) >= 0 ? q : null,
    of: kind === 'challenge' ? (d ? d.of : miClaim(q)) : '',
    part:
      kind === 'questions'
        ? at.m.parts.find(function (p) {
            return p.id === pid;
          })
        : null,
  });
}
function miAskBtn(kind, label, style) {
  if (!S.sample || MI.wait) return null;
  var b = tbtn(
    label.replace(MI_WHO, miWho(kind).name),
    style || 'quiet',
    guard(function () {
      return miAskFor(kind);
    }),
  );
  b.dataset.ask = kind;
  return b;
}
/* one line above a level while Claude works, or while a draft waits */
function miWaits(m) {
  var d = miMine(m);
  if (MI.wait)
    return h('p', { class: 'tk-miwaits', role: 'status' }, h('span', { text: MI.wait }), tbtn('Stop', 'quiet', miStop));
  if (!d || MI.show) return null;
  return h(
    'p',
    { class: 'tk-miwaits' },
    h('span', { text: d.who + ' suggests ' + miCount(d.n, d) + '.' }),
    tbtn('Look', 'secondary', miShowDraft, 'tkMiLook'),
  );
}
/* a fact with its page as a link */
function miFact(k) {
  var m = /^(.*?)\s*(https:\/\/\S+)$/.exec(k);
  return h('li', null, m ? [m[1] + ' ', ext(m[2], 'Open the page')] : k);
}
