---
title: 'Secure, trusted and untrusted AI: what each one may do'
status: levels, the local AI and "a level for each job" agreed with Roger on 31 December 2026. The parts marked Proposed are open. Step 1 is built, and step 2 with the Finance mark. They count once workspaces are switched on
issue: '#3584, #3553, #3457'
scope: the three levels, the kinds of work, who sets them, how a local AI is proved to be local, what it may read, and what happens to its answers
---

# Secure, trusted and untrusted AI

Each AI has a level, and an answer for each kind of work. The level is the most it can ever get. For when it ships, see the
[roadmap](roadmap.md). For workspaces, see [workspaces.md](workspaces.md).

## Decisions

| Decision                                                                          | By                                |
| --------------------------------------------------------------------------------- | --------------------------------- |
| Secure, trusted and untrusted AI are kept apart                                   | Roger                             |
| A secure AI is a local AI model, and may read private notes                       | Roger                             |
| It does so only while they are unlocked, and only after the user switched it on   | Roger agreed to Claude's proposal |
| Trust is set for each AI and each kind of work. **The user sets it,** never an AI | Roger                             |
| Private notes never go through MCP or to a cloud tool                             | Roger                             |
| Everything marked _Proposed_ below                                                | Claude. Roger tries it in 🟠 TEST |

## The levels

```text
 🟢 SECURE      A model that the app starts, on this Mac, with no network
 🟡 TRUSTED     An AI that the user knows, such as Claude or Sara. Never private notes
 🔴 UNTRUSTED   Anything else, and anything new. Only the topics that the user picked
```

The most each level can be given. **Bold** is where it starts until the user changes it. _(Proposed)_

| Kind of work                       | 🟢 Secure                 | 🟡 Trusted                | 🔴 Untrusted           |
| ---------------------------------- | ------------------------- | ------------------------- | ---------------------- |
| 🔎 Research: read, search          | **Yes**                   | **Yes**                   | **Yes**, picked topics |
| ✍ Write notes                     | Ask me. Starts at **No**  | **Yes**                   | **Ask me**             |
| 📊 Make tables                     | Ask me. Starts at **No**  | **Yes**                   | **No**                 |
| 💰 Finance                         | Yes. Starts at **Ask me** | Yes. Starts at **Ask me** | **No**                 |
| 🔧 Upkeep: watchers, mail, backups | **No**                    | Yes. Starts at **Ask me** | **No**                 |
| 🔒 Private notes                   | Read. Starts at **No**    | **No**                    | **No**                 |

- **An AI that isn't listed, or has no level, is untrusted** and has no topics. It sees nothing.
- **An AI that connects from outside is never secure,** also when it runs on this Mac. Secure is only for a model that the app
  started itself. So private notes still never go through MCP.
