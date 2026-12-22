// Timelines with no sound: one that runs with no talking, words and pieces played by a clock, and a whole note replayed.
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, says, body, shows, say, press, undo, fits, settle } = kit;
  const at = (p, sec) => p.evaluate((t) => __at(t), sec);
  const type = async (p, sec, words) => {
    await at(p, sec);
    await press(p, '#tkPzType');
    await p.keyboard.type(words);
    await press(p, '#tkNoteTitle');
  };
  /** What a replay goes through: the current pieces and phrases each time they change, until it ends. */
  const watch = (p, sel) =>
    p.evaluate(
      (s) =>
        new Promise((done) => {
          const seen = [];
          const words = (e) => e.querySelector('.tk-vowords').textContent.trim();
          const text = (e) => e.querySelector('.tk-pztext [contenteditable]').textContent.trim();
          const look = () => {
            const on = [...document.querySelectorAll('li.tk-tlnow, .tk-pz.tk-tlnow:not([data-t="voice"])')]
              .map((e) => (e.matches('li') ? words(e) : text(e)))
              .join(' + ');
            if (on && seen[seen.length - 1] !== on) seen.push(on);
          };
          const mo = new MutationObserver(() => {
            look();
            if (document.querySelector('.tk-tlnow, .tk-tllater') || !seen.length) return;
            mo.disconnect();
            done(seen);
          });
          const root = document.querySelector('#tkNotePieces');
          mo.observe(root, { subtree: true, attributes: true, attributeFilter: ['class'] });
          document.querySelector(s).click();
          look();
        }),
      sel,
    );

  const { ctx, p } = await start();
  await open(p);

  // ---------- a timeline with no talking ----------
  await at(p, 0);
  await press(p, '#tkPzLine');
  console.log('running', await p.innerText('#tkPzLine'), '|', await p.innerText('#tkPzLive'));
  await press(p, '#tkPzTalk');
  console.log('talking has to wait:', await says(p), '|', await p.innerText('#tkPzTalk'));
  await type(p, 2, 'First idea');
  await type(p, 90, 'Second idea');
  await at(p, 100);
  await press(p, '#tkPzLine');
  console.log('kept', JSON.stringify(await shows(p)), '|', await says(p));
  const line = (await body(p)).find((x) => x.line);
  console.log('stored', line.secs, 's,', line.p.length, 'phrases, sound', !!line.a);
  const before = JSON.stringify(await body(p));
  console.log('played', JSON.stringify(await watch(p, '[data-t="voice"] [data-k="play"]')));
  await settle(p);
  console.log('nothing changed', JSON.stringify(await body(p)) === before);

  // ---------- nothing added ----------
  await press(p, '#tkPzLine');
  await press(p, '#tkPzLine');
  console.log('empty:', await says(p), '|', (await shows(p)).length, 'pieces');

  // ---------- words without sound ----------
  await at(p, 200);
  await press(p, '#tkPzTalk');
  await say(p, 204, 'Nobody owns this.');
  await type(p, 206, 'Ask Finance');
  await say(p, 212, 'So it is late.');
  await at(p, 220);
  await press(p, '#tkPzTalk');
  console.log('two kinds', JSON.stringify(await shows(p)));
  console.log('words played', JSON.stringify(await watch(p, '.tk-pz:has(li) [data-k="play"]')));

  // ---------- the whole note ----------
  await type(p, 9000, 'Much later, on its own');
  console.log('whole note', JSON.stringify(await watch(p, '#tkPzPlay')));
  await p.click('#tkPzPlay');
  await p.waitForSelector('#tkPzReplay:not([hidden])');
  console.log('shown', await p.getAttribute('#tkPzReplay [data-k="line"]', 'aria-label'));
  await press(p, '#tkPzReplay [data-k="all"]');
  console.log('ended', await p.isHidden('#tkPzReplay'), '|', (await p.$$('.tk-tllater')).length);
  // a stopped timeline can be taken back, and its pieces stay
  await at(p, 9100);
  await press(p, '#tkPzLine');
  await type(p, 9101, 'Third');
  await press(p, '#tkPzLine');
  await undo(p);
  console.log('undone', JSON.stringify((await shows(p)).slice(-2)));
  await ctx.close();

  // ---------- a phone, where nothing listens ----------
  const m = await start({ touch: true, init: [() => (window.__noDict = true)] });
  await open(m.p);
  await type(m.p, 1, 'One');
  console.log('one piece needs no replay', await m.p.isHidden('#tkPzPlay'));
  await type(m.p, 5, 'Two');
  console.log('replayed', JSON.stringify(await watch(m.p, '#tkPzPlay')));
  await m.p.click('#tkPzPlay');
  await m.p.waitForSelector('#tkPzReplay:not([hidden])');
  console.log('phone fits', await fits(m.p), '|', (await m.p.$$('.tk-pzbar button')).length, 'buttons');
  if (process.env.SHOT) await m.p.screenshot({ path: process.env.SHOT });
  console.log('page errors', errs.length, errs.join(' | '));
  await b.close();
})();
