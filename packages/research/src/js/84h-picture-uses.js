/* ---------- using what a picture holds (spec/22) ---------- */
/* Two buttons beside a finding. The words found can become the picture's description. The data found can become notes, one
   for each line. Both do it at once, with Undo. A note made here is not checked, and says which picture it came from. */
var IAU = { alt: 1000, kind: 'term' };

function iaAltBox() {
  return dlg.open ? dlg.querySelector('.imgfocus textarea[aria-label="Description (alt text)"]') : null;
}
/* The words go after a description that is there already: they never replace what the person wrote, typed just now or saved. */
function iaDescribe(m) {
  var box = iaAltBox(),
    typed = (box ? box.value : m.alt || '').trim(),
    was = m.alt || '',
    words = iaValText((m.props || {}).text)
      .replace(/\s+/g, ' ')
      .trim();
  if (!words) return Promise.resolve();
  if (sqFold(typed).indexOf(sqFold(words)) >= 0) {
    toast('The description has these words already.');
    return Promise.resolve();
  }
  var next = trunc(typed ? typed + (/[.!?:]$/.test(typed) ? ' ' : '. ') + 'It says: ' + words : words, IAU.alt),
    show = function (v) {
      var b = iaAltBox();
      if (b) b.value = v;
    };
  return patch('boardels', m.id, { alt: next }).then(function () {
    show(next);
    bev('You described the picture "' + imgLabel(m) + '" with the words in it');
    iaUndoable(m.id, typed ? 'Words added to the description.' : 'The words are now the description.', function () {
      return patch('boardels', m.id, { alt: was }).then(function () {
        show(typed);
      });
    });
    iaRefresh(m.id);
  });
}
/* "Revenue 2025: 4.2" is a name and a value. A line with no such split is a name alone. */
function iaFact(line) {
  var t = String(line || '').trim(),
    cut = /^(.{2,160}?)\s*(?::\s|=)\s*(.+)$/.exec(t);
  return cut ? { name: cut[1].trim(), value: propVal(cut[2].trim()), line: t } : { name: trunc(t, 200), line: t };
}
/* the notes to make, and the lines whose name a note here already has */
function iaFacts(m) {
  var out = { add: [], here: [] },
    seen = {};
  arr((m.props || {}).data).forEach(function (line) {
    var f = iaFact(line);
    if (!f.name) return;
    /* one label with two values, as in a table: the whole line is the name */
    if (seen[normKey(f.name)]) f = { name: trunc(f.line, 200), line: f.line };
    if (seen[normKey(f.name)]) return;
    seen[normKey(f.name)] = 1;
    if (findItem(f.name) || matchItem({ name: f.name })) out.here.push(f);
    else out.add.push(f);
  });
  return out;
}
/* A free column for n notes: under the picture, or beside that when something is there. Null when no column near is free. */
function iaColumn(m, c, n) {
  var gap = 24,
    top = (+m.y || 0) + imgH(m) + gap,
    tall = n * (NH + gap),
    boxes = allBoxes(null, c).filter(Boolean);
  for (var k = 0; k < 8; k++) {
    var x = (+m.x || 0) + k * (NW + gap);
    var hit = boxes.some(function (b) {
      return b.x < x + NW + gap && b.x + b.w + gap > x && b.y < top + tall && b.y + b.h + gap > top;
    });
    if (!hit) return { x: x, y: top, step: NH + gap };
  }
  return null;
}
function iaMakeNotes(m) {
  var got = iaFacts(m),
    info = iaInfo(m, 'data') || {},
    src = info.by === 'you' ? 'you' : 'claude',
    c = { cid: m.container || 'main', filter: {} },
    near = { x: +m.x || 0, y: +m.y || 0, w: imgW(m), h: imgH(m), o: m },
    held = vpHeldRec('boardels', m, vpHeldIds()),
    kept = got.here.length
      ? ' Already here: ' +
        got.here
          .map(function (f) {
            return f.name;
          })
          .join(', ') +
        '.'
      : '',
    taken = {},
    col = iaColumn(m, c, got.add.length),
    ops = [];
  if (!got.add.length) {
    toast(got.here.length ? 'Every line is a note already.' : 'There is no data to make notes from.');
    return Promise.resolve();
  }
  got.add.forEach(function (f, n) {
    var id = uid(),
      p = col ? { x: col.x, y: col.y + n * col.step } : freeSlot(allBoxes(null, c), near),
      rec = {
        topic: T.id,
        kind: IAU.kind,
        ref: nextRef(IAU.kind, taken),
        name: f.name,
        code: '',
        owner: '',
        version: '',
        asOf: '',
        url: imgSafeUrl(m.url).indexOf('https://') === 0 ? m.url : '',
        impact: 'Medium',
        status: 'not checked',
        key: false,
        own: false,
        note: 'Read from the picture \u201c' + imgLabel(m) + '\u201d: ' + f.line,
        definition: '',
        aka: [],
        f: {},
        props: f.value == null || f.value === '' ? {} : { value: f.value },
        by: src,
        fromImage: m.id,
        createdAt: now(),
      };
    /* a picture held back from Obsidian passes that on to what is read from it */
    if (held) rec.obsidian = { at: now(), fields: ['name', 'note'] };
    reserve(c, p, NW, NH);
    ops.push(
      opNew('items', T.id, id, rec),
      opNew('layout', T.id, lkey(id, c), { topic: T.id, item: id, container: c.cid, x: p.x, y: p.y, by: 'auto' }),
    );
  });
  var n = got.add.length,
    label = n + (n === 1 ? ' note' : ' notes') + ' made from a picture',
    run = function () {
      return runOps(ops, label);
    };
  return (src === 'claude' ? asSrc('ai', run) : run()).then(function (log) {
    bev(
      'You made ' +
        label +
        ' "' +
        imgLabel(m) +
        '": ' +
        got.add
          .map(function (f) {
            return f.name;
          })
          .join(', '),
    );
    iaUndoable(m.id, label + ', not checked.' + kept, function () {
      return undoOps(log);
    });
    iaRefresh(m.id);
  });
}
/* the buttons for one finding, after Confirm, Edit and Remove (84) */
function iaUses(m, k) {
  var now_ = function () {
    return imgById(m.id) || m;
  };
  if (k === 'text')
    return [
      {
        label: m.alt ? 'Add to description' : 'Use as description',
        run: guard(function () {
          return iaDescribe(now_());
        }),
      },
    ];
  if (k === 'data')
    return [
      {
        label: 'Make notes',
        run: guard(function () {
          return iaMakeNotes(now_());
        }),
      },
    ];
  return [];
}