- **"Yes" to writing follows the workflow of the workspace** ([workspaces.md](workspaces.md)), and a change to an approved note is
  still a proposal (#3457). **"Ask me" is stricter:** no note changes until the user says so.

## How the app decides

`mayDo()` in [`ai-levels.mjs`](../../packages/thoughtknot/src/ai-levels.mjs) is the one place with the rules. It answers yes,
ask or no. The strictest of these counts:

```text
 the most the level can get  →  what the user set for this AI  →  what the workspace accepts
```

- **The app works out the kind of work from what is asked for:** the tool, and the records it names. A change to a contract is
  "write" and "finance", and needs both. A tool that can do many things (`core_query`, `core_request`) gets its kind for each
  thing it is asked to do.
- **A change always needs a kind that changes something:** write, tables or upkeep. "Yes" to finance alone is only for reading.
- **What an AI says it is doing gives it nothing.** `change_job` (#3457) is its own words. History shows them beside the kind
  that the app worked out.
- **A tool or a type of record that isn't on the list is refused.** The list is [`ai-tool-jobs.mjs`](../../packages/thoughtknot/src/ai-tool-jobs.mjs). A test fails
  when a new tool, type or sum has no kind.
- **It is checked again for each call,** also inside a batch, so a change counts at once.

### Ask me _(Proposed)_

As built with workspaces (#3553, step 6), for an AI that works through a connection:

| When                                                               | What happens                                                                |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| **Writing, tables, upkeep, or finance asked for by name**          | One card for each AI and workspace: who, what kinds of work, "Allow for one hour" or "No" |
| **Research that would touch finance on the way,** such as a search | No card. Finance is left out, as with No                                    |

- The AI gets "This needs the user's OK", and asks again itself. Nothing is saved until then, so no change waits beside a note.
  What it writes after the OK follows the workflow of the workspace.
- The card is in the window with all workspaces, in the browser. The OK is kept in the sealed list, and ends by itself.
- It ends too when the AI's level changes, or when it loses the workspace.
- **An OK covers the kind of work on the card and this AI,** not more. `jobsToAsk()` says which.
- The card doesn't show words that the AI chose as if the app said them. More than three open cards from one AI become one.

### What counts as finance

- Spend, one-off spend, contracts, and assets with their value and debt. Also each topic that the user marks as Finance.
- **Without Finance, every other way in leaves it out:** lists, search, links, tables, embeds, totals, cash flow, snapshots,
  history and exports. Each answer has the same fixed line, "Finance isn't included", whether or not something was left out. A
  finance record asked for by its id gets the answer for one that isn't there.
- **It is done in the database, not in each tool.** The tools of such an AI get a connection of their own, where every table is
  hidden behind a view without those rows (`src/leave-out-views.mjs`). A new table is empty there until it has a line in `ROWS` (`src/leave-out-rows.mjs`).
  What hangs on a finance record goes with it: comments, versions, drawings, links, parts that are in nothing else, and frozen
  copies that hold it.
- **A change can't touch one.** The database refuses it on that connection. If the answer would still tell something of
  one, it says only "Done." Totals in that answer are the ones without finance.
- **The app's own window in Antigravity** shows and saves everything else in the same way, until the user allows finance for that
  AI.
- **A total in a note** that counts a finance record is worked out again without it. Older versions and frozen copies with a
  formula in them are left out, and a search doesn't find that note by its words.
- **What it can still tell:** that an id or the name of a field is taken, when it tries to use it for something new, an id that an
  ordinary note names in its own words, and gaps in the numbers of the history. Taking such an id out of the note would lose it at
  the next save.
- **Two records with the same id,** one of them finance: comments and history that name only the id are left out for both.
- **The Finance mark on a topic** is set in the browser, under Workspaces, then Assistants, then "Finance topics". It is
  kept where no AI can read or change it. Taking a mark off asks for the passkey or access code. Notes without a topic of
  their own can't be marked.
- **Each trusted AI is asked about once,** on the same screen: "May it use finance?" No, Ask me or Yes.
- **History** keeps who was allowed what, and which topics were marked. Only the user reads it, and it can't be put back
  from there. Each workspace has its own, and only of what is about it.
- A watcher may still match on the name and maker of an asset, and never says its value.
- An AI can't see or change the mark.
- **The app can't see that an ordinary note is about money.** The screen says so beside the setting.

### What no assistant gets, at any level

- **A record in the research notes that is marked private.** New ones are refused there. One from before is left out for every
  assistant in the same way as finance, with its comments, its links and the frozen copies that hold it, and no answer says so.
  A link or a place with the mark is left out too. The user still sees all of it, and it's open again once the user takes the
  mark off. Entries of its history that hold the mark stay out.
- **What it can still tell:** that a note can't go inside another one, when a hidden place would make that a circle. Adding
  an item where a hidden place already has it makes a second place, which the user sees beside the first.
- **Data tables,** until there is a tool for them (docs/design/data-tables.md).
- `src/only-for-user.mjs` says what these are. No one is asked about them, so there is no setting.

## Who sets it

**Only the user, in the signed-in browser.** Not in the Antigravity pane, not with a tool, and not from the phone view of an AI.

- **One line for each AI,** with a ready-made set: Local, Research and write, Research only, Picked topics. "Change" opens the
  list of jobs. No big grid.
- **More access needs Touch ID or the password again.** Less access doesn't.
- **An AI sees only what it can use.** Tools with the answer No aren't in its list. A refusal says "This connection can't do
  that", and not where it is set.
- **Every change is in History:** which AI, from what to what, and when. AIs can't read it.
- **A connection is known by its secret, not by its name** ([workspaces.md](workspaces.md), step 3). Claude and Sara can only have
  different settings once each has its own secret. Until then they share one line.

**Where it is kept.** The level and jobs of each connection, and the levels that each workspace accepts, are in the list of
workspaces, under the same seal. Stored values: `trusted` and `untrusted` for a connection, and `secure` too for what a workspace
accepts. Editing the file by hand breaks the seal. Then the repair screen opens and no AI gets anything. The list has a number
that only goes up, so an older copy can't bring a level back.

**At the update**

- The line "Connections without a secret" becomes trusted, because the Antigravity plugin uses it today. **So does any other
  program on this Mac that connects without one,** until each has its own secret. The app says this beside the line.
- Today's outside connections become untrusted, with the topics they have.
- **Those tokens can still propose notes in the first workspace** until the user has chosen for each one. The app asks when
  workspaces are turned on. They get no finance and nothing of another workspace. What
  they propose is saved as not checked, as today. This is for writing only, never tables, upkeep or finance. A token that is
  made or changed after the update starts at "Ask me" like any other. So does one where the user set anything for writing.
- **Finance starts at "Ask me" for trusted AI.** The app asks once, at the update, for each AI that is there. Until it is answered,
  the finance screens in the Antigravity pane say "Open ThoughtKnot to allow Finance".

## A local AI that can be trusted with private notes _(Proposed)_

**An address proves nothing.** `127.0.0.1` can be a program that sends the text on. Ollama, for one, offers
[cloud models](https://docs.ollama.com/cloud) through its local address. A Tailscale address is another computer. So a model that
is reached by address is never secure, whatever it says about itself.

**The app starts the model itself, and macOS closes the network for it.**

```text
 ThoughtKnot ──private pipe or socket──► model program ──✗── internet, this network, other programs
      │                                      │
   private notes, unlocked                reads: itself and the model file. Writes: nothing
```

| What                                       | How                                                                                                                                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The network is closed**                  | The program runs under a macOS sandbox that refuses everything that isn't listed. That covers the network, looking up names, other programs and system services that could send for it |
| **It can't keep anything**                 | It can write no file, or only in one folder that the app empties before and after. Its logs, caches on disk and tools are off                                                          |
| **It is the program that the user picked** | The app keeps a fingerprint of the program and the model file. If one changes, the user says yes again                                                                                 |
| **Only the app can talk to it**            | A pipe that it gets at the start. No port and no socket, because any program of this user could open one                                                                               |
| **It never outlives the app**              | It ends itself when the pipe closes, also after a crash of the app                                                                                                                     |
| **It is proved each time**                 | See below                                                                                                                                                                              |

**The proof, before the first question.** One launcher starts both the test and the model, so a model can't start without the rules.

1. The app opens its own listener on this Mac. A test program **without** the rules reaches it. This shows that the test works.
2. The same program **with** the rules tries the listener, a name lookup, a download by a system service, a file and starting a
   program. Each has to fail with "not permitted". Any other error, such as "no internet", proves nothing.
3. The app asks macOS whether the running model itself is under the rules. Only then does it hand over text.

**If any of it can't be proved, private notes stay closed.** The app says "Private notes aren't available to the local AI: the
network check failed", and doesn't offer to go on. Research keeps working. There is no setting to skip it.

Two ways to close the network have to be tried on Roger's Mac before the rest is built:

| Way                                                                             | For                                  | Against                                                                                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sandbox-exec` with our own rules                                               | Works with an existing model program | Apple [doesn't support own rules](https://developer.apple.com/forums/thread/859648) for other developers. An update could end it. The test then fails, and it closes |
| A small helper app in Apple's App Sandbox, without the right to use the network | Supported by Apple                   | We have to build and sign it. It can always write in its own folder, so the app empties that. The model file is handed over already open                             |

- **First program to try:** a small helper around the llama.cpp library, that talks over the pipe. Its ready-made server
  [needs a port or a socket](https://manpages.debian.org/unstable/llama.cpp-tools/llama-server.1.en.html). oMLX as it is today doesn't fit for private notes: it is reached by address, and [keeps a cache and a log on disk](https://github.com/jundot/omlx).
- **Not known yet:** whether the graphics chip works under these rules, how fast it is without, and whether macOS can answer the
  question in point 3. If it can't, the helper has to close the network for itself before it reads any text, and show it.

### What it reads

- **Only the notes that the question is about,** picked by the user or found by the app's own search in the open workspace. The
  model has no tools and can't look for more.
- **The app reads, and hands over text.** The model never gets the key, the database or a file.
- **Reading only.** Writing to private notes hasn't been asked for.
- **A note can hold words that try to steer the model.** It has no tools and no network, so the worst is a wrong answer. Its answer
  is shown as plain text: no pictures, links or formatting that could load something.

### Where answers go

|                        |                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **The conversation**   | In memory only. Gone when the private notes lock or the window closes                                                       |
| **An answer to keep**  | The user presses Keep. It becomes a private note, marked as written by AI and not checked                                   |
| **History**            | In the private notes: when, which model and how many notes it read. Not the question or the answer                          |
| **The box to type in** | Spell check, suggestions and filling in are off, because a browser can send typed words to its maker. It is emptied on lock |
| **The problem log**    | An error number. Never a word of a note, a question, an answer or a title                                                   |

**On this Mac only, at first.** The local AI for private notes works in a browser on the Mac itself, not over Tailscale or on a phone.

**What macOS may still keep.** It can put memory in its swap file or sleep file. FileVault keeps those encrypted, and the switch
says so when FileVault is off. A crash report of the model program can hold a little text, so the helper never puts words of a
note in an error.

**Private once, private to the end.** When something private was in a conversation, all of it is private. It can't be saved to
research, or carried on with another AI. The user can still copy text by hand, as today.

### When the private notes lock halfway

1. No new question is taken, and no more text is handed over.
2. The model program is ended at once, not asked to stop. Its memory goes with it.
3. The half answer goes from the screen and from memory. It isn't saved.
4. The key goes. **The lock never waits for the model:** if ending it fails, the key goes anyway and the app says so.

- The model at work doesn't count as the user being there, so the automatic lock still comes.
- After unlocking, a new program starts and knows nothing. **Each workspace has its own program,** never shared.
- The same happens when the switch is turned off, the user signs out or the app stops.

## What this doesn't stop

- **Another program on the Mac, under the same account,** can read what that account can. This is a check by the app.
- **A trusted AI sends what it reads to its maker.** The level says that the user accepts this. It doesn't make it local.
- **Words that are private but sit in research** are open to each AI that may read research.
- **A person can copy** an answer anywhere.

## Order of work

| Step | What                                                                                                          | When                        |
| ---- | ------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1    | The rules in one function, with tests. Until step 6, private notes go to no model at all                      | Now                         |
| 2    | A kind of work for each tool and type of record, and Finance left out of every other way in. The Finance mark | Before workspaces step 3    |
| 3    | A level on each connection, checked on each call                                                              | With workspaces step 3      |
| 4    | The settings screen, "Ask me" cards, and History of the settings                                              | With the workspaces screens |
| 5    | Try both ways to close the network on Roger's Mac, with made-up notes in 🟠 TEST                              | Any time after step 1       |
| 6    | The local AI: proof, reading, locking                                                                         | After 3 and 5               |
| 7    | Privacy review of the built change. Only then can the switch be turned on                                     | After 6                     |

**The tests that have to stay**

- Each tool, called with each level and job set to No, gives nothing. A new tool that isn't in the test fails it.
- Marked words in finance records are in no answer, total, log or error of an AI without Finance.
- A model program that tries the network, a file or another program gets nowhere. When the rules aren't applied, or the test can't tell, private notes stay closed.
- The app is force-quit in the middle of an answer, and the model program is gone.
- A lock at each moment of a question leaves no marked word on the screen, in a log, or in a file that the app or the model writes.
- No tool and no pane can read or change a level.
