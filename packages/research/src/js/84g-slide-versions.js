/* Derived notes, part 5 (spec/29, spec/53): what an element says on the slides can be its derived version, such as its
   C-level summary. The page keeps its own words. The choice is the field `ver` on the element's layout record for
   Slides: the id of a note derived from that element alone. When that note is gone, the element's own words are back.
   The version keeps the element's place, so cuts, titles and layouts stay. It is not shown a second time as itself. */
gw.schema('layouts', function (o) {
  if ('ver' in o && o.ver && (typeof o.ver !== 'string' || o.ver.length > 200))
    throw IntegrityError('A version on the slides must be one note.');
  return o;
});
function svRef(id) {
  return itemById(id) ? 'item:' + id : id;
}
/* the versions made from this element alone */
function svAll(id) {
  return derKids(svRef(id)).filter(function (n) {
    return derOf(n).from.length === 1 && str(n.text).trim();
  });
}
function svOf(pid, id) {
  var l = layoutOf(pid, 'slides', id);
  return (
    (l &&
      l.ver &&
      svAll(id).find(function (n) {
        return n.id === l.ver;
      })) ||
    null
  );
}
function svName(n) {
  var r = derRecipe(derOf(n).recipe);
  return r ? r.name : 'Derived note';
}
(function () {
  var sections = sldSections;
  sldSections = function () {
    var out = sections.apply(this, arguments),
      used = {};
    var swap = function (x, u) {
      var n = u.row ? null : svOf(x.pg.id, u.id);
      if (!n || (SLD.may && (!SLD.may(n) || derHeld(n)))) return;
      used[n.id] = 1;
      var i = itemById(u.id);
      /* an item still says whether it was checked */
      u.pieces = sldText(
        { id: u.id },
        [].slice.call(mdDom(n.text).childNodes).concat(i ? h('p', null, pill(i.status || 'not checked')) : []),
      );
      u.pieces.forEach(function (p) {
        p.ver = n.id;
      });
    };
    out.forEach(function (x) {
      x.units.forEach(function (u) {
        (u.group || [u]).forEach(function (e) {
          swap(x, e);
        });
      });
    });
    if (!Object.keys(used).length) return out;
    var stays = function (u) {
      return !used[u.id];
    };
    return out.filter(function (x) {
      var had = x.units.length;
      x.units = x.units.filter(function (u) {
        if (u.group) u.group = u.group.filter(stays);
        return u.group ? u.group.length : stays(u);
      });
      return x.units.length || !had;
    });
  };
})();

/* ---------- choosing the version ---------- */
/* One change with one Undo. The version it showed before is left off the slides, so it does not turn up as an extra
   note there. It is in the list of what is left off, to put back. */
