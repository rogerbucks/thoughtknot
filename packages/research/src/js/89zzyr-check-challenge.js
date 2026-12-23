/* ---------- The Check page: the challenge, what it found, and the result (spec/58). ---------- */
function ckChallenge(c, deck) {
  var lr = c.rec,
    facts = ckOpenFacts(deck),
    need = facts.need,
    off = !S.sample || !I.length,
    found = ((lr && lr.findings) || []).length,
    busy = Object.keys(S.running).length;
  var title = c.busy
    ? 'Claude is looking for mistakes'
    : !c.open
      ? 'It was challenged'
      : need
        ? 'Confirm the facts first'
        : lr
          ? 'Challenge it again'
          : 'Ready to be challenged?';
  var note = [
    c.fail || '',
    lr && c.open ? sinceReview(lr) : '',
    c.open && need ? ckMany(need, 'fact') + ' still to confirm.' : '',
    c.open && !need && facts.more ? ckMany(facts.more, 'optional fact') + ' not checked.' : '',
    c.open && busy ? 'Claude is still searching.' : '',
    c.open && (need || facts.more || busy) ? 'A fact confirmed later needs a new challenge.' : '',
    c.open && !I.length ? 'Add an item first, so there is something to challenge.' : '',
    c.open && !S.sample ? 'Claude is not available in this view.' : '',
  ].filter(Boolean);
  var face = [
    ckTitle(title),
    h('p', {
      class: 'ck-says',
      text: 'A fresh Claude that has not seen your work tries to prove it wrong. You then answer what it finds, one at a time.',
    }),
    arr(T.reviewers).length
      ? h('p', { class: 'small mute', text: 'It also reads as: ' + T.reviewers.join('; ') })
      : null,
    note.length ? h('p', { class: 'ck-note', text: note.join(' ') }) : null,
  ];
  if (c.busy)
    return face.concat(h('p', { role: 'status', class: 'ck-says' }, h('b', { text: 'Reading your workspace\u2026' })));
  if (!c.open)
    return face
      .concat(lr.summary ? h('p', { class: 'ck-says', text: lr.summary }) : null)

      .concat(
        ckActs(
          h('span', {
            class: 'pill ' + (found ? 'neu' : 'ok'),
            text: found ? ckMany(found, 'finding') + ', on the next cards' : 'Nothing found',
          }),
          ckBtn('Challenge it again', 'b', 'ghost', runReview, off),
        ),
      );
  return face.concat(
    ckActs(
      need
        ? ckBtn('Go to what is left', 'a', 'primary', function () {
            ckMove(ckLeft(deck)[0].id);
            render();
          })
        : null,
      ckBtn(
        need ? 'Challenge it anyway' : lr ? 'Challenge it again' : 'Challenge it',
        'b',
        need ? '' : 'primary',
        runReview,
        off,
      ),
    ),
  );
}
function ckOpenFacts(deck) {
  var n = { need: 0, more: 0 };
  deck.forEach(function (c) {
    if (c.kind === 'f' && c.open) n[c.group]++;
  });
  return n;
}
/* ---------- something the challenge found ---------- */
function ckFinding(c) {
  var f = c.rec,
    items = itemsNamed(f.where),
    cls = f.kind === 'opinion' ? 'neu' : { High: 'bad', Medium: 'todo' }[f.severity] || 'link';
  var face = [
    h('div', null, h('span', { class: 'pill ' + cls, text: f.kind === 'opinion' ? 'Opinion' : f.severity })),
    ckTitle(f.claim),
    f.where ? h('p', { class: 'small mute', text: 'Where: ' + f.where }) : null,
    h(
      'p',
      { class: 'ck-says' },
      f.test ? [h('b', { text: 'How to test it: ' }), f.test] : 'It gave no way to test this.',
    ),
    ckInside(c),
  ];
  if (!c.open)
    return face.concat(
      ckGiven(f.state === 'planned' ? 'On the Plan' : 'Does not hold', 'neu', function () {
        /* the action this answer made goes too, unless work on it has started */
        var p = P.find(function (x) {
          return x.id === f.plan && (x.status || 'Open') === 'Open';
        });
        return Promise.resolve(p && del('plans', p.id)).then(function () {
          ckMove(c.id);
          return reviewState(c.rv, c.n, 'open');
        });
      }),
    );
  return face.concat(
    ckActs(
      suggestActs('rv' + c.rv.id + '.' + c.n, reviewActs(c.rv, f, c.n), function () {
        return {
          title: f.claim,
          why: f.test ? 'Test: ' + f.test : '',
          about: 'Review finding' + (f.where ? ' on ' + f.where : ''),
          details: [
            'Severity: ' + f.severity,
            'Kind: ' + (f.kind || 'finding'),
            'Test: ' + (f.test || 'none given'),
          ].concat(ctxAllFacts(items)),
          items: items,
        };
      }),
    ),
  );
}

/* ---------- the last card ---------- */
var CK_ALSO = {
  inc: 'Official facts name owner, version, date and source',
  asof: 'The as-of date is recent',
  cap: 'Not too many open questions',
  ord: 'No link suggests an order',
  orph: 'Every link joins two things that exist',
  code: 'Names come before codes',
  dup: 'No duplicate names',
};
function ckEnd(deck, cs, ready) {
  return [
    ckTitle(ready ? 'All done. It is ready to share.' : 'Not finished yet'),
    h('h4', { text: 'Also checked for you' }),
    h(
      'ul',
      { class: 'ck-also' },
      cs
        .filter(function (k) {
          return CK_ALSO[k.id];
        })
        .map(function (k) {
          return h(
            'li',
            null,
            k.ok
              ? icon('done', 18)
              : h('span', { class: 'pill ' + (k.block ? 'bad' : 'todo'), text: k.block ? 'Fix' : 'Look' }),
            h(
              'span',
              null,
              k.ok ? CK_ALSO[k.id] : k.title,
              k.ok ? null : h('span', { class: 'small mute', text: ' ' + k.detail }),
            ),
            k.ok
              ? null
              : btn('Open', function () {
                  go(k.view);
                }),
          );
        }),
    ),
    ready || !ckLeft(deck).length
      ? null
      : ckActs(
          ckBtn('Go to what is left', 'a', 'primary', function () {
            ckMove(ckLeft(deck)[0].id);
            render();
          }),
        ),
  ];
}
