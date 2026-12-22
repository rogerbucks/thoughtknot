/* Linked copies on the canvas (spec/49). It holds the list of places to use something, the tag that says how a copy stands,
   and the ways in. The comparison itself is 89zzha. */
ICONS.copylink = 'M8 8h12v12H8zM4 16V4h12M12 14h4';
var CP_SAY = {
  step: 'Linked copy',
  mine: 'Copy, edited here',
  changed: 'Original changed',
  both: 'Original changed, and so did this',
  gone: 'Original deleted',
};
function cpTitle(o) {
  return cpType(o) === 'image' ? o.name || o.alt || 'Picture' : cpType(o) === 'note' ? brLine(o.text) : nameCode(o);
}
function cpSpace(o) {
  return (S.topics || []).find(function (t) {
    return t.id === o.topic;
  });
}
/* the first page that shows an element, by the canvas it is on */
function cpPage(o) {
  var on = {};
  if (o.container) on[o.container] = 1;
  arr(S.lay).forEach(function (l) {
    if (l.item === o.id) on[l.container || 'main'] = 1;
  });
  return arr(S.pgs).find(function (p) {
    return (
      p.topic === o.topic &&
      (p.containers || []).some(function (c) {
        return on[c];
      })
    );
  });
}
function cpWhere(o) {
  var pg = cpPage(o),
    ws = cpSpace(o),
    there = ws && ws.id !== T.id ? ' in "' + ws.name + '"' : '';
  return (pg ? 'on "' + pg.name + '"' : 'not on a page') + there;
}
function cpGo(o) {
  var pg = cpPage(o);
  dlg.close();
  if (o.topic !== S.topicId) {
    S.topicId = o.topic;
    save();
    pick();
  }
  if (pg) {
    if (pmodeOf(pg.id) !== 'whiteboard') setPmode(pg.id, 'whiteboard');
    openPage(pg.id);
    S.multi = [];
    S.sel = o.id;
    draw();
    brCentre(o.id);
  } else if (cpType(o) === 'item') openTarget(o.id);
}

