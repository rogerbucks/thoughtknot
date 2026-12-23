/* Photos and files in a note (spec/47). A picture is kept as pictures on a canvas are (42). A document the Reader can
   open is added there once, and the note points at it. So its text is kept and searched in one place. */
var PZF = { max: 10, warned: 0 };
LONG_FIELDS.svg = 1;

cardKind('image', {
  check: function (b) {
    var has = (typeof b.asset === 'string' && b.asset) || (typeof b.svg === 'string' && b.svg);
    if (!has || (b.src && !imgSafeUrl(b.src))) throw IntegrityError('A picture has its own stored file.');
    if (typeof (b.name || '') !== 'string' || typeof (b.alt || '') !== 'string')
      throw IntegrityError('A picture has a name in words.');
    nkCheckOn(b.on);
  },
  text: function (b) {
    return 'Picture: ' + [b.name || 'no name', b.alt].filter(Boolean).join('. ');
  },
  edit: function (b) {
    return h('p', { class: 'tkCardEl', text: CARD_KINDS.image.text(b) });
  },
});
cardKind('file', {
  check: function (b) {
    var has = (typeof b.doc === 'string' && b.doc) || (typeof b.asset === 'string' && b.asset);
    if (!has || (b.src && !imgSafeUrl(b.src))) throw IntegrityError('A file has its own stored copy.');
    if (typeof b.name !== 'string' || !b.name) throw IntegrityError('A file has a name.');
  },
  text: function (b) {
    return 'File: ' + b.name;
  },
  edit: function (b) {
    return h('p', { class: 'tkCardEl', text: CARD_KINDS.file.text(b) });
  },
});

/* ---------- adding ---------- */
/* one file as a piece, not saved yet */
function pzFromFile(f) {
  var name = trunc(String(f.name || 'Pasted picture'), 200),
    base = { at: now(), name: name, bytes: f.size };
  if (/^image\//.test(f.type) || /\.svg$/i.test(name))
    return imgFromFile(f).then(function (o) {
      return Object.assign(base, { t: 'image', alt: '', name: name.replace(/\.[a-z0-9]+$/i, '') }, o);
    });
  if (rdKind(name, f.type))
    return rdAdd(f).then(
      function (id) {
        return Object.assign(base, { t: 'file', doc: id, kind: rdKind(name, f.type) });
      },
      function (e) {
        /* the Reader's own page need not show this again */
        RD.err = '';
        throw e;
      },
    );
  return rdAssets()
    .then(function (A) {
      return A ? A.upload(f) : Promise.reject(new Error('no store'));
    })
    .then(
      function (up) {
        return Object.assign(base, {
          t: 'file',
          asset: up.id,
          src: imgSafeUrl(up.url),
          type: trunc(f.type || '', 100),
        });
      },
      function () {
        throw new Error('This kind of file cannot be kept here. Pictures, PDF, Word, text and web pages can.');
      },
    );
}
/* Adds files in order, as one change with one Undo. A file that fails is named, and the others still go in. */
function pzAddFiles(id, files) {
  if (!npCanEdit() || !files.length) return Promise.resolve();
  if (files.length > PZF.max) {
    npSay('Add up to ' + PZF.max + ' at a time.');
    return Promise.resolve();
  }
  var q = voCue(id),
    made = [],
    bad = [];
  return files
    .reduce(function (job, f) {
      return job
        .then(function () {
          npSay('Adding ' + (f.name || 'the picture') + '\u2026');
          return pzFromFile(f);
        })
        .then(
          function (b) {
            if (q) b.cue = q;
            made.push(b);
          },
          function (e) {
            bad.push((f.name || 'The picture') + ': ' + ((e && e.message) || 'it could not be added'));
          },
        );
    }, Promise.resolve())
    .then(function () {
      if (!made.length) return npSay(bad.join(' '));
      var ids = [],
        what = made.length === 1 ? made[0].name + ' added.' : made.length + ' added.';
      return pzEdit(
        id,
        function (body) {
          made.forEach(function (b) {
            var nid = cardNewId(body);
            ids.push(nid);
            /* on a canvas note, a picture shows on the note itself */
            var on = b.t === 'image' && fcCan(id) ? { on: nkPicEnd(trNote(id), body) } : {};
            body.push(Object.assign({ id: nid }, b, on));
          });
          return body;
        },
        [what].concat(bad).join(' '),
        function (body) {
          return body.filter(function (b) {
            return ids.indexOf(b.id) < 0;
          });
        },
      ).then(function () {
        bev('You added ' + made.length + ' to a note (note ' + id + ')');
      });
    })
    .catch(handleErr);
}
/* the button opens the device's own chooser: the camera and photos on a phone, files on a computer */
function pzChoose(id) {
  var inp = h('input', {
      type: 'file',
      id: 'tkPzFiles',
      multiple: true,
      hidden: true,
      'aria-label': 'Photos or files',
    }),
    was = document.getElementById('tkPzFiles');
  if (was) was.remove();
  inp.addEventListener('change', function () {
    var fs = [].slice.call(inp.files || []);
    inp.remove();
    pzAddFiles(id, fs);
  });
  PZ.el.append(inp);
  inp.click();
}

/* ---------- showing ---------- */
function pzPicture(b) {
  var im = h('img', { class: 'tk-pzpic', src: imgSrc(b), alt: b.alt || b.name || 'Picture', loading: 'lazy' });
  if (b.nw && b.nh) {
    im.width = b.nw;
    im.height = b.nh;
  }
  im.addEventListener('error', function () {
    im.replaceWith(h('p', { class: 'tk-mute', text: 'This picture could not load.' }));
  });
  return im;
}
function pzImage(id, b) {
  var alt = h('input', {
    type: 'text',
    class: 'tk-pzalt',
    'aria-label': 'What the picture shows',
    placeholder: 'What does it show?',
    value: b.alt || '',
    readonly: npCanEdit() ? null : true,
  });
  alt.addEventListener('change', function () {
    pzSet(id, b.id, { alt: trunc(alt.value.trim(), 1000) }, 'Saved.').catch(handleErr);
  });
  var v = {
    el: h('div', { class: 'tk-pzimg' + (b.on && fcCan(id) ? ' tk-pzplaced' : '') }, pzPicture(b), alt),
    side: h('span', { class: 'tk-mute tk-pzfname', text: b.name || '' }),
  };
  v.set = function (nb) {
    if (document.activeElement !== alt) alt.value = nb.alt || '';
    v.el.firstChild.alt = nb.alt || nb.name || 'Picture';
    b = nb;
  };
  return v;
}
function pzBytes(n) {
  return n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1000)) + ' KB';
}
/* Closes the note and opens the document in the Reader. The words being typed are saved by the close. */
function pzOpenDoc(b) {
  dlg.close();
  rdOpen(b.doc);
}
function pzFile(id, b) {
  var src = b.doc ? rdSrc(b.doc) : null,
    href = !b.doc && imgSafeUrl(b.src),
    f = (src && src.file) || {},
    about = [
      b.kind ? { pdf: 'PDF', docx: 'Word', html: 'Web page', text: 'Text' }[b.kind] : '',
      f.pages > 1 ? f.pages + ' ' + (f.unit || 'page') + 's' : '',
      pzBytes(b.bytes),
    ];
  var v = {
    el: h(
      'div',
      { class: 'tk-pzfile' },
      icon('document', 24),
      h(
        'span',
        { class: 'tk-pzfwords' },
        h('b', { text: b.name }),
        h('span', { class: 'tk-mute', text: about.filter(Boolean).join(', ') }),
      ),
      src
        ? tbtn('Read', 'secondary', function () {
            pzOpenDoc(b);
          })
        : null,
      href
        ? h('a', { class: 'tk-btn tk-secondary', href: href, target: '_blank', rel: 'noopener', text: 'Open' })
        : null,
      b.doc && !src
        ? h('span', { class: 'tk-mute', text: 'This document was deleted. The recycle bin keeps it for 30 days.' })
        : null,
    ),
  };
  v.set = function () {};
  return v;
}

