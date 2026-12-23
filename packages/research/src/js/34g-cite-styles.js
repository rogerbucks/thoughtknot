/* ---------- the citation styles (spec/33). ----------
   Each is [id, name, how]. how.num numbers the references in the order they are first cited. how.short is the mark in
   the text, by author. how.fn puts each citation in a footnote, and how.note is its own form of a reference there.
   how.ref writes one reference. The first id of each kind is the one people saved before there were more. */
var CITE_STYLES = [
  ['numbered', 'IEEE, numbered [1]', { num: true, ref: ctIeee }],
  ['vancouver', 'Vancouver, numbered (1)', { num: true, round: true, ref: ctVancouver }],
  ['author-date', 'APA 7 (Smith & Jones, 2024)', { short: ctShort, ref: ctApa }],
  ['harvard', 'Harvard (Smith and Jones, 2024)', { short: ctHarvardShort, ref: ctHarvard }],
  ['chicago', 'Chicago author-date (Smith and Jones 2024)', { short: ctChicagoShort, ref: ctChicago }],
  ['mla', 'MLA 9 (Smith and Jones)', { short: ctMlaShort, ref: ctMla, titles: true }],
  ['footnotes', 'IEEE footnotes', { fn: true, ref: ctIeee }],
  ['chicago-notes', 'Chicago footnotes', { fn: true, ref: ctChicagoBib, note: ctChicagoNote }],
  ['none', 'None', null],
];
/* a style asked for once, in place of the person's own */
var CITE_AS = '';
function citeWay(id) {
  var x = CITE_STYLES.filter(function (c) {
    return c[0] === id;
  })[0];
  return x ? x[2] : CITE_STYLES[0][2];
}
/* The mark of each reference. Two that would read the same get a letter after the year, in the mark and in the
   reference. A style without a year tells them apart by their titles. */
