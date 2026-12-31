# ThoughtKnot (`packages/thoughtknot`)

Local-first visual thinking, mission, and research workspace built on Node 24+ and native browser ES modules (no build
step). Active runtime dependencies are `@simplewebauthn/server` (`14.2.1`) and `better-sqlite3-multiple-ciphers`
(`13.2.0`).

## What it does

- **Tier-split encrypted SQLCipher 4 storage:** stores Tier 2 in `research.sqlite` and Tier 1 in `private.sqlite`
  (on-disk SQLCipher 4 via `better-sqlite3-multiple-ciphers`, WAL mode, with WAL/SHM zeroize on lock/exit for Tier 1).
  Legacy JSON vaults (`research/` plain JSON, `private/` AES-256-GCM) migrate via `src/legacy-migrate.mjs`.
- **Declarative Type & Field Registry (47 collections):** single source of truth across all 47 collections, including
  all 16 live Mission stores read/write (`glossary` included with read/write parity).
- **Schema migrations (`001`–`007`):** `001_init.sql`, `002_node_tags.sql`, `003_nodes_fts_integrity.sql`,
  `004_scale_indexes.sql`, `005_working_trust_tier.sql`, `006_container_roles.sql`, and `007_fields.sql`.
  Migrations record SHA-256 checksums in `vault_meta` and snapshot existing DBs before upgrading.
- **Fields (`fields`, `web/field-values.js`):** a value stays in `properties_json` on its note, under a key that never
  changes. The `fields` table says what each key is called and how its values are read, so renaming a field or changing
  its kind writes no note. The values of a deleted field are taken off the notes and kept
  with the field (`src/core-repo-fields-kept.mjs`), and go for good when the bin is emptied.
  They are filled in under a note's title (`web/note-fields.js`), and pressing a field's name opens its settings.
- **Canonical content model (`Content != Placement != Layout`):** separates reusable **Elements** (`role="element"`
  for notes, items, and media), **Containers-with-Layouts** (`role="container"` for topics, pages, sections, missions,
  groupings, and promoted notes with `default_layout`, `default_chrome`, and `nesting_style`), and **Lenses**
  (`role="lens"` for live query views with empty `content_json`). Elements can be reused across multiple containers or
  groupings; removing a placement never deletes the underlying element, and `note`/`items` elements can be promoted to
  containers non-destructively (`promoteNodeToContainer` / `promoteParent: true`).
- **Locked on boot:** the Tier 1 key stays only in RAM while unlocked and clears automatically on idle timeout or
  **Lock Private Now** (checkpointing and zeroizing WAL/SHM sidecars when idle).
- **Human-only Confirm:** raising an item or relation to `official` is held by the bridge until a person presses
  **Confirm Official** in the host bar.
- **Embedded FTS5 search index:** both encrypted databases maintain `nodes_fts` directly in SQLCipher 4 (with
  soft-delete integrity triggers from `003_nodes_fts_integrity.sql`). Legacy JSON vaults use
  `research/.cache/thoughtknot.sqlite` and `:memory:` for `private/`.
- **Web routes (`/` vs `/app`):** `/` (`web/index.html`) serves local host auth, Tier 1 unlock/lock, and Confirm;
  `/app` (`web/mcp-shell.html` + `mcp-app.js`) serves the unified Tier 2 shell shared with the Antigravity MCP App
  until `#3161` converges them into one UI. On `/app`, `#hostAuthBar` stays hidden in MCP App mode and appears only when
  `window.__tkHostApi` is injected, and `{{BRIDGE_JS}}` is always placed before `{{APP_JS}}`.
- **Unified open-file intake:** processes `<zone>/inbox/` (images, notes, PDFs, `.eml` emails, `.csv` statements, audio)
  with SHA-256 deduplication, deterministic text/page extraction, and fail-closed quarantine. Every
  command that saves research notes writes to the encrypted `research.sqlite`, and stops when it or its key is missing
  (`src/command-store.mjs`).
