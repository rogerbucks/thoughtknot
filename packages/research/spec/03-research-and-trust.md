---
covers: "Trust labels in practice, the research loop and the Ready to share? checks."
---

# Research, trust and Ready to share?

## 8. Research and trust

- **Run search** (default tier, web search): one question returns a JSON finding with owner, version, date, confidence, what could not be confirmed, sources, candidate items and raised questions. Items arrive `not checked`.
- **Verify** (strongest tier): checks an item against its owner's source and proposes changes. The person reviews and clicks Confirm, which sets `official` and `verifiedAt`.
- **Research pass**: runs the open queue (at most 2 rounds), saves items as `not checked`, adds raised questions within the cap. It is "Search all" on the Check page (spec/58).
- **Review**: a hostile reader on the strongest tier reads the whole workspace. It gets the items, relationships, questions, comments, decisions, theses and assumptions, and the backlog. It also gets the links between notes, each end named by the note's own words. It looks in all of these before it calls something missing. A list too long to send is cut, with open and high-priority actions kept first. The review is told how many records were left out.
- Sources record how they were found (search, confirmed, manual, linked).

### When a fact is true

- An item or a relationship may have a first day, `validFrom`, and a last day, `validTo`. Both are optional ISO 8601 dates, and both days count. They say when the fact itself holds, such as a rule in force. Start and due say when work is planned (spec/38).
- The forms call them "True from" and "True until". A first day after the last day is refused, whoever saves it.
- A fact out of its time stays where it is. Master data and the list of relationships mark it "Ended" or "Starts", with the date. Export and Copy report give the dates.
- Changing either date on an official item makes it not checked again, like its version or source.
- Tables and lists can read both dates (spec/55).

## 9. Ready to share?

The checks a workspace passes before it is shared. The Check page gives the answer and what is left to do (spec/58). Overview lists every check under this name.

Blocking: no High-impact item still not checked; every official item names owner, version, date and source; as-of date set and under 30 days old; open questions at or under 12; no relationship label implies an order; every relationship joins two existing items; a review newer than the last change; every finding of that review answered. Advisory: names first and codes after; no duplicate names. Each check links to the view that fixes it.

**No answer over part of the data.** The checks answer only when every record they read is here and updating. While the workspace loads, the views say "Checking…" and count nothing to fix. When a collection could not be read, or stopped updating on the page, they say which one and to reload.

**No reload needed.** The answer follows each change made here or on another device. In a tab left open, it also turns off at the moment the as-of date gets too old.

**Every finding needs an answer.** A finding of the newest review is answered by "Add to Plan" or "Does not hold". Until all of them are, opinions too, the workspace is not ready to share. The work that was planned does not have to be finished.

**What counts as a change since the review.** A review saves a short mark of each record it read, taken before it starts to read. A record that is added, changed or deleted after that needs a new review, and the check says how many of each.

| Counts | Does not count |
| --- | --- |
| Items, relationships and questions | Plans and comments, the work a review leads to |
| Notes, and the links between them | Moving, resizing, grouping, colouring or shaping something |
| Decisions | Drawings, which the review cannot read |
| The workspace's name and its who, what, when, where, why and how | The as-of date, which has its own check |

A change that is undone, or a deleted record that is put back, makes the review current again. A review saved before these marks existed is judged by its date alone. It cannot show a deletion, and moving a note after it counts as a change.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- No external standard covers the trust labels or these checks. They come from the research whiteboard standard (`standard/SKILL.md`, sections 5, 13, 14 and 15).
