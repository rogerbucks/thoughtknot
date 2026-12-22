/* ---------- Search inside documents and linked artifacts (spec/07). ---------- */
/* Search reads records. This also reads the words of documents kept in the Reader, and of linked artifacts, docs and pages
   whose words a person has added. The app cannot open a claude.ai link itself, so the words come from a file or a paste. */
var SI = { run: 0, res: null, q: '' };

/* the sources with kept words, in the workspaces Search covers. A page holds no sources, so a page scope has none. */
function siSources() {
  if (SQ.scope !== 'app' && SQ.scope !== 'ws') return [];
  return (S.srcs || []).filter(function (s) {
    return s.file && s.file.chunks && (SQ.scope === 'app' ? sqVisible(s.topic) : T && s.topic === T.id);
  });
}
/* every page that holds all the words, with how often and the words around the first one */
function siHits(s, d, terms) {
  var out = [];
  d.pages.forEach(function (text, n) {
    var f = sqFold(text);
    if (
      !terms.every(function (t) {
        return f.indexOf(t) >= 0;
      })
    )
      return;
    var count = terms.reduce(function (a, t) {
      return a + f.split(t).length - 1;
    }, 0);
    out.push({ page: n + 1, count: count, why: sqSnippet({ text: text, label: '' }, terms) });
  });
  return out;
}
function siSearch(q) {
  var terms = sqTerms(q),
    list = siSources(),
    out = [],
    failed = [];
  if (!terms.length) return Promise.resolve({ docs: [], of: list.length, failed: failed });
  return pool(list, 4, function (s) {
    return rdLoad(s).then(
      function (d) {
        var hits = siHits(s, d, terms);
        if (hits.length) out.push({ s: s, unit: d.unit, hits: hits });
      },
      function () {
        failed.push(s.title || s.file.name);
      },
    );
  }).then(function () {
    out.sort(function (a, b) {
      return b.hits.length - a.hits.length || String(a.s.title).localeCompare(String(b.s.title));
    });
    return { docs: out, of: list.length, failed: failed };
  });
}
function siOpen(s, page, q) {
  if (s.topic !== S.topicId) {
    S.topicId = s.topic;
    S.focus = '';
    save();
    pick();
  }
  var terms = sqTerms(q);
  RD.q = terms.length === 1 ? terms[0] : '';
  rdOpen(s.id, page);
}
function siDraw(box, r, q) {
  var terms = sqTerms(q),
    pages = r.docs.reduce(function (n, d) {
      return n + d.hits.length;
    }, 0);
  if (!terms.length || !r.of) return box.replaceChildren();
  box.replaceChildren(
    sec(
      'Inside documents and links (' + pages + ')',
      h('p', {
        class: 'small mute',
        text:
          'Read the words of ' +
          r.of +
          (r.of === 1 ? ' document or link.' : ' documents and links.') +
          (r.failed.length ? ' Could not read: ' + r.failed.join(', ') + '.' : ''),
      }),
      r.docs.map(function (d) {
        return h(
          'details',
          { open: true, class: 'sidoc' },
          h('summary', null, h('b', { text: d.s.title || d.s.file.name }), ' (' + d.hits.length + ')'),
          h(
            'ul',
            { class: 'navl sqres' },
            d.hits.map(function (x) {
              return h(
                'li',
                null,
                h('a', {
                  href: '#',
                  text: d.unit === 'part' ? 'Part ' + x.page : 'Page ' + x.page,
                  onclick: function (e) {
                    e.preventDefault();
                    siOpen(d.s, x.page, q);
                  },
                }),
                h('div', { class: 'small mute' }, sqMark(x.why, terms)),
              );
            }),
          ),
        );
      }),
    ),
  );
}
wrapView('search', function (root) {
  var inp = root.querySelector('#srchq');
  if (!inp) return root;
  var box = h('div', { id: 'sqInside' }),
    wait = 0,
    run = function () {
      var mine = ++SI.run,
        q = SQ.q;
      if (SQ.mode !== 'exact') {
        root.classList.remove('sihas');
        return box.replaceChildren();
      }
      siSearch(q).then(function (r) {
        if (mine !== SI.run) return;
        siDraw(box, r, q);
        /* "No matches" above would be wrong while there are matches in here */
        root.classList.toggle('sihas', !!box.querySelector('.sidoc'));
      });
    },
    soon = function () {
      clearTimeout(wait);
      wait = setTimeout(run, 150);
    };
  root.append(box);
  inp.addEventListener('input', soon);
  root.addEventListener('change', soon);
  if (SQ.q.trim()) run();
  return root;
});

