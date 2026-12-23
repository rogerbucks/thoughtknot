/* ---------- The Check page: the face of each card (spec/58). ---------- */
function ckBtn(label, key, cls, fn, off) {
  return h('button', {
    type: 'button',
    class: 'btn ' + (cls || ''),
    'data-ck': key,
    disabled: off ? true : null,
    onclick: fn,
    text: label,
  });
}
/* The words of a card. With `edit`, a click on them edits them, as the Edit button does. */
function ckTitle(text, edit) {
  return h(
    'h3',
    { class: 'ck-title' },
    edit ? h('button', { type: 'button', title: 'Edit', onclick: edit, text: text }) : text,
  );
}
function ckActs() {
  var row = h('div', { class: 'ck-acts' }, [].slice.call(arguments));
  row.querySelectorAll(':scope > button').forEach(function (b) {
    if (b.textContent === TALK_OTHER) b.classList.add('ghost');
  });
  return [h('div', { class: 'sp' }), row];
}
/* The answer already given, with a way to take it back. */
function ckGiven(text, cls, undo) {
  return ckActs(
    h('span', { class: 'pill ' + cls, role: 'status', text: text }),
    undo ? ckBtn('Undo', 'undo', 'ghost', guard(undo)) : null,
  );
}
function ckSources(r) {
  if (!arr(r.sources).length) return h('p', { class: 'small mute', text: 'No sources came back.' });
  return h(
    'p',
    { class: 'small' },
    'Sources: ',
    r.sources.map(function (x, n) {
      return [n ? ' \u00b7 ' : '', ext(x.url, trunc(x.title || x.url, 40))];
    }),
  );
}

/* ---------- a question ---------- */
function ckQuestion(c) {
  var q = c.rec,
    r = q.result,
    n = (CK.found || {})[q.id];
  var face = [
    ckTitle(q.text, function () {
      ckEdit('questions', q);
    }),
    r && !c.busy
      ? [h('p', { class: 'ck-says', text: r.finding || 'The search gave no clear answer.' }), ckSources(r)]
      : h('p', {
          class: 'ck-says',
          text: 'Claude can search the web while you carry on. A fact it finds joins step 2.',
        }),
    ckInside(c),
  ];
  if (c.busy)
    return face.concat(
      ckGiven('Searching\u2026', 'link', function () {
        CKS.drop[q.id] = 1;
        ckMove(c.id);
        render();
      }),
    );
  if (q.state === 'answered')
    return face.concat(ckGiven(n ? ckMany(n, 'fact') + ' found, see step 2' : 'Answered, no new fact', 'ok'));
  if (CK.left[q.id])
    return face.concat(
      ckGiven('Left open', 'neu', function () {
        delete CK.left[q.id];
        render();
      }),
    );
  return face.concat(ckAsk(q, r));
}
function ckAsk(q, r) {
  var off = !S.sample,
    search = function () {
      ckSearch(q);
      render();
    };
  return [
    off ? h('p', { class: 'ck-note', text: 'Claude is not available in this view, so it cannot search.' }) : null,
    ckActs(
      r
        ? ckBtn(
            'Accept answer',
            'a',
            'primary',
            guard(function () {
              return ckAccept(q.id);
            }),
          )
        : ckBtn('Search this', 'a', 'primary', search, off),
      ckBtn('Leave it open', 'b', '', function () {
        CK.left[q.id] = 1;
        render();
      }),
      r ? ckBtn('Search again', 'again', 'ghost', search, off) : null,
      CKS.all
        ? ckBtn('Stop searching', 'all', 'ghost', function () {
            CKS.stop = true;
            toast('Stopping after the searches that are running.');
          })
        : ckBtn('Search all', 'all', 'ghost', ckSearchAll, off),
    ),
  ];
}

