/* Missions (spec/65), part 2: pictures, voice, video, files, drawings and more text. Each belongs to a question, to one of
   its choices or to an answer. That one has a note of its own, so all that a note can hold works here too (spec/47).
   The note belongs to no canvas. It keeps the question in mq. mqr says what it is for: ask, choice (with mqo) or answer. */
function miNote(q, role, opt) {
  return (
    arr(S.els).find(function (e) {
      return e.type === 'note' && e.mq === q.id && e.mqr === role && (e.mqo || '') === (opt || '');
    }) || null
  );
}
/* a note whose last piece was taken out holds nothing, and is used again */
function miHolds(n) {
  return !!n && !nnNew(n.id) && !!(str(n.text).trim() || pzBody(n.id).length);
}
/* Opens the note, or a new one that is saved with the first thing it holds. */
function miNoteOpen(q, role, opt) {
  var n = miNote(q, role, opt),
    title = { ask: 'About this question', choice: 'About this choice', answer: 'Your answer' }[role];
  if (n) openNoteAt(n.id);
  else {
    var id = uid(),
      rec = {
        topic: T.id,
        type: 'note',
        container: MI_HOME,
        uid: S.me || '',
        text: '',
        x: 0,
        y: 0,
        mq: q.id,
        mqr: role,
        by: 'you',
        createdAt: now(),
      };
    if (opt) rec.mqo = opt;
    CVA.own[id] = { rec: Object.assign({ id: id, _home: 'p' }, rec) };
    cvOwnShow();
    draw();
    nnOpen(id, { cid: MI_HOME, filter: {} });
    var next = document.getElementById('tkNoteNext');
    if (next) next.remove();
  }
  var head = document.getElementById('tkNoteTitle');
  if (head) head.textContent = title;
  document.getElementById('tkNote').classList.add('tk-minoted');
}
/* A file opens where the note's own Open or Read does. A film or a sound that the store took plays here. */
function miFile(n, b) {
  var film = /^(video|audio)\//.exec(b.type || ''),
    src = film && imgSafeUrl(b.src);
  return [
    src
      ? h(film[1], { class: 'tk-mifilm', src: src, controls: true, preload: 'metadata', 'aria-label': b.name })
      : null,
    pzFile(n.id, b).el,
  ];
}
/* a recording as its words, with Play: it plays in the note, along its timeline */
function miVoice(q, n, b) {
  return [
    h('div', null, [].slice.call(mdDom(cardWords(b, CARD_KINDS.voice.text(b))).childNodes)),
    tbtn('Play', 'secondary', function () {
      miNoteOpen(q, n.mqr, n.mqo);
      tlGo(b.id, 0, true);
    }),
  ];
}
/* what a note holds, in its own order, to look at and play */
function miNoteShow(q, role, opt) {
  var n = miNote(q, role, opt);
  if (!miHolds(n)) return null;
  return h(
    'div',
    { class: 'tk-minote', 'data-role': role },
    n.text ? h('div', { class: 'tk-docwords' }, [].slice.call(mdDom(n.text).childNodes)) : null,
    nkOrder(n, pzBody(n.id)).map(function (b) {
      if (b.t === 'file') return miFile(n, b);
      if (b.t === 'voice') return miVoice(q, n, b);
      if (b.t === 'text') return h('div', null, [].slice.call(mdDom(b.text).childNodes));
      return PRT_DRAW[b.t] ? prtPic(b, cardWords(b, CARD_KINDS[b.t].text(b))) : null;
    }),
  );
}
function miNoteBtn(q, role, opt, name) {
  var has = miHolds(miNote(q, role, opt)),
    label = has ? 'Change what is attached' : name ? 'Attach' : 'Add a picture, voice, file or drawing';
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-quiet tk-miadd',
      'data-add': role,
      'aria-label': name ? label + (has ? '' : ' a picture, voice, file or drawing') + ': ' + name : null,
      onclick: function () {
        miNoteOpen(q, role, opt);
      },
    },
    icon(has ? 'edit' : 'image', 18),
    label,
  );
}
function miHeldName(e) {
  var q = recNow('missions', e.mq);
  return 'What is attached to “' + trunc(q ? q.text : 'a question', 80) + '”';
}
/* an attached note as the check on every Claude request needs it (83a): its words and those of its pieces */
function miHeldAs(e) {
  return {
    id: e.id,
    name: miHeldName(e),
    names: [],
    mission: true,
    texts: [str(e.text)]
      .concat(
        pzBody(e.id).map(function (b) {
          return pzPlain(e.id, b);
        }),
      )
      .filter(Boolean),
  };
}
/* the notes attached to a question, its choices and its answer */
function miAttached(q) {
  return arr(S.els).filter(function (e) {
    return e.mq === q.id && miHolds(e);
  });
}
(function () {
  /* a note of a mission has no pages, kind or tags of its own, and no copies */
  var parts = npParts;
  npParts = function (n) {
    return n.mq ? [] : parts.apply(this, arguments);
  };
  /* found by search, such a note opens its question */
  var open = openEl;
  openEl = function (id) {
    var n = recNow('boardels', id),
      q = n && n.mq && recNow('missions', n.mq),
      m = q && miRec(q.mission);
    if (!m) return open.apply(this, arguments);
    miGo(m, { q: q.id, part: q.part, lv: n.mqr === 'answer' ? 2 : 3 });
  };
})();
