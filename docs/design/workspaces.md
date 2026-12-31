---
title: 'Several workspaces: one for each purpose, with a wall between them'
status: concept agreed with Roger on 31 December 2026. The parts marked Proposed are open. Not built
issue: '#3553, #3542, #3457, #3506'
scope: what a workspace is, opening and switching, keys, assistants, links, moving notes, workflow, backup and updates, closing, and how today's workspace becomes the first
---

# Several workspaces, with a wall between them

One app opens several workspaces: one for each client, one for a confidential research area, one for personal notes. Nothing in
one is ever seen from another. For when it ships, see the [roadmap](roadmap.md).

## Decisions

| Decision | By |
|---|---|
| Different workspaces for different purposes. Each holds research (L2), private notes (L1), or both | Roger |
| Workspaces are added as needed, such as one for each client or confidential research area. So there can be many | Roger |
| Each workspace has its own workflow, to some level | Roger |
| A workspace has its own files, key and backup. A **topic**, called an area or workspace until now, stays a filter inside one | Roger, on Claude's proposal |
| The database part gets its own adversarial review, on the design and on the built change | Claude, as Roger asked for Data (#3542) |
| Everything marked _Proposed_ below | Claude. Roger tries it in 🟠 TEST |

### The words

Roger settled these on 31 December 2026: **Workspace** is the walled-off group, **Topic** is what was called an area or workspace inside it, and
**Private vault** stays the locked part. They are defined in the [screen standard](ui-standard.md), "Words for places".

- The words on screen come from one place, `web/words.js`.
- They are not in any stored format or address. Code says `space`, and addresses say `in=`.
- All labels change in the ship that turns this on. The list is at the end of this page.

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
| Assistants | Given one by one | See all of the workspace they were given |

**What goes in one workspace only:** notes, tables, fields, tags, themes, files, history, the Bin, comments, watchers, reminders,
mail and alert connections, recent searches, typing that isn't saved yet, and which assistants may use it.

**What belongs to the app:** sign-in, passkeys, text size, language, shortcuts, the local AI model, and the words that mark
text as private.

## The wall

The rules that the rest depends on.

1. **Every request names its workspace.** There is no "current workspace" on the server. Two windows on two workspaces can't mix.
2. **A save that names no workspace is refused** when there is more than one. A page from before an update then asks to reload.
3. **Each workspace has its own store, database handle and caches.** Nothing in memory that holds notes is shared by the program.
4. **One workspace's code never gets another workspace's store.** Only the move (below) opens two, and only a person can start it.
5. **A workspace that can't be found is never made again.** If its folder or drive is missing, the app says so. It never starts an
   empty one in that place.
6. **Private data never reaches an assistant or a cloud tool.** The name of a workspace with only L1 is private data too.

## Opening and switching _(Proposed)_

- **The name is always on screen,** in words, with a colour and a symbol. Colour is never the only sign. It is in the top
  bar, in every box that makes something ("New note in Client A"), and on prints and exports.
- **Click the name to switch.** The list shows the pinned and recent ones first, with a search box from the eighth on. ⌘K also
  finds them. Closed ones are left out.
- **Switching loads the page again,** so nothing of the other workspace stays in memory. Typing that isn't saved is kept with its
  own workspace first.
- **Addresses carry a code, never a name:** `/app?in=CODE`. The code is 12 random letters and digits. Each window has its own,
  so two can be side by side.
- An address without a code opens the workspace used last. A link to a note without a code means the first workspace, because every
  such link was made there. An unknown code opens nothing and says so.
- The browser's tab and history show the workspace's name only when it has L2. A browser may copy its history to a cloud.
- **Private notes are unlocked in one workspace at a time.** Unlocking in another locks the first, by the same steps as the
  automatic lock, so typing is kept.

### A new workspace in one step

**New workspace** asks for a name and a kind, then opens it. Nothing else is needed.

| Kind | Holds | Assistants | Workflow |
|---|---|---|---|
| Client | L2 | None yet | Checked |
| Confidential research | L2 | None yet | Checked |
| Personal | L2 and L1 | None yet | Simple |
| Only private notes | L1 | Never | Simple |

- A kind only fills in the start settings. All of them can be changed later. A kind never holds notes from another workspace.
- **No assistant gets a new workspace by itself.** The new workspace's first screen has one button: "Let Antigravity use this".
- L1 is added to a workspace when it is first needed, with its own passphrase and recovery key.
- Two workspaces can't have the same name. The colour and the symbol are picked so that they differ from recent ones.
- New workspaces go in the app's own folder, in a folder named by the code. Another folder or drive can be picked. A folder that
  is synced to a cloud, is inside another workspace, or is for temporary files is refused.

## Keys _(Proposed)_

Today one key in the Keychain opens the research database. Every new workspace gets its own random key.

| Key | Kept | Opens |
|---|---|---|
| Today's research key | Where it is now | The first workspace's L2 |
| App key (new, one) | Keychain | The wrapped keys below |
| A workspace's L2 key | In its folder and its backups, wrapped by the app key | That workspace's L2 |
| A workspace's L1 key | As today: wrapped by the passphrase | That workspace's L1 |

- **One more recovery key, not one for each client.** The app key's recovery key opens the L2 of every new workspace. Making the
  second workspace asks once to save it. A line stays in Settings until that is done.
- The first workspace keeps its key, so backups and the recovery key from before still work.
- The wrap is tied to the workspace's code, so the wrapped key of one can't be put in the place of another.
- If the app key is missing while a wrapped key exists, the app stops and asks for the recovery key. It never makes a new one.
- L1 is not covered by the app key. Its passphrase and its own recovery key are the only ways in.

## The list of workspaces

`spaces.json`, in the settings folder, for this user only (mode 0600).

- For each: its code, folder, what it holds (L1, L2), colour, symbol, whether it is open or closed, and which assistants.
  **No names are in it.**
- The name is in the workspace's own database, so it is encrypted and goes along in a backup. For a workspace with only L1 it is in
  the private database. Until that is unlocked, the list shows "Private notes", its colour and its symbol.
- For a workspace whose drive is not connected, a sealed copy of the name of a workspace with L2 is kept beside the list.
- Each new workspace's folder has a small file with its code, so the list can be made again from the folders. Making it again gives
  no assistant access.
- A damaged list is never read as "no workspaces". The app opens the repair screen.
- The list is written to a new file and swapped in, under a lock, because the app and an assistant's process both read it.
- Two folders with the same code are never both opened. The second is shown as "A copy of Client A", to look in only.
- TEST has its own settings folder, so its list can't name a PROD workspace.

## Assistants _(Proposed)_

An assistant reaches a workspace only if the user gave it, and only its L2.

- **What is given is a connection,** such as the Antigravity plugin, or one token for an outside assistant. The name that an
  assistant gives itself is only a label.
- **Antigravity keeps the first workspace,** as today. It gets others when the user says so. An outside token is for one workspace.
  Tokens from before are for the first.
- **With one workspace, nothing changes for the assistant.** With more, every tool needs `in`, and the answer says which workspace it
  came from. There is no tool to switch, because two jobs in one connection would then change each other's workspace.
- **An assistant isn't told that others exist.** Not by name, number, error, link, history, count or list. A workspace that it
  wasn't given and one that isn't there give the same answer, word for word.
- **Taking a workspace back works at once,** from the next call, also when the assistant is already running.
- **Only the signed-in browser app can change this:** which assistant gets which workspace, a new workspace, closing one, moving a note,
  and the workflow. The app pane inside Antigravity shows the name and colour and switches between the workspaces that it was given.
  For the rest it opens the browser.
- Giving one assistant two workspaces shows a warning first: "It can carry words from one to the other".

This list is checked by the app. It is not encryption. A program with full use of the Mac account sits outside it, as
[GUIDE.md](../../packages/thoughtknot/GUIDE.md) says for every connection.

### Mail, alerts and watchers

- A mail connection belongs to one workspace. The one in use today stays with the first. A new workspace has none, so a client's workspace
  can't read personal mail.
- Watchers and alert addresses are set in each workspace. A watcher runs with only its own workspace open.
- The words that mark text as private apply everywhere, and a refusal never says which word it was.

## Links between workspaces _(Proposed)_

- Inside a note, `tk:note/ID` always means this workspace. It never looks in another.
- **Copy link** adds `in=CODE` and, as today, no title. A private note has no link.
- A link to another workspace only opens it. In the text it reads "In another workspace", with no title. The user has to open it to see
  more. There is no preview, no backlink and no line on a map.
- To an assistant it reads "Something is hidden here", as for anything it may not read.
- Nothing is shown in, counted in or used as a source by another workspace. To use a note there, copy it there.

## Moving or copying a note to another workspace _(Proposed)_

A person does this, one note or a selection at a time. No assistant can, or can see that it happened.

1. **Pick the workspace.** The app says what goes and what stays: "Goes: 1 note, 4 items, 2 files. Stays: 3 links, its history".
2. **Copy into the new workspace,** all in one step there. Files are locked again with that workspace's key, and are never on disk
   unlocked.
3. **Read the copy back and compare it,** files too.
4. **Put the first one in its Bin.** A copy skips this step.

- **If it stops part-way, the note is in at least one workspace, never in none.** A record of each move is kept in both workspaces. At
  the next start the app finishes the move, or shows that the note is in both.
- **Both workspaces log it:** when, who, and which workspace by code. The user sees the name. An assistant sees "added" or "removed".
- **Old versions and comments stay behind** unless the user ticks them, because they may hold words that the other workspace should
  not have. They stay in the first workspace's Bin until it is emptied. The Bin says so.
- Links to notes that stay become plain text. Items that are also used elsewhere are copied, and stay where they were too.
- The id is kept if it is free in the other workspace. If not, the note gets a new one, and links inside the selection follow.
- **Undo** takes the note out of the new workspace and back out of the Bin. If it was changed since, the app asks first.
- **From L2 to L1** works if the other workspace is unlocked. **L1 to anything** is not in the first version: only one L1 is open at a
  time, and making private notes less private is its own step.
- A container with data tables (#3542) is refused in the first version, and the app says why.

## Workflow for each workspace _(Proposed)_

It uses the baselines and Review of #3457. There is no second approval system.

| Workflow | An assistant's change | The user's change | Good for |
|---|---|---|---|
| **Simple** | Goes in, marked not checked, with Undo | Goes in | Personal notes |
| **Checked** | Waits in Review | Goes in | Clients, research |
| **Formal** | Waits in Review | Is a draft until Review is finished. That makes a dated baseline | Reports and decisions |

- Every assistant's change stays "not checked" in all three. No workflow lets an assistant check anything.
- There is no "approved" status. A dated baseline is the record, as agreed for #3457.
- Changing the workflow decides nothing by itself. What waits keeps waiting, and is still decided one by one.
- Each change of workflow is in that workspace's History.
- The first workspace starts with what the app does on the day of the update.
- A step-by-step editor for workflows is for later.

## Backup, restore and updates _(Proposed)_

- **Each workspace has its own backups,** with its own number kept. The daily job goes through all of them, one at a time. One that
  fails doesn't stop the rest. A workspace that hasn't changed since its last good backup is skipped.
- The list shows the last good backup of each. Red after three days, or when its drive is missing.
- **A backup says which workspace it is of.** Restoring it over another workspace is refused. Restoring to a new folder gives a copy to
  look in.
- **A release backs up every workspace before it installs.** If one can't be backed up, the install stops and names it. If a drive
  isn't connected, the user can go on without that one.
- **A workspace is updated when it is first opened,** each by itself, with a copy taken just before, as today. If one fails, it stays
  closed at its old format and the others work.
- **Going back a version:** the first workspace opens as it did before. An app from before Ship 10 doesn't know the others, and leaves
  their files alone. The install says so.
- The install turns on "all workspaces" for the backup and watcher jobs. Until then, the list shows new workspaces as not backed up.

## Closing a workspace _(Proposed)_

| Action | What happens | Way back |
|---|---|---|
| **Archive** | A last backup is made. Assistants and watchers stop. It leaves the list | Open again, one click. Assistants stay off |
| **Hand over** | Makes one folder with a checked copy, locked with a passphrase that the user types. L1 is left out unless ticked | The workspace is still here. Then archive or delete it |
| **Delete** | Type its name. It says what is deleted and which copies the app can't reach. It waits 30 days, then the files, the key and the backups that the app knows go | Until the 30 days end |

- Hand over gives the copy a new key, so what is handed over opens nothing else.
- The app key is never deleted. The backups made for a release are deleted for that workspace too.
- The first workspace can be archived. It can't be deleted in the first version.

## Many workspaces

Made for 50, with 5 in use. A closed workspace costs only disk space.

- A workspace opens when it is first used, and closes after 10 minutes without use. Watchers open theirs, one at a time.
- The list opens in 0.2 seconds with 50 workspaces, and switching takes under 1 second. Tests measure both.
- **Public lists,** such as the CVE list, take about 500 MB. Later all workspaces share one copy, with its own key, because the data
  is public. What is turned on, searched for or saved stays in each workspace. An assistant isn't told that another workspace has a
  list. Until then each workspace has its own, and only if the user turns it on.

## How today's workspace becomes the first

1. The updated app finds no list of workspaces. It finds the workspace the same way as today, and writes a list with that one in it.
2. **Nothing is moved, renamed or given a new key.** Its files stay as they are. It gets the name "My notes" and a colour, which
   the user can change.
3. If the web app and the Antigravity plugin point to two different workspaces, the app asks which is which. It doesn't guess.
4. Everything that is set today, such as assistants, tokens, mail and watchers, belongs to that first workspace.
5. With only one workspace, the app looks and works as before, plus the name in the top bar.

No new database format is needed. The name and the workflow are settings in the table that each database has for itself. So it
doesn't wait for, or hold up, another change to the format.

## Order of work

Each step is one pull request or more. Steps 1 to 4 show nothing and stay switched off.

| Step | What | Touches |
|---|---|---|
| 1 | The list, codes, names, the app key and wrapped keys | New files, `key-ring.mjs`, `recovery-key.mjs` |
| 2 | One server with several workspaces, `in=` on every request | `server.mjs`, the few places in `web/` that call it |
| 3 | Assistants: what is given, `in` on tools, tokens | `mcp-handlers.mjs`, `external-mcp-tokens.mjs` |
| 4 | Backup, restore, install, watchers for all | `backup-cli.mjs`, `scripts/plugin-*` |
| | **Review of the built change. Workspaces are turned on only after it passes** | |
| 5 | On screen, in the browser and in Antigravity: name, switching, New workspace, archive, new labels | New files in `web/`, the top bar |
| 6 | Move and copy, links between workspaces, hand over, delete | New files, the Bin |
| 7 | A workspace with only L1 | `sqlite-mission-adapter.mjs`, `server.mjs` |
| 8 | Workflow | After Review (#3457) |
| 9 | One shared copy of the public lists | `feed-file.mjs` |

If time runs out, 9 goes to the next ship first, then 8.

**The test that has to stay:** two workspaces with marked words in each. It calls every route and every tool on one, and fails if a
marked word, name, code or count of the other is in the answer. A new route or tool that isn't in the test fails it.

## Labels to change

Stored ids such as `workspace-main`, file names and settings keys stay. "Private vault" stays.

| Now | Where | Becomes |
|---|---|---|
| New Workspace, Workspace name | `web/app.js` | New topic, Topic name |
| Workspaces (heading and label) | `web/index.html` | Topics |
| No … in this workspace yet | `web/mm-execution-views.js`, `mm-stage3.js`, `mcp-app.js`, `publisher-view.js` | No … in this topic yet |
| Active Workspaces, Workspaces & Threads | `web/mm-governance-deep.js`, `mm-portfolio-map.js` | Active topics, Topics & threads |
| Search and filter workspace | `web/search-filter-ui.js` | Search and filter this topic |
| Area, Research area, All areas | `web/app-shell-actions.js`, `research-scope.js`, `mm-dashboard.js`, `note-screen-*.js`, `stage2-*.js`, `mcp-app.js`, `mcp-shell.html` | Topic, All topics |
| Workspace (Settings), Workspace root folder, Vault Root Folder | `web/settings-dialog.js`, `mcp-shell.html` | General. The folder is shown with each workspace |
| Vault, Backup & Sync, Vault Status, Local Vault | `web/settings-dialog.js`, `mcp-shell.html`, `mcp-app.js`, `mm-dashboard.js`, `mm-stage5.js` | Workspaces and backup, Workspace status, Local workspace |
| Connected to … vault, Vault zone | `web/app.js`, `web/index.html` | The workspace's name, and Research or Private |
