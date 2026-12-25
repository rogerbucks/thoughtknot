---
covers: "Missions: a goal split into parts and questions, answered one at a time. Four levels to zoom between, and media on questions, choices and answers."
---

# Missions

A mission plans something with the person, one question at a time. It has a goal and parts. Each part holds questions.
The person can zoom out to the whole picture, or in to what lies behind one question, without losing their place.

## The four levels

- **Mission.** The goal, then each part with a dot for every question and how many are answered.
- **Part.** The part's questions, each with its answer, or whether it waits or is parked.
- **Question.** One question, why it comes now, its choices, and a way to answer otherwise.
- **Detail.** What follows from each choice, what is known, and the tools that change the question.

A bar at the bottom names the four levels and marks the one in view. It zooms one level out or in. The keys `-` and `+`
do the same, and so do two fingers on a touch screen. On a wide screen the whole mission stays in view at the side.

## Answering

- One press on a choice saves the answer and opens the next open question. It takes the same part first.
- **Your own words.** "Something else" and Discuss open a box to type in. The text becomes the answer only when the
  person presses "Use as my answer".
- **Park** leaves a question for later and goes on. The whole picture counts what is parked, and one press brings it back.
- With no open question left, the mission zooms out and says that nothing needs the person.
- An answered question can be opened and answered again.
- **Undo.** Every change has it, in the message and on the bar. It also goes back to the question the change was made on.
- **Ask Claude.** Discuss can ask Claude about the question first, as for any choice ([42](42-talk-it-over.md)). The talk
  changes nothing. It is not kept in Discussions, because a mission is private and a workspace can be shared.

## Claude suggests

- Claude can suggest a plan of parts and questions, more questions for a part, or choices for a question. It can also look
  a question up on the web.
- **Must: a suggestion is a draft.** It shows on a screen of its own that says nothing is saved. Each line has a tick, and
  one press adds what is ticked. That is one change, with one Undo.
- A draft that is left stays until the person adds it, drops it or closes the app. "Ask for something else" takes a few
  words and asks again. Stop ends the wait, and a late answer is ignored.
- A question from Claude says why it comes now. Its choices say what each means, its gain and its risk. The suggested
  choice says who suggested it, how sure that is and why.
- **Must: a known fact names its source.** A fact from a note stays only when Claude was given that note. A fact from the
  web stays only when its page is one that the search itself returned, and the page is kept as a link.
- Claude is given the mission, its answers, and up to 12 notes of the workspace that share words with it. A web search is
  given the mission's name and the question alone: no goal, notes, attachments or known facts.

## A challenge

- An AI can argue against an answer, or against a suggested choice. It gives up to four points, the strongest first, with
  what would settle each. It can name another of the choices that it would pick.
- The points are a draft, as every suggestion. Those the person keeps stand behind the question as "What speaks against it".
  Each says who made it and that it is not checked.
- **Must: a challenge never changes the answer.** After another answer the points stay, and say which one they are about.
- When nothing strong speaks against the answer, it says so.

## Which AI does which job

- In the Mac app, "Which AI helps" gives a job to Claude or to a model that runs on that Mac
  ([64](64-native-apps.md)). The jobs are suggesting, challenging and discussing. A web search stays with Claude.
- The choice is kept on the device, since the models are. Every button, draft and suggestion names who did it.
- **Must: a job given to a model on this Mac never falls back to Claude.** When the model is gone, the request stops and
  says so.
- A private note is still asked about first. That answer is for the one request. An answer that is remembered is about
  Claude, and Never holds for every AI.
- "Try a model first" lets one answer up to 12 questions of this workspace that the person answered by picking a choice.
  It gets the question, its choices and the goal. The page shows both picks side by side, and what guessing would give.
- **Must: a trial never tells the model the person's answer, and saves nothing.** Words from a private note stay out.
- A model on this Mac is told that a picture is there, but does not see it.
- Each AI has its own conversation about a question, so Claude never gets what was said to the model. A to-do is not
  offered there, since Claude reads the to-dos.
- **Must: what a model on this Mac wrote from a private note is as private as the note.** Its questions, parts, what ifs
  and points keep the ids of those notes. Before one of them goes to an AI, the person is asked about the notes.
- Without a yes, the question or part stays out of the request. When the request is about that question, nothing goes.
- The question says which notes it was written from. Its words are also found when they are used elsewhere in the app.
- A question that takes in such a suggestion becomes private as a whole, with the person's own answer to it. That ends
  once the notes are no longer private. A note that was deleted counts as private.

## What Claude may read

- Private content is a note from Obsidian that is not cleared ([19](19-obsidian-sync.md)), and what is attached to a
  question. A mission names each one and asks before anything goes.
