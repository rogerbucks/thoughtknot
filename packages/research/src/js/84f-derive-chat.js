/* Derived notes, part 4 (spec/29): Claude makes one when a person asks for it in the chat. The new note is not checked,
   like every derived note. Content from Obsidian that its owner has not cleared is refused (spec/19). */
/* what a source holds that Claude may not read; a section and a page are read for all they hold */
function derClosed(s) {
  var r = derRef(s),
    o = derRecOf(s),
    shut = function (x) {
      return !sldMayTell(x) || derHeld(x);
    },
    section = function (c) {
      var E = derSectionEls(c);
      return E.items.concat(E.notes).some(shut);
    };
  if (r.k === 'section') return section(o);
  if (r.k === 'page') return (o.containers || []).map(cById).filter(Boolean).some(section);
  return shut(o) || derHeldNow([s]).length > 0;
}
/* a source by its id, its exact name or code, or the first words of a note; a name that fits two things is refused */
function derNamed(name) {
  var q = str(name)
      .trim()
      .replace(/^note[: ]\s*/i, ''),
    low = q.toLowerCase();
  if (!q) throw new Error('Name what to make the note from.');
  if (derRecOf(q)) return q;
  var way = /^(item|section|page):\s*(.+)$/i.exec(q),
    only = way ? way[1].toLowerCase() : '',
    word = way ? way[2].toLowerCase() : low,
    is = function (x) {
      return str(x).trim().toLowerCase() === word;
    },
    hits = [],
    take = function (k, list, fits) {
      if (only && only !== k) return;
      list.filter(fits).forEach(function (o) {
        hits.push(k + ':' + o.id);
      });
    };
  take('page', PG, function (o) {
    return is(o.name) || is(o.id);
  });
  take('section', allCs(), function (o) {
    return is(o.name) || is(o.id);
  });
  take('item', I, function (o) {
    return is(o.name) || is(o.code) || is(o.id) || akaList(o.aka).some(is);
  });
  if (!hits.length && !only)
    hits = EL.filter(function (e) {
      return e.type === 'note' && str(e.text).trim().toLowerCase().indexOf(low) === 0;
    }).map(function (e) {
      return e.id;
    });
  if (!hits.length) throw new Error('Nothing here is called "' + q + '". Use get_board for note ids and item names.');
  if (hits.length > 1)
    throw new Error('"' + q + '" fits more than one thing. Name one of these: ' + hits.join(', ') + '.');
  return hits[0];
}
function derRecipeNamed(name) {
  var low = str(name).trim().toLowerCase(),
    all = derRecipes(),
    r = all.find(function (x) {
      return x.id === low || x.name.toLowerCase() === low;
    });
  if (r) return r;
  throw new Error('No recipe called "' + str(name) + '". The recipes are: ' + derRecipeNames() + '.');
}
function derRecipeNames() {
  return derRecipes()
    .map(function (r) {
      return r.name;
    })
    .join(', ');
}
/* A save shows in the workspace's lists a moment later. Until then the note just made is kept here, so asking twice in
   a row does not make two. */
var DER_JUST = null;
function derJust() {
  var j = DER_JUST;
  if (!j || derNote(j.id) || now() - j.at > 5000 || j.n.topic !== T.id) DER_JUST = null;
  return DER_JUST ? [j.n] : [];
}
/* the note this recipe already made from exactly these sources, while it is still current */
function derSame(ids, r) {
  var made = derKids(ids[0]).concat(
    derJust().filter(function (n) {
      return derOf(n).from.indexOf(ids[0]) >= 0;
    }),
  );
  return made.find(function (n) {
    var d = derOf(n),
      st = derStatus(n).k;
    return (
      d.recipe === r.id &&
      d.from.length === ids.length &&
      ids.every(function (s) {
        return d.from.indexOf(s) >= 0;
      }) &&
      (st === 'auto' || st === 'checked')
    );
  });
}
function derTell(n, was) {
  return JSON.stringify({ id: n.id, text: n.text, state: derStatus(n).why, alreadyThere: !!was });
}
function derChat(a) {
  var ids = arr(a.from)
      .map(derNamed)
      .filter(function (s, i, all) {
        return all.indexOf(s) === i;
      }),
    r = derRecipeNamed(a.recipe),
    why = derCannot(ids),
    shut = ids.find(derClosed);
  if (why) throw new Error(why);
  if (shut)
    throw new Error(
      'The source ' +
        derRef(shut).k +
        ' holds content from Obsidian or another source that Claude may not read. The person can clear it first.',
    );
  var was = derSame(ids, r);
  if (was) return derTell(was, true);
  return derCreateNote(ids, r.id, '').then(function (n) {
    DER_JUST = { id: n.id, n: n, at: now() };
    return derTell(n);
  });
}
CHAT_PRE +=
  ' When the person asks for a summary, a slide version, a headline or a plain-English version of something on the ' +
  'workspace, use derive_note, so the result follows its source. Do not write that version with add_note.';
regTool(function () {
  return T
    ? [
        {
          name: 'derive_note',
          description:
            'Make a new note from notes, items, sections or a page by a recipe. It keeps its sources, and says when they ' +
            'change. It is saved as not checked. from: note ids from get_board, item names, or "page: name" and ' +
            '"section: name". recipe: one of ' +
            derRecipeNames() +
            '.',
          inputSchema: {
            type: 'object',
            properties: { from: { type: 'array', items: { type: 'string' } }, recipe: { type: 'string' } },
            required: ['from', 'recipe'],
          },
          execute: function (a) {
            return derChat(a || {});
          },
        },
      ]
    : [];
});
if (window.__calls && window.__store)
  window.__dc = {
    tool: function () {
      return chatTools().find(function (t) {
        return t.name === 'derive_note';
      });
    },
    run: function (args) {
      return Promise.resolve()
        .then(function () {
          return window.__dc.tool().execute(args);
        })
        .catch(function (e) {
          return 'refused: ' + e.message;
        });
    },
  };