- **Online encrypted backups (`src/backup-cli.mjs`):** creates consistent encrypted SQLCipher 4 snapshots via
  `VACUUM INTO` (opening `research.sqlite` read-only and copying locked `private.sqlite` ciphertext plus wrapped
  `private/.vault-key.json`), plus the captured files that records point to, always sealed, with `verify` and `restore` subcommands and `db-rehearsal.mjs --vault <path>` for
  disposable parity checks.
- **Shared references library (`sources/`):** stores immutable emails, PDFs, and statements once across both zones,
  plus a Fastmail JMAP pull CLI (`src/fastmail-intake.mjs`).
- **Captured files (`src/stored-files.mjs`):** originals, extracted text, and OCR proposals are AES-256-GCM sealed in both
  zones when the vault uses `research.sqlite`. Losing the Tier 2 key loses these files as well as the database.
- **Scheduled Watchers (`src/watcher-engine.mjs`, `src/watcher-daemon.mjs`):** pulls allowlisted HTTPS feeds or
  Fastmail mailboxes into `sources/` through a Clean-Room safety gate, publishing cited records stamped `not checked`.
- **Drawing-first UI:** pan/zoom canvas, obstacle-aware routing (`src/router.mjs`), and freehand ink (`boardels.pts`).
  Local Vision OCR routes strictly to loopback or Tailscale oMLX endpoints.

## Local run

```sh
THOUGHTKNOT_VAULT_ROOT=/tmp/thoughtknot-vault node packages/thoughtknot/src/server.mjs

# Enable native local HTTPS (uses mkcert when installed, or OpenSSL / Tailscale cert)
npm run tls-init --workspace packages/thoughtknot
```

## Run open-file intake & cited recall

```sh
# Single sweep over research/inbox/ with mock OCR proposals (always "not checked")
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --once --ocr-mode mock --json

# Watch research/inbox/ continuously with local/Tailscale oMLX OCR
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --watch --ocr-mode omlx

# Private zone, for an older vault with sealed files and no database (refuses unless THOUGHTKNOT_VAULT_PASSPHRASE is set).
# In any other vault, add private notes in ThoughtKnot itself
THOUGHTKNOT_VAULT_PASSPHRASE=... node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone private --once --json

# Cited recall via research.sqlite (or :memory: for private/)
node packages/thoughtknot/src/intake.mjs --vault /path/to/vault --zone research --query "whiteboard" --goal goal-05 --json

# Pull emails and PDF/CSV attachments from Fastmail using encrypted App Settings (no env vars)
node packages/thoughtknot/src/fastmail-intake.mjs --vault /path/to/vault --mailbox References --json

# Run enabled due Watchers once, continuously (--daemon), or print a macOS LaunchAgent plist
node packages/thoughtknot/src/watcher-daemon.mjs --vault /path/to/vault --once --json
node packages/thoughtknot/src/watcher-daemon.mjs --vault /path/to/vault --launchd-plist

# Or manage encrypted App Settings (secrets.sealed.json, AES-256-GCM via macOS Keychain)
node packages/thoughtknot/src/app-settings.mjs show
```

## Backup, verify, restore, and rehearsal

