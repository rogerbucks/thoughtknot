---
covers: "Apps for iPhone, iPad and Mac on one set of data. Where the data lives, the safety core, sync, the move from the web app, Claude, and the order of building."
---

# Native apps for iPhone, iPad and Mac

The owner asked for native apps on 24 December 2026, all on the same data. This file says what they must do. Nothing
here changes a rule in [01](01-purpose-and-invariants.md) or [12](12-integrity-and-security.md): every one of them
holds on every device.

## Decisions

The owner made these on 24 December 2026.

- **The native apps are the home of the data.** The web app's store opens only from a page inside Claude, so no other
  app can share it. The data moves once. The web copy then stays as a read-only archive.
- **A native shell and a safety core come first.** The web app's views run inside the native app from the first
  version, so no feature is lost. Views become native in order of use: canvas, drawing by hand, notes, Document and
  Outline first.
- **Claude is reached through the owner's Claude plan on the Mac.** iPhone and iPad use tools on the device. A key of
  the owner's own is optional.

## Where the data lives

- **Must: one home.** The owner's private cloud database, which only their own account opens. There is no server of
  the app's own.
- **Must: a full copy on each device.** Every record is on the device, so the app works with no network.
- **Must: a save lands on the device first.** It never waits for the network. It is then queued for the cloud, and the
  queue survives a crash, a restart and days offline.
- **Must: private.** No shared space exists until named sharing ([37](37-named-sharing.md)) is built.
- Each workspace is one zone of the database, so a change of several records in one workspace is saved whole.
- Pictures, recordings and files are kept as files beside the records, and fetched when first needed.
- The store keeps each record under its collection and id. So it holds the data with or without the changes that are
  on trial in [36](36-page-model.md).

## The safety core

- **Must: one gate on each device.** Every write passes it, whoever makes it: a person, Claude, an import, a
  shortcut, a widget, or a change arriving from another device.
- **Must: the same rules as the web app.** The checks on a record, the trust labels and the merge of a stale save are
  written once, as cases in a file. The web app and the native core must both pass every case.
- **Must: no screen code in the core,** so it is tested alone.
- A write from a web view inside the app is checked by the page and then by the core. The core has the last word.
- **Must: new ways in can add and propose only.** A shortcut, a widget or an automation can never Confirm, share or
  delete for good.

## The bridge to the web views

The web views find their store where they find it inside Claude. Inside a native app a small script stands there
instead. It carries each call to the native side as one message, and carries the answer back.

- **Must: the page is not changed for it.** The same built page runs inside Claude and inside a native app.
- **Must: the script checks nothing and keeps nothing.** The native side holds the data and checks every write.
- **Must: only plain data crosses,** as JSON. Each side gets a copy and never the other side's objects.
- **Must: every message carries the version of the bridge.** The native side refuses a version it does not know.
- **Must: a refusal reaches the page** with a code and a sentence. The page shows it as it shows a failed save today.
- **Must: an answer nobody asked for is dropped.** So is anything that is not a message.
- A listener gets the whole list, or the one record, now and again after each change. The page can let go of it.
- To a native app each message goes as JSON text. An answer may come back as JSON text or as an object.
- In a native app the person holding the device is the owner. The store, the person and Claude are bridged so far.

| Message from the page | The native side answers |
| --- | --- |
| `whoami` | the person: an id and a name |
| `get`, with a record's path | the record, or none |
| `list`, with a collection's path and at most one "field equals value" | the records |
| `set`, `update`, `delete`, with a record's path | done, or a refusal |
| `watch`, with a number, a path and `doc` or `list` | the record or the list, now and after each change |
| `unwatch`, with that number | nothing |
| `claude` | what Claude can be asked, or none where the app cannot ask it |
| `ask`, with the turns, the size of model, whether to search the web, pictures, and the functions of the page Claude may use | Claude's whole answer and the pages it found, or why there is none. On the way: the answer so far, and each function to run |
| `models` | the names of the models that run on this device |
| `save` | hands a file to the person: the app shows its panel, and answers once it is saved or declined |
| `mic` | what the app may do with the microphone: granted, prompt, denied or unavailable |
| `upload`, with a new id, a name, a kind and the bytes | keeps a picture or file in the store, and says how many bytes |
| `ask` that names one of those models | as for Claude, but the request goes to that model |
| `tool`, with what that function gave, or why it failed | nothing |

