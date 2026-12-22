/* ---------- the Inbox workspace (spec/36) ----------
 It holds captures and notes not filed yet, in one private place.
 The Inbox is the record 71d makes (scratch: true, inbox: true). Captures live there too. A capture's fromTopic
 names the workspace it is broken down into, or '' until the person picks one. Older data moves in once per
 person, after a backup, as one journaled change (migration step 7). The new interface reads two hooks: UI.unfiled
 for the Capture badge, and UI.scratch for File into on a note's menu. */
var INBOX = { busy: false, failed: false };
function inboxWs(c) {
  var id = capWs(c),
    t =
      id &&
      S.topics.find(function (x) {
        return x.id === id;
      });
  return t || null;
}
/* what still has to move: an old Scratch record, or the person's own captures outside the Inbox */
function inboxPlan() {
  var s = scratchTopic(),
    ops = [];
  var mine = (S.caps || []).filter(function (c) {
    /* a thought just left by a chat is taken in by 47a */
    return c._home === 'p' && c.state !== 'arrived' && (!s || c.topic !== s.id);
  });
  if (!mine.length && (!s || (s.inbox && s.name !== 'Scratch notes'))) return null;
  if (!s) return { make: true, caps: mine };
  if (!s.inbox || s.name === 'Scratch notes') {
    var tp = storePath('topics', 'p') + '/' + s.id,
      f = { inbox: true, updatedAt: now(), rev: (s.rev || 0) + 1 };
    if (s.name === 'Scratch notes') f.name = 'Inbox';
    ops.push({ upd: tp, data: f, undo: { set: tp, data: bare(s) } });
  }
  var pg =
    s.page &&
    (S.pgs || []).find(function (p) {
      return p.id === s.page;
    });
  if (pg && pg.name === 'Scratch notes') {
    var pp = storePath('pages', pg._home) + '/' + pg.id;
    ops.push({
      upd: pp,
      data: { name: 'Notes', updatedAt: now(), rev: (pg.rev || 0) + 1 },
      undo: { set: pp, data: bare(pg) },
    });
  }
  mine.forEach(function (c) {
    var p = storePath('captures', c._home) + '/' + c.id;
    ops.push({
      upd: p,
      data: { topic: s.id, fromTopic: capWs(c), updatedAt: now(), rev: (c.rev || 0) + 1 },
      undo: { set: p, data: bare(c) },
    });
  });
  return { ops: ops, caps: mine };
}
function inboxAllLoaded() {
  return !!S.me && plcLoaded();
}
/* No move without a backup: if the backup fails, nothing moves and the app says so once. */
function inboxMigrate() {
  if (INBOX.busy || INBOX.failed || !inboxAllLoaded()) return Promise.resolve();
  var plan = inboxPlan();
  if (!plan) return Promise.resolve();
  INBOX.busy = true;
  return bkSnapshot(true)
    .then(function () {
      if (plan.make)
        return ensureScratch().then(function () {
          return inboxPlan();
        });
      return plan;
    })
    .then(function (p) {
      if (!p || !p.ops || !p.ops.length) return;
      return gw
        .run(p.ops, 'Move captures into the Inbox', {
          by: 'you',
          route: 'migrate',
          why: 'Captures and notes not filed yet live in your Inbox (spec/36 step 7).',
        })
        .then(function () {
          if (p.caps.length) toast(scrPlural(p.caps.length, 'captured thought') + ' moved into your Inbox.');
        });
    })
    .catch(function (e) {
      INBOX.failed = true;
      writeFailed('Moving captures into the Inbox', e);
    })
    .then(function () {
      INBOX.busy = false;
      render();
    });
}
/* the Capture job and old links to the Inbox view open the Inbox workspace */
var goBeforeInbox = go;
go = function (v) {
  var s = scratchTopic();
  if (v === 'inbox' && s && T && T.id !== s.id) {
    S.topicId = s.id;
    S.wantTopic = '';
    S.page = '';
  }
  return goBeforeInbox.apply(this, arguments);
};
/* in the Inbox: where each thought goes, picked or changed here; and the notes not filed yet */
function inboxSendTo(c) {
  var ws = S.topics.filter(function (t) {
    return canChange(t);
  });
  if (!ws.length) {
    toast('Make a workspace first: a thought is broken down into one.');
    return;
  }
  openForm(
    'Break down into\u2026',
    [
      {
        id: 'to',
        label: 'Workspace',
        type: 'select',
        options: ws.map(function (t) {
          return [t.id, t.name];
        }),
        value: capWs(c) || ws[0].id,
        hint: 'Claude breaks it down there the next time that workspace is open.',
      },
    ],
    'Save',
    function (v) {
      var was = capWs(c);
      if (v.to === was) return;
      return gw
        .patch('captures', c.id, { fromTopic: v.to }, { by: 'you', why: 'Picked where the thought is broken down' })
        .then(function () {
          var t = ws.find(function (x) {
            return x.id === v.to;
          });
          toastUndo('It will be broken down into "' + (t ? t.name : '') + '".', function () {
            return gw.patch('captures', c.id, { fromTopic: was || '' }, { by: 'you' });
          });
        });
    },
  );
}
var inboxViewBefore = VIEWS.inbox;
VIEWS.inbox = function () {
  var root = inboxViewBefore.apply(this, arguments),
    s = scratchTopic();
  if (!root || !root.querySelectorAll || !T || !s || T.id !== s.id) return root;
  var n = scratchCount();
  root.insertBefore(
    h(
      'section',
      { class: 'card', id: 'inboxNotes' },
      h(
        'div',
        { class: 'row' },
        h('b', { text: 'Notes not filed yet' }),
        h('span', { class: 'sp' }),
        h('span', { class: 'small mute', text: n ? scrPlural(n, 'note') : 'none' }),
      ),
      h('p', { class: 'small mute', text: 'Jot notes on the canvas, then File into a workspace.' }),
      h(
        'div',
        { class: 'acts' },
        btn('Open the notes', function () {
          openScratch();
        }),
      ),
    ),
    root.children[1] || null,
  );
  [].forEach.call(root.querySelectorAll('section.cap'), function (sec) {
    var c = capById(sec.getAttribute('data-id'));
    if (!c) return;
    var t = inboxWs(c),
      acts = sec.querySelector('.acts');
    sec.insertBefore(h('p', { class: 'small inboxFor', text: t ? 'For: ' + t.name : 'Not for a workspace yet' }), acts);
    if (acts && ['new', 'failed', 'undone'].indexOf(c.state) >= 0 && !(c.made || []).length)
      acts.prepend(
        btn(
          t ? 'Change workspace\u2026' : 'Break down into\u2026',
          function () {
            inboxSendTo(c);
          },
          t ? '' : 'primary',
        ),
      );
  });
  return root;
};
/* hooks for the new interface (89f Capture badge, 89h note menu), and the move after load */
var drawBeforeInbox = draw;
draw = function () {
  if (typeof UI === 'object' && UI && !UI.scratch) {
    UI.unfiled = scratchCount;
    UI.scratch = { is: isScratch, fileInto: scratchFileInto };
  }
  drawBeforeInbox.apply(this, arguments);
  if (!INBOX.busy && !INBOX.failed && inboxAllLoaded() && inboxPlan()) setTimeout(inboxMigrate, 0);
};
