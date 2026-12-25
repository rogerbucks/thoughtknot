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
  changes nothing.

## Pictures, voice, video, files and drawings

- A question, one of its choices and an answer can each hold a note. So each can hold all that a note can
  ([47](47-note-pieces.md)): more text, a recording, pictures, sketches, files and PDF pages.
- They show with the question they belong to. A picture and a sketch are drawn, a recording shows its words with Play,
  and a file has its own Read or Open. A film or sound file plays in place, where the store took it.
- An answer can be a note alone. It counts as the answer once the person presses "Use as my answer".
- Such a note is on no canvas or page. Search finds it, and opens its question.
- **Must:** when Claude is asked, it is told that something is attached, but not what it is. The buttons that send
  a note to Claude are not offered in such a note.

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
  {id, name, about}.
- A question has `mission`, `part`, `at` (its order), `text`, `why`, `known` (a list of lines) and `opts`, a list of
  {id, name, says, good, risk}. `state` is open, parked or answered. `pick` is the choice, or `own` the person's words.
  `sug` names the suggested choice, with `who` suggested it, how sure (`sure`) and the reason (`from`).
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