### A save must follow the stored copy

The web app gives every save of a record a higher `rev` than the copy it was made from. The native side holds it to
that.

- **Must: a save whose `rev` is not higher than the stored one is refused,** with the code `aborted`. It was made from
  an older copy, or in the same moment as another save. Nothing is kept and no listener is told.
- A stored record with no `rev` takes any save. So does a place with no record yet.
- The same record sent again is no change, and is let through.
- A whole save that leaves a field out is a change. It needs a higher `rev`.
- The change log is left out of this rule. The page writes each of its records whole, with no `rev`.
- A delete carries no `rev`, so it is not held to this rule yet. Sync between devices must settle it.
- The rule holds for the collections of a workspace. The page keeps other things beside them: the history of
  versions and the text read from a document. Those are plain data, and each is written whole over the last.

### Every view is held to the rule

- The browser scenarios run every view of the page over a mock of the store inside Claude.
- That mock now applies the rule of the device to each save of a workspace record, as the scenario runs.
- **Must: a save the device would refuse fails the scenario,** with a line that names the save.
- The scenario `devicerule` shows which saves are reported and which are let by.
- Every other scenario passes it. So no view is known to make a save that the store on a device would refuse.
- What this does not show: a view no scenario opens, and the rule on Confirm, which only the bridge test runs.

### When the store on the device fails

- **Must: a failure is never an empty answer.** A record that cannot be read is an error with the code `unavailable`.
  It never reads as "no record", which would let a save go over it unchecked.
- **Must: a save that was not kept is an error.** The page is told, and no listener hears of a change.
- A listener of something that cannot be read is told the error once, and is then let go.

## Confirm in a native app

Inside Claude the page is the whole app, and the page decides what a Confirm is. In a native app the core does not
rest on the page's word.

1. **Must: a save from a page never makes something official by itself.** A save that would raise an item, a link or
   a finding to official is held. It is not kept, and no listener is told.
2. **Must: only the app's own button completes it.** The app shows its own sheet, outside the web view. The sheet
   shows the record as the save would leave it, and has two buttons: Confirm and Cancel.
3. **Must: no message presses that button.** A page, a shortcut, a widget and Claude have no way to it.
4. **Must: the Confirm covers only what the sheet showed.** When the stored copy changed since, the Confirm is
   refused with the code `aborted`, and nothing is saved.
5. Cancel answers the page with the code `cancelled`. The page shows it as a save that was not made.
6. A confirmed save still passes every other check, and is then kept as any save is.
7. Saves that wait are shown one at a time, oldest first. The sheet says how many more wait.
8. A record that is official already is saved without asking. So is a label that is lowered.
9. **Must: an app with no such sheet refuses the save,** with the code `permission_denied`.
10. The page is not changed for any of this. Its own Confirm form saves as before, and the save waits for the button.

Still to do: Undo of a lowered label, and a restore from a backup file, ask once for each record. One sheet for many
records is not built.

## Sync between devices

1. A device sends a finished change to the cloud, naming the copy it was made against.
2. **Must: a stale save is refused.** When the cloud holds a newer copy, it refuses the save and returns both. This
   closes the gap in [12](12-integrity-and-security.md) for two saves in the same moment.
3. **Must: merge by field.** A field only one device changed keeps that change. A field both changed keeps the stored
   copy, and the person is shown both. Nothing is dropped in silence.
4. **Must: a Confirm covers only what was seen.** It never lands on a newer copy with other content. When the facts
   of an official record change in a merge, it goes back to "not checked".
5. **Must: official travels only with its stamp.** A record arriving by sync is official only with the time of the
   person's own Confirm.