/* ---------- the words of a link ---------- */
function siKeep(s, d, f) {
  var ch = rdChunks(d),
    was = (s.file && s.file.chunks) | 0,
    ops = [
      opUpd('sources', s, {
        file: Object.assign({ pages: d.pages.length, unit: d.unit, chunks: ch.length, kept: now() }, f),
      }),
    ],
    old = [];
  for (var i = 0; i < Math.max(was, ch.length); i++) old.push(rdTextPath(s.topic, s.id, i));
  /* what is there now is read first, so Undo can put it back */
  return Promise.all(
    old.map(function (p) {
      return SH.raw.doc(p).get();
    }),
  )
    .then(function (sns) {
      sns.forEach(function (sn, i) {
        var had = sn && sn.exists ? sn.data() : null,
          back = had ? { set: old[i], data: had } : { del: old[i] };
        if (ch[i])
          ops.push({
            set: old[i],
            data: opCheck('doctexts', {
              topic: s.topic,
              src: s.id,
              part: i,
              text: ch[i].join(RD_SEP),
              updatedAt: now(),
              rev: ((had && had.rev) || 0) + 1,
            }),
            undo: back,
          });
        else if (had) ops.push({ del: old[i], undo: back });
      });
      return runOps(ops, 'Words added for Search');
    })
    .then(function (log) {
      delete RD.cache[s.id];
      render();
      toastUndo('Search now looks inside "' + trunc(s.title || s.url, 60) + '".', function () {
        return undoOps(log).then(function () {
          delete RD.cache[s.id];
          toast('Undone.');
        });
      });
    });
}
function siForm(s) {
  var file = h('input', { type: 'file', accept: RD_ACCEPT, id: 'siFile', 'aria-label': 'File' }),
    text = h('textarea', { rows: 8, id: 'siText', 'aria-label': 'Words', placeholder: 'Or paste the words here' }),
    err = h('p', { class: 'ferr', role: 'alert' }),
    save_ = function () {
      var f = file.files && file.files[0],
        job;
      err.textContent = '';
      if (f && f.size > RD_MAX) return (err.textContent = 'That file is over 32 MB.');
      if (f)
        job = f.arrayBuffer().then(function (ab) {
          return rdRead(new Uint8Array(ab), rdKind(f.name, f.type)).then(function (d) {
            return siKeep(s, d, { name: trunc(f.name, 200), kind: rdKind(f.name, f.type), bytes: f.size });
          });
        });
      else if (text.value.trim())
        job = rdRead(new TextEncoder().encode(text.value), 'text').then(function (d) {
          return siKeep(s, d, { name: 'Pasted words', kind: 'text', bytes: text.value.length });
        });
      else return (err.textContent = 'Choose a file or paste the words first.');
      job.then(
        function () {
          dlg.close();
        },
        function (e) {
          err.textContent = (e && e.message) || 'The words could not be kept.';
        },
      );
    };
  modal(
    'Words of ' + trunc(s.title || s.url, 60),
    h(
      'div',
      { class: 'frm' },
      h('p', {
        class: 'small',
        text: 'This app cannot open the link itself. Open it, then download it as a file or copy its words. They stay in this workspace and do not follow later changes to the link.',
      }),
      h('div', { class: 'fld' }, file),
      h('div', { class: 'fld' }, text),
      err,
      h(
        'div',
        { class: 'frow' },
        h('button', { type: 'button', class: 'btn primary', id: 'siSave', text: 'Keep the words', onclick: save_ }),
      ),
    ),
  );
}
(function () {
  var links = linksSec;
  linksSec = function () {
    var root = links.apply(this, arguments),
      ls = SR.filter(function (x) {
        return x.how === 'linked' || isClaudeUrl(x.url);
      });
    root.querySelectorAll('ul.navl > li').forEach(function (li, i) {
      var s = ls[i],
        has = s && s.file && s.file.chunks;
      if (!s) return;
      li.append(
        h(
          'div',
          { class: 'small mute siwords', 'data-src': s.id },
          has
            ? 'Search looks inside, as it was on ' + fmtWhen(s.file.kept).slice(0, 10) + '. '
            : 'Search sees only the title and address. ',
          btn(has ? 'Refresh its words' : 'Add its words', function () {
            siForm(s);
          }),
        ),
      );
    });
    return root;
  };
})();
