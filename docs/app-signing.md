# Signing the apps

A signature tells a computer who made an app and that nobody changed it since. Without one, macOS and Windows warn
people the first time they open ThoughtKnot. This page says what each system needs, what it costs, and the steps only
Roger can do: accounts, certificates and repository secrets.

CI is ready now. Each system signs as soon as all its secrets are set. Until then it builds unsigned, as before. A
secret that is only half set never breaks a build: the run builds unsigned and warns, naming what is missing.

## At a glance

| What                  | What it gives people                          | Cost                 | Roger's time | Status                 |
| --------------------- | --------------------------------------------- | -------------------- | ------------ | ---------------------- |
| macOS                 | Opens with no warning (signed and notarised)  | $99 a year (Apple)   | About 1 hour | Paused (Roger, 23 Oct 2026) |
| Linux `.deb`          | A `.asc` signature people can check           | Free                 | 10 minutes   | Signed (23 Oct 2026)   |
| App updater key       | Updates people can trust, once the app has them | Free               | 5 minutes    | Made, used later       |
| Windows               | Opens with no SmartScreen warning             | From free to ~$10 a month | -       | Unsigned (Roger, 23 Oct 2026) |
| iPhone                | Install through TestFlight                    | Same Apple membership | Later       | Later                  |

## How it works

- `.github/workflows/desktop-app.yml` builds the installers on each system with `scripts/desktop-build.mjs`.
- On a pull request it never gets the secrets. A pull request's code could read them, so it builds unsigned.
- On a push to main, or when started by hand, it passes the Apple keys to the bundling step alone. The step that builds
  the app, where a crate's build script runs, has no key at all.
- The Linux `.deb` is signed in a job of its own. It downloads the built file, builds nothing, and is the only place the
  Linux key goes.
- The installers are kept as downloads of the run. The run's summary says, per system, whether it signed.
- Each nightly pre-release carries the installers too: the nightly calls this workflow at its commit, with the keys.
- The stable release workflow does not ship them yet. For now every release is a private nightly (Roger, 23 Oct 2026).

## Adding a secret

Every secret below is added the same way: with the GitHub command line, on Roger's Mac. The value never shows on
screen and never goes into a file in the repository.

```sh
cd ~/Dev/thoughtknot && gh secret set NAME            # it asks for the value; paste it and press Enter
cd ~/Dev/thoughtknot && gh secret set NAME < ~/path/to/file   # or read the value from a file
```

To see which are set (names only, never values): `cd ~/Dev/thoughtknot && gh secret list`.

Or in Chrome: github.com/rogerbucks/thoughtknot, then Settings, then "Secrets and variables", then Actions, then
"New repository secret".

## macOS: sign and notarise

Apple must know who made the app (signing), and must scan it (notarising). Then a Mac opens it with no warning.

### 1. Join the Apple Developer Program

1. In Chrome, open https://developer.apple.com/programs/enroll/ and sign in with your Apple Account.
2. Enrol as an individual. It costs $99 a year (about £79 in the UK). The app then shows your legal name as its maker.
   To show a company name, you enrol as an organisation instead, which needs a D-U-N-S number.
3. Wait for the email that says you are in. It often takes a day or two.

The same membership covers the iPhone app later.

### 2. Make a Developer ID certificate

1. On your Mac, open Xcode, then Settings, then Accounts. Add your Apple Account if it is not there.
2. Choose your team, then "Manage Certificates…". Press `+` and choose "Developer ID Application".
3. Open Keychain Access. Under "My Certificates", find "Developer ID Application: …". Right-click it and choose
   Export. Save it as `~/Desktop/thoughtknot-developer-id.p12` and give it a strong password.

### 3. Get the other values

- Its name, for `APPLE_SIGNING_IDENTITY`: run `security find-identity -v -p codesigning` and copy the text in quotes,
  such as `Developer ID Application: Your Legal Name (AB12CD34EF)`.
### 4. Make an API key for notarising