/* ---------- a fact ---------- */
function ckFact(c) {
  var i = c.rec,
    was = CK.before[i.id],
    /* a Confirm is one save. After any other save, taking it back would lose that one too */
    mine = was && (i.rev || 0) === (was.rec.rev || 0) + 1;
  var row = function (name, text) {
    return [h('dt', { text: name }), h('dd', { text: text || '\u2013' })];
  };
  var face = [
    ckTitle(vLabel(i) + (i.code ? ' (' + i.code + ')' : ''), function () {
      ckEdit('items', i);
    }),
    h(
      'dl',
      { class: 'ck-facts' },
      row('Says', i.definition || i.note),
      row('Owner', i.owner),
      row('Version', [i.version, i.asOf].filter(Boolean).join(', ')),
    ),
    c.open && c.group === 'more'
      ? h('p', { class: 'small mute', text: 'Optional. It does not stop you sharing.' })
      : null,
    ckInside(c),
  ];
  if (!c.open)
    return face.concat(
      ckGiven(
        i.status === 'official' ? 'Official' : 'My link',
        i.status === 'official' ? 'ok' : 'link',
        mine && i.status === 'official' ? ckUnconfirm(i, was) : null,
      ),
    );
  return face.concat(
    ckActs(
      ckBtn('Confirm as official', 'a', 'primary', function () {
        CK.held[i.id] = c.group;
        CK.before[i.id] = { rec: i, asOf: T.asOf || '' };
        CK.last = i.id;
        confirmItem(i, i);
      }),
      /^https:\/\//.test(i.url || '')
        ? h('a', {
            class: 'btn',
            href: i.url,
            target: '_blank',
            rel: 'noopener noreferrer',
            'data-ck': 'b',
            text: 'Open source',
          })
        : ckBtn(
            'Find the source',
            'b',
            '',
            function () {
              verifyItem(i);
            },
            !S.sample,
          ),
      talkBtn(function () {
        return {
          key: 'check' + i.id,
          title: 'Is ' + i.name + ' right?',
          about: 'A fact to confirm',
          items: [i],
          details: ctxFacts(i),
        };
      }),
    ),
  );
}
/* Takes a Confirm back: the item as it was, and the as-of date too when this was the last one confirmed. */
function ckUnconfirm(i, was) {
  return function () {
    var f = {};
    ['owner', 'version', 'asOf', 'url', 'status', 'verifiedAt', 'verifiedBy'].forEach(function (k) {
      f[k] = was.rec[k] || '';
    });
    f.status = f.status || 'not checked';
    var ops = [opUpd('items', recNow('items', i.id), f)];
    if (CK.last === i.id && T.asOf === today()) ops.push(opUpd('topics', recNow('topics', T.id), { asOf: was.asOf }));
    return gw
      .run(ops, 'Took back a Confirm', { by: 'you', route: 'view', why: 'Undo on the Check page' })
      .then(function () {
        delete CK.before[i.id];
        ckMove('f:' + i.id);
        render();
      });
  };
}

/* ---------- a check of the whole workspace that fails ---------- */
var CK_SAY = {
  cap: ['Too many questions are open', 'Open Research'],
  asof: ['How old is this work?', 'Set as of today'],
  ord: ['A link suggests an order', 'Open the map'],
  orph: ['A link has lost one of its ends', 'Open the map'],
};
function ckCheck(c) {
  var k = c.rec,
    say = CK_SAY[k.id];
  return [
    ckTitle(say[0]),
    h('p', { class: 'ck-says', text: k.detail }),
    h('p', {
      class: 'small mute',
      text:
        'To pass: ' +
        k.title.charAt(0).toLowerCase() +
        k.title.slice(1) +
        '.' +
        (k.id === 'asof' ? ' Confirming a fact also sets it.' : ''),
    }),
    ckActs(
      ckBtn(
        say[1],
        'a',
        'primary',
        guard(function () {
          return k.id === 'asof' ? patch('topics', T.id, { asOf: today() }) : go(k.view);
        }),
      ),
    ),
  ];
}
