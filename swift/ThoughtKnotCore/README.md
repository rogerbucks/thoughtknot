# ThoughtKnotCore for Swift

The save rules of the research app, for the iPhone, iPad and Mac apps. Its libraries have no outside dependencies and build for
macOS 14 and iOS 17. The Mac program alone links one: Sparkle, the updater. Licence: MPL-2.0, as the rest of ThoughtKnot.

The rules are the research app's own: [the native apps spec](../../packages/research/spec/64-native-apps.md) says why
every copy of the app must keep them.

## What is here

- **A record's values:** `Value` and `Record`, the same six kinds JSON has.
- **The checks before a save:** `checkRecord`. A record must be an object under 900,000 characters. Text has a length
  limit, a web address must be https, and a record belongs to a workspace.
- **Trust labels:** only a person's own write sets `official`. Claude never does. A sync or a restore carries it only
  with the stamp of the person's Confirm.
- **A save made from an older copy:** `mergeStale`. Edits to different fields are both kept. A field both sides
  changed differently is refused and named, and a Confirm never lands on a newer copy with other content.
- **Refusals:** `Refusal` has the web page's kind (`schema`, `trust` or `stale`) and its words.
## Backup files and the workspace

- **A backup file:** `readBackup` checks a file's shape, and `planImport` says what importing it would do. A plan
  writes nothing.
- **The bin and versions of a backup file:** `readHistory` checks the two lists as the web page does.
  `planHistory` says which copies a restore would add, and `writeImport` adds them with the records. It also keeps
  the copy each record had before as an earlier version.
- **Writing an import:** `writeImport` saves a plan's records, all or none. A plan made before the store changed is
  refused as stale. `BridgeHost.write(import:)` does it for a person's store and tells the listeners.
- **The person's own workspace:** `Workspace.start(from:name:inFolder:now:)` makes it from a backup file, whole or
  not at all, and `Workspace.open(inFolder:)` opens it. `OwnStore.open()` in the shell opens it, or the sample when
  the device has none.
- **The restore screen:** `BridgeHost.offer(importOf:now:)` reads a file and returns an `ImportOffer`: the plan and
  its counts in plain words. `RestoreSheet` in the shell shows it, and writes only on its own Restore button.
- **The store bridge:** `BridgeHost` answers the messages a web view sends for its store. It checks every write and
  lets a page write only inside the person's own data. `MemoryStore` keeps records in memory.
- **The store on the device:** `SQLiteStore` keeps records in one SQLite file, one row for each record. A read or a
  save that fails is thrown, and the page is told. SQLite is the system's own, so nothing is downloaded.
- **Confirm is the app's own button:** `BridgeHost` holds a save that would make something official. `onAsk` tells the
  app, and `press` completes or cancels it. With no `onAsk`, such a save is refused.
- **A save must follow the stored copy:** `BridgeHost` refuses a save whose `rev` is not higher than the stored one.

## The shell

`ThoughtKnotShell` is a second library in this package. `PageView` is a web view that shows the research app's built
page. `StoreBridge` carries each message between the page and `BridgeHost`. `ConfirmingPage` puts the app's own
Confirm sheet over the page when a save waits for the person. It builds for macOS and iOS, and to nothing
elsewhere.

`ThoughtKnotMac` is a Mac window around it, on made-up data. From the repository root, after
`node packages/research/build.mjs`:

```sh
swift run --package-path swift/ThoughtKnotCore ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
```

Nothing is saved when the window closes. Add a third path, such as `/tmp/thoughtknot-sample.sqlite`, and the
made-up data is kept in that store file. 
On a Mac, `node scripts/native-mac-app.mjs` makes `dist/native/ThoughtKnot.app`. It opens with a double
click, and keeps its made-up data in a store file of its own under Application Support. It has a local signature
only. Signing with a certificate is not here yet.

The app for iPhone and iPad is the Xcode project in `swift/ThoughtKnotApp`. Run `node scripts/native-app-web.mjs`
first: it packs the page the project copies into the app. Then open the project in Xcode and press Run. `BundledPage`
in the shell is its whole screen.

## What is not here yet

- Sync, the change journal, versions and the recycle bin.
- Importing the recycle bin and the earlier versions a backup file holds. Their rows are counted, not read.
- A way to open the restore screen on the iPhone and iPad. The Mac app has it in its File menu.

## Testing

Run `npm run test:swift` from the repository root, or `swift test` in this folder. The tests read
`save-cases.json`, `backup-cases.json` and `bridge-cases.json` in `packages/research/tests/fixtures/` directly. The
web side runs the same files in `packages/research/test/`, in the test named after each. A case that asks
for something this library does not have fails the run.

To add a rule, add its cases to the file first. Both tests then fail until both sides keep it.
