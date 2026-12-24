# ThoughtKnotCore for Swift

The save rules of the research app, for the iPhone, iPad and Mac apps. It has no outside dependencies and builds for
macOS 14 and iOS 17. Licence: MPL-2.0, as the rest of ThoughtKnot.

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
- **A backup file:** `readBackup` checks a file's shape, and `planImport` says what importing it would do. A plan
  writes nothing.
- **The store bridge:** `BridgeHost` answers the messages a web view sends for its store. It checks every write and
  lets a page write only inside the person's own data. `MemoryStore` keeps records in memory.
- **The store on the device:** `SQLiteStore` keeps records in one SQLite file, one row for each record. A read or a
  save that fails is thrown, and the page is told. SQLite is the system's own, so nothing is downloaded.
- **A save must follow the stored copy:** `BridgeHost` refuses a save whose `rev` is not higher than the stored one.

## The shell

`ThoughtKnotShell` is a second library in this package. `PageView` is a web view that shows the research app's built
page. `StoreBridge` carries each message between the page and `BridgeHost`. It builds for macOS and iOS, and to nothing
elsewhere.

`ThoughtKnotMac` is a Mac window around it, on made-up data. From the repository root, after
`node packages/research/build.mjs`:

```sh
swift run --package-path swift/ThoughtKnotCore ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
```

Nothing is saved when the window closes. Add a third path, such as `/tmp/thoughtknot-sample.sqlite`, and the
made-up data is kept in that store file. An app to install, with an icon and signing, is not here yet.

## What is not here yet

- Sync, the change journal, versions and the recycle bin.
- Confirm as a native button. The plan is in the spec, and real data does not move before it is built.
- Importing the recycle bin and the earlier versions a backup file holds. Their rows are counted, not read.
- Writing an import to a store. A plan is made, and nothing is saved.

## Testing

Run `npm run test:swift` from the repository root, or `swift test` in this folder. The tests read
`save-cases.json`, `backup-cases.json` and `bridge-cases.json` in `packages/research/tests/fixtures/` directly. The
web side runs the same files in `packages/research/test/`, in the test named after each. A case that asks
for something this library does not have fails the run.

To add a rule, add its cases to the file first. Both tests then fail until both sides keep it.