/* ---------- on the canvas ---------- */
/* small signs on the note's lower edge say what else it holds */
var PZ_SIGNS = [
  ['voice', 'voice', 'a recording'],
  ['image', 'image', 'a picture'],
  ['file', 'document', 'a file'],
  ['text', 'edit', 'more text'],
  ['sketch', 'draw', 'a sketch'],
];
function pzSigns(n) {
  return PZ_SIGNS.filter(function (x) {
    return n.body.some(function (b) {
      return b.t === x[0] && !b.line && nkLoose(b);
    });
  });
}
function pzMark(b) {
  var list = pzSigns(b.o);
  if (!list.length) return null;
  var g = s(
    'g',
    { class: 'tk-pzmark', transform: 'translate(' + (b.w - list.length * 18 - 14) + ' ' + (b.h - 9) + ')' },
    s(
      'title',
      null,
      'Also holds ' +
        list
          .map(function (x) {
            return x[2];
          })
          .join(', '),
    ),
    s('rect', { x: 0, y: 0, width: list.length * 18 + 6, height: 18, rx: 9 }),
  );
  list.forEach(function (x, i) {
    var ic = icon(x[1], 12);
    ic.setAttribute('x', 6 + i * 18);
    ic.setAttribute('y', 3);
    g.append(ic);
  });
  return g;
}
(function () {
  pieceKind('image', pzImage);
  pieceKind('file', pzFile);
  var name = pzName;
  pzName = function (id, b) {
    return { image: 'Picture', file: 'File' }[b.t] || name.apply(this, arguments);
  };
  var adds = pzAdds;
  pzAdds = function (id) {
    return adds.apply(this, arguments).concat([
      {
        id: 'tkPzAdd',
        icon: 'image',
        label: 'Photo or file',
        short: 'Photo',
        run: function () {
          pzChoose(id);
        },
      },
    ]);
  };
  /* a picture can be pasted, and files dropped, anywhere on the open note */
  var files = function (t) {
    return [].slice.call((t && t.files) || []);
  };
  dlg.addEventListener(
    'paste',
    function (e) {
      var fs = files(e.clipboardData);
      if (!PZ.el || !npOn() || !fs.length) return;
      e.preventDefault();
      e.stopPropagation();
      pzAddFiles(PZ.id, fs);
    },
    true,
  );
  dlg.addEventListener('dragover', function (e) {
    var t = e.dataTransfer;
    if (PZ.el && npOn() && t && [].slice.call(t.types || []).indexOf('Files') >= 0) e.preventDefault();
  });
  dlg.addEventListener(
    'drop',
    function (e) {
      var fs = files(e.dataTransfer);
      if (!PZ.el || !npOn() || !fs.length) return;
      e.preventDefault();
      e.stopPropagation();
      pzAddFiles(PZ.id, fs);
    },
    true,
  );
  var note = noteG;
  noteG = function (b) {
    var g = note.apply(this, arguments);
    if (g && b && b.o && Array.isArray(b.o.body)) g.append(pzMark(b) || '');
    return g;
  };
  var doc = docNote;
  docNote = function (n) {
    var el = doc.apply(this, arguments);
    (Array.isArray(n.body) ? n.body : []).forEach(function (b) {
      if (b.t === 'image') el.querySelector('.tk-doctext').append(pzPicture(b));
    });
    return el;
  };
})();