Apple notarises with an App Store Connect API key, not your Apple ID and password (Roger, 23 Oct 2026; LEGAL-4). The
key can only notarise and manage builds, and you can revoke it on its own.

1. In Chrome, open https://appstoreconnect.apple.com and sign in.
2. Choose "Users and Access", then "Integrations", then "App Store Connect API". Under "Team Keys", press `+`.
3. Name it "ThoughtKnot notarising" and give it the "Developer" access. Press Generate.
4. Copy the **Issuer ID** at the top of the page, for `APPLE_API_ISSUER`.
5. Copy the key's **Key ID**, for `APPLE_API_KEY`.
6. Press "Download API Key". It saves `AuthKey_<Key ID>.p8` in Downloads. Apple lets you download it **once only**.

### 5. Add the six secrets

```sh
cd ~/Dev/thoughtknot && base64 -i ~/Desktop/thoughtknot-developer-id.p12 | gh secret set APPLE_CERTIFICATE
cd ~/Dev/thoughtknot && gh secret set APPLE_CERTIFICATE_PASSWORD   # the .p12 password from step 2
cd ~/Dev/thoughtknot && gh secret set APPLE_SIGNING_IDENTITY       # the name from step 3
cd ~/Dev/thoughtknot && gh secret set APPLE_API_ISSUER             # the Issuer ID from step 4
cd ~/Dev/thoughtknot && gh secret set APPLE_API_KEY                # the Key ID from step 4
cd ~/Dev/thoughtknot && gh secret set APPLE_API_PRIVATE_KEY < ~/Downloads/AuthKey_*.p8
rm ~/Desktop/thoughtknot-developer-id.p12 ~/Downloads/AuthKey_*.p8
```

Keep a copy of the `.p12`, its password and the `.p8` file in your password manager first. Then delete the files.

## Linux: a GPG signature beside the `.deb`

Linux has no warning to remove. A signature lets people check that the `.deb` came from ThoughtKnot. It is free.

```sh
gpg --quick-gen-key "ThoughtKnot releases <you@example.com>" ed25519 sign 3y
gpg --armor --export-secret-keys you@example.com > ~/Desktop/thoughtknot-linux.key
cd ~/Dev/thoughtknot && gh secret set LINUX_GPG_PRIVATE_KEY < ~/Desktop/thoughtknot-linux.key
cd ~/Dev/thoughtknot && gh secret set LINUX_GPG_PASSPHRASE         # the passphrase gpg asked you for
gpg --armor --export you@example.com > ~/Desktop/thoughtknot-linux-public.asc
rm ~/Desktop/thoughtknot-linux.key
```

If `gpg` is missing, install it first: `brew install gnupg`. Put an email address you own in place of
`you@example.com`.

The public key is safe to share. Send it in the project, and a thread will publish it so people can check the
signature. Keep the private key and its passphrase in your password manager.

### Check a Linux download

The public key is in [`keys/thoughtknot-linux.asc`](../keys/thoughtknot-linux.asc). Its fingerprint is:

```text
4EA9 AE6F 55A4 6A4A E1CC  9497 F7DF 7FDB EE80 9A70
```

Download the `.deb` and its `.deb.asc` into one folder. Then:

```sh
gpg --import keys/thoughtknot-linux.asc
gpg --verify ThoughtKnot_*.deb.asc ThoughtKnot_*.deb
```

It should say "Good signature from ThoughtKnot releases". Check that the fingerprint it shows matches the one above.

## The Mac app: its update key and nightly build

