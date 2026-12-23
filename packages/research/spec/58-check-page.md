---
covers: "Other: one Check page, from open questions to ready to share."
---

# The Check page

One page answers one question: is this ready to share? It joins what were three places: "Ready to share?", the adversarial review, and "Complete research with Claude". The checks themselves are in spec/03, section 9.

## The answer and three steps

The answer is at the top, with what is left in one line. Under it are the steps that lead to it. A press on a step goes to its first open card.

| Step | What it holds | Needed to share? |
| --- | --- | --- |
| 1. Fill the gaps | The open questions | No, unless more than 12 are open |
| 2. Confirm facts | The items to confirm, then the as-of date and any link that breaks a rule | Only High-impact items, and official ones with something missing |
| 3. Challenge it | The review by a fresh Claude, then each thing it found | Yes |

Facts come before the challenge, because a fact confirmed later makes the challenge out of date. While part of the data is missing, the page says so and shows no cards.

## One card at a time

- **Moving.** The arrows beside the card, the left and right arrow keys, or a swipe on a phone.
- **Answering moves on.** The next open card of the same sort comes up, then whatever must still be done. An answer given elsewhere, such as in Discuss, moves on too.
- **Going back shows the answer.** It can be undone there. Undo of "Add to Plan" also takes the action off the Plan, unless work on it has started. Undo of a Confirm puts the item back as it was.
- **Where it opens.** On the first open question. Once there has been a challenge, on what still has to be done.
- **Nothing extra is stored.** The cards are worked out each time. "Leave it open" lasts until the page is closed, because the question itself has not changed.

| Card | Answers |
| --- | --- |
| Question | Search this, Leave it open, Search all |
| Question with a result not yet taken | Accept answer, Leave it open, Search again |
| Fact | Confirm as official, which asks for the owner, version, date and source as everywhere. Open source or Find the source. Discuss |
| Failing check | One button that fixes it or leads to where it is fixed |
| Challenge | Challenge it |
| Finding | Add to Plan, Does not hold, Discuss, with an optional reason (spec/42) |
| Result | What was also checked, with a way to anything that is not right |

**Searches run while the person carries on.** An answer is taken when it comes. Its items are saved as not checked and join step 2. The questions it raises join step 1 while there is room. Undo while it searches leaves the result for the person to accept. The challenge runs the same way, with no window over the page.

## Items around the card

- What points at the card is on its left, and what it points at is on its right. Each shows the words of the link and its label.
- A fact shows every item it is linked to. A question shows the items it names and those its search found. A finding shows what it is about and what it names.
- A press opens the item in the card. It can be read and edited there, and one button leads back.
- On a phone, or in a narrow window, they are a row inside the card.

## Editing in the card

- Edit, or a press on the title, opens the words of a question or an item in place. Save writes what changed as one change, with Undo.
- A changed official item becomes not checked until it is confirmed again. The card says so before the change is saved, and also when the change calls for a new challenge.
- What is being typed stays when the page redraws.

## Standards that apply

- WCAG 2.2 AA. Every card, step and answer works from the keyboard. Targets on a phone are at least 44 pixels, and the swipe is never the only way (2.5.7). After a redraw the keyboard stays on the same button, or goes to the card.
