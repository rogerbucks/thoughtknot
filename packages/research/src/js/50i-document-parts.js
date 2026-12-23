/* ---------- what an element holds, in Document and Slides (spec/41, spec/53) ----------
   That is a table, a checklist, card fields, text, or parts (spec/36). Document and Slides show them in full under
   the element, in its own order. A part on the same canvas as its parent is shown once, inside the parent.
   In Document a step can be ticked. A slide shows the same things to read only.
   o.live means Document. o.may says which records may be shown, for a file or for Claude. o.skip names those that are
   shown another way. */
function prtRec(id, o) {
  var r = o.skip && o.skip[id] ? null : partRec(id);
  return r && (!o.may || o.may(r)) ? r : null;
}
/* the elements of a list whose parent is not in it, or is hidden */
function prtTop(list) {
  var here = {};
  list.forEach(function (e) {
    here[e.id] = 1;
  });
  return list.filter(function (e) {
    return !elmParents(e.id).some(function (p) {
      return here[p];
    });
  });
}
function prtValue(col, v) {
  if (v == null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (col.type === 'percent') return v + '%';
  var i = col.type === 'item' && itemById(v);
  return i ? nameCode(i) : String(v);
}
/* a table to read, its totals as the last row */
function prtTable(id, o) {
  var cols = tblCols(id),
    hcol = !!tblOf(id).table.hcol,
    all = tblRows(id),
    rows = all.filter(function (r) {
      return prtRec(r.id, o);
    }),
    foot = rows.length === all.length && rows.length ? tblFoot(id) : null,
    head = cols.map(function (c) {
      return h('th', { scope: 'col', text: c.label });
    });
  var body = rows.map(function (r) {
    return h(
      'tr',
      null,
      cols.map(function (c, i) {
        var t = prtValue(c, r.cells[c.id]);
        return hcol && !i ? h('th', { scope: 'row', text: t }) : h('td', { text: t });
      }),
    );
  });
  if (foot) body = body.concat([].slice.call(foot.querySelectorAll('tr')));
  var t = h('table', { class: 'tk-parttable' }, h('thead', null, h('tr', null, head)), h('tbody', null, body));
  return o.live ? scrolls(h('div', { class: 'scroll' }, t), 'Table') : t;
}
function prtSteps(id, o) {
  if (o.live && canChange(T)) return clList(id);
  return h(
    'ul',
    { class: 'tk-partsteps' },
    clSteps(id)
      .filter(function (x) {
        return prtRec(x.id, o);
      })
      .map(function (x) {
        return h('li', { text: (x.done ? '\u2611 ' : '\u2610 ') + x.text });
      }),
  );
}
/* one part: its words, then what it holds itself */
function prtOne(r, o, depth) {
  var type = o.live && canChange(T),
    words = r.kind
      ? [type ? docItemWords(r, 'name') : nameCode(r), ' ', pill(r.status || 'not checked')]
      : type && String(r.text || '').trim()
        ? [docNoteWords(r)]
        : [].slice.call(mdDom(String(r.text || '')).childNodes);
  if (r.kind && r.definition) words.push(type ? docItemWords(r, 'definition') : h('p', { text: r.definition }));
  return words.concat(prtOf(r, o, depth + 1));
}
/* How a kind of piece is drawn, for the pieces that are pictures: 89zzp and 89zzw add theirs. */
var PRT_DRAW = {};
/* a picture or a sketch inside an element, with its words under it */
function prtPic(b, said) {
  return h(
    'figure',
    { class: 'tk-partpic' },
    slpMark(PRT_DRAW[b.t](b), b.t === 'image' && b),
    h('figcaption', { class: 'small mute', text: said }),
  );
}
function prtImage(e) {
  var w = Math.max(200, imgW(e) * 2),
    hh = Math.round(w / imgAspect(e)),
    name = e.alt || imgLabel(e),
    pic = s('svg', { viewBox: '0 0 ' + w + ' ' + hh, role: 'img', 'aria-label': name }, imgPic(e, w, hh));
  return h(
    'figure',
    { class: 'tk-partpic' },
    slpMark(pic, e),
    h('figcaption', { class: 'small mute', text: 'Picture: ' + name }),
  );
}
/* a picture as a piece; `say` is what it is called where only words can go, in a file or for Claude */
function sldPic(el, pic, say) {
  sldShape(pic);
  return { id: el.id, of: el.id, pic: true, say: say, node: h('figure', null, pic) };
}
/* The styles size a picture by its shape. A slide is white in dark mode too, so its ink keeps its own colours. */
function sldShape(pic) {
  var box = (pic.getAttribute('viewBox') || '').split(' '),
    w = +box[2] || +pic.getAttribute('width') || 3,
    hh = +box[3] || +pic.getAttribute('height') || 2;
  pic.classList.remove('inksheet', 'inksmall');
  pic.style.setProperty('--ar', w / hh);
  pic.style.maxWidth = '';
}
/* what a drawing (89zzo) is for and why it was made, as paragraphs */
function drawnSaid(i) {
  var f = i.f || {},
    say = function (name, words) {
      return words ? [h('p', null, h('b', { text: name + ': ' }), words)] : [];
    };
  return say('For', f.intent).concat(say('Why', f.why));
}
/* a slide shows a drawing beside its name, its intent and its reason */
function sldDrawn(i) {
  var list = inkIsDrawing(i) ? inkStrokesOf(i.id) : [];
  if (!list.length) return [];
  return drawnSaid(i)
    .map(function (n, k) {
      return { id: i.id, of: i.id + ':said' + k, node: n };
    })
    .concat(sldPic(i, inkThumb(inkFramed(list), 480, 240), 'Drawing: ' + i.name));
}
/* the blocks of a card in its own order; `used` collects the parts they name */
function prtBody(r, o, depth, used) {
  var out = [];
  nkOrder(r, cardBody(r.id)).forEach(function (b) {
    if (b.t === 'heading') return out.push(h(b.level === 1 ? 'h4' : 'h5', { text: b.text }));
    /* text, and any other kind of piece as its words, with what is known about them */
    if (b.t === 'text' || CARD_KINDS[b.t]) {
      var said = cardWords(b, b.t === 'text' ? b.text : CARD_KINDS[b.t].text(b));
      if (PRT_DRAW[b.t]) return out.push(prtPic(b, said));
      if (b.t === 'text' && o.live && canChange(T) && said === b.text) return out.push(docPieceWords(r.id, b));
      return (out = out.concat([].slice.call(mdDom(said).childNodes)));
    }
    if (b.t === 'el') {
      used[b.e] = 1;
      var e = prtRec(b.e, o);
      return e && (out = out.concat(prtOne(e, o, depth)));
    }
    var f = cardField(r, b.f),
      v = f ? cardValue(r, f) : '';
    if (v === '') return;
    if (f.id === CARD_NOTE) return (out = out.concat([].slice.call(mdDom(v).childNodes)));
    var line = h('p', null, h('b', { text: f.label + ': ' }));
    if (f.type !== 'long') line.append(prtValue(f, v));
    out.push(line);
    if (f.type === 'long') out = out.concat([].slice.call(mdDom(String(v)).childNodes));
  });
  return out;
}
/* everything an element holds under its own words, as nodes in reading order */
function prtOf(r, o, depth) {
  o = o || {};
  depth = depth || 0;
  var used = {},
    out = prtBody(r, o, depth, used),
    table = tblOf(r.id),
    list = !table && clOf(r.id);
  if (table) out.push(prtTable(r.id, o));
  if (list) out.push(prtSteps(r.id, o));
  if (table || list || depth > 5) return out;
  var kids = elmKids(r.id)
    .map(function (id) {
      return used[id] ? null : prtRec(id, o);
    })
    .filter(Boolean);
  if (kids.length)
    out.push(
      h(
        'ul',
        { class: 'tk-parts' },
        kids.map(function (k) {
          return h('li', null, prtOne(k, o, depth));
        }),
      ),
    );
  return out;
}
/* Document: a button that opens the table, the steps or the card, where there is one */
function docPartEdit(r) {
  var open = tblOf(r.id)
    ? ['Edit table', tblOpen]
    : clOf(r.id)
      ? ['Edit steps', clOpen]
      : Array.isArray(r.body) && r.body.length
        ? ['Edit card', cardOpen]
        : null;
  if (!open || !canChange(T)) return null;
  return h('button', {
    type: 'button',
    class: 'btn small ghost tk-docpart',
    text: open[0],
    'aria-label': open[0] + ' of ' + trunc(r.kind ? r.name : noteText(r), 60),
    onclick: function () {
      open[1](r.id);
    },
  });
}