This part is for the Mac app of the research app, named ThoughtKnot (`swift/ThoughtKnotCore`). It updates itself with
[Sparkle](https://sparkle-project.org), the updater most Mac apps outside the App Store use. Roger chose it on 25 Dec
2026.

### What is set up

| Secret                 | What it is                                         | Set       |
| ---------------------- | -------------------------------------------------- | --------- |
| The six `APPLE_` ones  | The Developer ID certificate and the notarising key, as above | 25 Dec 2026 |
| `SPARKLE_PRIVATE_KEY`  | The private half of the update key                 | 25 Dec 2026 |

The public half of the update key is in `scripts/native-mac-app.mjs`, as `UPDATE_KEY`. A public key is safe to
publish. Each published app holds it, and installs only a build signed with the private half.

### Make the update key (done once)

Do this only for a new key. Changing the key strands every installed app: each must then be installed by hand again.

1. In Chrome, open https://github.com/sparkle-project/Sparkle/releases and download `Sparkle-2.11.1.tar.xz`.
2. Open it. In Terminal, go to its `bin` folder and run the tool:

```sh
cd ~/Downloads/Sparkle-2.11.1/bin && ./generate_keys
```

3. It keeps the private key in your Mac's keychain and prints the public key, between `<string>` and `</string>`.
   Send the public key in the project. It goes into `UPDATE_KEY`.
4. Save the private key to a file, set the secret from it, and delete the file:

```sh
cd ~/Downloads/Sparkle-2.11.1/bin && ./generate_keys -x ~/Desktop/thoughtknot-update.key
cd ~/Dev/thoughtknot && gh secret set SPARKLE_PRIVATE_KEY < ~/Desktop/thoughtknot-update.key
```

5. Put a copy of `thoughtknot-update.key` in your password manager. Then run `rm ~/Desktop/thoughtknot-update.key`.

Never paste the private key into a chat, an issue or a file in the repository.

### How a build is published

`.github/workflows/mac-app.yml` runs at 18:30 UTC, which is 4:30 am in Brisbane. It builds only when the app changed.

- One job builds the app with no key.
- One job has the keys and no code of the repository. It signs the app, has Apple notarise it, and signs the build
  for the updater.
- One job checks that signature against the public key inside the app, then writes the feed.
- One job uploads the build and the feed to the pre-release named `mac-nightly`.

A key that is missing stops the run and names the key. Nothing unsigned is published.

### A fix that cannot wait

In Chrome, open https://github.com/rogerbucks/thoughtknot/actions/workflows/mac-app.yml and press "Run workflow". Or
in Terminal:

```sh
cd ~/Dev/thoughtknot && gh workflow run mac-app.yml
```

Installed apps take the new build within a day, or at once from "Check for Updates…" in the app's menu.

### Install the app the first time

1. In Chrome, open https://github.com/rogerbucks/thoughtknot/releases/tag/mac-nightly and download `ThoughtKnot.zip`.
2. Open it, and move ThoughtKnot into Applications. Open it from there.

After that the app keeps itself up to date. Your data is not in the app: it is in a folder of its own, and an update
leaves it alone.

### If the certificate or a key runs out

- The Developer ID certificate lasts five years. Make a new one as above and set the three certificate secrets again.
- The notarising key does not run out. If you revoke it, make a new one and set its three secrets again.
- The update key does not run out. Keep its copy safe: without it no installed app can be updated.

## The app updater key

The app has no in-app updater yet. When it does, each update must carry a signature made with this key, or the app
refuses it. Make it now, so the updater can use it from day one.

```sh
cd ~/Dev/thoughtknot/packages/app && npx --yes @tauri-apps/cli@2.12.4 signer generate -w ~/.tauri/thoughtknot.key
cd ~/Dev/thoughtknot && gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/thoughtknot.key
cd ~/Dev/thoughtknot && gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD   # the password it asked you for
```

Keep `~/.tauri/thoughtknot.key` and its password in your password manager. If this key is lost, installed apps can
never take another update, and everyone has to reinstall by hand. The public key, `~/.tauri/thoughtknot.key.pub`, goes
into the app with the updater.

## Check that it worked

```sh
cd ~/Dev/thoughtknot && gh workflow run desktop-app.yml --ref main
```

When the run ends, open it on GitHub. Its summary says, per system, `macOS: yes, notarise: yes` or `Linux: yes`. A
yellow warning names any secret still missing.

## Windows: later

Roger chose to leave Windows unsigned for now (23 Oct 2026). Windows shows a blue SmartScreen box, and people choose
"More info", then "Run anyway". The ways to sign it later:

| Way                        | Cost           | Who can use it                                                | Wait               |
| -------------------------- | -------------- | ------------------------------------------------------------- | ------------------ |
| Azure Artifact Signing     | About $10 a month | A registered company (UK, EU, US and more), or a person in the US or Canada | 1–20 working days |
| SignPath Foundation        | Free           | Open-source projects it approves                              | Weeks              |
| Microsoft Store            | Free           | Anyone; the Store signs it, but people install from the Store | Days               |
| A bought certificate (cloud key) | About $200–400 a year | Anyone, after an identity check                   | Days               |

Each needs a small change to `scripts/desktop-build.mjs`, and the secrets for that way.

## iPhone: later

The iPhone app (spec `ios_app`) uses the same Apple membership. It needs an Apple Distribution certificate and a
provisioning profile, and goes out through TestFlight. Those steps come with the iPhone app itself.

### The vault key, and why a signing expiry costs only a reinstall

- **Made on the phone:** the first launch makes 32 random bytes on the device
  (`packages/app/src-tauri/keeper/ios/Sources/Keeper.swift`). No key is in the app or in the repository.
- **Kept in the Keychain:** for this device only (`AfterFirstUnlockThisDeviceOnly`), never synced, never in a backup
  another device opens. The Keychain outlives the app, so a reinstall finds the same key.
- **Never replaced:** a Keychain that cannot answer (locked, broken) gives an error, never a new key. A new key would
  lock the notes.
- **Wrong length is an error too:** a kept key that is not 32 bytes is never used and never replaced.
- **Two first launches at once:** the one that loses the race gets an error. The Keychain refuses a second item, so no
  key is handed out that was never kept.

### Check it on this Mac (local only, never a CI job)

```bash
cd ~/Dev/thoughtknot && node scripts/ios-app-check.mjs simulator
```

- **What it does:** builds the simulator app, then on its own simulator, "ThoughtKnot keeper check", wiped first:
  1. checks the app holds no key;
  2. installs and launches it, and finds one Keychain item, sealed, for this device only;
  3. writes a note, reinstalls a copy signed again, and finds the note and the same item;
  4. deletes the app, installs it again, and finds the same key.
- **About 15 minutes from cold,** most of it the build. Needs Xcode and the Rust iPhone targets. An `.app` already built can be passed after
  `simulator`.
- **Build without `--no-sign`.** An unsigned simulator app has no Keychain access (error -34018), so it can never make a
  key. The default simulator build signs it with no certificate, which is enough.
- **In CI:** the macOS phone job runs `ios-app-check.mjs keeper` (the keeper's Swift tests, with a fake Keychain) and
  `ios-app-check.mjs scan` on the built app. The normal suite runs both on a Mac (`packages/app/test/ios-app.test.js`).

### What a simulator does not show

- **A real signing expiry:** the check signs the app again instead. To try it on a phone, update a TestFlight build
  that has expired, and open a note written before. Never delete the app first: that deletes its notes.
- **The same key on a phone:** no screen shows it. Only the simulator check reads the Keychain.

### How the notes are protected on a phone

The app does not encrypt the notes itself: they are plain files in its own folder. iOS encrypts them with its default
class for an app's files, "Protected Until First User Authentication". The phone needs a passcode for this to count.

- **After a restart:** the notes and the key stay sealed until the first unlock.
- **After that:** locking the screen does not seal them again.

Source: Apple Platform Security, "Data Protection classes". `test_ios_app` does not claim this: it is Apple's work, and
no test of ours can show it.

## Risks

- The keys are in the build step's environment on main. Any crate's build script that runs in that step could read
  them. The crates are pinned in `Cargo.lock`, and the dependency review checks each change to them.
- A pull request never gets the keys. `test/desktop-build.test.js` holds that.