/* ---------- where it can go ---------- */
function cpBoardOf(pg) {
  return (pg.containers || []).find(function (id) {
    return (
      id === 'main' ||
      arr(S.cns).some(function (c) {
        return c.id === id && c.kind === 'board';
      })
    );
  });
}
/* the pages to pick from, in workspaces: this one first, then the others by name */
function cpPlaces() {
  return arr(S.topics)
    .filter(function (t) {
      return !isVocab(t) && !t.stub;
    })
    .sort(function (a, b) {
      return (b.id === T.id) - (a.id === T.id) || a.name.localeCompare(b.name);
    })
    .map(function (t) {
      return {
        t: t,
        why: reuseWhy(T.id, t.id),
        pages: arr(S.pgs)
          .filter(function (p) {
            return p.topic === t.id && !/^\./.test(p.name || '');
          })
          .sort(function (a, b) {
            return (a.at || 0) - (b.at || 0);
          }),
      };
    });
}
/* the first free place below everything a canvas holds */
function cpBelow(topic, cid) {
  var y = 0;
  arr(S.els).forEach(function (e) {
    if (e.topic !== topic || (e.container || 'main') !== cid || typeof e.y !== 'number') return;
    y = Math.max(y, e.y + (e.type === 'note' ? noteBoxH(e) : e.h || 200));
  });
  arr(S.lay).forEach(function (l) {
    if (l.topic === topic && (l.container || 'main') === cid) y = Math.max(y, (l.y || 0) + itemSize(l).h);
  });
  return { x: 40, y: Math.round(y) + 60 };
}
/* the same notes and items on another canvas of this workspace; ones that are there already stay put */
function cpSameOps(recs, pg, cid) {
  var c = { cid: cid },
    at = cpBelow(T.id, cid),
    from = tplCorner({ what: 'arrangement', recs: recs }),
    done = {};
  return recs
    .filter(function (r) {
      var id = r.k === 'lay' ? r.d.item : r.id,
        n = cvRec(id);
      if (typeof r.d.x !== 'number' || done[id] || layOf(id, c) || (n && inC(n, c))) return false;
      return (done[id] = 1);
    })
    .map(function (r) {
      var id = r.k === 'lay' ? r.d.item : r.id;
      return opNew('layout', T.id, lkey(id, c), {
        topic: T.id,
        item: id,
        container: cid,
        x: Math.round(at.x + r.d.x - from.x),
        y: Math.round(at.y + r.d.y - from.y),
        by: 'you',
      });
    });
}
/* a group and a picture live on one canvas, so they can only be copied */
function cpCanSame(recs) {
  return recs.every(function (r) {
    return r.k !== 'els' || r.d.type === 'note' || r.d.type === 'link';
  });
}
/* how is 'same', 'link' or 'copy'. The same note cannot be in two workspaces, so there it is a linked copy. */
function cpPut(recs, pg, how) {
  var why = reuseWhy(T.id, pg.topic);
  if (why) return Promise.reject(new Error(why));
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  if (how === 'same' && (pg.topic !== T.id || !cpCanSame(recs))) how = 'link';
  var cid = cpBoardOf(pg),
    pre = [],
    label = { same: 'Show on another page', link: 'Add a linked copy', copy: 'Add a separate copy' }[how],
    what = { same: 'Now also on', link: 'Linked copy added to', copy: 'Separate copy added to' }[how],
    ws = cpSpace(pg);
  if (!cid) {
    cid = uid();
    pre = [
      opNew('containers', pg.topic, cid, {
        topic: pg.topic,
        name: pg.name + ' canvas',
        kind: 'board',
        filter: {},
        createdAt: now(),
      }),
      opUpd('pages', pg, { containers: (pg.containers || []).concat([cid]) }),
    ];
  }
  var at = Object.assign({ topic: pg.topic, container: cid }, cpBelow(pg.topic, cid));
  return elRun(
    function () {
      var ops = how === 'same' ? cpSameOps(recs, pg, cid) : cpMakeOps(recs, at, how === 'link').ops;
      if (!ops.length) throw new Error('It is on "' + pg.name + '" already.');
      return pre.concat(ops);
    },
    label,
    what + ' "' + pg.name + '"' + (ws.id === T.id ? '' : ' in "' + ws.name + '"') + '.',
  );
}
var CP_HOW = [
  ['same', 'The same one', 'A change in either place shows in both.'],
  ['link', 'Linked copy', 'It can differ. You see when the original changes.'],
  ['copy', 'Separate copy', 'No link back. Each goes its own way.'],
];
function cpDialog(ids, c) {
  var recs = smPickRecs(ids, c),
    same = cpCanSame(recs),
    how = same ? 'same' : 'link',
    list = h('div', { class: 'cp-places' }),
    q = h('input', { type: 'search', placeholder: 'Find a page', 'aria-label': 'Find a page' }),
    fill = function () {
      var no = [];
      list.replaceChildren();
      cpPlaces().forEach(function (w) {
        if (w.why) return no.push(w);
        var pages = w.pages.filter(function (p) {
          /* the page it is picked on has the same one already */
          if (how === 'same' && w.t.id === T.id && cpBoardOf(p) === c.cid) return false;
          return !q.value.trim() || brHit(q.value.trim(), p.name + ' ' + w.t.name);
        });
        if (!pages.length) return;
        var here = w.t.id === T.id;
        list.append(
          h('h3', { text: here ? 'This workspace' : w.t.name }),
          !here && how === 'same' ? h('p', { class: 'small mute', text: 'Added here as a linked copy.' }) : '',
          h(
            'ul',
            null,
            pages.map(function (p) {
              return h(
                'li',
                null,
                h('button', {
                  type: 'button',
                  'data-page': p.id,
                  onclick: function () {
                    dlg.close();
                    cpPut(recs, p, how).catch(handleErr);
                  },
                  text: p.name || 'Untitled page',
                }),
              );
            }),
          ),
        );
      });
      if (!list.children.length) list.append(h('p', { class: 'mute', text: 'No page matches.' }));
      if (no.length)
        list.append(
          h('h3', { text: 'Not offered' }),
          h(
            'ul',
            { class: 'cp-no' },
            no.map(function (w) {
              return h('li', { class: 'small mute' }, h('b', { text: w.t.name + ': ' }), w.why);
            }),
          ),
        );
    };
  if (!recs.length) return toast('Pick something on the canvas first.');
  q.addEventListener('input', fill);
  fill();
  modal(
    'Use it somewhere else',
    h(
      'div',
      { class: 'cp-dialog' },
      h(
        'fieldset',
        { class: 'cp-how' },
        h('legend', { text: 'Add it as' }),
        CP_HOW.filter(function (x) {
          return same || x[0] !== 'same';
        }).map(function (x) {
          var r = h('input', { type: 'radio', name: 'cphow', value: x[0] });
          r.checked = x[0] === how;
          r.addEventListener('change', function () {
            how = x[0];
            fill();
          });
          return h('label', null, r, h('span', null, h('b', { text: x[1] }), h('small', { text: x[2] })));
        }),
      ),
      h('p', { class: 'small mute', text: 'Press a page to add it there.' }),
      q,
      list,
    ),
  );
}