```sh
# Dual-tier encrypted SQLCipher backup (research.sqlite read-only + locked private.sqlite ciphertext)
# Keeps the newest 30, and before them one a day for a month and one a month for a year
node packages/thoughtknot/src/backup-cli.mjs --once --keep 30 --backup-dir /path/to/backups --json

# Verify a snapshot manifest, DB/blob SHA-256 hashes, and SQLite integrity
node packages/thoughtknot/src/backup-cli.mjs verify --from /path/to/backups/research-<stamp> --json

# Restore a verified snapshot into a clean vault directory (--force restores over a vault that nothing has open, and keeps what it replaces)
node packages/thoughtknot/src/backup-cli.mjs restore --from /path/to/backups/research-<stamp> --to /path/to/restored-vault --force

# Open one captured original as a normal file (originals are sealed inside the vault)
node packages/thoughtknot/src/stored-files-cli.mjs open --source <sources id> --to ~/Desktop/statement.eml

# Seal plain research files left by earlier versions: reports first, changes files only with --apply
node packages/thoughtknot/src/stored-files-cli.mjs seal

# Count checked notes, any whose check needs a look, and anything marked private: reads only, prints numbers only
node packages/thoughtknot/src/check-count-cli.mjs

# Disposable migration & Canonical Bundle parity rehearsal (never mutates the source DB)
node packages/thoughtknot/src/db-rehearsal.mjs --vault /path/to/vault

# Show the Tier 2 recovery key once, in your own Terminal window (macOS or Linux)
node packages/thoughtknot/src/recovery-key.mjs show

# The same for the workspaces beside the first one, which have one recovery key together (once there are any)
npm run recovery-key -- show --workspaces

# On a new Mac: bring those workspaces back from the folder with their backups. It asks for that key
npm run recovery-key -- bring --backups /Volumes/<disk>/thoughtknot

# Import a legacy JSON ThoughtKnot backup
node packages/thoughtknot/src/backup-import.mjs --backup path/to/backup.json --vault /path/to/vault --zone research --dry-run
```

### Practise a restore

Do this once before you rely on your backups, and now and then after. In your own Terminal window:

```sh
npm run practise-restore
```

It restores the newest backup into a new folder in `~/.thoughtknot/practice`, opens the copy as the app would, and reads
every file in it. Then it compares the counts of notes, drawings, files and history with the ones that were written down when
the backup was made. It says PASS, FAIL, or ALMOST with what to put right, such as a backup that is too old. It only reads your vault and your backups, it prints counts and no words, and
nothing leaves the Mac. Press Return at the end to remove the copy.

Add `-- --recovery-key` once, and type the key from your password manager. That proves the key you would need on a new Mac.
Add `-- --from <folder>` for a backup on another disk, or one that came back from Arq. Private notes are copied and checked,
but not opened, because that needs your passphrase.

### Going back after a format change

Use this only when `plugin:rollback` says that the earlier release cannot open the vault. Notes written after the backup are
lost, so keep the current vault until you have looked.

1. Quit Antigravity and every other app that uses ThoughtKnot. Stop the jobs, or the newer release updates the restored
   vault again: `launchctl bootout gui/$(id -u)/com.thoughtknot.studio-pwa`, and the same for `com.thoughtknot.backup` and
   `com.thoughtknot.watchers`.
2. Restore each snapshot from before the update:
   `backup-cli.mjs restore --from ~/.thoughtknot/release-backups/<snapshot> --to ~/.thoughtknot/vault --force`.
   Each one keeps the files that it replaces in a folder `~/.thoughtknot/vault.replaced-<time>`, and prints that path
   first. It refuses while something still has the notes open. If it is cut off, such as by a power cut, the next start puts
   the notes from before back, and you can run it again. To undo, with the jobs still stopped, do
   this for each database, `research` and `private`: take the oldest of those folders that holds `<name>.sqlite`, but not
   one whose path was never printed. Delete `<name>.sqlite-wal` and `<name>.sqlite-shm` from the vault, then copy what is
   in that folder over the vault. Leave a database that is in none of the folders alone, with all its files. These folders
   leave out `blobs/`, because a restore only adds to it.