function svSet(pid, id, n) {
  var was = svOf(pid, id),
    say = n ? 'Slides show: ' + svName(n) : 'Slides show its own words';
  if (dlg.open) dlg.close();
  return elRun(
    function () {
      return slidePutOps(pid, id, { ver: n ? n.id : '' }).concat(
        was && (!n || was.id !== n.id) ? slidePutOps(pid, was.id, { off: true }) : [],
      );
    },
    say,
    say + '.',
  )
    .then(render)
    .catch(handleErr);
}
/* the canvas of this page that a new version goes on, for an item: a note has its own */
function svCanvas(pid, id) {
  if (!itemById(id)) return '';
  var boards = ((pageById(pid) || {}).containers || []).map(cById).filter(function (c) {
      return c && c.kind === 'board';
    }),
    on = boards.find(function (c) {
      return layOf(id, { cid: c.id, filter: {} });
    });
  return (on || boards[0] || { id: '' }).id;
}
function svRow(on, name, pillEl, nodes, run) {
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'sv-pick', 'aria-pressed': on ? 'true' : 'false', onclick: run },
      h(
        'span',
        { class: 'row' },
        h('b', { text: name }),
        pillEl,
        on ? h('span', { class: 'small', text: 'On the slides now' }) : null,
      ),
      h('span', { class: 'sv-text', text: nodes }),
    ),
  );
}
/* makes the version and shows it on the slides at once */
function svMake(pid, id, r, msg, btns) {
  var s = [svRef(id)],
    why = derCannot(s);
  if (!why && r.mode === 'prompt' && !S.sample) why = 'Claude is not available here. First sentence still works.';
  msg.textContent = why || 'Making: ' + r.name + '\u2026';
  if (why) return;
  btns.inert = true;
  derCreateNote(s, r.id, svCanvas(pid, id))
    .then(function (n) {
      /* the person closed the list while it was being made: the note is there, and the slides stay as they are */
      if (document.body.contains(msg)) return svSet(pid, id, n);
    })
    .catch(function (e) {
      msg.textContent = (e && e.message) || String(e);
      btns.inert = false;
    });
}
function svOpen(pid, id) {
  var rec = itemById(id) || cvRec(id),
    now_ = svOf(pid, id),
    msg = h('p', { class: 'small', role: 'status' }),
    own = rec.kind ? [nameCode(rec), rec.definition].filter(Boolean).join('. ') : str(rec.text),
    make = h('div', { class: 'row' });
  derRecipes().forEach(function (r) {
    make.append(
      btn(r.name, function () {
        svMake(pid, id, r, msg, make);
      }),
    );
  });
  modal(
    'What the slides show',
    h(
      'div',
      { class: 'stack', id: 'svdlg' },
      h(
        'ul',
        { class: 'sv-list' },
        svRow(!now_, 'Its own words', null, own, function () {
          svSet(pid, id, null);
        }),
        svAll(id).map(function (n) {
          return svRow(n === now_, svName(n), derPill(derStatus(n)), n.text, function () {
            svSet(pid, id, n);
          });
        }),
      ),
      h('h3', { text: 'Make a new version' }),
      make,
      msg,
    ),
  );
}
(function () {
  var acts = slideActs;
  slideActs = function (deck, sl) {
    var row = acts.apply(this, arguments),
      p = sl.pieces.find(function (x) {
        return x.id === SLV.sel && !x.row;
      }),
      rec = p && (itemById(p.id) || cvRec(p.id));
    if (!rec || !(rec.kind || rec.type === 'note') || !canChange(T) || SLD.tries[deck.root]) return row;
    var n = svOf(p.page, p.id),
      edit = row.querySelector('[data-mv="sl:edit"]'),
      st = n && derStatus(n);
    /* what is on the slide is what Edit changes */
    if (n && edit)
      edit.replaceWith(
        slideBtn('Edit', 'edit', function () {
          noteForm(n, 0, 0, null);
        }),
      );
    row.append(
      slideBtn(n ? 'Version: ' + svName(n) : 'Show another version', 'ver', function () {
        svOpen(p.page, p.id);
      }),
      st ? derPill(st) : '',
    );
    return row;
  };
  /* under the deck: every element that shows a version, so an old one is seen before presenting */
  var off = slideOff;
  slideOff = function (deck) {
    var box = off.apply(this, arguments),
      seen = {},
      list = [];
    deck.slides.forEach(function (sl, i) {
      sl.pieces.forEach(function (p) {
        var n = p.ver && !seen[p.ver] && derNote(p.ver);
        if (!n) return;
        seen[p.ver] = 1;
        list.push({ n: n, i: i, st: derStatus(n) });
      });
    });
    if (!list.length) return box;
    var old = list.filter(function (x) {
      return x.st.k === 'stale';
    }).length;
    return h(
      'div',
      null,
      box,
      h(
        'details',
        { class: 'sld-off sv-used' },
        h('summary', {
          text: 'Shown in another version: ' + list.length + (old ? ', ' + old + ' out of date' : ''),
        }),
        h(
          'ul',
          null,
          list.map(function (x) {
            return h(
              'li',
              { class: 'row' },
              h('span', { text: 'Slide ' + (x.i + 1) + ': ' + svName(x.n) }),
              derPill(x.st),
            );
          }),
        ),
      ),
    );
  };
})();
if (window.__calls && window.__store)
  window.__sv = {
    /* the lines of the PowerPoint file's own slides */
    file: function (pid) {
      SLD.want = true;
      try {
        return xBlocks({ kind: 'page', id: pid })
          .filter(function (b) {
            return b.slides;
          })
          .map(function (b) {
            return b.slides
              .map(function (x) {
                return x.lines.join(' / ');
              })
              .join(' | ');
          })
          .join();
      } finally {
        SLD.want = false;
      }
    },
  };
