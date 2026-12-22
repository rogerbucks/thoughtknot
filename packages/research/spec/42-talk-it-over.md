---
covers: "Other: talk it over, a last option on every choice that opens a conversation with Claude about it."
---

# 42. Talk it over

A fixed set of choices does not always fit, or the person is not sure yet. So a choice offers one more: "Other: talk it
over". It opens a conversation with Claude about that choice, which ends with the same choices.

## Standards that apply

- WCAG 2.2, 3.2.2 On Input: the option's own words say that picking it opens a conversation.
- WCAG 2.2, 2.5.8 Target Size (Minimum): every button in the sheet is at least 44 pixels high.
- WCAG 2.2, 2.4.3 Focus Order: the sheet opens on the message field, and closing it returns to the choice.

## Where it is offered

- **Buttons.** Review findings, rule check findings, open decisions and research answers. Also blind spots, links that
  might open a new area, proposed vocabulary fixes, and words that may mean the same in two vocabularies.
- **Dropdowns.** Every dropdown in a form with two or more options. Outside forms: confidence, how a method is used, and
  a vocabulary's version policy.

Dropdowns that only change what is shown, such as filters and "Show as", do not offer it. Neither do Settings, or clashes
with an Obsidian vault. Without Claude, it is not shown at all.

## The conversation

1. **The choice comes along.** Claude gets the choice, what it is about, its details and its options. The person does not
   explain it again.
2. **Talking changes nothing.** Claude has no tools here. Only the person's press on a choice does something, and it does
   exactly what the same choice does outside the sheet. Confirming at the source stays the only way to official.
3. **It ends in a pick.** The same choices stay under the conversation. In a form, the pick fills the dropdown and the
   form still waits for Save. For a decision, it opens the Decide form, which still asks why.
4. **None fit.** "None fit: add a to-do" adds a plan row with the status Proposed. Its reason is Claude's last answer,
   marked as not checked.
5. **Closing keeps it.** The words so far come back when the same choice is opened again. They stay in memory only, until
   the page is reloaded.
6. **A dropdown stays as it was** until a choice is picked.

## What Claude sees

Claude gets the workspace's name and scope, the choice and the conversation. No web search is made. The names of items held
back because they came from Obsidian ([19](19-obsidian-sync.md)) are masked. When the choice is about such an item, its
details stay out too, and the sheet says so.