3. Run `node scripts/plugin-release.mjs rollback --vault-restored`. It points the stopped jobs at the earlier release.
4. Start each job again with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<job>.plist`, and check them with
   `npm run plugin:status`.

### Recovery drill

A backup is only proven once it has opened without this Mac's Keychain. Do this once, and again after any key change.

1. Run `recovery-key.mjs show` and save the key offline, away from the backups.
2. Make a backup on another disk: `backup-cli.mjs --once --backup-dir /Volumes/<disk>/thoughtknot`.
3. Sign in to a clean macOS user account, or another Mac, that has never run ThoughtKnot.
4. Restore and type the key when asked:
   `backup-cli.mjs restore --from <snapshot> --to ~/drill-vault --recovery-key`.
5. Put the key in that account's Keychain: `recovery-key.mjs store --vault ~/drill-vault`.
6. Open the vault, compare the record count, and open one attachment:
   `stored-files-cli.mjs open --vault ~/drill-vault --source <sources id> --to ~/Desktop/drill.eml`.
7. Private notes have a snapshot, a passphrase and a recovery key of their own. If you have private notes, put their
   snapshot in the same vault: `backup-cli.mjs restore --from <private snapshot> --to ~/drill-vault --force`. Then open
   the drill vault in the browser app, press **Unlock Private**, then **Use the recovery key**. Give the key that was shown when you set up
   private notes, and any new passphrase. It changes only the drill vault.
8. Delete the drill vault and the exported attachment.

**Forgot the passphrase of your private notes, or lost `private/.vault-key.json`?** Do step 7 in your own vault. The key
is tried on your notes first, so a wrong key changes nothing. Without the passphrase and the recovery key, private notes
can't be opened by anyone.

## MCP Server & MCP App (Tier 2 Research Only)

`src/mcp-server.mjs` exposes the `research/` zone over stdio JSON-RPC 2.0 (MCP `2025-11-25`) along with a self-contained MCP App (`ui://thoughtknot/app.html`) for side-pane and sidebar hosting (26 AI-callable tools and 12 app-only tools; 38 total in `THOUGHTKNOT_TOOLS`):

- **Tier 2 boundary enforced in code:** `private/` is never opened, listed, searched, or written; any attempt to pass `zone: "private"` is rejected.
- **Human-only trust gate:** AI-created notes, records, connectors, containers (`thoughtknot_propose_container`), placements (`thoughtknot_propose_placements`), curated Publisher Pages (`thoughtknot_propose_page`), work-back steps, and watcher outputs are always forced to `trust_status: "not checked"` and `created_by_kind: "ai"` (never `official`).
- **Containers, layouts & placements:** `thoughtknot_propose_container` creates or updates Tier 2 containers (`container`, `topic`, `page`, `note`, `section`, `mission`, `grouping`) with `default_layout` (`flow`, `spatial`, `columns`, `grid`, `tabs`, `table`, `chart`), optional `default_chrome` (`unbounded`, `whisper`, `boxed`), `nesting_style` (`flush`, `indented`), and atomic child placements without mutating canonical child records. `thoughtknot_propose_placements` creates, reorders, or positions placements, supports `promoteParent: true` for `note`/`items` elements, rejects missing children/self-loops/cycles, and supports `mode: "replace_ai_only"` (never deletes or overwrites human-created placements).
- **Curated Publisher Pages:** `thoughtknot_propose_page` saves topic-scoped `pages` records plus ordered `placements` (`at`, `section`, optional `preset_id`) without mutating canonical content; both the MCP App and browser PWA render curated pages with section headers and fall back to live view when none exists.
- **Watcher authoring gate:** `thoughtknot_save_watcher` refuses AI edits to `enabled: true`, `allowed_hosts`, `email_to`, `macos_notify`, `trust_level`, or `working_ttl_days` unless approved by a human in the local host UI. The same gate covers the mailbox a watcher reads, and running a mailbox watcher that is still off. No other MCP tool can create or change a watcher or auto-rule. Alert email goes only to your own Fastmail addresses, or to one in the `watcherAllowedEmails` setting.

- **Security lists:** `thoughtknot_search_lists` searches every published CVE and CISA KEV. The lists sit in `feeds.sqlite` beside `research.sqlite`: encrypted, public data only, and left out of backups because it can be downloaded again. If the file is lost or damaged, use References → Security list → Download. Entries saved to References are in the vault and in backups. `src/feed-refresh.mjs` updates the lists daily once a person has turned them on.

```sh
THOUGHTKNOT_VAULT_ROOT=/path/to/vault npm run mcp --workspace packages/thoughtknot
```

### Daily released plugin vs. `thoughtknot-dev`

The daily Antigravity plugin (`plugins/thoughtknot/`) runs `mcp-server.mjs` with hot-reload **OFF** by default so
in-progress repository edits never change a running session mid-task. Both the MCP App (`/app`) and browser PWA (`/`)
show the live package version badge (e.g. `v0.10.0` or `v0.10.0 · dev`) with a tooltip for release tag, commit, and
hot-reload state.

