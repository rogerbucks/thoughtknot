---
covers: "Speak or type a thought, the Inbox, background breakdown, Undo, and other routes in."
---

# Capture

Speak or type a train of thought; the app keeps it raw and breaks it down later.

## Capturing a thought

- **+ Thought** in the header, Alt+N, or the Inbox button opens one text box. **Speak** appears only where the `dictation` capability is available (Chromium browsers and the main window of the Claude desktop app). It starts from the click, shows the live guess under the box and appends each settled phrase. Elsewhere (Safari, Firefox, the Claude mobile apps) the box is for typing, and the hint points to the phone keyboard's own dictation key.
- **Save to Inbox** saves the words exactly as written, in the person's private store, with a `.Plan` to-do "Break down" (where: Inbox). The words are saved before anything else, so a later failure never loses them. At most 60,000 characters per capture.

## Background breakdown

- While the app is open on that workspace and Claude is available, a queue takes one waiting capture at a time. It runs only on the person's own captures (or ones Claude wrote for them), and only in the workspace that is open. Switching workspace stops a run; Break down again finishes it.
- A lease (tab id and time, 5 minutes) stops two open copies of the app from breaking down the same capture.
- Claude (complex tier) gets the workspace's scope, page names, item names, kinds and other workspace names, and the captured text marked as data. It returns JSON: title, summary, pages (at most 4 new), items (12), questions (6), to-dos (6), notes (12) and a better-fitting workspace if any. Every value is type-checked and length-capped before use; unknown kinds become document.
- Applying it is one batch (`runOps`, spec 12): every new record and the capture's done state are saved together with an undo for each step, so a failure or a cut-off rolls the whole breakdown back and leaves the capture to run again. Each record a breakdown makes is schema-checked as an AI write, so none can be official; saving your own capture and Undo are checked as your writes.
- What it makes: an existing page with the same name is reused; a new page gets its own board. Items already in Master data (by name, other name or code) are not made again but are placed on the page's board. Questions stop at the research queue cap. Notes go on the page's board, or the main board. Everything made is `not checked`, carries `cap` (the capture id) and `by: claude`, and is listed in the capture's `made` with the `rev` and `updatedAt` it was saved with. Saving a capture and its to-do is one batch too.
- When done, the to-do becomes "Review what Claude made from ...". Mark reviewed closes it.
- Both to-dos are anchored to the capture itself: `at: {k: 'el', id: <capture id>}`, shown as Thought "title"; opening it from .Plan goes to the Inbox card, which shows the badge. The Review to-do also lists the pages the breakdown made in `also: [{k: 'page', id}]`, so those pages' badges count it. Undo clears `also`.

## Undo and failure

- Undo breakdown deletes only records still exactly as the breakdown saved them (same `rev` and `updatedAt`), in one batch with the capture's new state. Records the person changed are kept and counted in the message.
- Break down again first undoes what an earlier run made, so nothing is made twice.
- A failure saves the error on the capture and keeps everything else; nothing is official at any point. Delete removes the capture and its to-do, never the records it made.

## From a Claude chat

A thought can come from any Claude chat that can use the person's own artifacts, such as the Claude app on a phone.

1. **Teaching the chat.** "Capture from a Claude chat…" in the Inbox shows the words to give Claude, with Copy. They go into a chat once, or into a Claude project's instructions to keep them. After that, "capture this" is enough. They hold the address of the person's private store, which only their own Claude can write to.
2. **What the chat leaves.** One new record in the private `captures`: `text`, `for` (a workspace name, or empty), `state: arrived` and `createdAt`. It never changes a record that is there.
3. **Taking it in.** The next time the app is open, it moves the thought into the Inbox with its Break down to-do, as one journaled change. It reads only those fields and drops all others, so a chat cannot claim a check, or say what a breakdown made.
4. **Which workspace.** The one with that name. With no name, the only workspace there is. Otherwise the Inbox card offers "Break down into…".
5. **Nothing is lost.** An empty or over-long thought still shows in the Inbox, with the reason it did not run. If taking it in fails, the record stays as it arrived, and the next time the app opens it is tried again. Two open copies of the app take it in once.

The app needs no new permission for this: the chat writes with the person's own access.

## Desktop app

The Claude desktop app can install the page as an app of its own (the `desktop` capability).

- Outside that app, the header shows Install app while install is possible, then Open app once it is installed. Where the capability is absent, nothing shows.
- Inside that app, the page sets its own icon and registers Alt+Shift+N as a global shortcut. The shortcut brings the window forward and opens the capture dialog from anywhere on the computer.
- A menu bar item offers Capture a thought and Open ThoughtKnot.
- The page asks only for the `shortcuts`, `menu-bar` and `full-access` permissions. It uses file access only to sync
  the vault folder the owner names, and never asks for process or terminal access.
- If the shortcut is taken or refused, capture still works from the + Thought button and Alt+N in the page.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- AI answers that feed data are JSON, as in [AI interactions](04-ai.md). The captured text is passed inside a `<thought>` block with an instruction to treat it as data (OWASP Top 10 for LLM Applications, LLM01 prompt injection). Exceptions: none.
- The mic button is a toggle button with `aria-pressed` (WAI-ARIA Authoring Practices, Button pattern); the live guess is an `aria-live="polite"` region.