6. **Must: only finished changes are sent.** Another device never sees half of a change of many records.
7. **Must: a record arriving by sync is checked.** One that fails is set aside and named. It is never applied.

More rules:

- Every change keeps who, what, when, the values before and after, and which device.
- Versions and the recycle bin sync, so a restore works from any device.
- A device that was offline for weeks merges by the same rules. An edit to a record deleted elsewhere is kept as a
  version, and the record stays in the bin.
- Signed out of the cloud account, the app keeps working on the local copy. Sync starts again only for the same
  account.
- When the cloud is full, saves still land on the device. The app says plainly that they are not yet backed up.
- Snapshots are kept on each device, outside the synced data. The backup file of [18](18-backup-and-restore.md) keeps
  its format, so a backup from the web app restores in a native app and the other way round.
- A key for Claude is kept in the device's own secure store. It is never in a record, a backup or a prompt.

## Moving from the web app

1. The person downloads a full backup from the web app.
2. The native app reads the file and shows a plan first: how many records it will add and how many it will skip.
3. Every record passes the gate. An official label is kept only with the stamp of the person's Confirm.
4. The app compares counts and a fingerprint of each record with the file, and shows the result.
5. **Must: nothing is deleted in the web app.** It becomes the archive.

- **Must: uploaded pictures, recordings and files move too,** with their own counts and fingerprints. The backup file
  does not carry them today.
- **Must: no real data moves before the owner says so.** Until then the move is tried on the sample workspace.

## Claude

| Route | Where | Used for |
| --- | --- | --- |
| Claude Code on the owner's plan | Mac | Research with web search, review, Ask Claude, anything that proposes records |
| Tools on the device | iPhone, iPad, Mac | Dictation, reading handwriting and scanned pages, translation, small tidying jobs |
| Ask later | iPhone, iPad | A request saved now and run by the Mac when it is next on. The results wait as proposals |
| The owner's own key | Any device | Research away from the Mac, at once |

- **Must:** every rule of [04](04-ai.md) holds on each route. Claude reads and proposes. It never confirms, shares or
  deletes for good.
- **Must:** content held back from sharing ([19](19-obsidian-sync.md)) is held back on every route.
- The smallest models are not used for research.

### Claude in the Mac app

The page asks Claude as it does inside Claude. On a Mac the app puts the request to Claude Code, Anthropic's own
program, on the owner's own sign-in.

```text
page  ->  bridge  ->  core checks it  ->  the owner said yes  ->  Claude Code  ->  Claude
page  <-  bridge  <-  the answer as it is written, or why there is none  <-  Claude Code
```

- **Must: the owner is asked before the first request,** by the app and not by the page. The answer is kept on that
  Mac, and a switch in the app's menu changes it.
- **Must: only a Claude plan is used.** The app asks Claude Code how it is signed in. With a key that is paid for by
  use, nothing is sent.
- **Must: the app never reads, keeps or passes on the sign-in.** Claude Code holds it.
- **Must: Claude gets no tools of the computer.** It cannot read files, run commands or reach a connector. It can
  search the web only for a request that asks for that, and the page asks the person first, as before.
- **Must: a request is never among the words of the command,** where other programs could read it.
- Claude Code starts in an empty folder, with none of the person's settings, and keeps no history of the request.
- Two requests run at once and the rest wait. Past eight they are refused. One request may take five minutes.
- A picture is made smaller before it is sent.
- **Must: a failure reaches the person in words.** With no sign-in, they are told how to sign in.
- An answer is a proposal, as everywhere. Nothing is saved until the person adds it.
- An iPhone cannot start another program. There the page is told that Claude is not available, and offers no button.

#### Functions of the page

The chat, the watch on a canvas and the check of test questions let Claude use functions of the page. Claude can read the
canvas with one and add a question with another.

- **Must: Claude can run only what the page offered with that request.** The page runs the function itself, so its own
  rules hold. A function that fails tells Claude why, and the request goes on.
