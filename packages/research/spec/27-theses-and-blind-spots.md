---
covers: "Theses and assumptions with confidence, what each rests on, and verdicts only a person settles. Blind spots: five kinds of knowing, creative lenses and links to new research areas. Cites ICD 203."
---

# Theses, assumptions and blind spots

Research rests on statements. Some are set out to be proved or disproved. Others are taken as true so the work can go on. Each is held with more or less confidence, and each can rest on others. This file covers those statements, how sure the research can be of each, and how the app looks for what nobody has thought of yet.

Current build: the Theses view and the Blind spots view. Theses and assumptions are items. Proposals live on the workspace record (`topics.probes`, see [02](02-data-model.md)).

## Standards that apply

- **ICD 203** (US analytic standards) section 6.2: say how confident a judgement is, and why. Exception: the app uses five fixed words (certain, high, medium, low, a guess), not likelihood percentages.
- **W3C PROV-O** for who set a confidence or verdict (`by`) and who settled it (`checkedBy`, `checkedAt`).
- The trust rules in [01](01-purpose-and-invariants.md) and integrity rule 5 in [12](12-integrity-and-security.md): only a person's Confirm settles a claim or accepts a proposal. Exception: none.

## Theses and assumptions

1. **Must:** a thesis is a statement the research sets out to prove or disprove. An assumption is something taken as true until it is checked. Both are items of their own kind, so they show on boards, tables and the map.
2. The first one added brings the two kinds into the workspace, with ref prefixes H and A. It also brings the verbs "rests on" (inverse "supports") and "contradicts".
3. Each claim has a confidence: certain, high, medium, low or a guess, with why. A person changes it in the Theses view.
4. A thesis is open, being tested, proved, disproved or inconclusive. An assumption is held, confirmed true or broken.
5. **Must:** proved, disproved, inconclusive, confirmed and broken are settled states. Settling needs a why or evidence, and records who and when. Settled claims move to the Settled list: that work is done. **Reopen** brings one back.
6. **Must:** "A rests on B" means A holds only if B holds. A link that would make two claims hold each other up is refused.

## Working confidence

1. **Must:** a claim's working confidence is the lowest of its own level and the working confidence of everything it rests on. It is computed, never stored.
2. A settled true claim counts as certain. A settled false claim counts as broken ground. Any other item counts as certain when official, else medium.
3. **Must:** a claim that rests, at any depth, on broken ground is **shaken**. The Theses view names what broke.
4. The **Weak ground** list shows four groups. They are shaken claims, claims surer than their ground, sure claims with nothing behind them, and sure pairs that contradict.

## Marks on the canvas

A thesis or assumption on a canvas carries a small tag on its bottom edge. A note that became a claim carries the tag of the weakest claim it became.

| Tag | When |
| --- | --- |
| Sure: high (or another level) | The working confidence, when it is the claim's own level. |
| ↓ Sure: low (dashed edge) | Something it rests on holds it back. |
| ⚠ Shaken | It rests, at any depth, on broken ground. |
| ✓ Proved, ✕ Broken, or another verdict | A person settled it. |

1. **Must:** the tag says its meaning in words. Colour is never the only sign.
2. Hovering names what holds the claim back or what broke. **See what this rests on** in the box's menu opens the Theses view.
3. The tag is computed as the box is drawn, never saved.

## Five kinds of knowing

The Blind spots view sorts what the workspace knows into the known and unknown grid, plus false knowns.

| Kind | What the page puts there |
| --- | --- |
| Known knowns | Claims settled true, and official items. |
| Known unknowns | Open claims with their working confidence, and open questions. |
| Unknown knowns | Items nothing links to, and proposals of hidden knowledge. |
| Unknown unknowns | Scope questions (who, what, when, where, why, how) left blank, and what the lenses turn up. |
| False knowns | Shaken claims, claims surer than their ground, sure claims with nothing behind them, and proposals of beliefs that may be wrong. |

## Lenses

**Look for blind spots** asks Claude to look through the lenses the person picks. **Surprise me** picks three at random. The lenses are: hidden assumptions, inversion, pre-mortem, another field, unheard voices, second-order effects, extremes and scale, past and future, the sceptic, and new research areas.

1. Claude gets the scope, items, claims with confidence, open questions and earlier proposals, and is told not to repeat them.
2. Each find is a question, thesis, assumption or new area, with the kind of knowing it fills and the items it touches.
3. **Must:** the reply is data. Unknown lenses, types and item names are dropped, text is cut to 300 characters, and repeats are dropped.
4. Finds are saved as proposals marked as Claude's and not checked. Nothing else changes.
5. **Accept** turns a question or new area into an open question, and a thesis or assumption into a claim. It marks the proposal in the same change, with Undo. **Turn down** keeps it, so it is not proposed again.
6. A workspace keeps at most 300 proposals, newest waiting ones first.

## Links that might open new research areas

The view lists up to eight pairs of items that are not linked:

- items in separate parts of the map (no path of links between them) that share words in their name, definition, other names or note;
- items that both link to two or more of the same things.

The most telling pairs come first. A shared word or neighbour counts for more the fewer items have it. In a workspace of 12 or more items, a word found in over a third of them is ignored.

Claims are left out of word matches. **Ask as a question** adds an open question about the pair. **Link them** opens a link form with the reason filled in. **Turn down** hides the pair for good.

### Links to the person's other workspaces

A second list shows up to eight pairs of an item here and an item in another workspace. A pair has the same name, or shares at least two telling words. No item takes more than two places.

1. **Must:** pairs are computed on the person's own screen and never saved. Nothing is written to the other workspace.
2. **Must:** a client's workspace is only named in that client's workspaces. General work can be named anywhere.
3. **Must:** items held back from Obsidian are left out, and so are workspaces other people shared with the person.
4. **Must:** a workspace that is shared, in whole or in part, gets no such list, and the view says why. A question made from a pair names the other item, and others would read it.
5. **Ask as a question** adds an open question here that names the other item and its workspace. **Open it there** goes to the item. **Turn down** hides the pair for good and keeps no name from the other workspace. A reason given with an answer is kept without that name too.
6. Scratch notes, sample workspaces and vocabularies are not compared.

## Claude

| Tool | What it does | Refused when |
| --- | --- | --- |
| `get_reasoning` | Each claim's kind, statement, confidence, why, what it rests on, working confidence, what holds it back or shook it, verdict and any proposal. | |
| `add_claim` | Adds a thesis or assumption as not checked, with confidence and what it rests on. | The kind is wrong, it exists, or a named foundation does not. |
| `propose_verdict` | Proposes a verdict with evidence. The person reviews and settles it. | No evidence, a verdict the kind does not have, or a person settled it. |
| `get_blind_spots` | The five kinds of knowing, waiting proposals, the bridges (with the other workspace's name where there is one) and the lens ids. | |
| `propose_blind_spots` | Adds proposals, checked as above. | Nothing new to add. |

**Must:** Claude cannot settle a claim or accept a proposal. The save check refuses any write by someone other than the person that does either, whatever route it takes.
