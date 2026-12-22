/* A document in a note, five ways (spec/47): closed, small, large, full, or as its words. A PDF's pages are drawn here
   from the file itself (89zzw). Other documents have words only. The choice is kept with the note. */
var PDV = { docs: {}, files: {}, ways: ['', 'small', 'large', 'full', 'text'], max: 6 };
ICONS.back = 'M15 5l-7 7 7 7';
ICONS.forward = 'M9 5l7 7-7 7';
var PDV_NAMES = { '': 'Closed', small: 'Small', large: 'Large', full: 'Full', text: 'Text' };

/* The file's bytes: the one just added, else the stored copy. Text the page can read is no proof that the file is there. */
function pdvBytes(src) {
  var f = src.file || {},
    own = PDV.files[f.sha];
  if (own) return own.arrayBuffer();
  if (!f.at) return Promise.reject(new Error('The file itself was not kept'));
  return fetch(f.at).then(function (r) {
    if (!r.ok) throw new Error('The file did not open');
    return r.arrayBuffer();
  });
}
/* an open PDF, kept while the page is open. Only the last few are, as they can be large. */
function pdvOpen(src) {
  var ks = Object.keys(PDV.docs);
  if (!PDV.docs[src.id]) {
    if (ks.length >= PDV.max) delete PDV.docs[ks[0]];
    PDV.docs[src.id] = pdvBytes(src).then(function (ab) {
      return pdOpen(new Uint8Array(ab));
    });
    PDV.docs[src.id].catch(function () {
      delete PDV.docs[src.id];
    });
  }
  return PDV.docs[src.id];
}
/* the right file, chosen again by hand, when the stored copy cannot be read here */
function pdvChoose(src, then) {
  var inp = h('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true, 'aria-label': 'The PDF' });
  inp.addEventListener('change', function () {
    var f = inp.files[0];
    inp.remove();
    if (!f) return;
    f.arrayBuffer()
      .then(function (ab) {
        return rdSha(new Uint8Array(ab));
      })
      .then(function (sha) {
        if (src.file.sha && sha !== src.file.sha)
          return npSay('That is a different file. Choose ' + src.file.name + '.');
        PDV.files[src.file.sha] = f;
        then();
      })
      .catch(handleErr);
  });
  dlg.append(inp);
  inp.click();
}

/* ---------- a page ---------- */
/* a place for one page, drawn when it comes into view. words: what the page says, for people who cannot see it. */
function pdvPage(P, i, words) {
  var box = pdBox(P, i),
    el = h('div', {
      class: 'tk-pdpage',
      role: 'img',
      'aria-label': 'Page ' + (i + 1) + (words ? ': ' + trunc(words, 600) : ''),
    });
  el.style.aspectRatio = box.w + ' / ' + box.h;
  el.draw = function () {
    var across = Math.round(el.clientWidth * Math.min(3, window.devicePixelRatio || 1));
    if (!across || Math.abs(across - (el.across || 0)) < 8) return el.job;
    el.across = across;
    return (el.job = pdDraw(P, i, across).then(
      function (c) {
        if (el.across === across) el.replaceChildren(c);
      },
      function () {
        el.replaceChildren(h('p', { class: 'tk-mute', text: 'This page could not be drawn.' }));
      },
    ));
  };
  return el;
}
/* draws the pages that are near what is on screen, and lets go of the ones far away */
function pdvWatch(root, pages) {
  var io = new IntersectionObserver(
    function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) return e.target.draw();
        e.target.across = 0;
        e.target.replaceChildren();
      });
    },
    { root: root, rootMargin: '800px 0px' },
  );
  pages.forEach(function (p) {
    io.observe(p);
  });
}
function pdvMove(i, n, go) {
  var b = function (ic, label, to) {
    var x = ibtn({
      icon: ic,
      label: label,
      data: { k: ic },
      onclick: function () {
        go(to);
      },
    });
    x.disabled = to < 0 || to >= n;
    return x;
  };
  return h(
    'div',
    { class: 'tk-tlrow tk-pdmove' },
    b('back', 'Page before', i - 1),
    h('span', { class: 'tk-mute', text: 'Page ' + (i + 1) + ' of ' + n }),
    b('forward', 'Next page', i + 1),
  );
}
/* one page at a time, small or large, or all of them in a box that scrolls */
function pdvPages(src, way, st) {
  var el = h(
    'div',
    { class: 'tk-pdview tk-pd' + way },
    h('p', { class: 'tk-mute', role: 'status', text: 'Opening the pages…' }),
  );
  var fail = function (e) {
    el.replaceChildren(
      h('p', {
        class: 'tk-mute',
        text: ((e && e.message) || 'The pages did not open') + '. Its words are still under Text.',
      }),
      tbtn('Choose the file again', 'secondary', function () {
        pdvChoose(src, open);
      }),
    );
  };
  var open = function () {
    Promise.all([
      pdvOpen(src),
      rdLoad(src).catch(function () {
        return { pages: [] };
      }),
    ])
      .then(function (r) {
        var P = r[0],
          n = P.pages.length,
          words = r[1].pages;
        if (way === 'full') {
          var all = P.pages.map(function (_, i) {
            return pdvPage(P, i, words[i]);
          });
          var box = h(
            'div',
            { class: 'tk-pdall', tabindex: '0', role: 'group', 'aria-label': 'All ' + n + ' pages' },
            all,
          );
          el.replaceChildren(box);
          return pdvWatch(box, all);
        }
        var show = function (i, by) {
          st.page = Math.max(0, Math.min(i, n - 1));
          var pg = pdvPage(P, st.page, words[st.page]);
          var had = by && document.activeElement && document.activeElement.dataset.k;
          el.replaceChildren(
            pg,
            n > 1
              ? pdvMove(st.page, n, function (k) {
                  show(k, true);
                })
              : '',
          );
          var again = had && el.querySelector('[data-k="' + had + '"]:not(:disabled), [data-k]:not(:disabled)');
          if (again) again.focus();
          pg.draw();
        };
        show(st.page || 0);
      })
      .catch(fail);
  };
  open();
  return el;
}

