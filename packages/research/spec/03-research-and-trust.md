---
covers: "Trust labels in practice, the research loop and the Ready to share? checks."
---

# Research, trust and Ready to share?

## 8. Research and trust

- **Run search** (default tier, web search): one question returns a JSON finding with owner, version, date, confidence, what could not be confirmed, sources, candidate items and raised questions. Items arrive `not checked`.
- **Verify** (strongest tier): checks an item against its owner's source and proposes changes. The person reviews and clicks Confirm, which sets `official` and `verifiedAt`.
- **Research pass**: runs the open queue (at most 2 rounds), saves items as `not checked`, adds raised questions within the cap.
- **Review**: a hostile reader on the strongest tier reads the whole workspace. It gets the items, relationships, questions, comments, decisions, theses and assumptions, and the backlog. It also gets the links between notes, each end named by the note's own words. It looks in all of these before it calls something missing. A list too long to send is cut, with open and high-priority actions kept first. The review is told how many records were left out.
- Sources record how they were found (search, confirmed, manual, linked).

## 9. Ready to share?

The checks a workspace passes before it is shared. The Review and Overview views list them under this name.

Blocking: no High-impact item still not checked; every official item names owner, version, date and source; as-of date set and under 30 days old; open questions at or under 12; no relationship label implies an order; every relationship joins two existing items; a review newer than the last change. Advisory: names first and codes after; no duplicate names. Each check links to the view that fixes it.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- No external standard covers the trust labels or these checks. They come from the research whiteboard standard (`standard/SKILL.md`, sections 5, 13, 14 and 15).