- **Must: a page that starts again gets nothing meant for the page before it.**
- A request offers at most 40 functions, and one result holds at most 32 KB of text.
- A request with functions cannot search the web itself. A function of the page may ask Claude for a search.
- Such a request may take ten minutes. It waits in a queue of its own, so a search it asks for never waits behind it.

#### A model on this Mac

A mission can be helped by a model that runs on the Mac itself, through Ollama, a program the person installs.

- **Must: nothing the request holds leaves the Mac.** The app speaks to one address, which is this machine. It uses no
  proxy and follows no answer that points elsewhere.
- **Must: a model that Ollama runs on a server is left out.** Ollama lists those beside the others. The app reads the list
  again before each request, since a name can come to stand for another model.
- A request that names such a model never goes to Claude. When the model does not answer, the person is told.
- Such a model answers in words alone. It gets no web search, pictures or functions of the page.
- Ollama silently drops the start of a request that is too long. So the app asks for room by the length of each one, and
  refuses more than 84,000 bytes.
- One request runs at a time, for at most ten minutes.
- The app does not ask before the first request, because nothing is sent away. The person chose the model for the job.

#### Staying inside the plan

An account with usage credits on goes on past the plan's limit, and is charged for it.

- **Must: a request that usage credits would pay for is not sent.** The app first asks Claude Code how
  much of the plan is used. That asks Claude nothing.
- One request may cross the limit midway. Then the app tells the person, and asks nothing more until the limit resets.
- Claude Code cannot always say how much is used. The first question says so, and where to turn credits off.

#### Still to do

- Another person's use of this route needs a new look at Anthropic's terms first.
- No answer from Claude has come through it on a Mac yet. The tests put a small script in the place of Claude Code.

## What each device leads with

| | iPhone | iPad | Mac |
| --- | --- | --- | --- |
| Leads with | Capture and review | Canvas and pen | Research, writing and keyboard |
| Layout | Content fills the screen, with Menu, Ask or do and Tools at the bottom | Canvas with a side panel that hides | Side panel, content and details, with a full menu bar |
| Capture | Share sheet, lock screen, voice | Share sheet, drag from another app | One key from any program, menu bar |

The rules of [30](30-interface.md) hold in each layout. An action happens at once and offers Undo. Nothing pops up
by itself. Long lists are never cut off, and a view always opens.

## The order of building

Each stage is usable before the next begins, and ends at a test the owner can judge.

| Stage | What is built | It ends when |
| --- | --- | --- |
| 0. Proof | The web views over a local store on a phone, one record through the cloud with a stale save refused, and the sample workspace moved from a backup file | All three work, and the owner says go |
| 1. The whole app | Core, local copy, sync, native Home, capture, search and settings, the web views inside, and the move | The owner's data matches the backup, checked on their own phone |
| 2. Native feel | Canvas with pen, note editor and details, Document and Outline | The canvas feels right to the owner on a tablet |
| 3. Claude and the system | The connector, tools on the device, widgets, shortcuts, system search, the Obsidian folder | No new way in breaks a rule |
| 4. The rest | The other views, most used first | Each view is replaced in turn |

## Built so far

- The checks on a record and the merge of a stale save are written as shared cases. The web app's own rules and the
  native core both pass them.
- Reading a backup file and planning its import are written as shared cases too. Both sides pass them.
- The plan is made from made-up data only. It reads the store and writes nothing.
- The bridge script is written. In a browser test the whole page runs over it against a stand-in for the native
  side.
- The native side of the bridge is written in the core. It answers each message, checks every write, and lets a page
  write only inside the person's own data. A refused write keeps nothing and tells no listener.
- The messages and answers are shared cases. The core and the browser stand-in both give them.

### The shell and the store on the device

- The shell is written: a web view that holds the page and carries each message to the core as JSON text. Only the
  page's own frame may speak. The Mac job builds it for macOS and, unsigned, for the iPhone and iPad simulator.
- A Mac window around the shell runs the page on made-up data. It has not been started on a Mac yet: the build
  machine only compiles it.
