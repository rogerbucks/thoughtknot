/* ---------- card body: fields and free notes in any order (spec/36) ----------
 A card is any note or item. Its body is an ordered list of blocks, kept in the card's own record.
 A block is a field, a heading or free text, in any mix and any order. A field block shows a value kept in the
 card's fields, so every view reads that value the same way. Each block has a permanent id, so it can be linked,
 quoted or commented on by its address, card id plus "#" plus block id.
 A heading or text block can become an element of its own when it needs one. It then turns into a part of the card,
 and its block keeps its address and points at that part. */
var CARD = { max: 200, head: 200, text: 20000 };
var CARD_NOTE = '@note';
/* More kinds of block, such as a voice recording. A module adds one with cardKind(name, {check, text, edit}).
 check refuses a bad block before a save. text gives its words. edit draws it in the card editor. */
var CARD_KINDS = {};
function cardKind(t, o) {
  CARD_KINDS[t] = o;
}
/* A block added while talking keeps when: {tl, t}. tl is the recording's block in the same card, so a copy of the
 card keeps its timing, and t is seconds from its start. */
function cardCheckCue(q) {
  if (q == null) return;
  if (typeof q !== 'object' || !/^b[0-9a-z]{1,12}$/.test(q.tl || '') || typeof q.t !== 'number' || !(q.t >= 0))
    throw IntegrityError('A time names its recording and a number of seconds.');
}