- **Open a test copy with sample notes** (`scripts/try-test.mjs`):
  ```sh
  npm run try -- ship-1    # the version of Ship 1; without a name, the newest main
  npm run try -- --fresh   # new sample notes; the ones from before are kept beside them
  npm run try -- ship-1 --plugin   # also in the Antigravity app, as "ThoughtKnot TEST"
  npm run try -- --stop
  npm run try -- ship-2 --beside   # a second copy next to the first; stop it with --beside --stop
  ```
  It runs at `http://localhost:8788`, with the access code `test`, and the page says TEST. Its notes stay after a restart.
  Everything is in `~/.thoughtknot-test`: its own vault, key, settings and code. That folder is also the app's home, and
  settings from the Terminal are left out, so the test copy cannot open the real vault. `--plugin` adds one folder outside it,
  `~/.gemini/config/plugins/thoughtknot-test`, which runs the same version on the same test vault. Restart Antigravity to
  see it, and turn the daily ThoughtKnot plugin off while testing. Both offer tools with the same
  names, so with both on an assistant could write to the real vault. The two test windows share notes, not Settings.
  `--stop` takes the folder out again. A copy made with `--beside` has its own vault, key, settings and code in
  `~/.thoughtknot-test-beside`, and runs at `http://127.0.0.1:8789`. It never touches the first copy, and Antigravity
  doesn't show it.
- **Install or update an immutable release copy** (stored under `~/.thoughtknot/plugin-releases/releases/<id>/`, with
  atomic `current` and `previous` symlinks and a generated `release.json`):
  ```sh
  npm run plugin:install -- --ship 1   # the version that ships.json names for Ship 1
  npm run plugin:status
  npm run plugin:rollback   # 1-step atomic swap back to `previous`
  ```
  On the Mac, install and rollback also move the web service (`com.thoughtknot.studio-pwa`) and the backup and watcher
  jobs to that release and restart them. Sign in to the web page again afterwards. If the web service doesn't come up, the
  old release is put back and the command fails. `plugin:status` shows what each job runs from. `--no-restart` leaves the
  jobs alone, and so does any `--releases-dir` other than the default.
  Once there are several workspaces, going back to a version that doesn't know them would let assistants read the first one
  again that you took it away from. The rollback names them and stops, until you add `--give-access-again`.
  Then the new version tests itself (`src/release-check.mjs`): the app answers and shows its page, and the vault opens, is in
  the right format and can be read. That changes nothing. If it fails, the version before is put back and started, and the
  message says why. Only after `--no-way-back` can the version before be unable to open the vault. Then nothing goes back:
  ThoughtKnot is stopped, and the message names the backup and "Going back after a format change". For the other checks,
  such as backups and watchers, open "Check my app" afterwards.
  While the web service is stopped, both commands first take an encrypted backup of both databases and their files, and
  check it. If that fails, or it is unclear which vault is live, nothing is updated. A web service started by a small
  launch script works too: only the script's start line changes. The last 10 are kept in `~/.thoughtknot/release-backups/`, on the same disk
  as the vault, so keep the regular backup on another disk too. `--no-backup` skips it. With
  `--no-restart` the web service keeps running, so lock the private vault first or the backup refuses.
  If an update changes the vault's format and the current release could not open it afterwards, install first puts in the
  newest version of `main` that can (`scripts/plugin-formats.mjs`), so going back one version still works. If there is
  none, nothing is installed; `--no-way-back` installs it anyway, and going back then means restoring a backup. Rollback
  also refuses when the earlier release could not open the vault (see "Going back after a format change").
  Only a ship that has passed its review can be installed ([shipping standard](../../docs/agents/SHIPPING.md)).
  `--unreviewed` overrides that, and without `--ship` it installs this folder as it is.
  If the live vault is inside `~/.gemini/antigravity/scratch/`, install then moves it to `~/.thoughtknot/vault`
  (`scripts/plugin-vault-move.mjs`), because that folder is for temporary work. It stops the jobs, restores a new checked
  backup, compares every file, and points the jobs, the launch script and `thoughtknot.json` at the new folder. Quit
  Antigravity first: while another program has the vault open, the release installs but the vault stays. A failed move puts
  everything back, and the next install or rollback tidies up one that a power cut stopped. The old vault is kept, but
  read-only. `--no-restart` and `--no-backup` skip the move.
  Pass `--copy-node-modules`, `--skip-npm-install`, `--tag <id>`, `--releases-dir <dir>`, or `--json` directly to
  `node scripts/plugin-release.mjs <command>`.