/* ---------- its words ---------- */
/* The words found in the file. A page's words can become a text piece, to be edited like any other. */
function pdvText(id, b, src) {
  var el = h(
    'div',
    { class: 'tk-pdview tk-pdtext', tabindex: '0', role: 'group', 'aria-label': 'Words of ' + b.name },
    h('p', { class: 'tk-mute', role: 'status', text: 'Opening the words…' }),
  );
  rdLoad(src).then(
    function (d) {
      var unit = d.unit === 'part' ? 'Part ' : 'Page ';
      el.replaceChildren.apply(
        el,
        d.pages.map(function (t, i) {
          return h(
            'section',
            { class: 'tk-pdpart' },
            h(
              'div',
              { class: 'tk-tlrow' },
              h('b', { text: unit + (i + 1) }),
              h('span', { class: 'tk-tlgap' }),
              t.trim() && npCanEdit()
                ? tbtn('Edit in the note', 'quiet', function () {
                    pdvTake(id, b, t, unit.toLowerCase() + (i + 1));
                  })
                : null,
            ),
            t.trim()
              ? t.split(/\n\n+/).map(function (p) {
                  return h('p', { text: p });
                })
              : h('p', { class: 'tk-mute', text: 'No words were found here. It may be a scanned picture.' }),
          );
        }),
      );
    },
    function (e) {
      el.replaceChildren(h('p', { class: 'tk-mute', text: (e && e.message) || 'The words did not open.' }));
    },
  );
  return el;
}
/* the words go right under the document, and say where they came from */
function pdvTake(id, b, words, where) {
  var x = {
    id: cardNewId(pzBody(id)),
    t: 'text',
    text: words,
    at: now(),
    m: { about: 'From ' + b.name + ', ' + where + '.', by: 'you', at: now() },
  };
  if (b.cue) x.cue = b.cue;
  return pzPut(id, x, cardAt(pzBody(id), b.id) + 1, 'The words of ' + where + ' are now text in this note.').catch(
    handleErr,
  );
}

(function () {
  /* a file just added is at hand already */
  var add = rdAdd;
  rdAdd = function (file) {
    return add.apply(this, arguments).then(function (id) {
      var s = rdSrc(id);
      if (s && s.file.kind === 'pdf' && s.file.sha) PDV.files[s.file.sha] = file;
      return id;
    });
  };
  var made = PZ.kinds.file;
  pieceKind('file', function (id, b) {
    var v = made.apply(this, arguments),
      src = b.doc && rdSrc(b.doc),
      pdf = src && src.file.kind === 'pdf',
      set = v.set,
      st = {},
      way = null;
    if (!src) return v;
    var body = h('div'),
      seg = h('div', { class: 'tk-seg tk-pdways', role: 'group', 'aria-label': 'How it shows' });
    PDV.ways.forEach(function (w) {
      if (!pdf && w && w !== 'text') return;
      seg.append(
        h('button', {
          type: 'button',
          class: 'tk-segbtn',
          'data-way': w || 'closed',
          text: PDV_NAMES[w],
          onclick: function () {
            show(w);
            if (npCanEdit())
              pzSet(id, b.id, { view: w || null }, w ? 'Shown: ' + PDV_NAMES[w].toLowerCase() + '.' : 'Closed.').catch(
                handleErr,
              );
          },
        }),
      );
    });
    var show = function (w) {
      if (PDV.ways.indexOf(w) < 0 || (!pdf && w !== 'text')) w = '';
      if (w === way) return;
      way = w;
      [].forEach.call(seg.children, function (x) {
        x.setAttribute('aria-pressed', x.dataset.way === (w || 'closed') ? 'true' : 'false');
      });
      body.replaceChildren(w === 'text' ? pdvText(id, b, src) : w ? pdvPages(src, w, st) : '');
    };
    v.el = h('div', null, v.el, seg, body);
    v.set = function (nb) {
      set.apply(this, arguments);
      show(nb.view || '');
    };
    show(b.view || '');
    return v;
  });
  if (window.__calls && window.__store)
    window.__pdf = {
      open: pdOpen,
      draw: pdDraw,
      forget: function () {
        PDV.files = {};
        PDV.docs = {};
      },
    };
})();
