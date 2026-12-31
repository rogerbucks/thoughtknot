---
title: 'Problem log and Check my app'
status: in force from Ship 2, agreed with Roger on 31 December 2026
issue: '#3533, #3534'
scope: the server, the Antigravity plugin and every screen
---

# Problem log

When something breaks that nobody expected, the app keeps what failed, gives it a number, and the user can copy a report.

```text
fault → kept on this computer → "Problem 12" if work may be at risk → Copy problem report → paste it to whoever fixes it
```

## What it holds

| Held | From |
|---|---|
| When, and how often | the clock |
| Which part, route, tool or screen | our own lists. An id or a search in an address is written `:x` |
| The kind of error, and its code | our own lists |
| Lines of our code, such as `src/server.mjs:120:8` | only names of files that are in `src/` and `web/` |
| Version, TEST or PROD, system, browser family | the app and the system |

**It never holds words, titles or ids from notes, passwords, keys or addresses.** An error's message can carry any of these, so
it is never kept. It is compared with a few patterns, and the log gets our own words for the one that fits. To keep a new fact,
add a list to look it up in. Never clean up free text instead, because a cleaner can miss something.

## Who can read it

- The signed-in user, on the local page (`/api/host/problems`).
- In the Antigravity app, `thoughtknot_problem` puts the report on the Mac's clipboard. It never returns the report, and it
  refuses a call without the window's pass. An assistant is not told a problem's number either.
- Nothing is sent anywhere by itself.

## Where it is

In `problems/` in the settings folder, one small file for each problem, readable by this user only. TEST has a settings
folder of its own, so it has a log of its own. The newest 200 are kept, and at most 100 of them from screens. The same fault again adds to its count.

## When the user is told

Only when a change failed, or a screen failed just after they pressed something. The rest is noted without a word.

## If you write code

- Throw a `Refusal` to say no on purpose. It is not a problem and is not noted.
- Let anything else reach the server or the tool dispatcher, which note it. An empty `catch` hides a fault from everyone.
- A background job has nobody to tell, so there a `Refusal` is a problem too. Pass `problems` to what the job runs, or use
  `openJobLog` in `src/job-problems.mjs`.

# Check my app

**Check my app** (#3534), in Settings or with Cmd+K, tests the app when the user asks. Each line says **Works**, **Needs you**
or **Not tested**, and a line that needs the user says what to do.

| Line | It works when |
|---|---|
| Your notes, and private notes while they are open | SQLite can read every page of the file (`quick_check`) |
| Backup of each | the newest one is less than two days old, and its file is still what was saved |
| Space for backups | the disk of the backups has room for at least 20 more, or for the ones still to come if a year of them is nearly there. The line also says how much a year of them needs |
| Watchers, and public lists | none that is on failed the last time |
| Automatic backups and watchers | macOS says that the job is on, that it is for this vault, and that its last run ended well. A job that starts a script doesn't show its vault, so it is Not tested |
| The browser app, when the plugin asks | macOS says that it is running |

- It changes no note, backup or job. A fault that it finds goes in the problem log, so that a report has it.
- The server answers with names from its own lists, times and counts. The sentences are in `web/app-check.js`.
- The signed-in user can run it (`/api/host/check`), and so can the app window. An assistant can't.
- A test copy has no backups and no jobs of its own. It says so, and does not ask macOS about the jobs of the real copy.
- To add a line, add its test to `src/app-check.mjs` and its sentences to `web/app-check.js`, with a next step for each fault.
