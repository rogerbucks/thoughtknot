/* Talking into a note (spec/47). Words arrive as text, a phrase at a time, and each phrase keeps when it was said. A
   piece added meanwhile keeps the time too. The words come from the device's own dictation, so they start as not
   checked. The sound itself is kept only when the person turns that on (89zzs). */
var VO = {
  id: '',
  bid: '',
  t0: 0,
  from: null,
  live: '',
  wait: [],
  saving: null,
  seen: false,
  tick: 0,
  off: [],
  max: 1900,
};

cardKind('voice', {
  check: function (b) {
    var p = b.p,
      bad = function (x) {
        return !x || typeof x.x !== 'string' || typeof x.t !== 'number' || !(x.t >= 0);
      };
    if (!Array.isArray(p) || p.length > 2000 || p.some(bad))
      throw IntegrityError('A recording is a list of timed phrases.');
    if (typeof b.secs !== 'number' || !(b.secs >= 0)) throw IntegrityError('A recording has a length in seconds.');
    sndCheck(b.a);
  },
  text: function (b) {
    if (b.line) return 'Timeline, ' + pzClock(b.secs);
    return (
      'Recording, ' +
      pzClock(b.secs) +
      (b.ok ? '' : ', words not checked') +
      ': ' +
      b.p
        .map(function (x) {
          return x.x;
        })
        .join(' ')
    );
  },
  edit: function (b) {
    return h('p', { class: 'tkCardEl', text: CARD_KINDS.voice.text(b) });
  },
});

/* ---------- recording ---------- */
function voSecs() {
  return Math.round((now() - VO.t0) / 100) / 10;
}
function voOn(id) {
  return !!VO.bid && (!id || VO.id === id);
}
/* the time in the running recording, for a piece added now */
function voCue(id) {
  return voOn(id) ? { tl: VO.bid, t: voSecs() } : null;
}
/* start() must run straight from the press, with nothing awaited first */
/* quiet: a timeline with no talking. The clock runs, and what is added keeps its moment. */
function voStart(id, quiet) {
  var d = quiet ? null : S.dict;
  if (!d && !quiet && !sndWanted()) {
    /* a new note takes the words themselves */
    if (nnNew(id) && NP.words) NP.words.R.ed.focus();
    else pzType(id);
    npSay(
      'Talking into a note works in the Claude app on a computer, and in Chrome or Edge. Here, press the microphone on your keyboard.',
    );
    return;
  }
  if (voOn() || (d && d.active())) {
    npSay(voOn() && VO.quiet ? 'A timeline is running. Stop it first.' : 'Something else is listening. Stop it first.');
    return;
  }
  var body = pzBody(id),
    last = body[body.length - 1];
  Object.assign(VO, {
    id: id,
    bid: cardNewId(body),
    quiet: !!quiet,
    after: last ? last.id : '',
    t0: now(),
    at: now(),
    from: null,
    live: '',
    wait: [],
    seen: false,
    gone: false,
  });
  /* the sound starts from the same press; without dictation it is all there is */
  if (!quiet) sndStart(id, VO.bid);
  VO.tick = setInterval(voShow, 1000);
  VO.off = [];
  voShow();
  if (d) voListen(d);
  if (quiet) rpBegin(id, VO.bid);
}
function voListen(d) {
  VO.off = [
    d.onPartial(function (e) {
      VO.live = e.text || '';
      if (VO.live && VO.from == null) VO.from = voSecs();
      voShow();
    }),
    d.onFinal(function (e) {
      var x = String(e.text || '').trim(),
        t = VO.from == null ? voSecs() : VO.from;
      VO.from = null;
      VO.live = '';
      if (x) VO.wait.push({ t: t, x: x });
      voSave();
      voShow();
    }),
    d.onState(function (e) {
      if (e.state === 'idle') voEnd(e.reason);
      else voShow();
    }),
  ];
  d.start().catch(function (e) {
    if (e && e.code === 'unavailable') S.dict = null;
    voEnd(e && e.code);
  });
}
function voStop() {
  if (!VO.quiet && S.dict && S.dict.active()) S.dict.stop().catch(function () {});
  else voEnd('stopped');
}
/* adds the phrases that wait. They leave the queue only once they are saved, so a failed save loses none. */
function voSave() {
  if (VO.saving || !VO.wait.length || VO.gone) return VO.saving || Promise.resolve();
  var id = VO.id,
    bid = VO.bid,
    n = VO.wait.length,
    add = VO.wait.slice(0, n),
    secs = voSecs();
  VO.saving = pzEdit(id, function (body) {
    var i = cardAt(body, bid);
    /* the person took the recording out while it ran: it stays out */
    if (i < 0 && VO.seen) {
      VO.gone = true;
      return null;
    }
    if (i < 0) {
      i = cardAt(body, VO.after) + 1;
      body.splice(i, 0, { id: bid, t: 'voice', at: VO.at, secs: 0, p: [] });
    }
    body[i] = Object.assign({}, body[i], { p: body[i].p.concat(add), secs: secs });
    return body;
  }).then(
    function () {
      VO.saving = null;
      VO.seen = true;
      VO.wait.splice(0, n);
      if (VO.gone || VO.wait.length === 0) return VO.gone ? voStop() : null;
      return voSave();
    },
    function (e) {
      VO.saving = null;
      throw e;
    },
  );
  /* the next phrase, or the end, tries again */
  VO.saving.catch(function () {
    npSay('Not saved yet. Trying again with your next words.');
  });
  var p = pzBlock(id, bid);
  if (p && p.p.length > VO.max) voStop();
  return VO.saving;
}
function voEnd(why) {
  var id = VO.id,
    bid = VO.bid;
  if (!bid || VO.ending) return;
  VO.ending = true;
  clearInterval(VO.tick);
  VO.off.forEach(function (f) {
    f();
  });
  VO.off = [];
  VO.live = '';
  if (VO.quiet) return rpEnd(id, bid, voSecs());
  var said = why && ['stopped', 'viewer_stopped', 'hidden'].indexOf(why) < 0 ? capMicWhy(why) : '',
    finish = function () {
      VO.bid = '';
      VO.ending = false;
      voShow();
      pzDraw();
    };
  var last = function () {
    return VO.saving ? VO.saving.catch(function () {}).then(voSave) : voSave();
  };
  /* a save that fails at the end is tried once more; after that the words are shown, to be copied */
  last()
    .catch(last)
    .then(
      function () {
        return sndEnd(id, bid, VO.gone);
      },
      function (e) {
        sndEnd(id, bid, true);
        throw e;
      },
    )
    .then(
      function (heard) {
        said = [said, heard].filter(Boolean).join(' ');
        var kept = !!pzBlock(id, bid),
          gone = VO.gone;
        finish();
        if (gone) return;
        if (!kept) return npSay(said || 'No words were heard, so nothing was added.');
        toastUndo((said ? said + ' ' : '') + 'Recording kept.', function () {
          return pzEdit(id, pzWithout(bid));
        });
        bev('You talked into a note (note ' + id + ')');
      },
      function () {
        var left = VO.wait
          .map(function (x) {
            return x.x;
          })
          .join(' ');
        finish();
        npSay('These words could not be saved. Copy them before you close this: ' + left);
      },
    );
}