/* the field list of a card's kind, plus its general notes */
function cardFields(r) {
  var fs = r && r.kind ? extraFields(r.kind) : [];
  return r && r.kind ? fs.concat([{ id: CARD_NOTE, label: 'Notes', type: 'long' }]) : fs;
}
function cardField(r, fid) {
  return cardFields(r).filter(function (f) {
    return f.id === fid;
  })[0];
}
/* a new block id: b plus up to 12 lowercase letters or digits */
function cardNewId(body) {
  var id;
  do
    id =
      'b' +
      uid()
        .toLowerCase()
        .replace(/[^0-9a-z]/g, '')
        .slice(0, 10);
  while (
    (body || []).some(function (b) {
      return b.id === id;
    })
  );
  return id;
}
/* the default body of a card with no body yet: each field of its kind, in order */
function cardDefault(r) {
  return cardFields(r).map(function (f, i) {
    return { id: 'bf' + i, t: 'field', f: f.id };
  });
}
function cardBody(id) {
  var r = partRec(id);
  if (!r) return [];
  return Array.isArray(r.body) ? r.body : cardDefault(r);
}
/* one block, checked before any save */
function cardCheckBlock(b, seen) {
  if (!b || typeof b !== 'object' || !/^b[0-9a-z]{1,12}$/.test(b.id || '') || seen[b.id])
    throw IntegrityError('Each block needs its own id.');
  seen[b.id] = 1;
  cardCheckCue(b.cue);
  if (b.t === 'heading') {
    if (typeof b.text !== 'string' || b.text.length > CARD.head)
      throw IntegrityError('A heading has up to ' + CARD.head + ' characters.');
    if (b.level !== 1 && b.level !== 2) throw IntegrityError('A heading is level 1 or 2.');
  } else if (b.t === 'text') {
    if (typeof b.text !== 'string' || b.text.length > CARD.text)
      throw IntegrityError('A text block has up to ' + CARD.text + ' characters.');
  } else if (b.t === 'field') {
    if (typeof b.f !== 'string' || !b.f || b.f.length > 60) throw IntegrityError('A field block names its field.');
  } else if (b.t === 'el') {
    if (typeof b.e !== 'string' || !b.e) throw IntegrityError('An element block names its element.');
  } else if (CARD_KINDS[b.t]) CARD_KINDS[b.t].check(b);
  else throw IntegrityError('A block is a field, a heading or text.');
}
gw.guard(function (w) {
  if (w.kind === 'del' || (w.c !== 'items' && w.c !== 'boardels')) return;
  var d = w.data || {};
  if (!('body' in d) || d.body == null) return;
  if (!Array.isArray(d.body) || d.body.length > CARD.max)
    throw IntegrityError('A card body is a list of up to ' + CARD.max + ' blocks.');
  var seen = {};
  d.body.forEach(function (b) {
    cardCheckBlock(b, seen);
  });
});
var CARD_HOW = { by: 'you', why: 'Card' };
/* one save of the card, as one change with Undo */
function cardSave(id, body, more, label) {
  var c = tblColl(id),
    r = recNow(c, id);
  if (!r) return Promise.reject(new Error('That card is gone.'));
  label = label || 'Edit card';
  return gw.run([opUpd(gwKey(c), r, Object.assign({ body: body }, more || {}))], label, CARD_HOW).then(function (log) {
    WS.last = { label: label, log: log };
    return log;
  });
}
function cardAt(body, bid) {
  for (var i = 0; i < body.length; i++) if (body[i].id === bid) return i;
  return -1;
}
/* add a block; returns its id. kind is field, heading or text */
function cardAdd(id, blk, at) {
  var body = cardBody(id).slice(),
    b = Object.assign({}, blk, { id: cardNewId(body) });
  if (b.t === 'heading') b = Object.assign({ text: '', level: 2 }, b);
  if (b.t === 'text') b = Object.assign({ text: '' }, b);
  body.splice(at == null ? body.length : Math.max(0, Math.min(at, body.length)), 0, b);
  return cardSave(id, body).then(function () {
    return b.id;
  });
}
function cardMove(id, bid, to) {
  var body = cardBody(id).slice(),
    i = cardAt(body, bid);
  if (i < 0) return Promise.reject(new Error('That block is gone.'));
  var b = body.splice(i, 1)[0];
  body.splice(Math.max(0, Math.min(to, body.length)), 0, b);
  return cardSave(id, body);
}
function cardDrop(id, bid) {
  var body = cardBody(id).filter(function (b) {
    return b.id !== bid;
  });
  return cardSave(id, body);
}
/* a value typed into a field block, checked by the field's type */
function cardFieldValue(r, f, v) {
  if (f.type === 'select' && v !== '' && v != null && (f.options || []).indexOf(v) < 0)
    throw IntegrityError(f.label + ' must be one of: ' + (f.options || []).join(', ') + '.');
  tblCheckCell(f, v);
  if (f.id === CARD_NOTE) return { note: v == null ? '' : String(v) };
  var o = {};
  o[f.id] = v;
  return { f: Object.assign({}, r.f || {}, o) };
}
/* change a block: text or level for headings and text, value for fields. One save, with Undo. */
function cardSet(id, bid, ch) {
  var r = partRec(id),
    body = cardBody(id).slice(),
    i = cardAt(body, bid);
  if (!r || i < 0) return Promise.reject(new Error('That block is gone.'));
  var b = body[i];
  if (b.t === 'field') {
    var f = cardField(r, b.f);
    if (!f) return Promise.reject(new Error('That field is no longer part of this kind.'));
    return cardSave(id, body, cardFieldValue(r, f, ch.value));
  }
  if (b.t === 'el') return Promise.reject(new Error('Edit that element where it is.'));
  body[i] = Object.assign({}, b, ch.text != null ? { text: String(ch.text) } : {}, ch.level ? { level: ch.level } : {});
  return cardSave(id, body);
}
/* the value a field block shows */
function cardValue(r, f) {
  if (!r || !f) return '';
  if (f.id === CARD_NOTE) return r.note || '';
  var v = r.f ? r.f[f.id] : undefined;
  return v == null ? '' : v;
}
/* ---------- addresses ---------- */
function cardRef(id, bid) {
  return id + '#' + bid;
}
/* a block's address, saving the body first if it was only the default */
function cardLink(id, bid) {
  var r = partRec(id);
  if (!r) return Promise.reject(new Error('That card is gone.'));
  if (Array.isArray(r.body)) return Promise.resolve(cardRef(id, bid));
  return cardSave(id, cardBody(id)).then(function () {
    return cardRef(id, bid);
  });
}
/* the card and block an address points at, or null */
function cardFind(ref) {
  var m = /^([^#]+)#(b[0-9a-z]{1,12})$/.exec(String(ref || ''));
  if (!m) return null;
  var r = partRec(m[1]);
  if (!r || !Array.isArray(r.body)) return null;
  var i = cardAt(r.body, m[2]);
  return i < 0 ? null : { id: m[1], bid: m[2], rec: r, block: r.body[i] };
}
/* ---------- a block as an element ---------- */
/* a heading or text block becomes a part of the card. The block keeps its address and points at the part. */
function cardPromote(id, bid) {
  var c = tblColl(id),
    r = recNow(c, id),
    body = cardBody(id).slice(),
    i = cardAt(body, bid);
  if (!r || i < 0) return Promise.reject(new Error('That block is gone.'));
  var b = body[i];
  if (b.t !== 'heading' && b.t !== 'text') return Promise.reject(new Error('Only a heading or text can do that.'));
  var p = elmPartRec(id, b.text || 'Untitled');
  if (!p) return Promise.reject(new Error('That card is gone.'));
  body[i] = Object.assign({ id: bid, t: 'el', e: p.id }, b.cue ? { cue: b.cue } : {});
  var label = 'Make it an element',
    ops = [opNew(gwKey(p.c), p.rec.topic, p.id, p.rec), opUpd(gwKey(c), r, { body: body })];
  return gw.run(ops, label, CARD_HOW).then(function (log) {
    WS.last = { label: label, log: log };
    return log;
  });
}
/* what a block's words are read as; a module adds what is known about the block */
function cardWords(b, text) {
  return text;
}
/* the body as plain text, for search, Document and export */
function cardText(id) {
  var r = partRec(id);
  var words = function (b) {
    if (b.t === 'heading') return (b.level === 1 ? '# ' : '## ') + b.text;
    if (b.t === 'text') return b.text;
    if (CARD_KINDS[b.t]) return CARD_KINDS[b.t].text(b);
    if (b.t === 'el') {
      var e = elmOf(b.e);
      return e ? e.text : '';
    }
    var f = cardField(r, b.f),
      v = cardValue(r, f);
    return f && v !== '' ? f.label + ': ' + (v === true ? 'yes' : v === false ? 'no' : v) : '';
  };
  return cardBody(id)
    .map(function (b) {
      return cardWords(b, words(b));
    })
    .filter(Boolean)
    .join('\n\n');
}
