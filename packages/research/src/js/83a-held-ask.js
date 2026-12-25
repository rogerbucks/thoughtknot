/* ---------- a question before held content goes to Claude (spec/19) ---------- */

/* What Claude reads by itself leaves held records out (82a). A button can still send one, such as Verify on a held item.
   So the call every Claude request goes through looks for held content first. It names what it found and waits for an OK.
   Nothing is remembered: the next press asks again. A call with tools is a chat or a watch, which 82a covers. */

/* words only, so that quotes and line breaks written as JSON still match */
function heldPlain(t) {
  return (
    ' ' +
    String(t || '')
      .replace(/\\[nrt]/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim() +
    ' '
  );
}
/* true when the text names the record, or carries the start of its words or its source link */
function heldHit(plain, names, texts) {
  return (
    names.some(function (n) {
      var w = heldPlain(n);
      return w.length > 3 && plain.indexOf(w) >= 0;
    }) ||
    texts.some(function (t) {
      var w = heldPlain(t).slice(0, 40);
      return w.length > 12 && plain.indexOf(w) >= 0;
    })
  );
}
/* The held records of now, as a check to run on any text: it gives [{id, name}] of those the text would send.
   A picture has no text, so about names the records it belongs to. Gives null when nothing is held. */
function heldCheck() {
  var ids = vpHeldIds(),
    list = (S.items || []).filter(shareBlocked).map(function (i) {
      return {
        id: i.id,
        name: i.name,
        names: [i.name, i.code].concat(akaList(i.aka)).filter(Boolean),
        texts: [i.definition, i.note, i.url].filter(Boolean),
      };
    });
  EL.forEach(function (e) {
    if (e.mq && miHolds(e)) list.push(miHeldAs(e));
    else if (vpHeldRec('boardels', e, ids) || vpHeld(e))
      list.push({
        id: e.id,
        name: trunc(e.text || e.alt || 'A note', 60),
        names: [],
        texts: [e.text, e.alt].filter(Boolean),
      });
  });
  if (!list.length) return null;
  return function (text, about) {
    var plain = heldPlain(text);
    return list.filter(function (x) {
      return (about || []).indexOf(x.id) >= 0 || heldHit(plain, x.names, x.texts);
    });
  };
}
/* the name of something private that a mission was allowed to send */
function heldName(id) {
  var e = recNow('boardels', id),
    i = recNow('items', id);
  return e && e.mq ? miHeldName(e) : i ? i.name : 'A note';
}
var HELD_ASK = {};
/* resolves on the person's OK. Calls that would send the same things share one question while it is open. */
function heldAsk(list) {
  var key = list
    .map(function (x) {
      return x.id;
    })
    .sort()
    .join();
  if (HELD_ASK[key]) return HELD_ASK[key];
  var p = SVC.queue.then(function () {
      return heldShow(list);
    }),
    clear = function () {
      delete HELD_ASK[key];
    };
  SVC.queue = p.catch(function () {});
  HELD_ASK[key] = p;
  p.then(clear, clear);
  return p;
}
function heldShow(list) {
  return new Promise(function (ok, no) {
    var done = false,
      many = list.length > 1,
      /* something attached to a mission is among them */
      mine = list.some(function (x) {
        return x.mission;
      }),
      d = h('dialog', { class: 'svcdlg heldask', 'aria-label': 'Send to Claude?' }),
      end = function (yes) {
        if (done) return;
        done = true;
        if (d.open) d.close();
        d.remove();
        if (yes) ok();
        else no(new Error('Nothing was sent to Claude'));
      },
      b = function (text, cls, yes) {
        return h('button', {
          class: 'btn' + cls,
          type: 'button',
          text: text,
          onclick: function () {
            end(yes);
          },
        });
      };
    d.append(
      h(
        'div',
        { class: 'dbox' },
        h('div', { class: 'dhead' }, h('h2', { text: 'Send ' + (many ? 'these' : 'this') + ' to Claude?' })),
        h('p', {
          text:
            (many ? 'These ' + list.length + ' are' : 'This is') +
            (mine ? ' private. ' : ' from Obsidian and not cleared for sharing. ') +
            'Nothing has been sent yet.',
        }),
        h(
          'ul',
          null,
          list.map(function (x) {
            return h('li', { text: x.name });
          }),
        ),
        h('p', {
          class: 'small mute',
          text:
            'Your answer is for this time only.' +
            (mine ? '' : ' To stop the question, allow sharing under Data sources.'),
        }),
        h('div', { class: 'frow' }, b("Don't send", '', false), b('Send this time', ' primary', true)),
      ),
    );
    d.addEventListener('close', function () {
      end(false);
    });
    document.body.append(d);
    d.showModal();
  });
}
/* Every Claude call. about names the records a picture shows, and is for this check only. A call from a mission names it.
   Its own question, with remembered answers, takes over there (spec/65). may lists the records already asked about. */
(function () {
  var make = aiSample;
  aiSample = function () {
    var f = make.apply(this, arguments),
      g = function (msgs, o) {
        var self = this,
          opts = Object.assign({}, o);
        delete opts.about;
        delete opts.mission;
        delete opts.may;
        var check = opts.tools ? null : heldCheck(),
          list = check ? check(typeof msgs === 'string' ? msgs : JSON.stringify(msgs), o && o.about) : [];
        if (o && o.mission) list = mayLeft(list, o.may);
        /* the names go to the list of what was asked (82b), and no further */
        opts.sent = arr(o && o.may).map(heldName).concat(
          list.map(function (x) {
            return x.name;
          }),
        );
        if (!list.length) return f.call(self, msgs, opts);
        return (o && o.mission ? mayAsk(list, true, opts.model) : heldAsk(list)).then(function () {
          return f.call(self, msgs, opts);
        });
      };
    Object.keys(f).forEach(function (k) {
      g[k] = f[k];
    });
    return g;
  };
  /* the languages a workspace keeps are filled in without a press, so held notes wait there for the person's own press */
  var needs = trWanted;
  trWanted = function () {
    var all = EL,
      check = T && trList(wsSet('trLangs')).length ? heldCheck() : null;
    if (!check) return needs.apply(this, arguments);
    try {
      EL = EL.filter(function (n) {
        return n.type !== 'note' || !check(n.text, [n.id]).length;
      });
      return needs.apply(this, arguments);
    } finally {
      EL = all;
    }
  };
})();