function citeLabels(refs, way) {
  var seen = {};
  refs.forEach(function (r) {
    r.label = way.short(r.s);
    (seen[r.label] = seen[r.label] || []).push(r);
  });
  Object.keys(seen).forEach(function (l) {
    var g = seen[l];
    if (g.length < 2) return;
    /* the letters follow the reference list, which goes by the alphabet */
    g.slice()
      .sort(function (a, b) {
        return ctTitle(a.s).localeCompare(ctTitle(b.s));
      })
      .forEach(function (r, i) {
        if (way.titles) return (r.label = ctAuthors(r.s).length ? l + ', ' + ctQuoted(trunc(ctTitle(r.s), 40)) : l);
        r.letter = ctLetter(i);
        r.label = way.short(r.s, r.letter);
      });
  });
}
/* a to z, then aa, ab */
function ctLetter(i) {
  return (i > 25 ? ctLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(97 + (i % 26));
}

/* ---------- the pieces of a reference ---------- */
function ctYearOr(s, none, letter) {
  var y = ctYear(s);
  return y ? y + (letter || '') : none + (letter ? '-' + letter : '');
}
function ctQuoted(t) {
  return '\u201c' + t + '\u201d';
}
function ctStop(t) {
  return /[.?!]$/.test(t) ? t : t + '.';
}
/* a title in quotation marks, with its stop inside them */
function ctQuotedStop(t, mark) {
  return ctQuoted(/[.?!]$/.test(t) ? t : t + mark);
}
var CT_MONTHS = 'January February March April May June July August September October November December'.split(' ');
/* {y, m, d} of a day written 2024-02-26, 2024-02 or 2024; null when it has no year */
function ctDay(v) {
  if (typeof v === 'number') v = new Date(v).toISOString();
  var m = /(\d{4})(?:-(\d\d)(?:-(\d\d))?)?/.exec(str(v));
  return m && { y: m[1], m: CT_MONTHS[m[2] - 1] || '', d: +m[3] || '' };
}
function ctDayText(v, shape) {
  var x = ctDay(v);
  if (!x) return '';
  /* May, June and July stay whole in MLA */
  var short = x.m.length > 4 ? x.m.slice(0, 3) + (shape === 'mla' ? '.' : '') : x.m;
  if (shape === 'mla' && x.m === 'September') short = 'Sept.';
  if (shape === 'nlm') return [x.y, x.m.slice(0, 3), x.m && x.d].filter(Boolean).join(' ');
  if (shape === 'us') return x.m ? x.m + (x.d ? ' ' + x.d + ',' : '') + ' ' + x.y : x.y;
  return [x.m && x.d, shape === 'mla' ? short : x.m, x.y].filter(Boolean).join(' ');
}
/* the date a source came out, and the day it was last seen */
function ctOut(s) {
  return s.published || s.date;
}
function ctFrom(s) {
  return str(s.owner || s.publisher);
}
function ctGiven(a) {
  return a.literal || (a.given ? a.given + ' ' : '') + a.family;
}
function ctTurned(a) {
  return a.literal || a.family + (a.given ? ', ' + a.given : '');
}
function ctAnd(list, and, comma) {
  if (list.length < 2) return list[0] || '';
  return list.slice(0, -1).join(', ') + (comma ? ',' : '') + ' ' + and + ' ' + list[list.length - 1];
}
/* a publisher that is also the author is not said twice */
function ctPublisher(s) {
  var c = ctFrom(s),
    au = ctAuthors(s);
  return au.length === 1 && [ctGiven(au[0]), ctTurned(au[0])].indexOf(c) >= 0 ? '' : c;
}
function ctNames(s) {
  return ctAuthors(s).map(function (a) {
    return a.family || a.literal;
  });
}
/* who a mark in the text names: up to `most` authors, else the first and "et al.", else the publisher or title */
function ctWho(s, most, and, comma) {
  var n = ctNames(s);
  if (n.length > most) return n[0] + ' et al.';
  return n.length ? ctAnd(n, and, comma && n.length > 2) : '';
}

/* ---------- Vancouver: Citing Medicine, the style guide of the US National Library of Medicine ---------- */
function ctVancouver(s) {
  var au = ctAuthors(s).map(function (a) {
      return (
        a.literal ||
        (
          a.family +
          ' ' +
          ctInitials(a.given)
            .replace(/[^\p{L}]/gu, '')
            .slice(0, 2)
        ).trim()
      );
    }),
    seen = ctDayText(s.seenAt, 'nlm'),
    c = ctPublisher(s),
    y = ctDayText(ctOut(s), 'nlm') || '[date unknown]';
  if (au.length > 6) au = au.slice(0, 6).concat('et al');
  return (
    (au.length ? ctStop(au.join(', ')) + ' ' : '') +
    ctTitle(s).replace(/\.$/, '') +
    ' [Internet]. ' +
    (c ? c + '; ' : '') +
    y +
    (seen ? ' [cited ' + seen + ']' : '') +
    '. Available from: ' +
    ctLink(s) +
    ctFlags(s)
  );
}

/* ---------- Harvard, as Cite Them Right gives it ---------- */
function ctHarvardShort(s, letter) {
  return (ctWho(s, 3, 'and') || ctFrom(s) || trunc(ctTitle(s), 40)) + ', ' + ctYearOr(s, 'no date', letter);
}
function ctHarvard(s, letter) {
  var au = ctAuthors(s).map(function (a) {
      return a.literal || a.family + (a.given ? ', ' + ctInitials(a.given).replace(/ /g, '') : '');
    }),
    who = ctAnd(au, 'and') || ctFrom(s),
    y = '(' + ctYearOr(s, 'no date', letter) + ')',
    c = au.length ? ctPublisher(s) : '',
    seen = ctDayText(s.seenAt, 'uk');
  return (
    (who ? who + ' ' + y + ' ' + ctStop(ctTitle(s)) : ctTitle(s) + ' ' + y + '.') +
    (c ? ' ' + ctStop(c) : '') +
    ' Available at: ' +
    ctLink(s) +
    (seen ? ' (Accessed: ' + seen + ')' : '') +
    '.' +
    ctFlags(s)
  );
}

/* ---------- Chicago, 18th edition ---------- */
function ctChicagoShort(s, letter) {
  return (ctWho(s, 2, 'and') || ctFrom(s) || ctQuoted(trunc(ctTitle(s), 40))) + ' ' + ctYearOr(s, 'n.d.', letter);
}
/* up to six authors, else the first three */
function ctChicagoWho(s) {
  var au = ctAuthors(s).map(function (a, i) {
    return i ? ctGiven(a) : ctTurned(a);
  });
  return au.length > 6 ? au.slice(0, 3).join(', ') + ', et al.' : ctAnd(au, 'and', true);
}
/* a source with no date says when it was last seen */
function ctChicagoSeen(s) {
  var seen = !ctYear(s) && ctDayText(s.seenAt, 'us');
  return seen ? 'Accessed ' + seen : '';
}
function ctParts(list, s) {
  return (
    list
      .filter(Boolean)
      .map(function (x) {
        return /[.?!]\u201d?$/.test(x) ? x : x + '.';
      })
      .join(' ') + ctFlags(s)
  );
}
function ctChicago(s, letter) {
  var who = ctChicagoWho(s) || ctFrom(s),
    y = ctYearOr(s, 'n.d.', letter),
    title = ctQuotedStop(ctTitle(s), '.'),
    c = ctChicagoWho(s) ? ctPublisher(s) : '';
  return ctParts((who ? [who, y, title] : [title, y]).concat(c, ctChicagoSeen(s), ctLink(s)), s);
}
function ctChicagoBib(s) {
  var c = ctPublisher(s),
    day = ctDayText(ctOut(s), 'us');
  return ctParts(
    [ctChicagoWho(s), ctQuotedStop(ctTitle(s), '.'), [c, day].filter(Boolean).join(', '), ctChicagoSeen(s), ctLink(s)],
    s,
  );
}
function ctChicagoNote(s) {
  var au = ctAuthors(s).map(ctGiven),
    who = au.length > 2 ? au[0] + ' et al.' : ctAnd(au, 'and'),
    seen = ctChicagoSeen(s);
  return (
    (who ? who + ', ' : '') +
    ctQuotedStop(ctTitle(s), ',') +
    ' ' +
    [ctPublisher(s), ctDayText(ctOut(s), 'us'), seen && seen.replace(/^A/, 'a'), ctLink(s)].filter(Boolean).join(', ') +
    '.' +
    ctFlags(s)
  );
}

/* ---------- MLA, 9th edition ---------- */
function ctMlaShort(s) {
  return ctWho(s, 2, 'and') || ctQuoted(trunc(ctTitle(s), 40));
}
function ctMla(s) {
  var au = ctAuthors(s),
    who =
      au.length > 2
        ? ctTurned(au[0]) + ', et al.'
        : au.length > 1
          ? ctTurned(au[0]) + ', and ' + ctGiven(au[1])
          : au.map(ctTurned)[0],
    seen = ctDayText(s.seenAt, 'mla'),
    where = [ctPublisher(s), ctDayText(ctOut(s), 'mla'), ctLink(s)].filter(Boolean).join(', ');
  return ctParts([who, ctQuotedStop(ctTitle(s), '.'), where, seen && 'Accessed ' + seen], s);
}

/* ---------- the references of one export, and of what is picked ---------- */
/* Built as the export is, so it holds only what may leave the app. A person who shows no citations still gets them. */
function citeRefs(scope) {
  CITE_AS = citeStyle() === 'none' ? 'numbered' : citeStyle();
  try {
    var c = citeInfo(xBlocks(scope));
  } finally {
    CITE_AS = '';
  }
  return c
    ? c.list.map(function (n) {
        return c.refs[n - 1];
      })
    : [];
}
function citeText(scope) {
  var way = citeWay(citeStyle()) || CITE_STYLES[0][2];
  return citeRefs(scope)
    .map(function (r) {
      return (way.num ? (way.round ? r.n + '. ' : '[' + r.n + '] ') : '') + r.text;
    })
    .join('\n');
}
function citeCopy(scope) {
  var n = citeRefs(scope).length;
  xCopyBox(citeText(scope), n ? nOf(n, 'reference', 'references') + ' in the style you chose.' : 'No sources yet.');
}

/* ---------- a selection as something to export ---------- */
/* what is picked, groups opened up: items, notes and pictures. A part comes with the note that holds it. */
function xPicked(ids) {
  var all = cvWithin(ids),
    has = function (e) {
      return all.indexOf(e.id) >= 0;
    },
    notes = EL.filter(function (e) {
      return e.type === 'note' && has(e);
    }),
    by = function (a, b) {
      return all.indexOf(a.id) - all.indexOf(b.id);
    };
  return { items: I.filter(has).sort(by), notes: notes.sort(by), pics: EL.filter(isImg).filter(has).sort(by) };
}
/* named by its first element that may leave the app */
function xPickedName(ids) {
  var p = xPicked(ids),
    held = vpHeldIds(),
    all = p.items.concat(p.notes, p.pics).filter(function (e) {
      return sldMayLeave(e) && !derHeld(e) && !vpHeldRec(e.kind ? 'items' : 'boardels', e, held);
    }),
    e = all[0];
  if (!e) return 'Selection';
  return (
    trunc(e.kind ? e.name : isImg(e) ? imgLabel(e) : noteText(e), 60) +
    (all.length > 1 ? ' and ' + (all.length - 1) + ' more' : '')
  );
}
(function () {
  var acts = cvManyActs;
  cvManyActs = function (ids) {
    var out = acts.apply(this, arguments),
      at = out.findIndex(function (a) {
        return a.id === 'ask';
      });
    out.splice(at < 0 ? out.length : at, 0, {
      id: 'export',
      icon: 'export',
      label: 'Export or cite',
      run: function () {
        exportDialog({ kind: 'selection', ids: ids.slice() });
      },
    });
    return out;
  };
})();