/* ---------- showing it ---------- */
/* the button, the running time and the words being heard, without drawing the note again */
function voShow() {
  var b = document.getElementById('tkPzTalk'),
    on = voOn(PZ.id) && !VO.quiet;
  if (b) {
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.lastChild.textContent = on ? 'Stop ' + pzClock(voSecs()) : 'Talk';
  }
  var el = document.getElementById('tkPzLive');
  if (!el) return;
  el.hidden = !voOn(PZ.id);
  rpShow();
  var words = VO.wait
    .map(function (x) {
      return x.x;
    })
    .concat(VO.live)
    .join(' ')
    .trim();
  if (VO.quiet) words = 'The timeline is running. What you add keeps its moment.';
  el.textContent = words || (SND.on && SND.on.rec ? 'Listening, and keeping the sound\u2026' : 'Listening\u2026');
}
(function () {
  pieceKind('voice', voPiece);
  var adds = pzAdds;
  pzAdds = function (id) {
    return adds.apply(this, arguments).concat([
      {
        id: 'tkPzTalk',
        icon: 'voice',
        label: 'Talk',
        run: function () {
          if (voOn(id) && !VO.quiet) voStop();
          else voStart(id);
        },
      },
    ]);
  };
  var open = pzOpen;
  pzOpen = function (id) {
    if (voOn() && VO.id !== id) voStop();
    var r = open.apply(this, arguments);
    PZ.el.insertBefore(h('p', { id: 'tkPzLive', class: 'tk-volive', hidden: true }), PZ.el.lastChild);
    voShow();
    return r;
  };
  /* closing the note stops listening. The last words are still saved. */
  dlg.addEventListener('close', function () {
    if (!dlg.open) voStop();
  });
})();
