---
title: 'Several workspaces: one for each purpose, with a wall between them'
status: concept agreed with Roger on 31 December 2026. The parts marked Proposed are open. Steps 1 to 9 are built and switched on
issue: '#3553, #3542, #3457, #3506'
scope: what a workspace is, opening and switching, keys, assistants, links, moving notes, workflow, backup and updates, closing, and how today's notes become the first one
---

# Several workspaces, with a wall between them

One app opens several workspaces: one for each client, one for a confidential research area, one for personal notes. Nothing in
one is ever seen from another. For when it ships, see the [roadmap](roadmap.md).

## Decisions

| Decision | By |
|---|---|
| Different workspaces for different purposes. Each holds research (L2), private notes (L1), or both | Roger |
| They are added as needed, such as one for each client or confidential research area. So there can be many | Roger |
| Each has its own workflow, to some level | Roger |
| The words **Workspace** and **Topic** | Roger |
| A workspace has its own files, key and backup. A topic stays a filter inside one | Roger, on Claude's proposal |
| The database part gets its own adversarial review, on the design and on the built change | Claude, as Roger asked for Data (#3542) |
| Everything marked _Proposed_ below | Claude. Roger tries it in 🟠 TEST |

**Workspace** was called a vault. **Topic** was called an area or a workspace. **Private vault** stays the locked part of a
workspace. The screen never says L1, L2 or vault for a workspace. The words on screen come from `web/words.js`. Code says
`space`, so no stored format or address has the word in it.

## What a workspace is

```text
        one app, one sign-in
  ┌────────────┬─────────────┬─────────────┐
  │ Personal   │ Business    │ Client A    │
  │ L1 + L2    │ L1 + L2     │ L2          │
  │ own files  │ own files   │ own files   │
  │ own key    │ own key     │ own key     │
  │ own backup │ own backup  │ own backup  │
  └────────────┴─────────────┴─────────────┘
```

| | Workspace | Topic |
|---|---|---|
| Is | A separate set of files | A view inside one workspace |
| Use it for | Things that must never mix | Subjects that often link |
| Search, links, tables, embeds | Stop at the wall | Cross freely |
| Assistants | Given one by one | See what [their level and kinds of work](ai-levels.md) allow in the workspace they were given |

**In one workspace only:** notes, tables, fields, tags, themes, files, history, the Bin, comments, watchers, reminders,
recent searches, typing that isn't saved yet, and which assistants may use it.

**For the whole app:** sign-in, passkeys, text size, language, shortcuts, the local AI model, the mail key with its mailbox and alert
addresses, and the words that mark text as private. An assistant could test one word at a time against that last list, so refusals are limited and the user is told.

## The wall

The rules that the rest depends on.

1. **Every request names its workspace, always,** from the first step on, also when there is only one. There is no "current
   workspace" on the server. A request for notes that names none is refused, and the page asks to reload.
2. **Each open workspace is one bundle:** store, database handles, caches, tool handlers, timers and live updates. No bundle
   ever holds a part of another, and it is thrown away as a whole. Only copy, move and their Undo use two, in one function that no tool and no pane can call. It passes on the chosen notes, never a store or a key.
3. **A handler never takes a workspace as a setting.** A small router checks what is allowed, picks the bundle, and hands over.
   The check comes before anything is looked up or opened, so a refusal takes the same time for all.
4. **Opening never creates.** Opening and creating are two functions, and only New workspace calls the second. A missing folder,
   database or key file opens the repair screen. The app never makes a new one in its place, and never falls back to the old
   JSON store or the old database service. Those two serve the first workspace only.
5. **Live updates are sent only to windows on the same workspace.**
6. **Private data never reaches an assistant or a cloud tool.** The name of a workspace with only private notes is private data
   too.
7. **Only a signed-in browser counts as the user** for the wall: who may use which workspace, private notes, keys, workflow, and
   making, archiving, copying or moving. For these, the app pane inside Antigravity counts as an assistant. In a workspace that
   Antigravity was given, a click in the pane keeps the rights that it has today, such as reminders, drafts, Undo and the Bin.
8. **The browser is the weak side.** All workspaces have one address and one sign-in, so a harmful script that got into one page
   could ask for another workspace. The page's security token is therefore tied to its code, and a request with the token of
   another is refused. That stops mistakes, not a script that fetches a new page. A separate address for each workspace
   (`CODE.localhost`) would stop that too, but it was not chosen: each would need its own sign-in, and the app is also opened
   from a phone at one private address that has no room for more names. So the pages must keep harmful scripts out: what a note
   holds is never run, and both pages run only scripts that the server knows. A file from a note is sent so that the browser
   runs nothing in it, also when it is opened at its own address (`test/scripts-stay-out.test.mjs`). A rule that a page gets its
   token only at its own address was planned and left out: a script could open the other page in a window and read it there.
9. **One browser has one sign-in for all workspaces.** A workspace that has to stand up to a hostile page needs its own browser
   profile. The Guide says so before workspaces are turned on.

## Opening and switching _(Proposed)_

- **The name is always on screen,** in words, with a colour and a symbol: in the top bar, beside the title of an open note, and
  in the boxes for a new note and a new topic. On a phone an open note has room for the symbol only. With one workspace there is
  no name beside a note, because there is nothing to tell apart. After a new note, the message has **Move**.
- **Click the name to switch.** The list has a search box from the eighth on, and ⌘K opens it. Later: pinned and
  recent ones first, and what is due or waits for review in each, such as "Client B · 2 due".
- **Switching loads the page again,** so nothing of the other one stays in memory.
- **The code is in the path, never the name:** `/s/CODE/app` and `/s/CODE/api/…`. It is 12 random letters and digits. An older
  version of the app doesn't know that path and answers "not found", so it can't save a client's note in the first workspace.
- `/app` without a code opens the first workspace, because every such link was made there. The home page opens the last one used.
- An unknown code says so. The page itself is the same for every code. Names come only after sign-in.
- The browser's tab shows "ThoughtKnot" and the symbol, never the name, because a browser may copy its history to a cloud.
- **What the browser keeps is filed under the code,** the page cache of the web app (service worker) included. That cache is
  cleared when private notes lock. Private typing is never kept there in plain text.
- **There is no search across workspaces.** That is the price of the wall. See "Waiting for Roger".

### Private notes

They are unlocked in one workspace at a time. The app has one queue for this:

1. The windows on A are asked to save, or to keep what is typed locked in the browser until A opens again, and say when they have (`src/space-save-first.mjs`). Nothing is locked yet.
2. If one doesn't answer within three seconds, B stays locked and the app says why. Pressing the button again goes on without it.
3. Check the passphrase for B. If it is wrong, A stays open.
4. Lock A, then open B. The windows on A say that their private notes are closed.

Signing out, sleep and stopping the app lock every workspace. Only that, the automatic lock and the user do so.

### A new workspace in one step

**New workspace** asks for a name. The kind is picked already, and one click changes it.

| Kind | Holds | Assistants | Workflow |
|---|---|---|---|
| **Client or confidential** (picked) | Research | None yet | Use after I check |
| **Personal** | Research, and private notes when first needed | None yet | Use straight away |
| **Only private notes** | Private notes | Never | Use straight away |

- **Only private notes** asks for a passphrase at once, because its name is kept in those notes. It shows their recovery key once,
  and that window closes only with "I have saved it". It also has a research database, with no notes in it, for what the app has
  to remember, such as its code. Nothing can be saved there, and its pages show private notes only (`src/space-private-only.mjs`).
- A kind only fills in start settings. It never holds notes from another workspace.
- The first screen's main button is "Write the first note". A quieter line says "Let Antigravity use this", and what that means.
- Two can't have the same name. The colour and symbol are picked to differ from the recent ones.
- **In the first version all workspaces are in the app's own folder,** each in a folder named by its code. Other drives come
  later.
- It is made in this order: folder, key, database, file with the code, entry in the list. What a crash leaves half made is
  cleared at the next start, and only if its database has never been opened.

## Keys _(Proposed)_

Today one key in the Keychain opens the research database. Every new workspace gets its own random key.

| Key | Kept | Opens |
|---|---|---|
| First key (today's) | Where it is now | Research in the first workspace |
| App key (new, one) | Keychain | The wrapped keys below |
| A workspace's research key | In its folder **and in each backup,** wrapped by the app key | Its research |
| A workspace's private key | As today, wrapped by the passphrase | Its private notes |

- **One more recovery key, not one for each client.** Without the app key, every new workspace and its backups are lost. So
  until its recovery key is saved, one card at the top of the window with all workspaces says so. Making a workspace is never
  interrupted for it. Backups don't yet say that they need it.
- The key is shown in the signed-in browser after the passkey is asked for again, or in Terminal with `npm run recovery-key`. It
  is never shown in the Antigravity pane. The user types one part back to confirm. The passkey check is a new one, for this
  request alone, with touch or the password. The answer is never cached or logged, and leaves the screen after a minute. Someone
  who signed in with the access code alone uses Terminal.
- **Only a passkey that is at least a day old shows it in the browser.** Who knows the access code can add a passkey, so a new one
  proves no more than the code. The terminal command always works.
- The two recovery keys have different names and a short check mark, so they can't be mistaken for each other.
- **The app key has an id,** written in the list and in every wrap. Only the web app makes it, under a lock, once, and never over
  one that is there. "Can't read the Keychain" is not "there is no key".
- **A wrap is tied to its workspace's code,** so a key file can't be used in another folder.
- **On a new Mac,** the typed recovery key opens the wraps, and they are wrapped again with that Mac's app key. `npm run
  recovery-key` can also bring every workspace in from a folder of backups.
- Only the first workspace may use the first key or a key from the environment. Any other without its own key is an error.
- A database without its key file, or the other way round, opens the repair screen. This is so for private notes too.
- Every file in a new workspace is encrypted, attachments and pictures included.
- One function finds the keys and one finds the settings folder, for the app, plugin, watchers, backup and command line. TEST
  has its own app key in a file, because it can't use the Keychain.

## The list of workspaces

`spaces.json`, in the settings folder, for this user only (mode 0600).

- For each: code, place inside the app's folder, what it holds, colour, symbol, state, format, and which connections may use it.
  When it was last backed up is in a file of its own. When something is due is only in its own database.
- **Names are sealed with the app key,** so the list opens no workspace to show itself. A workspace with only private notes has
  its name in its private database and nowhere else. Until unlocked it shows as "Locked workspace 2", with its colour and symbol. Its name can be changed only then,
  and a name that two of them share is not noticed while one is locked.
- **Only the web app writes it,** to a new file that is swapped in. The last good copy is kept. All other programs only read it,
  and check a workspace's state before they open it and before each write.
- **The list is sealed with a key made from the app key.** A list that was changed by hand, access included, opens the repair
  screen and gives nobody a workspace.
- **An older copy of the list is refused.** The list has a number that only goes up, and each workspace's database keeps the
  last one it saw. A lower number opens the repair screen, so putting back an old settings folder can't give access again.
- **A missing list is not a first start.** A mark in the first workspace's database says that a list was made. If the mark is
  there and the list isn't, or it is damaged, the repair screen opens and no assistant gets anything.
- The list can be made again from the file in each folder, which has the code and state. That gives no assistant access.
- **If the app key and its recovery key are both lost,** the user can let the app make a new app key. The first workspace then
  works again, because it has its own key. The others stay shut until the old recovery key is found.
- Two folders with the same code are never both opened. The app shows both dates and asks which one to use.

**States:** being made, ready, archived, being updated, being restored, needs repair. Anything that runs (a request, a watcher, a
backup) holds the workspace. A change of state is set first, then waits until nothing holds it. A hold ends when its program does.
A crash while one is updated or restored leaves it as it was before, or as it is after, so at the next start it goes back to the
state that it had. Only one whose folder is gone needs repair.

- **A list for another folder is an error,** not "no list". A job that was given the wrong folder then stops and says so.
- **While the first workspace's database can't be opened, nobody gets any notes,** the outside tokens included, because only that
  database can say whether the list is an older copy.
- **A fault in the list or in one workspace never stops the app.** It is in the problem log, and is tried again: after ten
  seconds, or when the list changes.

## Assistants _(Proposed)_

An assistant reaches a workspace only if the user gave it, and only its research.

- **A connection is known by a secret that the app gave it,** not by the name it gives itself. The app puts the plugin's in the
  settings folder, and the installed plugin reads it there, so there is nothing to paste. When it is gone, the plugin has nothing.
- **"Connections without a secret" is one line in the list.** It has the first workspace at the update, as today, and never another. The user can turn it off, and is asked to when Antigravity is taken off the first workspace. It is off after that one is archived, or after the list is made again.
- When there is a list, `--vault` and the environment setting have to name a workspace that this connection was given. It then has only that one.
- **Antigravity keeps the first workspace.** An outside token is for one workspace and never goes to another: its topics mean
  something else there. New tokens are in the list, with a new prefix,
  which older versions of the app don't read. Each has the topics that it may read and a last day.
- **"Tokens from before" is one line in the list too.** It has the first workspace, stays untrusted, and can be turned off. The list
  marks the tokens that were there at the update, because those can still propose notes without a card, until the user chooses for each one: a
  card each time, leave it so, or turn it off. They are asked on a card when workspaces are turned on (`src/space-old-tokens.mjs`).
  After "a card each time" there is no way back, because that would give it more. After the list is made
  again the line is off, so none of them works.
- **One workspace for each connection is the usual case.** Giving a second shows a warning: "It can carry words from one to the
  other, also if a web page tells it to". With two or more, all it writes is treated as "Use after I check", in the first workspace too. Review doesn't say yet that it can read another one.
- **With only the first workspace, nothing changes.** Tools, answers and errors are the same to the letter, however many exist. A plugin
  that has one other workspace uses the names with `_in` too, so that nothing is ever saved in the wrong one.
  Only what the connection may not do is refused in the door's own words.
- **With more, every tool needs `in`.** One tool lists the names and codes that this connection was given. Every change
  answers "Saved in Client A". There is no tool to switch, because two jobs in one connection would change each other's. The tools then have other names, so an older version of the app refuses them and doesn't save in the first workspace.
- **An assistant isn't told that others exist.** Not by name, number, error, path, link, history, backup list, repair notice or
  time taken. One that it wasn't given and one that isn't there get the same answer.
- **Each connection has a level,** and each workspace says which levels it accepts. Roger asked on 31 December 2026 to keep
  secure, trusted and untrusted AI apart. [ai-levels.md](ai-levels.md) has the levels and what each may do. A connection is
  trusted or untrusted, never secure. The user has to give the workspace **and** the workspace has to accept the level. Both are checked in the router,
  and both are in the sealed list. No level ever reaches private notes through a tool (rule 6).
- **An assistant on this Mac is trusted, or it is off.** Only a token from outside has topics of its own, so without trust the
  others would read a whole workspace.
- **What no longer fits is taken away,** and doesn't come back by itself. This is so when a workspace stops taking a level, and
  when the user trusts a connection less: it loses that workspace, and the kinds of work that its new level can't have.
- **An OK for an hour is for one connection.** For a token from before, the card names the one that asks, and the OK is for that one.
- **New outside tokens are made only on the screen of a workspace,** which asks who the user is. The older route that makes one is
  refused while there are workspaces.
- **A new connection starts as untrusted and with no workspace.** A new workspace accepts secure and trusted connections, not
  untrusted ones, until the user says so. The first workspace accepts all three, because it had them before. For the others the
  user can take that back under Assistants, and then the untrusted ones lose the workspace.
- **Taking one back works at once.** It is checked after the request has arrived in full, before each call in a batch, and
  before a change is saved (`src/space-recheck.mjs`), also when a tool waited for something in between. It is checked once more
  before the answer is given, with the level and what has to be left out as they are then.
- **Only the signed-in browser can change this,** and make, archive, copy or set the workflow of a workspace. The pane
  shows one workspace and its name: the first one when Antigravity has it, or else the first that it was given. Switching in the
  pane comes later. An assistant with several isn't shown the pane's own tools, and is refused them without the pane's pass.
- **One door checks each message,** before anything is opened: who is calling, which workspaces it has, and whether it may do this
  kind of work ([ai-levels.md](ai-levels.md)). It gives the message to the tools of one workspace. Outside tokens go
  through it (`src/external-callers.mjs`), and so does the plugin (`src/space-plugin.mjs`).
- **The app's page goes only to a trusted plugin,** never to a token, because the page holds the pass of the app's window. The
  assistant can have read that pass, so what needs the user's OK needs it for a click there too. A backup is the exception,
  because it changes nothing in the notes.
- **The developer copy of the plugin has no door,** so it refuses a folder that is or was in a list.
- With several, the tools end in `_in`, such as `thoughtknot_search_in`, and `thoughtknot_workspaces` lists the workspaces.

This is a check by the app. [GUIDE.md](../../packages/thoughtknot/GUIDE.md) says where every connection's limits end.

### Mail, alerts and watchers

- **The mail key, the mailbox and the alert addresses are set once, in Settings, for all workspaces.** Roger decided this on
  2 January 2027 (#3967). A watcher stays in its own workspace, and so does the name of the mailbox that it reads. Only the user
  chooses that mailbox.
- The tools in any workspace but the first are not told the name of the mailbox or the addresses in Settings, because those can
  name a client (`src/space-settings.mjs`).
- Ship 4 could keep a mail key for one workspace, in `space-settings.json`. That file is not read any more, and not removed.
- **The watcher job goes through all of them,** after the first one, each with its own settings (`src/space-jobs.mjs`). It leaves
  alone what is archived, shut or not updated yet. One that fails doesn't stop the others, and is named by its code. The job never
  updates a format. The list keeps no due times: only the web app may write it, and a look in each one is quick.
- **Reminders work for every workspace that isn't archived,** also while it is closed. The web app opens at most five closed ones in
  one pass, and waits five minutes after one failed. Each has its own switch for notices on the Mac. Outside the app, an alert from any but the
  first says "Something is due in ThoughtKnot", with no name and no words. A watcher's alert says "A watcher found something".
- Not there yet in a new workspace: the public lists, and reading the inbox folder.

## Links between workspaces _(Proposed)_

- Inside a note, `tk:note/ID` always means this workspace. It never looks in another.
- **Copy link** gives `/s/CODE/app?note=ID`, and no title. In the first workspace it stays `/app?note=ID`. A private note has no
  link.
- In a text, a link to another workspace reads "In another workspace". It has no title, preview, backlink or line on a map.
- To an assistant every form of such an address reads "Something is hidden here", also a pasted web address.
- Nothing is shown in, counted in or used as a source by another workspace. To use a note there, copy it there.

## Copying or moving a note to another workspace _(Proposed)_

Only the user does this: one note, a selection, or a whole topic. **Move this topic to a new workspace** is how a client's notes
leave today's workspace.

1. **Pick the workspace and a topic in it.** The app says what goes and what stays: "Goes: 1 note, 4 items, 2 files. Stays: 3
   links, old versions, comments".
2. **Copy,** all in one step there. Files are encrypted again with the other key, and are never on disk in plain form. The copy
   has an id of its own, so trying again after a crash can't make a second one.
3. **Read it back and compare,** files too. The note is now in both, and the screen says so.
4. **Put the original in the Bin** is one button, picked already for Move. It bins the note and all that went with it, as one
   group. Just before, it checks that the copy is still there, not in the Bin and the same as when it was compared. In the same step it checks that the original didn't change. If something did, nothing is binned, and the app offers to copy again. **Copy again** makes a new copy. The earlier one goes in the Bin only if it is unchanged. If not, both stay, and the app says so.

- **At every moment the note is in at least one workspace.** Nothing is put in the Bin by itself at a restart.
- **Undo** first brings the original back and checks it, then puts the copy in the other Bin. If the copy was changed, or something else there uses it now, it says so and asks first. What is used by something else stays there. "Keep both" brings only the original back.
  While a part of the original is missing, the copy stays. Undo is there until the window is closed, and the window says so. If the original is gone for good,
  Undo isn't offered.
- **Both log it.** The record with the other code is one that no assistant's tool can read. An assistant sees no more than a new
  note in one, and nothing in the other.
- **What can't go as it is:** old versions, comments and the journal stay. A link to a note that stays becomes plain words. A
  field is matched to one there with the same name and kind, or made. Only the choices of a field that are used go along,
  because the others can be names of other clients. A formula goes whole, so the screen shows the words in it that are such
  names. A frozen copy leaves out what was taken out of the note since. No id of a note that stays goes along, and no address of this workspace. A note that an assistant changed after your tick arrives
  as "not checked". A note with a data table is refused for now.
- **A file that can't be read stops the copy.** One that is damaged or gone is counted, and then the original goes in the Bin only
  when the user says so once more.
- **The screen names the assistants that can read the other workspace.** It asks for no passkey, because whoever is at the window
  can read the notes already.
- **Private notes can take a copy in** while they are unlocked. They never give one out this way.
- **Where it is:** the menu of a note or a topic, and **Move** in the message after a new note. It is not in the pane beside an
  assistant. From a topic it can start a new workspace too. That one is for research notes, and no assistant can use it at first.
- Old versions and comments stay in the original, which is in the Bin until that is emptied. The Bin says so.
- Links to notes that stay become plain text. An item that is also used elsewhere is copied and stays.
- The id is kept if it is free. If not, the note gets a new one, and links inside the selection follow.
- **Private notes** can take in a copy when unlocked. They can't be copied out in the first version. The app says so, and offers to
  open both side by side.
- A container with data tables (#3542) is refused in the first version. Later a whole table moves, with the tables that it links
  to or with their names as text.

## Workflow for each workspace _(Proposed)_

It is one setting on top of the baselines and Review of #3457. As agreed there, **an assistant's change always goes into the note
itself,** marked not checked, with Undo. What can wait is every other place that uses the note.

| Workflow | After an assistant's change, other places show | After your change |
|---|---|---|
| **Use straight away** | The new words. A note that you have ticked keeps its baseline until you look, as in #3457 | The new words |
| **Use after I check** | The last baseline, for every note. A new note by an assistant shows nowhere else until you look | The new words |
| **Formal** (later) | The last baseline | The last baseline, until you finish a review |

- No workflow lets an assistant check anything, and there is no "approved" status.
- A watcher counts as an assistant. How a change in the Antigravity pane counts is decided in #3457.
- **It is kept in the workspace's own database,** and read by the triggers in `src/baseline-guard.mjs` in the step that saves the
  change. So every program that saves there follows it at once, a change on its way too. A restore
  never makes it less strict: "after I check" stays, also when the backup is from before that. When the
  setting from before can't be read, it is "after I check", and the screen says so.
- **A new note by an assistant** keeps an empty baseline until you look. A place that should show it says that an assistant made it.
  So does one that an assistant brings back from the Bin. Putting it somewhere is not a second thing to check.
- Links between notes, and the timeline, have no baseline, so they show at once in every workflow, as in #3457.
- It is one setting of a workspace, and leaves room for others beside it, such as steps for research.
- Changing it decides nothing. What waits keeps waiting. Each change of workflow is in History. "Straight away" asks for
  the passkey or the access code, because what an assistant changes then shows without a check.
- The first workspace starts with "Use straight away", which is what the app does from Ship 2.

## Backup, restore and updates _(Proposed)_

- **Backups go in a folder for each code.** Counting and clearing old ones happens inside that folder only, and never removes the
  last good one. The first workspace's backups stay where they are.
- **A backup has everything that is needed:** databases, files, wrapped key and code. It is good only after it was opened with the key inside it. The job has no passphrase, so a backup of private notes says "Complete, not opened yet" when all of it matches. It is tested at the next unlock. The newest complete one and the newest opened one are never cleared, and neither state stops an install.
- Where they are: `spaces/CODE` beside the first one's backups (`src/space-backup.mjs`). When each was last safe is in `space-backups.json` in the settings folder, which only the job writes.
- The job goes through all, one at a time, the archived ones too. One that fails doesn't stop the rest. One without changes is opened and checked, not copied, and
  shows "Checked today, no change". Red means changes without a backup for three days.
- **Restore is on screen.** It refuses to go over another workspace, on the command line too. If the original is lost or broken,
  one button says **Use this copy from now on**. The old folder is set aside, not deleted. The copy takes its place on disk, so the jobs and an older version of the app find it too.
- How (`src/space-restore.mjs`): the copies are checked first. Then the workspace is shut, a whole new folder is made beside the
  old one, and the two are swapped. The user can pick a copy of the research notes, the private notes or both. A half that isn't
  picked stays as it is, or comes from its newest copy when it is gone. If it fails before the swap, nothing has changed.
- **A file that is missing makes a gap, not an end to the backups.** The copy is kept, the gap is counted and shown, and a new
  copy is made when the file is back.
- **While a restore runs, nothing else can open those notes** (`src/safe-restore.mjs`). The file `.in-use` in the folder is only for
  that, and may be deleted when the app is closed. This is so for the first workspace too, without any list.
- Folders that were set aside are in `spaces/.set-aside`, named by code and time. "Empty the bin" names them as places that still
  hold the items.
- **The first workspace is restored with the backup command for now,** because its folder also holds its backups and older versions
  use it. The command refuses while the app or the plugin has it open.
- A copy of private notes is tried two seconds after they are unlocked, once for each copy. A damaged one is made again by the next
  job. This is for the workspaces beside the first one.
- An export doesn't say which workspace it is from, and an import keeps the code that is there.
- Each restore raises a number in the list. Every program compares it before each call, and throws its bundle away if it changed. So nothing is saved in a folder that was set aside.
- A backup from before Ship 4 has no code. The app asks which one it is of, and shows its date and number of notes.
- **A release backs up every workspace first,** as one set for each install. If one fails, the install stops and names its code, and
  `--without-workspace CODE` goes on without it. That one isn't updated until it has a good backup.
- **A workspace is updated when the user first opens it in the browser,** each by itself, and never by an assistant or a job. The
  database makes a copy just before. If it fails, only that one
  stays shut, at its old format.
- The backup and watcher jobs keep the arguments that they have. The new version finds the list by itself, so the jobs still
  work after going back.

**After going back to a version from before Ship 4**

| | What the older app does |
|---|---|
| First workspace | Opens as before |
| The others | Doesn't know them, and leaves their files alone. No new backups until the next update |
| Addresses and tokens of the others | Not found |
| An assistant that was taken off the first workspace | Has it again. Going back names these and stops. It goes on with `--give-access-again` |
| A chat with an assistant that is still open | Start a new one. The install says so |

Between two versions that both know the list, going back names the workspaces that the older one couldn't open. The backup job
notes the format of each. `SPACES_ON` in `src/space-files.mjs` says whether a version uses the list. Step 9 sets it to true.

## Closing a workspace _(Proposed)_

| Action | What happens | When |
|---|---|---|
| **Archive** | A last backup is made, and without one it isn't archived. Then it is taken from every assistant, and watchers and live updates stop. It moves to "Archived" at the end of the list. One click opens it again, without assistants | First version |
| **Hand over** | A new, clean copy with a new key, locked with a passphrase that the user types, with readable documents beside it | Later |
| **Delete** | After 30 days in "Archived" | Later |

- **Hand over is built from live notes only.** The Bin, old versions, comments, move records, codes, connections, watchers, searches
  and private notes never go along. A test puts marked words in each of these.
- **Delete** checks the code in the folder and removes only files that the app knows. It lists every copy that it knows of, also the
  ones set aside by a restore, and says which it can't reach.

## Many workspaces

Made for 50, with 5 in use.

- One closes after 10 minutes without use. An open window, a request and a running job count as use.
- The list opens in 0.2 seconds and opens no workspace. Switching takes under 1 second, except the first time after an update,
  which shows "Updating Client A". Tests measure both, and memory with 5 open.
- **Public lists,** such as the CVE list, take about 500 MB each. Until all can share one copy, only the first workspace has them.

## How today's notes become the first workspace

1. The installer tells the web app which folder it uses today. Only the web app makes the list, and only after it has opened a
   database there. If the folder is still to be moved by the install, that move comes first.
2. **Nothing is moved, renamed or given a new key.** It gets the name "My notes" and a colour, which the user can change. Its
   code and a mark are written in the settings table inside its own database.
3. If the plugin or a saved setting points to another folder with notes, the app shows both with their dates and number of notes. The web
   app's one is picked already.
4. If the folder that the web app is told to use and the one in the list differ later, it stops and asks.
5. Everything that is set today belongs to it: assistants, tokens, mail, watchers and backups.
6. One line says it once: "What was called an area is now a topic. All your notes are in My notes."

The name, code and workflow need no new database format. The record of a move may need one. If so, it is added in step 8, by the
rule of one change to the format at a time.

## Other ways that were weighed

| Way | For | Against |
|---|---|---|
| **One bundle for each, in one program** (chosen) | Small change. One sign-in | The wall depends on rule 2, so a test has to guard it |
| One program for each open workspace | The strongest wall | More memory. Sign-in, live updates and the one unlock have to be passed between them |
| One database with a workspace column | Simple, and search across is easy | No wall: one key, one backup, and one missed filter leaks |

If the review of the built change finds that bundles leak, the second way is next.

## Order of work

All of it stayed switched off until step 9, which switched it on.

| Step | What |
|---|---|
| 1 | The list, states, holds, opening without creating, keys |
| 2 | A bundle for each, the code in every path and link, live updates kept apart |
| 3 | Assistants: secrets, tokens, `in`, the router |
| 4 | Backup, restore, install, going back. Mail and alert settings filed by code, and only then watchers |
| 5 | **Adversarial review of the built change** |
| 6 | On screen, browser and Antigravity: name, switching, New workspace, saving the key, restore, archive, workflow, new labels |
| 7 | A workspace with only private notes |
| 8 | Copy and move, a whole topic too |
| 9 | **Second adversarial review, of steps 6 to 8. Workspaces are turned on only when it passes** |
| Later | Switching in the Antigravity pane, hand over, delete, other drives, Formal, shared public lists |

If time runs out, step 7 goes to the next ship first. What slips gets its own review before it is turned on.

**The tests that have to stay**

- Two workspaces with marked words in notes, the Bin, old versions, move records, mail settings and pasted addresses. Every route,
  tool, live update, log, error and export of one is called, and fails if anything of the other is in it. A new route or tool that
  isn't in the test fails it.
- An assistant with one workspace gets the same answers, to the letter, before and after a second is made.
- Back up, clear the Keychain and the folder, and restore with only the recovery key. Private notes too (#3568).
- The version before Ship 4 started on settings from after it, where it also saves a setting.
- A missing folder, database, key file and list. None of them makes a new one.
- A crash after each step of making, copying and restoring.

## Waiting for Roger

- **Search across workspaces.** Not in the first version. It could be added for the browser only, showing just "Client B: 3
  matches". It makes the wall a little lower, so it is Roger's choice.

## Labels to change

**Done in step 6.** Stored ids such as `workspace-main`, file names and settings keys stay. "Private vault" stays.

| Now | Where | Becomes |
|---|---|---|
| New Workspace, Workspace name | `web/app.js` | New topic, Topic name |
| Workspaces (heading and label) | `web/index.html` | Topics |
| No … in this workspace yet | `web/mm-execution-views.js`, `mm-stage3.js`, `mcp-app.js`, `publisher-view.js` | No … in this topic yet |
| Active Workspaces, Workspaces & Threads | `web/mm-governance-deep.js`, `mm-portfolio-map.js` | Active topics, Topics & threads |
| Search and filter workspace | `web/search-filter-ui.js` | Search and filter this topic |
| Area, Research area, All areas | `web/app-shell-actions.js`, `research-scope.js`, `mm-dashboard.js`, `note-screen-*.js`, `stage2-*.js`, `mcp-app.js`, `mcp-shell.html` | Topic, All topics |
| Workspace (Settings), Workspace root folder, Vault Root Folder | `web/settings-dialog.js`, `mcp-shell.html` | General, and Folder of your notes |
| Vault, Backup & Sync, Vault Status, Local Vault | `web/settings-dialog.js`, `mcp-shell.html`, `mcp-app.js`, `mm-dashboard.js`, `mm-stage5.js` | Workspace and backup, Workspace status, Local workspace |
| Connected to … vault, Vault zone | `web/app.js`, `web/index.html` | Research notes, or Private notes |
