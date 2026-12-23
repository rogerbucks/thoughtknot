/* A highlighter stroke over a note's words becomes part of the words as soon as it is drawn (spec/14). So it can never
   come apart from them. One that covers no word stays ink. So does every stroke that was there already. The eraser
   takes a mark away again, word by word. */
var INKE = { run: Promise.resolve(), left: 0 };

/* what a new stroke changes in a note: {id, f}, or null when it stays ink */
function inkEmbeds(o) {
  if (!o.hl) return null;
  if (!o.at) return inkMarks([o], { cid: o.container || 'main', filter: {} });
  var n = o.at.k === 'words' && o.at.how === 'mark' && recNow('boardels', o.at.id),
    f = n && n.type === 'note' && inkMarkedText(n, [o]);
  return f ? { id: n.id, f: f } : null;
}
/* waits for the store to send the note back, so the next stroke starts from what this one wrote */
function inkEmbedSeen(id, text) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      var n = recNow('boardels', id);
      if (!n || n.text === text || now() - t0 > CVM.wait) ok();
      else setTimeout(look, 30);
    })();
  });
}
/* Writes the mark. The stroke stays in sight until then. When it can't be written, the stroke is saved as ink. */
function inkEmbed(o, loose) {
  var job = INKE.run.then(function () {
    var m = inkEmbeds(o);
    if (!m) return loose();
    return elRun(function () {
      return [opUpd('boardels', recNow('boardels', m.id), m.f)];
    }, 'Highlight').then(function (log) {
      return inkEmbedSeen(m.id, m.f.text).then(function () {
        delete INK_WAIT[o.id];
        render();
        return log;
      });
    }, loose);
  });
  INKE.left++;
  INKE.run = job
    .catch(function () {})
    .then(function () {
      INKE.left--;
    });
  INK_WAIT[o.id] = { o: o, p: job };
  return job;
}
(function () {
  var save = inkSaveNew;
  inkSaveNew = function (o, n) {
    if (n || !inkEmbeds(o)) return save.apply(this, arguments);
    return inkEmbed(o, function () {
      delete INK_WAIT[o.id];
      return save(o);
    });
  };
})();

/* ---------- the eraser, over marked words ---------- */
/* the steps that take the marks off the words a rub went over */
function inkUnmarkOps(c, trail, size) {
  if (!trail || !trail.length) return [];
  /* a word at x, w wide, with y half way up: rubbed when the eraser went through it, or over its middle */
  var hit = function (x, y, w) {
    var mid = { x: x + w / 2, y: y },
      in_ = Math.min(8, w / 2);
    return trail.some(function (q, i) {
      var p = trail[i - 1] || q;
      return (
        inkSegDist(p, q, { x: x + in_, y: y }, { x: x + w - in_, y: y }) <= 8 || inkSegDist(p, q, mid, mid) <= size / 2
      );
    });
  };
  var sheet = c.sheet && inkSpotsNow(c.host).by;
  return EL.filter(function (e) {
    return e.type === 'note' && String(e.text).indexOf('==') >= 0 && (sheet ? sheet[e.id] : noteOn(e, c));
  })
    .map(function (e) {
      var got = {},
        n = recNow('boardels', e.id),
        map;
      if (!n) return null;
      if (sheet) {
        var words = inkWordsIn(sheet[e.id]);
        map = markMap(n.text, []);
        words.forEach(function (w, i) {
          if (map && hit(w.r.x, w.r.y + w.r.h / 2, w.r.w)) markQuoted(map, inkQuote(words, i, i + 1), '', got);
        });
      } else {
        var b = boxOf(e.id, c),
          lines = markLines(noteG(b, ''));
        map = markMap(n.text, lines);
        lines.forEach(function (l) {
          var re = /\S+/g,
            m;
          while ((m = re.exec(l.text)))
            if (hit(b.x + l.x + textW(l.text.slice(0, m.index), 13), b.y + l.y - 5, textW(m[0], 13)))
              l.at.slice(m.index, m.index + m[0].length).forEach(function (k) {
                if (k >= 0) got[k] = '';
              });
        });
      }
      Object.keys(got).forEach(function (k) {
        if (map.at[k].m < 0) delete got[k];
      });
      var f = markFields(n, map, got);
      return f && opUpd('boardels', n, f);
    })
    .filter(Boolean);
}

/* ---------- the colour of each mark in the other views ---------- */
(function () {
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments),
      by = new Map();
    document.querySelectorAll('#view [data-id] mark:not(.rdm)').forEach(function (m) {
      var el = m.closest('[data-id]');
      by.set(el, (by.get(el) || []).concat(m));
    });
    by.forEach(function (list, el) {
      var n = recNow('boardels', el.dataset.id);
      if (!n || n.type !== 'note' || !n.mkc) return;
      markHues(
        n,
        list.map(function (m) {
          return m.textContent;
        }),
      ).forEach(function (hex, i) {
        list[i].style.background = 'color-mix(in srgb, ' + hex + ' 45%, #FFFFFF)';
      });
    });
    return r;
  };
})();
