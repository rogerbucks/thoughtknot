/* Browse, the panel (spec/41): pages and elements down the left side, or over the lower part of a phone's screen.
   It is off until someone opens it. A computer remembers the choice; a phone starts with the content. */
ICONS.browse = 'M4 5h16v14H4zM10 5v14M6 9h2M6 12h2M6 15h2';

/* ---------- open and closed ---------- */
function brIsOpen() {
  if (!uiNew() || !T) return false;
  if (BR.open != null) return BR.open;
  try {
    return !uiPhone() && localStorage.getItem('rb.browse') === '1';
  } catch (e) {
    return false;
  }
}
function brShow(on, find) {
  var was = document.getElementById('tkSide'),
    inside = was && was.contains(document.activeElement);
  BR.open = !!on;
  try {
    if (!uiPhone()) localStorage.setItem('rb.browse', on ? '1' : '0');
  } catch (e) {}
  draw();
  if (on && find !== false) {
    var q = document.getElementById('tkSideQ');
    /* on a phone the keyboard would cover the list, so the search waits for a tap */
    if (q) (uiPhone() ? document.getElementById('tkSide') : q).focus();
  } else if (!on && inside) {
    var back = document.querySelector('#tkRail [data-browse],#tkMenuBtn');
    if (back) back.focus();
  }
}
function brToggle() {
  brShow(!brIsOpen());
}

/* ---------- rows ---------- */
/* the arrow that shows or hides what a row holds; a row that holds nothing keeps the space */
function brArrow(key, open, what, fn) {
  if (!fn) return h('span', { class: 'tk-brarrow' });
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-brarrow',
      'data-k': 'a:' + key,
      'aria-expanded': open ? 'true' : 'false',
      'aria-label': what,
      onclick: fn,
    },
    icon('chevron', 16),
  );
}
function brTurn(map, key, now_) {
  return function () {
    map[key] = !now_;
    brDraw();
  };
}
function brPageRow(p, depth, ctx) {
  var kids = depth < 12 ? kidsOf(p.id) : [],
    open = BR.kids['p:' + p.id] !== false,
    cur = S.view === 'pages' && S.page === p.id;
  return h(
    'li',
    null,
    h(
      'div',
      { class: 'tk-brrow', 'data-ctx': 'navpage', 'data-id': p.id, 'data-drop-page': p.id, style: '--d:' + depth },
      brArrow(p.id, open, 'Pages inside ' + p.name, kids.length ? brTurn(BR.kids, 'p:' + p.id, open) : null),
      h('button', {
        type: 'button',
        class: 'tk-brname',
        'data-k': 'p:' + p.id,
        'aria-current': cur ? 'page' : null,
        text: p.name,
        onclick: function () {
          if (uiPhone()) BR.open = false;
          openPage(p.id);
        },
      }),
      ctx.can
        ? h(
            'button',
            {
              type: 'button',
              class: 'tk-bradd',
              'data-k': 's:' + p.id,
              'aria-label': 'Add a page inside ' + p.name,
              title: 'Add a page inside this one',
              onclick: function () {
                brNewPage(p.id);
              },
            },
            icon('plus', 18),
          )
        : null,
      brPageDots(p, ctx),
    ),
    kids.length && open
      ? h(
          'ul',
          null,
          kids.map(function (k) {
            return brPageRow(k, depth + 1, ctx);
          }),
        )
      : null,
  );
}
/* the end of an element's row: a tick when it is on this page, which takes it off again, else a + that adds it */
function brAddEnd(e, ctx) {
  if (!ctx.c || ctx.pick) return null;
  if (ctx.here[e.id]) return brOffEnd(e, ctx);
  if (!ctx.can) return null;
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-bradd',
      'data-k': 'add:' + e.id,
      'aria-label': 'Add ' + e.name + ' to this canvas',
      title: 'Add to this canvas',
      onclick: function () {
        brAdd(e.id, brTarget());
      },
    },
    icon('plus', 18),
  );
}
function brElRow(e, depth, ctx) {
  var kids = (depth < 6 && !BR.q && ctx.parts.kids[e.id]) || [],
    open = !!BR.kids['e:' + e.id],
    here = ctx.here[e.id];
  return h(
    'li',
    null,
    h(
      'div',
      {
        class: 'tk-brrow' + (ctx.pick && ctx.pick[e.id] ? ' tk-brpicked' : ''),
        style: '--d:' + depth,
        'data-el': e.id,
      },
      brArrow(e.id, open, 'Parts of ' + e.name, kids.length ? brTurn(BR.kids, 'e:' + e.id, open) : null),
      h(
        'button',
        {
          type: 'button',
          class: 'tk-brname',
          'data-k': 'e:' + e.id,
          'data-drag': ctx.c && ctx.can && !here ? e.id : null,
          'aria-pressed': ctx.pick ? String(!!ctx.pick[e.id]) : null,
          onclick: function (ev) {
            if (!BR.drag && !brPickPress(e.id, ev)) brGo(e);
          },
        },
        h('span', { class: 'tk-brt', text: e.name }),
        h('span', {
          class: 'tk-brsub',
          text:
            (e.ref ? e.ref + ' \u00b7 ' : '') +
            (ctx.hid[e.id] ? 'Hidden on this canvas' : here ? 'On this canvas' : brPlaces(e.where)),
        }),
      ),
      brAddEnd(e, ctx),
      ctx.pick ? null : brMoreEnd(e, ctx),
    ),
    kids.length && open
      ? h(
          'ul',
          null,
          kids.map(function (o) {
            return brElRow(brEl(o, ctx.where), depth + 1, ctx);
          }),
        )
      : null,
  );
}

