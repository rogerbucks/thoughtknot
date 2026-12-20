/* ---------- comments ---------- */
function cmFor(id, open) {
  return CM.filter(function (x) {
    return x.target === id && (!open || !x.resolved);
  }).sort(function (a, b) {
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}
function whoName(id) {
  if (!id || id === S.me) return 'You';
  return S.names[id] || 'Someone';
}
function people() {
  var o = {};
  Object.keys(S.names).forEach(function (i) {
    if (S.names[i] && i !== S.me) o[i] = S.names[i];
  });
  return o;
}
function mentionsIn(t) {
  var ps = people(),
    out = [];
  Object.keys(ps).forEach(function (i) {
    if (new RegExp('@' + ps[i].split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(t)) out.push(i);
  });
  if (/@claude\b/i.test(t)) out.push('claude');
  return out;
}
function cmLabel(target) {
  var e = EL.find(function (x) {
    return x.id === target;
  });
  if (e) return e.type === 'group' ? 'group "' + e.label + '"' : 'note "' + trunc(e.text || '', 40) + '"';
  var i = itemById(target);
  return i ? 'item "' + i.name + '"' : 'an element';
}
function forYou() {
  return CM.filter(function (x) {
    return !x.resolved && S.me && (x.mentions || []).indexOf(S.me) >= 0 && x.uid !== S.me;
  });
}
function claudeReply(target, label, text) {
  var th = cmFor(target)
    .map(function (x) {
      return (x.by === 'claude' ? 'Claude' : whoName(x.uid)) + ': ' + x.text;
    })
    .join('\n');
  var p =
    'You are Claude, a research colleague, answering a comment on a research board. The comment thread is on ' +
    label +
    '.\nThread so far:\n' +
    th +
    '\nReply in at most 60 plain-English words. Say "not checked" for anything you have not verified. Return ONLY JSON: {"reply":""}';
  return ask(p, { cache: false })
    .then(function (r) {
      var t = str((r.data || {}).reply).trim();
      if (t)
        return put('comments', uid(), {
          topic: T.id,
          target: target,
          text: t,
          by: 'claude',
          uid: '',
          createdAt: now(),
        });
    })
    .catch(handleErr);
}
function commentsUI(target, label) {
  var list = h('div', { class: 'cms' }),
    ta = h('textarea', {
      rows: 2,
      placeholder:
        'Add a comment. Type @ and a name to mention someone, or @Claude to ask Claude. It stays attached to this ' +
        (label || 'element') +
        ' wherever it moves.',
      'aria-label': 'Comment',
    });
  var ps = people(),
    chips = h(
      'div',
      { class: 'row small mute' },
      'Mention: ',
      Object.keys(ps).map(function (i) {
        return h('button', {
          class: 'linkbtn small',
          type: 'button',
          onclick: function () {
            ta.value = (ta.value + ' @' + ps[i].split(' ')[0] + ' ').replace(/^ /, '');
            ta.focus();
          },
          text: '@' + ps[i],
        });
      }),
      h('button', {
        class: 'linkbtn small',
        type: 'button',
        onclick: function () {
          ta.value = (ta.value + ' @Claude ').replace(/^ /, '');
          ta.focus();
        },
        text: '@Claude',
      }),
    );
  var head = h('div', { class: 'frow' });
  function one(x) {
    return h(
      'div',
      { class: 'cm' + (x.resolved ? ' res' : '') },
      h('b', { text: (x.by === 'claude' ? 'Claude' : whoName(x.uid)) + ' ' }),
      h('span', {
        class: 'mute small',
        text: new Date(x.createdAt || 0).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      }),
      h('div', { text: x.text }),
      (x.uid === S.me || !x.uid) && x.by !== 'claude'
        ? h('button', {
            class: 'linkbtn small',
            type: 'button',
            onclick: function () {
              del('comments', x.id).then(fill).catch(handleErr);
            },
            text: 'Delete',
          })
        : null,
    );
  }
  function fill() {
    var all = cmFor(target),
      open = all.filter(function (x) {
        return !x.resolved;
      }),
      done = all.filter(function (x) {
        return x.resolved;
      });
    list.replaceChildren.apply(list, open.map(one));
    if (!open.length)
      list.append(h('p', { class: 'mute small', text: done.length ? 'Thread resolved.' : 'No comments yet.' }));
    if (done.length)
      list.append(
        h(
          'details',
          null,
          h('summary', { class: 'small mute', text: 'Resolved (' + done.length + ')' }),
          done.map(one),
        ),
      );
    head.replaceChildren(
      open.length
        ? h('button', {
            class: 'btn small',
            type: 'button',
            onclick: function () {
              Promise.all(
                open.map(function (x) {
                  return patch('comments', x.id, { resolved: true, resolvedBy: S.me || '', resolvedAt: now() });
                }),
              )
                .then(function () {
                  setTimeout(fill, 300);
                  bev('You resolved the comment thread on ' + (label || 'an element'));
                })
                .catch(handleErr);
            },
            text: 'Resolve thread',
          })
        : done.length
          ? h('button', {
              class: 'btn small',
              type: 'button',
              onclick: function () {
                Promise.all(
                  done.map(function (x) {
                    return patch('comments', x.id, { resolved: false });
                  }),
                )
                  .then(function () {
                    setTimeout(fill, 300);
                  })
                  .catch(handleErr);
              },
              text: 'Reopen thread',
            })
          : '',
    );
  }
  fill();
  return h(
    'div',
    { class: 'cmbox' },
    h('h3', { text: 'Comments' }),
    list,
    ta,
    chips,
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn small primary',
        type: 'button',
        onclick: function () {
          var t = ta.value.trim();
          if (!t) return;
          ta.value = '';
          var mm = mentionsIn(t);
          put('comments', uid(), {
            topic: T.id,
            target: target,
            text: t,
            uid: S.me || '',
            by: 'you',
            mentions: mm,
            createdAt: now(),
          })
            .then(function () {
              setTimeout(fill, 300);
              bev('You commented on ' + (label || 'an element') + ': "' + trunc(t, 140) + '"');
              if (mm.indexOf('claude') >= 0)
                return claudeReply(target, label, t).then(function () {
                  setTimeout(fill, 300);
                });
            })
            .catch(handleErr);
        },
        text: 'Comment',
      }),
      head,
    ),
  );
}
function cmBadge(id, w) {
  var n = cmFor(id, true).length;
  return n
    ? s(
        'g',
        { class: 'cmb' },
        s('rect', { x: w - 34, y: -9, width: 30, height: 18, rx: 9 }),
        s('text', { x: w - 19, y: 4, 'text-anchor': 'middle', 'font-size': 11 }, '\u{1F4AC}' + n),
      )
    : null;
}
