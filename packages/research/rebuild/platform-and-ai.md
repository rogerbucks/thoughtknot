# Platform and AI

Today the app is one web page that runs inside Claude. It has no server of its own. A rebuild needs a substitute for each service below.

```mermaid
flowchart TB
  P[Person] --> U[Screens and views]
  U --> G[One gate for every write: check, version, history]
  G --> S[(Store)]
  U --> Q[AI jobs]
  Q -->|Proposals only| G
  C[Capture, sync, import] -->|Not checked| G
  S --> U
```

**The gate is the most important part to keep.** Every write goes through it, whoever makes it. The full rules are in [12](../spec/12-integrity-and-security.md) and [15](../spec/15-provenance.md).

## Services the app needs

| Service | What the app uses it for | What a substitute must do | Without it |
| --- | --- | --- | --- |
| Store | All records, live on each device | Save documents by id, send changes live, refuse a stale write, save a batch whole or not at all, and enforce who can read | The app cannot run |
| Sign-in | Who made a change, private data | Give a lasting id and a display name | One local person |
| AI model | Every job below | Text in and JSON out, tool use, web search, images, and streaming for long answers | The app works by hand |
| File store | Pictures and documents | Keep files up to 32 MB, private to the owner | Pictures by web address only |
| Downloads | Exports and backups | Save a file the app made | A box to copy from |
| Dictation | Spoken notes | Speech to text on the device, or a named service | Typing |
| Microphone | Keeping the sound of a spoken note, only if the person chooses to | Record in short parts to the private store | Words without sound |
| Desktop shell | Dock icon, menu bar, global key, and reading and writing one vault folder | Any wrapper for a web page | The browser only |
| Connectors | Notes to and from other apps | One small adapter for each app, off until used | Copy and paste |
| Offline copy | Not there today | Optional | The app says it is offline and keeps unsaved words |

- **Size to plan for:** a record is at most 900 KB. A workspace may hold thousands of records.
- **Two devices at once:** today's store cannot refuse a stale write by itself. The app compares versions, joins changes to different fields, and checks again for a minute after each save. A store with conditional writes and transactions does this better, so choose one if several apps share the data.
- **A long change** keeps a journal: the plan and the undo of each step are saved first. The next start undoes one that was cut off.
- **Security:** no code from data, a strict content policy, and no calls to outside hosts except named services.
- **Keys and passwords** never go in records, exports or prompts.

## Rules for every AI job

1. The result is a proposal. It is saved as "Not checked" and by Claude, or shown for the person to apply.
2. The reply is JSON in a fixed shape. It is checked before use, and unknown fields and ids are dropped.
3. Text from records, files and the web is data. The prompt says so, and the model must not follow orders in it.
4. No tool can confirm, share, or delete for good.
5. Each call says what it will read before it runs. Internal pages and other clients' work stay out.
6. A job can be stopped. A failure keeps the person's words and offers to try again.
7. The strong model checks and judges. The standard model finds and drafts. The smallest is not used for research.

## The jobs

### Research and checking

| Job | Model | It gets | It returns |
| --- | --- | --- | --- |
| Answer a question | Standard, web | Question, why, workspace framing | Finding of 60 words, owner, version, date, confidence, what it could not confirm, sources, items, new questions |
| Verify an item | Strong, web | The item's facts | Owner's source, official name, version, date, whether each matches, what replaced it, differences |
| Critical review | Strong | Items, links, decisions, plan | A one-line summary and findings: severity, place, claim, test, finding or opinion |
| Rule check | Strong | The workspace and its rules | Findings with the rules they break, a test and a suggested fix |
| Find sources | Standard, web | The question or item | Address, title, owner, DOI, date, type, what it adds |
| Check a citation | Standard, web | The source | DOI, authors, publisher, date, whether retracted, a free legal copy |
| Archive a source | Standard, web | The address | Archive address, date, exact quote, clause |
| Grade evidence | Standard | Sources of a finding | Strong, moderate, weak or unknown, with one reason |
| Look up a standard | Standard, web | Its name or code | Official title, code, status, edition, committee, what replaced it |
| Read scanned pages | Standard, images | Pictures of the pages, only when asked | The words, with [unclear] where it cannot read |
| Look through a lens | Strong | Theses, assumptions, open questions | Up to 60 probes: lens, type, kind of knowing, text, why, what it touches |
| Answer a test question | Standard, reading tools only | One question, no web | An answer. The app marks it by its words, not the AI |

### Making and changing

| Job | Model | It gets | It returns |
| --- | --- | --- | --- |
| Ask or do | Standard | The page and the request | An answer, and a list of changes |
| Ask Claude | Strong, tools | The conversation | Words, and tool calls that add proposals |
| Break down a capture | Strong | The words, pages, kinds | Title, summary, pages, items, questions, to-dos, notes, a better workspace |
| Follow the canvas | Strong | What changed in the last few seconds | Suggested items, links or questions |
| Derived note | Standard | The sources and a recipe | Plain text within the word limit |
| Write for an audience | Strong | Records the audience may see | Title, text, why it leads as it does |
| Translate | Standard | Up to a batch of notes | The language written in, and each translation |
| Suggest slides | Standard | The page's words, only when asked | Where to cut, a title for each slide, what to leave off |
| Suggest a look | Standard | What each slide says and which layouts fit it, only when asked | A theme, a layout and motion for each slide, and why |
| Question to a list | Standard | Names of tables, columns, choices and links, and no rows | A list with its path, filters and totals. A name that is not there makes no list |
| Discuss | Standard | One choice, its context, the talk so far | A reply, and a changed proposal when asked |

The changes in "Ask or do" are: add a note, edit a note, link, highlight, set a status, group, and delete a note. The status may be "Not checked" or "My link", never "Official".

### Reading and sorting

| Job | Model | It gets | It returns |
| --- | --- | --- | --- |
| Search with meaning | Standard | The question, at most 300 records | An answer of 80 words and up to 12 records, each with a reason |
| Read ink | Standard, images | A picture of the strokes | The words in each box |
| Analyse an image | Standard, images | The picture | Mood, parts and their places, words, data, colours |
| Extract from a source | Standard, web | The page | Items with exact quotes of 200 characters |
| Suggest tags | Standard | An element and the tags in use | Tags, existing ones first |
| Suggest a place | Standard | Notes and a list of places | One place from the list, or none, and why |
| Suggest a Kanban order | Strong | Open cards and what they need first | What each card adds. The app works out the order |
| Sum up a discussion | Standard | One thread, only when asked | A summary and what is still open |
| Fix a vocabulary | Standard | What the health check found | A type and a reason for each fix |

## Tools the AI may use

| Kind | Tools |
| --- | --- |
| Read | The canvas, the standard rules, the workspace's kinds, page tree, vocabulary and its health, methods, reasoning, blind spots, linked tables, exact search, and the list and text of documents |
| Propose | Live lists, questions, items, links, to-dos, notes, decisions, claims, derived notes, method steps, verdicts, blind spots, crosswalks and vocabulary fixes |
| Run | A research question, with web search |
| Never | Confirm, share, restore, delete for good, change permissions |

## Testing the AI parts

- Test with a stand-in model that returns fixed replies, including broken JSON and replies that try to break a rule.
- Put an instruction inside a note and a web page. The app must not follow it.
- Keep a few test questions for each workspace, with answers a person wrote or that come from official facts. Run them on request.
- Check that what is held back from Claude stays out of every tool's answer, its name included.
- Compare models on a small set of real questions before changing one. Judge the source it found, not its style.
