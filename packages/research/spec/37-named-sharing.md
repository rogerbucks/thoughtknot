---
covers: "Sharing a workspace, or chosen pages, with named people and clients as owner, editor, commenter or viewer. Store-enforced walls, each person's copy, checked changes, locked placeholders and client isolation."
---

# Sharing with named people

The owner can share a workspace, or chosen pages, with named people. Each person gets a role. Clients never see each other's work. This builds on the private storage in [08](08-privacy-sharing-export.md) and the rules in [12](12-integrity-and-security.md).

## Roles

| Role | Read | Comment | Add and change | Delete | Approve terms |
| --- | --- | --- | --- | --- | --- |
| Viewer | Yes | No | No | No | No |
| Commenter | Yes | Yes | No | Own comments | No |
| Editor | Yes | Yes | Yes | Own comments | No |
| Owner | Yes | Yes | Yes | Yes | Yes |

- **Nobody but the app owner marks anything official.** A role never sets a trust label. Every item, relationship or question a person adds or changes is `not checked`.
- **Vocabularies.** A grant on a vocabulary works the same way. Its owner approves a term, which stamps `vocabApproved` with who and when. Editors draft terms and viewers comment. Approval is a review stamp, never `official`.
- **Roles live in the app.** The platform's own sharing is a ceiling under them. A person needs this app shared with them in Claude: Contributor for editors, commenters and owners, Viewer for viewers. A client must never be an Editor in Claude, because Editors can publish the app's code and rules.

## How the store keeps people apart

The page's storage rules work by platform level only, with one exception: each person's own slot. So sharing by name uses those slots.

- **Deny by default.** Nobody below platform Editor reads the app-wide shared area (`shared_*`) or anything else at the top level. The owner chose this so that a client only ever sees what is shared with them by name. The app-wide Share (spec/08) now reaches the app's Editors in Claude only.
- **Each person's copy** lives at `shares/<person>/<collection>/<id>`. Only the app owner writes it. Only that person reads it, and the owner.
- **Each person's inbox** lives at `inbox/<person>/ops`. Only that person writes it, and the owner reads it. Results go back in `inbox/<person>/done`.
- The rules the page declares:

```json
[
  { "path": "", "read": "admin", "write": "admin" },
  { "path": "data/users/{self}", "read": "view", "write": "interact" },
  { "path": "shares", "read": "owner", "write": "owner" },
  { "path": "shares/{self}", "read": "view", "write": "owner" },
  { "path": "inbox", "read": "owner", "write": "owner" },
  { "path": "inbox/{self}", "read": "view", "write": "interact" }
]
```

- These are rules, not encryption. Whoever can publish the app (its owner and Editors) could loosen them later. That is why clients are never Editors.

## Grants

- A grant names one person, one workspace, a role, a client, and either the whole workspace or chosen pages. Grants live in the owner's private store, so nobody else can read who has access.
- Only the app owner's own click creates or changes a grant. A Claude tool, a sync or a change from a share is refused. The person is picked from the platform's list of people who can open the app, never typed in.
- Clients are the owner's own list (`{id, name}` in their settings), shared with the vocabulary Library's shelves.

## Each person's copy

The owner's app builds the copy from the grant and publishes it as one journaled change.

- **What goes.** The whole workspace, or each chosen page with what goes with it (as in spec/08). The workspace record goes too, or a name-only stub when only pages are shared.
- **Vocabularies.** Global shelf vocabularies, the person's own client shelf, and the workspace's local shelf when the workspace's client is theirs too. Another client's shelf never goes.
- **What never goes.** Internal pages (names starting with `.`), .Plan rows, reviews, feeds and outputs. Content from Obsidian that the owner has not cleared (spec/19). Fields that name private places: vault paths, outside references and copy links.
- **Locked placeholders.** When a link or placement that goes points at something that doesn't, that end is shown as "Private item" with only its id. Its name and content never go.
- **Limit.** A copy holds at most 5,000 records. A bigger share is refused with a message to share fewer parts.
- **Staying current.** A change the owner's app saves in a shared workspace reaches its people a few seconds later, in one publish. Only records that changed are written. Records no grant of theirs still covers are removed.
- **Manifest.** `shares/<person>/meta/<grant>` names the workspace, role and client, a fingerprint per record, and how many records were left out and why. The person's app reads its role from it.

## Changes from a person

People never write the owner's records. Their app sends each change to their inbox. The owner's app checks it and saves it.

- **Checked first.** The change must name the person's own grant. The role must allow it. The record must be in their copy and not a locked placeholder. Fields that carry trust or provenance (`verifiedAt`, `verifiedBy`, `vocabApproved`, `obsidian`, `locked` and the like) are refused. Fields the app keeps itself (`id`, `rev`, `topic`, `uid`, `by`, `createdAt`) are set by the owner's app. A new comment or link may only point at records in their copy.
- **Saved like any change.** The owner's app saves it through the write gateway, marked as a change from a share for that person. So the schema check, the version check and the vocabulary wall all apply, and provenance names the person as the agent.
- **One guard on every write.** The gateway refuses a change from a share that has not passed its check, or that touches another record. It also refuses any write to a person's copy or inbox area that is not the owner's own publish.
- **Clashes.** Each change carries the values the person saw. When the owner changed one of those fields since, the change is refused and names the field. It never overwrites.
- **Results.** The owner's app writes each result to the person's `done` list. Their app shows a refusal, then clears it.
- **The person's view.** Their own app refuses what their role cannot do before sending. A sent change shows once the owner's app has saved it and published the copy again.
- **When it runs.** Only while the owner has the app open. The owner's app follows up to six people live. The Share dialog's Check for changes reads the rest.

## Stopping a share

- Remove deletes the person's copy of that workspace and its manifest, then the grant, as one journaled change. Records another grant of theirs still covers stay.
- Anything they already saw may stay in their device's cache. The dialog says so before it removes access.

## Where to see it

- The Share dialog's **People and clients** section lists each person with their client, role and what they have. It also shows what was kept back. Role changes and Update now publish again. **Share with a person** finds a person, sets the role and client, and picks the whole workspace or chosen pages.
- The header button reads **Shared with people** for a private workspace with grants. A person sees **Shared with you**, and the dialog names their role.

## Standards that apply

- Access control follows OWASP ASVS 5.0 chapter 8 (authorization): deny by default, checks on the trusted side (the owner's app), least privilege. Exception: there is no server of the app's own, so the trusted side is the owner's open app plus the store's rules.
- Privacy follows GDPR Article 25 (data protection by default) and Article 5(1)(c) (minimisation): each person gets only what their grant covers.
- Provenance of each change follows W3C PROV-O, as in spec/15.
