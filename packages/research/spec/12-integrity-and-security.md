---
covers: "Rules no feature may break. No silent loss, move before delete, validation, protected trust labels, provenance and private by default. No markup from data, safe links, checked messages, least privilege, AI content as data. It cites OWASP ASVS 5.0 L2, OWASP LLM Top 10, CSP 3, GDPR."
---

# Data integrity and security (critical)

**Critical requirement (the owner, 2026-12-20).** Data integrity and security rank with the trust rules in [01](01-purpose-and-invariants.md): no feature ships if it breaks a rule here, and every PR is reviewed against this file. A rebuild must meet every rule marked **Must**. A rule that the current build does not yet meet is listed under [Known gaps](#known-gaps), with its backlog row.

## Capabilities in the current build

The page declares storage, downloads, the viewer's profile, web search and images, uploaded pictures, dictation and the
microphone. The microphone is used only while a person talks into a note and has chosen to keep the sound.
Its only connector tools are a notes app's create_note and search_notes, for Send to an app and sources.

## Standards that apply

- **OWASP ASVS 5.0, Level 2** is the security baseline for the app as a web application. Exceptions: no server of its own (the host runtime does authentication, sessions and storage access control), so ASVS chapters on server-side session management, authentication and server configuration apply to the host, not to this app.
- **OWASP Top 10 for LLM Applications (2025)** for AI features, chiefly LLM01 prompt injection, LLM02 sensitive information disclosure, LLM05 improper output handling and LLM06 excessive agency.
- **W3C Content Security Policy Level 3**, as far as the host lets a page set it.
- **GDPR Article 5(1)(f)** (integrity and confidentiality), **Article 25** (data protection by default) and **Article 32** (security of processing) as the privacy frame. Data minimisation follows Article 5(1)(c), see [08](08-privacy-sharing-export.md).
- **W3C PROV-O** for provenance, see [02](02-data-model.md).
- **RFC 4180** and the GFM spec for exports, see [08](08-privacy-sharing-export.md).

## Integrity rules

1. **Must: no silent loss.** A write either completes or leaves the record as it was. Multi-record changes (move to private storage, share and unshare, split, merge) run as a **change journal**: the whole plan, with the undo of each step, is saved first (`data/users/<id>/rb/journal/<job>` plus `<job>_<n>` parts of 60 steps); on success the journal is removed; on failure the change first waits for the steps still being saved, then undoes every step that was saved, also one whose answer was lost; a journal still marked `running` whose page is gone means the change was cut off, so it is rolled back and the person is told. Every undo is safe to repeat and safe for a step that never ran. If an undo step fails, the journal stays, the person is told, and the next start-up tries again. A background save that fails is logged and shown, never dropped in silence.
   - **A running change is never undone by another window.** The page making a change holds a browser lock and writes the time to its journal every 5 seconds. In the same browser, the free lock shows at once that the page is gone. Elsewhere the journal must stay silent for 90 seconds, or be over 10 minutes old.
   - **Taking over is claimed first.** The window that undoes a change writes its claim to the journal. A page that wakes and finds a claim stops, undoes its part and says so.
   - **Later edits stay.** Only records still as the change left them are put back.
2. **Must: move before delete.** When data moves (old shared store to private storage, share and unshare, split, merge), every copy is written and read back before any source is removed. A failure rolls the whole move back.
### Saves from two places

3. **Must: no lost updates.** Every record carries a version number, `rev`, raised by one on each save. Changes that move or restore many records at once, such as split, merge and their Undo, raise it too. When the stored `rev` is newer than the copy the page holds (another tab, person, Claude or a sync saved first), the save is merged field by field (three-way: the held copy, the stored copy and the edit): fields only this edit changed are applied on top of the newer copy, and the person is told it was merged. It is refused, naming the fields, only when both sides changed the same field to different values; the page then shows the newer copy. Two quick changes from the same page are never told as someone else's: the last one counts. The check reads the stored record just before writing.
   - **Many records at once.** A drag of several notes, or any other many-record change, reads the stored copies before its first write. A newer copy is merged or refuses the whole change, and Undo goes back to the stored copy. Past 20 records in one collection, the collection is read once.
   - **One save at a time.** A page starts its next save of a record only when the one before it has ended.
   - **Two windows in the same moment.** The store has no conditional write, so both can pass the check, and the last one wins. For a minute after a save, the page compares what the store shows with what it saved. A field that only this page changed is saved again. One that both changed keeps the other copy, and the person is told which. A runtime with conditional writes should use them instead.
   - **A Confirm covers only what was seen.** It is refused on a newer copy with other content. When an edit lands in the same moment, the record goes back to `not checked`, and the person is asked to look again.
   - **Undo and delete.** Both wait for the saves before them and read the stored copies. An Undo never writes over an edit the page has not seen, and the recycle bin keeps the newest copy.
   - **First places.** The app's own place never replaces a stored one. A deleted item gets none.
   - **Settings.** A changed setting is put on top of the stored settings, so changes from another device stay.

### Checks on a save

4. **Must: validate on write.** Every record is checked before it is saved, whoever writes it (a person, Claude's tools, or a sync into a shared copy): it must be a plain object under 900 KB; no functions or non-finite numbers; text fields up to 20,000 characters (200,000 for long text such as notes and bodies); fields named `url`, `…Url` or `href` hold `https://` links (or an in-app `#` route); every record except a workspace names its workspace; trust labels are one of the three. A sync batch drops records that fail and reports how many it rejected. Typed fields and properties are checked by type.
5. **Must: trust labels are protected.** Only a person's Confirm sets `official`. Writes made by Claude's tools are marked as AI writes and cannot set `official`; a sync may carry `official` only with the `verifiedAt` stamp of the person's Confirm at the source. Editing an official item drops it to `not checked`. Imported data always starts `not checked`.
6. **Must: provenance.** Every item, claim, relationship and output records who or what made it (`by`), when (`createdAt`, `updatedAt`) and from what (`sourceUrl`, `builtFrom`).  Every change is kept in a per-record log until a person signs it off; see [13](15-provenance.md).
### Write path, loading and backups

7. **Must: one write path.** Every save, delete and many-record change passes one gateway. It runs the record checks and every guard a feature adds, such as a sharing grant. A many-record change is checked whole first, so one bad step writes nothing. A delete also removes what depends on it, as one change with one Undo. Each collection is content or presentation. A Claude tool marked for layout can change presentation records only, never content.
   - **One save or many, the same rules.** A rule about who may change what also holds for each step of a many-record change.
8. **Must: derived data is recomputed, never stored as truth.** Counts, as-of lines, navigation and stale flags are computed from records.
9. **Must: the embedded standard and docs match the repo.** A build check fails if the shipped app differs from what its sources, the standard and the docs build.
10. **Must: complete data before saving.** The store allows a fixed number of live listeners per page. Past that number, a collection is read once instead, so it still loads in full. The page names any collection that is not updating live. A save to a collection the page has not read yet is refused. It could otherwise overwrite a record the page never saw. Changes sent from a share wait until every collection has loaded.
    - **When private storage does not open.** The page says which step failed and gives the reason in brackets, so a screenshot is enough to find the cause. If Claude did not say who is looking, a "Try again" button opens the storage without a reload. A failed try leaves no listener behind.
11. **Should: export is a backup.** A person can export a whole workspace in an open format at any time ([08](08-privacy-sharing-export.md)).
12. **Must: Undo never writes over a later change.** Every Undo first checks each record it would put back. If one was edited, confirmed, made again or deleted since, nothing is undone and the person is told which record and why. A newer copy with the same fields still undoes. An Undo that keeps another person's newer fields counts as unchanged.

## Security rules

1. **Must: private by default.** Each person's data lives in their own store. Nothing is visible to anyone else until that person shares it ([08](08-privacy-sharing-export.md)).
   - **Deny by default.** Nobody below platform Editor reads the shared store. A named person reads only their own copy, and writes only their own inbox ([37](37-named-sharing.md)).
   - **Changes from a share are checked by the owner's app.** Role, scope and fields are checked first, then the change is saved like a person's click, never as official.
2. **Must: no markup from data.** Text from records, comments, imports, the AI or other apps is set as text, never parsed as HTML. No `innerHTML`, `eval`, `new Function` or inline event attributes built from data. SVG from users is sanitised to a safe subset (no scripts, event attributes, external references or `foreignObject`) before it is shown.
3. **Must: safe links.** Links open only `https:` (plus in-app `#` routes). Other schemes (`javascript:`, `data:`, `file:`) are refused. External links open with `rel="noopener"`.
4. **Must: messages are checked.** Messages from other pages or artifacts are accepted only in the expected shape, from the expected peer, and only when the receiving copy's viewer is its owner (shared copies).
5. **Must: least privilege.** The app declares only the capabilities and connector tools it uses. Each connector is opt-in and named in the app's declaration.
6. **Must: no secrets in data.** The app never asks for or stores passwords, API keys or tokens in records, settings, exports or the repo.
7. **Must: AI content is data.** Text the AI reads (items, sources, web pages, imports, comments) is treated as data, not instructions. AI tools can propose but not confirm, share, delete in bulk or send outside the app without the person's click.
8. **Must: shared and exported output excludes internal pages** (`.Plan`, `.Rules`, review and dot pages) unless the person picks them.
9. **Should: errors don't leak.** Error messages shown to people name the problem and the fix, not stack traces or other people's data.

### Outside services

10. **Must: outside services only with the person's OK**. The app reaches a service outside itself only after the person allows it, for themselves.
    - **What counts:** web search through Claude, each connector, and each other website the app loads from (`site:<host>`).
    - **Asking:** the first call asks, naming the service and what goes there. Questions show one at a time, in their own dialog, so an open dialog stays. The person can allow once, always, or not at all. Saying no sends nothing.
    - **One gate:** every route out goes through `svcAllow`, so a new feature cannot skip it. Claude calls without web search and links the person clicks are not asked.
    - **Linked pictures:** a picture from another website stays a placeholder until the person allows that site. Uploads need no question.
    - **Fonts:** the page carries its own fonts, so opening the app calls no other site.
    - **The list is theirs:** it lives in `data/users/<id>/services`. Settings lists it, and Remove stops a service at once.

## Known gaps

| Gap | Rule | Backlog |
| --- | --- | --- |
| A save that another window wrote over in the same moment is put back only while the page that made it stays open, and only if the other window did not save the record again first | Integrity 3 | Needs conditional writes in the runtime |
| The list of allowed outside services is saved whole, so two devices changing it in the same moment keep one change | Integrity 3 | Needs conditional writes in the runtime |
| Sharing inside one copy of the app is by role, not by named person | Security 1 | Stream P (shared copies cover named people) |
| The page cannot set its own Content-Security-Policy header in the current host | CSP | Host limit |

## Tests

Each Must rule that can be observed has an acceptance test in [09](09-acceptance-tests.md) or a CI check. A new feature adds tests for the rules it touches: at least escaping of user text, link schemes, and that its writes can be undone or stopped safely.