/* ---------- sections ---------- */
function brHead(id, label, count, extra) {
  var open = !BR.shut[id] || !!BR.q;
  return h(
    'div',
    { class: 'tk-brhead' },
    h(
      'h3',
      null,
      h(
        'button',
        {
          type: 'button',
          'data-k': 'h:' + id,
          'aria-expanded': open ? 'true' : 'false',
          onclick: brTurn(BR.shut, id, !open),
        },
        icon('chevron', 16),
        h('span', { text: label }),
        h('span', { class: 'tk-brcount', text: String(count) }),
      ),
    ),
    extra,
  );
}
function brPages(ctx) {
  var hits = BR.q
      ? PG.filter(function (p) {
          return brHit(BR.q, p.name);
        })
      : null,
    add = ctx.can
      ? h(
          'button',
          {
            type: 'button',
            class: 'tk-bradd',
            'data-k': 'newpage',
            'aria-label': 'New page',
            title: 'New page',
            onclick: function () {
              brNewPage('');
            },
          },
          icon('plus', 18),
        )
      : null;
  if (hits && !hits.length) return null;
  var rows = hits
    ? hits.map(function (p) {
        return brPageRow(p, 12, ctx);
      })
    : kidsOf('').map(function (p) {
        return brPageRow(p, 0, ctx);
      });
  return h(
    'section',
    null,
    brHead('pages', 'Pages', hits ? hits.length : PG.length, add),
    BR.shut.pages && !BR.q ? null : h('ul', { class: hits ? 'tk-brflat' : null }, rows),
  );
}
function brGroup(g, ctx) {
  var els = g.els.filter(function (e) {
    return BR.q ? brHit(BR.q, e.words) : !ctx.parts.parent[e.id];
  });
  if (!els.length) return null;
  /* every element is there: a long group draws the rest as the panel scrolls (10b) */
  var rows = function () {
    return growList(
      'browse:' + g.id + ':' + BR.q,
      els,
      function (e) {
        return brElRow(e, 0, ctx);
      },
      { first: 60 },
    );
  };
  return h('section', null, brHead(g.id, g.label, els.length), BR.shut[g.id] && !BR.q ? null : h('ul', null, rows()));
}
/* one line that says what to do here */
function brHint(ctx, any) {
  if (ctx.pick) return brPickHint(ctx);
  if (BR.q && !any) return 'Nothing here matches "' + trunc(BR.q, 40) + '".';
  if (BR.q) return '';
  if (!ctx.c) return 'Pick a name to go to it. Open a page to add things to it.';
  if (!ctx.can) return 'Pick a name to go to it.';
  if (!uiBoard()) return 'Pick a name to go to it, or + to put it on this page.';
  return uiPhone()
    ? 'Pick a name to go to it. Tap + to put it on this canvas.'
    : 'Pick a name to go to it. Drag it onto the canvas, or press +.';
}

/* ---------- the panel ---------- */
function brBuild() {
  var q = h('input', {
      type: 'search',
      id: 'tkSideQ',
      placeholder: 'Find a page or element',
      'aria-label': 'Find a page or element',
      autocomplete: 'off',
    }),
    side = h('aside', { id: 'tkSide', 'aria-label': 'Pages and elements', tabindex: '-1' });
  q.addEventListener('input', function () {
    BR.q = q.value.trim();
    brDraw();
  });
  q.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    /* the first press empties the search, the next one puts the panel away */
    if (!q.value) {
      brShow(false);
      return;
    }
    q.value = BR.q = '';
    brDraw();
  });
  side.append(
    h(
      'div',
      { class: 'tk-brtop' },
      h('h2', { text: 'Pages and elements' }),
      brPickBtn(),
      ibtn({
        icon: 'close',
        label: 'Close',
        onclick: function () {
          brShow(false);
        },
      }),
    ),
    h('div', { class: 'tk-palq' }, icon('search', 18), q),
    h('p', { class: 'tk-brhint', role: 'status' }),
    h('div', { class: 'tk-brlist' }),
    h('div', { class: 'tk-brbar', role: 'group', 'aria-label': 'Picked elements' }),
  );
  document.body.append(side);
  brDragOn(side);
  return side;
}
function brDraw() {
  var side = document.getElementById('tkSide'),
    open = brIsOpen();
  document.body.classList.toggle('tk-browse', open);
  if (!open) {
    if (side) side.remove();
    BR.q = '';
    BR.pick = null;
    return;
  }
  side = side || brBuild();
  var list = side.querySelector('.tk-brlist'),
    f = list.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : '',
    top = list.scrollTop,
    c = brTarget(),
    ctx = {
      c: c,
      here: brHere(c),
      where: brWhere(),
      parts: brParts(),
      can: canChange(T),
      hid: brHid(c),
      pick: brPickMap(),
    },
    parts = [brHidNote(ctx), brPages(ctx), brSections(ctx)]
      .concat(
        brGroups(ctx.where).map(function (g) {
          return brGroup(g, ctx);
        }),
      )
      .filter(Boolean),
    hint = brHint(ctx, parts.length),
    say = side.querySelector('.tk-brhint');
  list.replaceChildren.apply(list, parts);
  list.scrollTop = top;
  if (say.textContent !== hint) say.textContent = hint;
  brPickDraw(side, ctx);
  if (!f) return;
  /* an Add button turns into a tick, so the name beside it takes the focus */
  var el = [f, f.replace(/^(add|off|more):/, 'e:')]
    .map(function (k) {
      return list.querySelector('[data-k="' + CSS.escape(k) + '"]');
    })
    .find(Boolean);
  if (el) el.focus();
}