- The store on the device is written: one SQLite file, one row for each record. It gives every answer of the bridge
  cases, as the store in memory does. What was saved is there when the file is opened again.
- The Mac window keeps its made-up data in memory, or in a store file when one is named.
- A save that does not follow the stored copy is refused. Every browser scenario holds the page's saves to this.
  That test covers a few kinds of save. The other views must be run over the bridge before real data moves.
- The store checks and then saves as two steps. That is safe while one app holds the file. Sync must not write past it.
- Confirm is a native button. The core holds a save that would make something official until the app's own sheet
  is answered. In the browser test the page's own Confirm form waits for that button, cancelled and pressed.
- The sheet itself has not been seen on a Mac yet: the build machine only compiles it.
### The apps

- A Mac app is put together from the shell, the page and the bridge script, with no Xcode project. It opens with a
  double click and keeps its made-up data in a store file of its own. The Mac job builds it and keeps it as a
  download.
- That app has a local signature only, so macOS warns before it opens a downloaded copy. Signing it with the
  owner's certificate is not built yet. Its name and its id are not registered with Apple and can still change.
- The app for iPhone and iPad is a project for Xcode. It packs the page and shows it with the same shell, Confirm
  sheet and store file as the Mac app. The Mac job builds it for the simulator with nothing signed.
- It has not run on a phone or in a simulator yet: the build machine only compiles it. It has no icon of its own.
- Putting it on a real iPhone needs the owner's signing, from Xcode on a Mac or from keys given to the build.
- Open: the page's gate, not the core, still tells Claude's writes from the person's own.
- The plan does not yet take the recycle bin and earlier versions of a file. It counts their rows, so it never looks
  complete when it is not.
- The core reads those two lists as the page reads them (`readHistory`). Each row must be a copy the app could have
  made, at the id it would have. Only the fields such a copy has are taken. The shared backup cases hold both readers.
- The core plans them as the page plans them (`planHistory`). The shared backup cases hold both planners.

### The recycle bin and earlier versions in a restore

- They are only ever added. **Must: a copy never takes the place of one the store holds.**
- A deleted record comes back to the bin only while its record is not there, and for thirty days after its delete.
- A version comes back only for a record that is there, in the bin, or restored by the same file.
- A version gives way to one the restore itself is about to write at the same place.
- A copy whose record fails the checks is left out and counted.
- A list the store could not read is left whole, and the plan says so.
- A note kept with the items is known to the bin and the history as a note.
- Restore writes them in the same save as the records: all of it is kept, or none.
- A place that was filled since the plan was made is left as it is. The copy there is never written over.
- The restore screen says how many deleted records and earlier versions it will add. It also says how many of the
  file's it will not add.

### What a restore keeps of its own

- **Must: the copy a restore replaces is kept as an earlier version,** unless the history already holds it. So a
  restore can be taken back by hand, record by record. There is no Undo of a whole restore in a native app yet.
- The restored copy is kept as a version too, marked as a restore, with the fields that changed.
- The page keeps the same two when it restores. Records with no history, such as a note's place, keep none.

### Writing an import

- The core writes a plan into the store on the device: every record of the plan, or none.
- **Must: a plan made before the store changed is refused,** and nothing is written. The person plans again.
- **Must: every record passes the checks again, as a restore.** A plan built by hand gains nothing by it.
- A shared record is left out and counted. A native app has no shared store, and files nothing shared as the
  person's own.
- A record the file holds twice is kept as its later copy, as the web app keeps it.
- A second import of the same file puts each record back again. The web app does the same.
- An import with nothing to add and nothing to put back cannot be started.
- Listeners hear of an import once it is written. No message from a page starts one.
- It has only ever run on made-up data.

### The person's own workspace

The apps are named ThoughtKnot, with the id `app.thoughtknot` on the Mac and the iPhone (the owner, 25 Dec 2026).
The older editor app of that name is retired.