- The person can go on without it, allow it, or close the question, which sends nothing.
- The answer can be remembered for that note or for its folder: Ask each time, Allow or Never. What is attached to a
  mission counts as one folder.
- A note's own answer beats its folder's. The nearest folder's answer beats one further up.
- "What Claude may read" lists every folder and note with its answer, and changes it. It is on the mission and in Settings.
- **Must: Never is never sent.** Such a note is not offered again. Words that name or quote it stop the request.
- What is left out is also masked where the mission itself names it.
- **Must:** only a person sets an answer. The answers are in the person's own private settings, one field each.
- **Must:** what is attached to a mission is left out of all that Claude reads by itself. That covers the canvas watch, a
  review and its tools. A button elsewhere that would send its words asks first.
- They count in missions only. Everywhere else the app asks each time and remembers nothing.
- A note that is renamed or moved in the vault comes in as a new one. It goes by its folder until it has an answer.
- A picture or a drawing that is allowed is looked at first, and the question gets its description. Claude cannot see a
  film, and is told so.

## What if

- A what if is another set of answers, such as a halved budget. The real answers stay as they are.
- "Try it" on a choice starts one with that answer. One can be made by hand too, with a name and what happens.
- While one is open, a bar over every level names it. The screen shows its answers, an answer goes into it, and the tools
  that change the mission are not offered. Leave closes it.
- It opens on the picture below, which marks each answer that differs, with the real one. A list under it gives the gain and
  the risk of each.
- **Must:** the real answers change only by "Use these answers", as one change with one Undo.
- Claude can suggest what could happen, and what follows from an open what if. Both are drafts. A change that names a
  question or a choice that is not there is dropped. What Claude says follows is marked as not checked.
- A mission holds up to 12.

## The mission in one picture

- One press shows the goal, each part and every answer in one picture. It also shows what is parked and what is to decide.
- Parts stand side by side where there is room, and under each other on a phone. The same is there in words.
- It can be saved as a PNG file, in light colours. The file goes only where the person sends it.

## Pictures, voice, video, files and drawings

- A question, one of its choices and an answer can each hold a note. So each can hold all that a note can
  ([47](47-note-pieces.md)): more text, a recording, pictures, sketches, files and PDF pages.
- They show with the question they belong to. A picture and a sketch are drawn, a recording shows its words with Play,
  and a file has its own Read or Open. A film or sound file plays in place, where the store took it.
- An answer can be a note alone. It counts as the answer once the person presses "Use as my answer".
- Such a note is on no canvas or page. Search finds it, and opens its question.
- **Must:** Claude is given an attachment only when the person allows it. Otherwise it is told that something is attached,
  but not what it is. The buttons that send a note to Claude are not offered in such a note.

## Making and changing

- "Start a mission" is on Home and asks for a name and a goal. Parts and questions are added where they belong.
- Choices are typed one on each line. What stands after a colon says more about a choice.
- A choice that keeps its name keeps its reasons and its note. An answer whose choice is deleted keeps its words.
- Deleting a part takes its questions, and deleting a question takes its notes. Undo brings all of them back.

## Home

A mission stands first on Home, with its next question and a quiet count of those that wait. Nothing pops up. A press
opens it at that question, from any workspace. The device remembers the place in the mission opened last.

## What is stored

- The collection `missions` holds both kinds of record. A mission has `topic`, `name`, `goal` and `parts`, a list of
  {id, name, about}. `ifs` lists its what ifs: {id, name, about, note, who, picks}. `picks` has a question's id with `pick`
  or `own`.
- A question has `mission`, `part`, `at` (its order), `text`, `why`, `known` (a list of lines) and `opts`, a list of
  {id, name, says, good, risk}. `state` is open, parked or answered. `pick` is the choice, or `own` the person's words.
  `against` is a list of points {of, text, why, who}, where `of` is the answer they are about.
  `sug` names the suggested choice, with `who` suggested it, how sure (`sure`) and the reason (`from`).
- `priv` on a question, part, what if or point lists the ids of the private notes that it was written from.
- Each question is a record of its own, so two devices can answer different questions at the same time.
- A note of a mission has `mq`, the question, and `mqr`: ask, choice (with the choice in `mqo`) or answer.

## Integrity and privacy

- **Must: only a person changes a mission.** The save check refuses Claude's tools and a sync, for the mission, its
  questions and its notes ([12](12-integrity-and-security.md)).
- **Must: a mission is private.** It stays in the person's own store in a shared workspace too, and is never part of a
  shared copy. The backup file holds it.

## Standards that apply

- No external standard covers missions. WCAG 2.2 AA applies to the screen, and its movement stops for people who ask
  for less motion.