- **Development plugin (`plugins/thoughtknot-dev/`, `disabled: true` by default):** launches `mcp-server.mjs --dev`
  with hot-reload **ON** (`THOUGHTKNOT_MCP_WATCH=0` disables the idle timer) and defaults to a disposable temp vault
  (`thoughtknot-dev-vault` under the OS temp dir) while ignoring `~/.config/thoughtknot/thoughtknot.json`, remote
  SQLCipher, and Keychain lookups. `--dev` is refused with `--profile external-research`.

### External-research scope profile (fail-closed)

When connecting a third-party or non-trusted local stdio MCP client to general research notes, start `src/mcp-server.mjs` with `--profile external-research`. The default profile remains `trusted` for full Tier 2 hosts.

```sh
node packages/thoughtknot/src/mcp-server.mjs \
  --profile external-research \
  --read-only \
  --topics topic-a,topic-b \
  --vault /path/to/vault \
  --expect-vault-id <vault-id> \
  --client-id my-cli

# Optional: allow creating new topics under a dedicated prefix (requires --allow-propose, no --read-only)
node packages/thoughtknot/src/mcp-server.mjs \
  --profile external-research \
  --allow-propose \
  --allow-create-topics \
  --topic-prefix ext- \
  --topics topic-a \
  --vault /path/to/vault \
  --expect-vault-id <vault-id> \
  --client-id my-cli
```

- **Fail-closed startup:** refuses unknown `--profile` values, conflicting flags (`--read-only` together with `--allow-propose`), missing/empty `--topics`, and `--expect-vault-id` mismatches. `--allow-create-topics` and `--topic-prefix <prefix>` are rejected outside `external-research`; `--allow-create-topics` requires `--allow-propose` (forbidden with `--read-only`) plus a valid `--topic-prefix` matching `/^[a-z0-9][a-z0-9_-]{1,31}-$/` (lowercase ASCII ending with `-`, no wildcards or slashes); and `--topic-prefix` requires `--allow-create-topics`.
- **Zero ambient config:** never loads `~/.config/thoughtknot/thoughtknot.json`, `AppSettingsStore`, remote SQLCipher Mission adapters, macOS Keychain lookups, or `private.sqlite` (for encrypted `research.sqlite`, pass `THOUGHTKNOT_RESEARCH_KEY` explicitly).
- **Default-deny collections:** allows `topics`, `items`, `relations`, `questions`, `decisions`, `plans`, `pages`, `placements`, `sections`, `livelists`, `containers`, `comments`, and `boardels` (narrowable via `--collections`). Hard-blocks all 16 live Mission stores plus `sources`, `files`, `journal`, `recipes`, `feeds`, `provenance`, and `page_presets`, even if passed via `--collections`.
- **Narrowed tools & read-only SQLite:** `--read-only` is ON by default and opens `research.sqlite` read-only, exposing only `thoughtknot_list_types`, `thoughtknot_list`, `thoughtknot_get`, and `thoughtknot_search`. Passing `--allow-propose` (without `--read-only`) adds topic-scoped `thoughtknot_propose_note`, `thoughtknot_propose_connector`, `thoughtknot_propose_record`, `thoughtknot_propose_container`, and `thoughtknot_propose_placements` — all forced to `trust_status: "not checked"` with `created_by_kind: "ai"` and optional `--client-id` provenance. Creating/updating `topics` (via `thoughtknot_propose_record` or `thoughtknot_propose_container` with `kind: "topic"`) requires `--allow-create-topics` and a topic ID starting with `--topic-prefix` (omitted IDs in `thoughtknot_propose_container` are auto-prefixed); out-of-scope parent/child references and unprefixed topics return uniform refusals, and `mode: "replace_ai_only"` preserves human-created placements. All other tools (including app, backup, core, derived, mission, intake, reference, watcher, `thoughtknot_propose_page`, and `thoughtknot_compose_page`) plus `resources/*` are hidden and rejected.
- **Query isolation & audit log:** `thoughtknot_search` filters FTS5 by allowed collections and live allowlisted + prefixed topics (when `--allow-create-topics` is enabled) and strips out-of-scope references; out-of-scope lookups return uniform `not_found` refusals (no existence oracle). Tool calls emit structured JSON metadata (`{ ts, profile, client_id, tool, collection, topic, status }`) to `stderr` without secrets or record bodies.
- **Host-side hardening:** run third-party local clients in **MCP-only mode** (disable arbitrary shell and filesystem tools). OS-level shell access sits outside any MCP server boundary, while SQLCipher 4 encryption continues to protect `research.sqlite` and `private.sqlite` on disk.