- **Must:** the person's own data is kept apart from the sample. It is in a folder named `ThoughtKnot` under the
  app's own folder. The folder holds one store file and a small file that says who it belongs to.
- **Must:** an app opens the workspace when the device has one. It opens the sample only when the device has none.
- **Must:** a workspace starts only from the person's own backup file. The app shows the plan first. Then the whole
  file is restored and kept, or no workspace is made. It is built beside its place and moved there when it is whole.
- **Must:** the workspace belongs to the person the file names. The id is the one the web app used, so each
  Confirm stamp still names its person.
- **Must:** a workspace that is there is never replaced. A later backup file is restored into it, by the same rules.
- **Must:** a workspace that cannot be opened is shown as an error. The app shows neither the sample nor an empty
  store in its place, where the person would take their data for lost.
- A backup file picked while the sample is shown starts the workspace. It is never restored over the sample.
- The window shows the sample until the app is opened again. The sample keeps its own folder and is not deleted.
- On a Mac the person's name is the name of who is signed in. It can be changed later.

### Every kind of record is restored

The page keeps more kinds of record than the first build of the core knew. Later parts of the page add them: a
note's place on a page, sections, live lists, recipes, layouts, templates, captures, highlights, linked copies and
missions. A restore that left them out looked whole and was not (found on the owner's own data, 25 Dec 2026).

- **Must: a restore brings back every kind of record the page keeps in a workspace,** the later ones too.
- Their copies in the recycle bin and their earlier versions come back by the same rules as any other.
- **Must: the shared cases name every kind.** The test fails when a part of the page adds a kind they do not name.
- A record of a later kind passes the same checks: it is an object, it belongs to a workspace, it is not too big.
- The rule that a save must follow the stored copy is not yet held for the later kinds.
- **Must: a file picked after a workspace started is told so.** The window still shows the sample then. The file
  is never measured against the sample's person, and never called someone else's.

### A backup from the app

- The Mac app has "Save a Backup File…" in its File menu. The page cannot reach it.
- **Must: the file holds everything the person keeps:** every kind of record, the recycle bin and the earlier
  versions. It is in the form the web page writes, so either side can restore it.
- **Must: the file is whole or it is not made.** A list the store cannot read stops the backup.
- Making a backup changes nothing in the store. The same store gives the same file.
- The person chooses where the file is saved. A sheet then says how much it holds.
- The file is encrypted when the store is ("Encryption" below). Until then it is as private as its folder.
- A file saved here and restored gives back the same records, with each Confirm as it was.
- Still to do: the same control on the iPhone and iPad.

### Updates

The Mac app updates itself (the owner, 25 Dec 2026). It uses Sparkle, the updater most Mac apps outside the App
Store use. The owner chose it and made the update key.

- A build is published each night that the app has changed, and by hand for a fix that cannot wait.
- **Must: an app installs only a build signed with the owner's update key.** The app holds the public half. The
  private half is a secret of the repository, and a safe copy is with the owner.
- **Must: a published build is signed with the owner's Developer ID and notarised by Apple.** Nothing unsigned is
  published. A key that is not set stops the run and names the key.
- **Must: no key is ever beside code of the repository.** One job has the keys. It has no checkout, and runs only
  Apple's tools and the updater's signing tool on the file an earlier job built.
- **Must: the feed is written only after the signature is checked against the key inside the app.** A build signed
  with another key would be refused by every installed app, so it is never published.
- The feed is uploaded after the build it names. It never names a file that is not there.
- An installed app looks once a day. It downloads a newer build and installs it when the app is next closed.
  "Check for Updates…" in the app's menu looks at once.
- Each build has a number made from its time, so a later build always has a higher one.
- **Must: a build to try out never looks for updates.** It names no feed, and has no such menu item.
- The whole app is downloaded each time. Nothing is patched in place.
- The first signed build is installed by hand, once. After that the app keeps itself up to date.
- It has not yet run: the first run of the workflow is the first test of the certificate and the keys together.
- Still to do: a copy of the store before a new version first opens it.

### Encryption

- The Mac app has "Encrypt My Data…" in its File menu. The page cannot reach it, and never sees a key.
- **Must: each record is encrypted before it is written to the store on the device.** The cipher is AES-256 in GCM
  mode, from Apple's own library. Nothing here is a cipher of our own making.
- The key is 32 random bytes from the system. It is kept in the device's Keychain, and in no file or log.
- **Must: the person saves a recovery key before anything is encrypted.** The app shows it once the person asks,
  and they type its last five characters back. It is the key itself, written out with a check for mistyping.
- **Must: a store kept in plain is converted whole or not at all.** Each record is encrypted, opened again and
  compared before it takes the plain one's place, in one transaction. A failure leaves the store as it was.
- After the conversion the file is rewritten, so the plain text is gone from its pages too.
- **Must: an encrypted store opens only with its own key.** With no key, or another, the app shows its own screen
  that asks for the recovery key. It never shows the sample or an empty workspace in its place.
- A record's seal names where the record belongs. One moved to another id, or put in as plain text, is refused.
- A backup saved from an encrypted store is encrypted too. It opens where the same key is.
- A workspace started on a device that holds a key is encrypted from its first record.
- What stays readable in the file: which kind each record is, its id, and how long it is. What it says does not.
- Still to do: a key of its own for one workspace, a lock, and the same screens on the iPhone and iPad.

### A copy before a new version

- **Must: the first time a build opens the workspace, the store is copied as it stands, before that build touches
  it.** A copy that cannot be made stops the app from opening the store.
- The three newest copies are kept, under the workspace's own folder.
- When a plain store is encrypted, the copies made in plain are removed. One of the encrypted store takes their place.

### Files and the microphone

- **Must: the page names a file to save, and the person says where it goes.** The app shows its own save panel.
  The page gives a name and the bytes. It never names a folder.
- A name with a folder, a drive or a leading dot is refused. So is a file over 60 MB.
- One file waits at a time. A second one is refused while the panel is open.
- The page is told "saved" only once the file is written, and "declined" when the person closes the panel.
- Every export of the page saves this way: Markdown, Word, PowerPoint, PDF, references, a vocabulary, a recording.
- The page's own "choose a file" opens the Mac's panel. This is how a picture or a document is added.
- **Must: the microphone is given to the app's own page alone.** The camera, and any other page, is refused.
  macOS still asks the person the first time, with the reason the app states.
- A recording is kept in the store as records, so it is encrypted and backed up with the rest.
- Still to do: dictation, connected sources and embeds.

### Pictures and files kept on the device

- **Must: a picture or file the page hands over is kept in the store on the device.** It is a record like any
  other, so it is encrypted when the store is. The page gives it a new id, and one file may hold 25 MB.
- A kept file is never written over. Its id is in the notes that show it.
- The page shows it again at an address only the app answers. Nothing else is at that address.
- **Must: a kept file is never run as a page.** It comes back sandboxed, under a kind the app knows or as plain bytes.
- **Must: the window shows the app's own page and no other.** A link to the web opens in the person's browser. So no
  other page is ever in the frame the bridge answers, and a message from one would not be answered.
- **Must: a backup file holds the kept pictures and files.** They go in after the records, in the order of their
  ids, for as long as the file stays within its limit. The records always go in whole.
- A picture or file that does not fit is left out, and the sheet says how many were.
- **Must: a restore puts back the files the store does not keep, and never writes over one it does.** The plan
  says how many are added, how many are already here and how many failed the checks.
- A row is kept only when the app could have written it. The count of bytes is taken from the bytes.
- The files are written before the records. They are only added, so a restore that then fails has lost nothing.
- Still to do: a way to remove a kept file that no note shows, and a backup in parts for a very large workspace.

### A key for one workspace

- **Must: a workspace may have a key of its own.** Its records are sealed with that key before they reach the store.
- That is on top of the key of the whole store. The ciphers are Apple's own, as for the store.
- The key seals every kind of record a backup holds, the recycle bin and the earlier versions.
- It does not seal the workspace's own record, nor a deleted or earlier copy of that record.
- **Must: a locked workspace shows its name and nothing else.** Its key is not in memory while it is locked.
- No record of a locked workspace is read, changed, added or removed, by a page or by the app.
- A locked workspace is not removed: its records would stay behind without a name.
- The page is told a workspace is locked, and says so. That word is never kept with the workspace.
- **Must: only the app's own screens give, lock and open a key.** No message from a page reaches one.
- The list of keyed workspaces is kept outside the person's own data, where a page cannot write.
- A page cannot keep a record shaped like a sealed one.
- Giving a key seals all the workspace's records or none. Each is opened again and compared first.
### The screens of a workspace's key

- The key is kept in the Keychain under the workspace's id, and is shown once as a recovery key.
- The device checks who is there before a kept key opens a workspace or is shown: Touch ID or the password.
- A device that keeps no key for a workspace asks for its recovery key. A key that fits is then kept.
- Every keyed workspace starts locked when the app opens. "Lock All Workspaces" is in the File menu.
- The copies kept before a new version are removed when a key is given, and a new one is kept.
### A keyed workspace in a backup

- **Must: a backup holds a keyed workspace's records as the store keeps them, sealed, locked or not.** So the
  file never holds them under another key, and a locked workspace is never left out.
- A restore adds each sealed record the store does not keep, still sealed. It never writes over one.
- A sealed record of a workspace that has another key here is left out, and the plan says how many.
- Not sealed by a workspace's key yet: pictures and files kept on the device, and what other workspaces say of it.
- Still to do: locking by itself after a while, hiding a locked workspace's name, and the same screens on iPhone.
- Never run on a Mac yet: the Keychain, the check of who is there, and the sheet.

### Dictation

- **Must: the app turns speech into words on the device alone.** The sound goes to no server.
- A device that cannot recognise speech by itself offers no dictation. The page then shows no microphone for it.
- The person can still use the keyboard's own microphone, as in any text field.
- The page asks to start and to stop. The app says what it heard, and the page gets words and never sound.
- Words reach the page only while it asked for them. A second start while the app listens is refused.
- The person is asked the first time, for speech and for the microphone. A no ends it, and the page says why.
- Words heard before a failure still reach the page.
- An app that does not say why it listens offers no dictation. The iPhone app does not say so yet.
- Connected sources and embeds need Claude's own connectors and chat. A native app has neither, so they stay off.
- Never run on a Mac yet: the recogniser, the two questions to the person, and the sound's path.

### The app's own controls on iPhone and iPad

- **Must: the iPhone and iPad app has the Mac's five controls.** They are restore, backup, encrypt, keys and lock.
- They are in a menu on a thin bar over the page. The bar takes its own room and never covers the page.
- The same words do the same thing on both. A test holds the two lists together.
- A workspace that is encrypted and cannot be opened shows the unlock screen. The sample is never shown in its place.
- The app says why it listens, for the microphone and for speech, as the Mac does.
- Never run on an iPhone or in a simulator yet. Signing the iPhone app still needs a profile from the owner.

### The restore screen

- The Mac app has "Restore from a Backup File…" in its File menu. The page cannot reach a menu.
- The person picks a file. The app reads it and shows the plan on a sheet of its own. Nothing is written yet.
- The plan is said in counts: added, replaced, already here, failed the checks, and left out as shared.
- **Must: a count of what is left out is always said.** The plan never looks complete when it is not.
- Restore writes the plan, all or none. Cancel drops it. With nothing to restore, Restore cannot be pressed.
- **Must: a store that cannot be read stops the plan.** A record that could not be read is never taken as absent.
- A plan made before an edit is refused on Restore. The sheet says so, and the person picks the file again.
- The core makes the plan and its words, so they are tested without a screen. The sheet only shows them.
- Still to do: a way to open the picker on the iPhone and iPad. The sheet itself is shared.
- The sheet has compiled only in the Mac job. Nobody has yet opened it on a Mac.
