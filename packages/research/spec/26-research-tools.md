---
covers: "The Evidence view: find sources with words you approve, check citations and retractions, keep snapshots, grade the evidence, find gaps, extract elements, look up standards and link a reference manager."
---

# Research tools

Tools that help a person build a workspace out from outside evidence. Release 1 finds sources and checks them. Release 2 grades the evidence and finds gaps. Release 3 extracts elements from sources, looks up standards and links a reference manager.

Every tool follows spec/12. Each reaches outside the app only after the person allows it (spec/12, outside services). The question names what Claude will consult:

- the web, with OpenAlex and Semantic Scholar, to find sources;
- Crossref, with Retraction Watch, and Unpaywall to check them;
- the Wayback Machine for snapshots.

**Save to archive** asks for the Internet Archive on its own, because it sends the page address there. What Claude finds is written as source `ai`, stays not checked, and is never official. Only words the person approves leave the app.

## The Evidence view

- One tab, **Evidence**, lists the workspace's sources. Retracted sources come first, then the newest.
- A line at the top counts the sources, the citations checked, the snapshots and the retractions.
- Each row shows the title as a link, the owner, the date, the first three authors and any DOI.
- A row shows a **Retracted** label when a check found a retraction, and **Found by Claude** when Claude found it.
- A row shows the snapshot link, the quote with its clause, and a link to a free copy when one is known.
- Row actions: **Check citation** (then **Check again**), **Snapshot**, and **Save to archive** while no snapshot is known.

## Find sources

1. **Find sources** opens a box holding the workspace name and the open page's name.
2. The person edits the words. A note says that only these words leave the app.
3. Claude searches the web for up to 8 sources. It prefers primary ones: papers in scholarly indexes, standards bodies, regulators and the owner's own pages.
4. Results list with a tick each. A result already in the workspace is unticked and cannot be ticked.
5. **Keep ticked** saves the ticked results as one change with one Undo. **Discard** drops them.

Rules:

- A result needs an `https://` address. Others are dropped.
- Two results with the same key are one result. The key is the DOI when known. Otherwise it is the address in lower case, without a fragment or an end slash.
- A kept source has `how: search`, `by: claude`, `status: not checked` and the approved words in `query`.

## Check citation

- Claude finds the source's DOI and reads its Crossref record. It checks for a retraction or correction, using Crossref's retraction updates, which hold the Retraction Watch data. It looks for a legal free copy.
- The result is saved on the source as one change with one Undo: `doi`, `authors`, `published`, `publisher`, `ctype`, `retracted`, `retraction`, `oaUrl`, `citeNote` and `citeAt`.
- A retraction shows in a message at once, and on the row from then on.
- When another source has the same DOI, the message names it. Nothing is merged without the person.
- Nothing found means nothing is saved, and the message says what Claude could not confirm.

## Snapshot

- Claude looks up the newest Wayback Machine capture of the page. It quotes the words that matter, exactly and at most 300 characters, with the clause or section.
- Saved on the source: `snapUrl` (a `https://web.archive.org/` address only), `snapDate`, `quote`, `clause` and `seenAt`.
- With no capture yet, the row offers **Save to archive**. After the person allows the Internet Archive, it opens the Wayback Machine's save page for that address in a new tab. The person starts the capture there.
- Only a quote and its clause are kept, never the whole page.

## Evidence grades

- Each element gets one of four grades: strong, moderate, weak or unknown.
- An element's sources are its own link and the source links of relationships that touch it, matched by source key.
- **Propose from the rules** grades every element the person has not accepted, as one change with one Undo. The rules are fixed:
  - No source: unknown.
  - Only retracted sources: weak.
  - Two or more independent owners, a primary source (paper, standard, regulator or a DOI) and one from the last 5 years: strong.
  - Two or more owners, or a primary source: moderate. Otherwise weak.
  - Any retracted source caps the grade at weak.
- **Ask Claude to grade** sends up to 20 ungraded elements that have sources, with each source's title, owner, type, date, retraction and quote. A reply naming an unknown element or level is dropped. The retraction cap still applies.
- A grade records its level, reason, who proposed it (`rules`, `claude` or `you`) and when, in the element's `grade`.
- **Accept** makes a grade the person's. Proposals never replace an accepted grade.
- **Find counter-evidence** opens Find sources with "Evidence against or limits of" and the element's name.

## Gaps

The Evidence view lists what the workspace is missing:

- open research questions;
- elements resting on a retracted source;
- elements with no source or one source;
- terms with no definition;
- kinds with no elements.

**Add to .Plan** adds an open action for a gap, anchored to its element or the workspace. A retraction gap is High priority; the rest are Medium.

## Extract and dedupe

- **Extract** on a source asks Claude for the people, organisations, standards, frameworks and terms the page names, at most 25, each with an exact quote.
- A proposal with an unknown kind becomes a term. Two proposals with the same name are one.
- Names match when they are equal after ignoring case, accents, punctuation and extra spaces. A proposal matches an element when its name, code or other names match the element's.
- The list shows each proposal as new, or as "already here as" the element it matches.
- **Keep ticked** saves the ticked ones as one change with one Undo. A match adds the new names to the element's other names; it never makes a copy. A new element is Claude's, not checked, with the source's address and the quote in its note.
- **Possible duplicates** lists pairs of elements of one kind that share a name, code or other name. **Add to .Plan** adds an action to merge or tell them apart. **Not the same** hides the pair for good.

## Standards lookup

- The Standards section lists documents and frameworks that have a code.
- **Look up** asks Claude for the publisher's own record: official title and code, status, edition, date, committee, page and what replaced it. It uses ISO Open Data for ISO and IEC, the NIST catalogue for NIST, and otherwise the publisher's site.
- The record is kept beside the element as Claude's. The element itself does not change.
- A withdrawn standard says so at once, with what replaced it.
- Where the record differs from the element, the row lists the differences and offers **Use these**. That copies the title, edition, date and page in, and the committee as owner when the element has none. Trust does not change.

## Reference manager

- The person names their reference manager's connector and its search and add tools, with Zotero's names as the default. The setting is theirs alone.
- **Search my library** sends the words the person approves to that connector. Results without a web address are dropped; a DOI alone makes a `https://doi.org/` address. A result already here cannot be ticked.
- **Keep ticked** saves the results as linked sources, with their library key, DOI, date and authors, as one change.
- **Send to** on a source calls the add tool with its DOI, address and title, filled into the person's template as text only.
- **Download CSL-JSON** saves every source in the format reference managers import. It sends nothing anywhere.
- Every connector call goes through the shared connector layer, which asks the person first.

## Standards that apply

- Citation data: the Crossref REST API and the DOI system (ISO 26324). Authors keep Crossref's "Family, Given" order.
- Retractions: Crossref update types (`retraction`, `correction`), which include the Retraction Watch data.
- Reference data: CSL-JSON (Citation Style Language 1.0.2) for export; Zotero's item fields for import.
- Standards metadata: ISO Open Data (ODC-By 1.0), with ISO credited.
- Archived copies: the Memento framework (RFC 7089), as the Wayback Machine serves it.
- Grades: a plain-language take on GRADE certainty levels (high, moderate, low, very low). Exception: the grade is about sources, not study design, and the person decides.
- Provenance: W3C PROV-O, as in spec/02. A found source is a `prov:Entity` attributed to the AI until the person confirms it.

Exceptions: the app calls none of these services itself. Claude reads them through its web tools, so the app needs no extra network access.