/* ---------- on the canvas ---------- */
function cpTag(id, b, st) {
  var text = CP_SAY[st.state],
    loud = st.state !== 'step' && st.state !== 'mine',
    w = Math.ceil(textW(text, 11, true)) + 34,
    g = s(
      'g',
      {
        class: 'cp-tag' + (loud ? ' loud' : ''),
        role: 'button',
        tabindex: '0',
        'aria-label': text + '. Open to compare.',
        'data-copy': id,
        transform: 'translate(' + (b.x + 8) + ' ' + (b.y + b.h + 3) + ')',
      },
      s('rect', { x: 0, y: 0, width: w, height: 24, rx: 12 }),
      s('path', { d: ICONS.copylink, transform: 'translate(8 5) scale(.6)' }),
      s('text', { x: 27, y: 16, 'font-size': 11, 'font-weight': 600 }, text),
    ),
    go = function (e) {
      e.stopPropagation();
      e.preventDefault();
      cpPanel(id);
    };
  g.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
  });
  g.addEventListener('click', go);
  g.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') go(e);
  });
  return g;
}
var cpSvg = boardSvg;
boardSvg = function (c) {
  var st = cpSvg.apply(this, arguments),
    svg = st.querySelector('svg.board');
  c = c || MAIN;
  if (svg)
    arr(S.cps).forEach(function (r) {
      var id = r.copy.id,
        at = svg.querySelector('.drag[data-id="' + id + '"]'),
        k = at && cpState(r),
        b = k && boxOf(id, c);
      if (b) at.after(cpTag(id, b, k));
    });
  return st;
};

/* ---------- the ways in ---------- */
ctxAction({
  id: 'copy.to',
  group: 'c',
  label: function () {
    return S.multi.length > 1 ? 'Use these ' + S.multi.length + ' somewhere else\u2026' : 'Use it somewhere else\u2026';
  },
  when: function (t) {
    return isBox(t) || t.kind === 'group' || t.kind === 'image';
  },
  run: function (t) {
    cpDialog(S.multi.length > 1 && S.multi.indexOf(t.id) >= 0 ? S.multi.slice() : [t.id], ctxBoardC(t));
  },
});
ctxAction({
  id: 'copy.see',
  group: 'c',
  label: function (t) {
    return CP_SAY[cpState(cpOf(t.id)).state] + '\u2026';
  },
  when: function (t) {
    return !!t.id && !!cpState(cpOf(t.id));
  },
  run: function (t) {
    cpPanel(t.id);
  },
});
ctxAction({
  id: 'copy.from',
  group: 'c',
  label: function (t) {
    var n = cpFrom(t.id).length;
    return n === 1 ? '1 linked copy\u2026' : n + ' linked copies\u2026';
  },
  when: function (t) {
    return !!t.id && cpFrom(t.id).length > 0;
  },
  run: function (t) {
    cpList(cpFrom(t.id), 'Linked copies');
  },
});
