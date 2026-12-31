---
title: 'Problem log'
status: in force from Ship 2, agreed with Roger on 31 December 2026
issue: '#3533'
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