### Private `/mcp/external` HTTP endpoint & revocable Bearer tokens

To keep the Tier 2 `research.sqlite` encryption key isolated inside the local ThoughtKnot server daemon, external clients can connect over the private Streamable HTTP endpoint `/mcp/external` using per-client revocable Bearer tokens instead of launching a subprocess with database keys:

```sh
# 1. Mint a scoped token (plaintext is printed once; only SHA-256 digest is saved at 0600)
node packages/thoughtknot/src/external-token-cli.mjs mint \
  --client-id my-client \
  --topics topic-a,topic-b \
  --allow-propose \
  --allow-create-topics --topic-prefix ext- \
  --ttl-days 30

# 2. List or revoke tokens (live servers hot-reload changes automatically)
node packages/thoughtknot/src/external-token-cli.mjs list
node packages/thoughtknot/src/external-token-cli.mjs revoke <token-id>

# 3. Optional zero-secret stdio -> HTTPS bridge for stdio-only MCP clients
export THOUGHTKNOT_EXTERNAL_TOKEN='tk_ext_...'
node packages/thoughtknot/src/mcp-http-bridge.mjs \
  --url https://127.0.0.1:8787/mcp/external \
  --token-env THOUGHTKNOT_EXTERNAL_TOKEN \
  --ca /path/to/local-ca.pem
```

- **Hashed storage & hot-reload:** token records live in `<configDir>/external-mcp-tokens.json` (`0600`, atomic writes) containing only SHA-256 digests (`timingSafeEqual` verification), metadata, and fail-closed `external-research` scope configs. Default TTL is `30` days (`1..365`, or explicit `none`/`null` for non-expiring).
- **Endpoint hardening:** `POST /mcp/external` rejects cross-origin `Origin` headers (`403`, zero CORS headers), requires `Authorization: Bearer <token>` (`401` + `WWW-Authenticate: Bearer`), bounds bodies to `512 KB` and batches to `20`, rate-limits requests (`120`/min per token) and auth failures (`20`/min per IP), returns `202` for notifications and `200` (`no-store`) for responses, returns `405` on `GET` (`Allow: POST, DELETE`), and returns `204` on `DELETE`.
- **Tier 1 isolation:** the live store and coordinator are wrapped in a `research`-only view so Tier 1 `private/` remains completely unreachable even when unlocked on the host server.
- **Host token API:** authenticated host sessions (plus CSRF on writes) can manage tokens via `GET /api/host/external-tokens`, `POST /api/host/external-tokens`, `POST /api/host/external-tokens/:id/revoke`, and `DELETE /api/host/external-tokens/:id`.
- **Zero-secret stdio bridge:** `src/mcp-http-bridge.mjs` allows only `https://` or loopback `http://` (`127.0.0.1`, `localhost`, `[::1]`) and strictly refuses `--token` on argv so plaintext tokens never leak in process listings.

## Run tests

```sh
npm test --workspace packages/thoughtknot
```
