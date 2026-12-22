---
covers: "The context of a choice, why something is suggested, an optional reason, and Discuss: a conversation with Claude about it."
---

# 42. Decide with context

A person should be able to decide on the screen where the choice is. So a choice shows the items it is about, and a
suggestion says why it is suggested. The person can give a reason with the answer. When they are not sure, or nothing
fits, "Discuss" opens a conversation with Claude about the choice, which ends with the same choices.

## Standards that apply

- WCAG 2.2, 3.2.2 On Input: the option's own words say that picking it opens a conversation.
- WCAG 2.2, 2.5.8 Target Size (Minimum): every button in the sheet is at least 44 pixels high.
- WCAG 2.2, 2.4.3 Focus Order: the sheet opens on the message field, and closing it returns to the choice.

## The context

1. **The items.** Each item shows its name, status, kind, code, owner and version. Below that come its definition or
   note, and its links. "and 2 more" opens the rest in place.
2. **Why it is suggested.** Every suggestion gives its reason, or says that none was given.
3. **One card for suggested links.** Every screen that suggests a link uses the same card. It shows both items, the reason
   and the answers. It can also quote words from both, say how sure Claude is and where each item sits. It can say what
   accepting would change. The items sit side by side, and stack where there is no room.
4. **Where it shows.** Suggested links, possible duplicates and words shared by two vocabularies use the card. Blind
   spots, review findings, vocabulary fixes and upgrades, clashes with a vault and items held from sharing show their
   items. So do matches in a source, and relationships that cross workspaces. A rule finding shows the rules' own words,
   and a proposed grade lists its sources.
5. **In forms.** The Decide form shows each option with its arguments. Marking an item official, confirming a finding
   and settling a claim show what is being decided at the top of the form.

## A reason with the answer

1. **It is optional.** A suggestion has a closed "Add your reason (optional)" field. A press works without it.
2. **It works both ways.** The same field serves accepting and turning down.
3. **It is kept.** With a reason, the answer is saved as a decided decision, with why it was suggested. Decisions lists
   these apart, under "Suggestions you answered with a reason". The reason can be changed there, or the record deleted.
   "Ask as a question" puts the reason in the question queue.
4. **Claude learns from it.** The latest reasons go along when Claude looks for blind spots, reviews the workspace or
   proposes vocabulary fixes. Reasons about items held back from Obsidian do not.
5. **Nothing is lost.** What was typed survives a redraw, and stays when the answer could not be saved.

## Where Discuss is offered

- **Buttons.** Everything listed under the context above. Also research answers, findings and the questions they raise,
  sources and standards that were looked up, gaps, feedback and picture findings. A method's done steps, and the plan
  that Ask proposes, offer it too.
- **Dropdowns.** Every dropdown in a form with two or more options has "Other: discuss" as its last one. Outside forms:
  confidence, how a method is used, a vocabulary's version policy, and a relationship that crosses workspaces.

Dropdowns that only change what is shown, such as filters and "Show as", do not offer it. Neither do Settings, or the
question that allows an outside service. Without Claude, it is not shown at all.

## The conversation

1. **The choice comes along.** Claude gets the choice, what it is about, its details and its options. The person does not
   explain it again.
2. **Talking changes nothing else.** The words are kept, and that is all. Claude has no tools here. Only the person's press on a choice does something, and it does
   exactly what the same choice does outside the sheet. Confirming at the source stays the only way to official.
3. **It ends in a pick.** The same choices stay under the conversation. In a form, the pick fills the dropdown and the
   form still waits for Save. For a decision, it opens the Decide form, which still asks why.
4. **None fit.** "None fit: add a to-do" adds a plan row with the status Proposed. Its reason is Claude's last answer,
   marked as not checked.
5. **Closing the sheet keeps it.** Each question and its answer is kept as a thread under Discussions
   ([45](45-discussions.md)). The words come back when the same choice is opened again. A pick closes the thread.
6. **A dropdown stays as it was** until a choice is picked.

## What Claude sees

Claude gets the workspace's name and scope, the choice and the conversation. No web search is made. The names of items held
back because they came from Obsidian ([19](19-obsidian-sync.md)) are masked. When the choice is about such an item, its
details stay out too, and the sheet says so. For a clash with a vault, neither value is sent. A picture is not sent
either, only the words of its finding.
