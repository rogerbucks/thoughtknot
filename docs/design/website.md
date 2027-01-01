---
title: 'Website: a read-only public site from chosen notes'
status: agreed with Roger on 31 December 2026 that the first site is public, at thoughtknot.app. The parts marked Proposed are open. Not built
issue: '#3561, #3553, #3457, #3459'
scope: how notes are picked, checked and turned into web pages, what never goes out, going online, and what thoughtknot.app needs
---

# A website from chosen notes

The user picks notes and the app makes a website from them. Visitors read a separate copy. They never reach the vault or the Mac. For when it ships, see the [roadmap](roadmap.md).

## Moved later, and a demo (Roger, 1 January 2027)

**The website moves later in the queue. The current functionality comes first.** The new place is proposed, not agreed: see the
[roadmap](roadmap.md). Nothing to build now. Roger's words, in full:

> OK ... let's move readonly website to later in the queue. Not needed right now. We need to get the current functionality requirements completed first.
> Also for the "readonly" website... it should have test data that the user can play with.
> It should clearly be labelled demo and require the user to acknowledge that no personal data should be entered etc.
> Other than that, all functionality relating to the user interface should be there. There should be multiple vaults etc, but easy for the user to access via an "emulated login" or similar.

| The demo must | |
|---|---|
| Hold test data that the visitor can play with | Made-up data only |
| Be clearly labelled as a demo | |
| Ask the visitor to acknowledge that no personal data should be entered | Before it can be used |
| Have all the functionality of the user interface | |
| Have several vaults (workspaces), each easy to get into through an "emulated login" or similar | No real sign-in |

**To settle before any build** (Claude's reading, not confirmed): this asks for a demo of the app that a visitor can use, not only
pages to read. "Visitors only read" below was agreed for a site made from chosen notes. Whether the demo replaces that site or
stands beside it is open.

```text
On the Mac                                                On the web
Pick notes  ->  Check and build  ->  Preview  -> Publish -> Read-only site
Private vault: never opened by the builder
```

## Decisions

| Decision | By |
|---|---|
| The first site is for anyone: a public website at thoughtknot.app | Roger |
| Visitors only read. There is no editing on the site | Roger |
| Nothing is bought, set up online or published without Roger's yes | Standing rule |
| Private (Tier 1) notes never go out, in any form | Standing rule |
| Everything marked _Proposed_ below | Claude. Roger tries it in 🟠 TEST |

## Picking _(Proposed)_

- A site belongs to **one workspace** (#3553), and holds notes from that one only.
- The user picks each note, and sets the menu, the order and the address of each page. Picking a container shows what is in it, and the user ticks what goes in. **A note that is added to it later is not in the site** until it is ticked too.
- A page shows the note's **baseline**, the version that the user stands behind (#3457). A note without one can't go out. An assistant's words that the user has not kept never do.
- **Nothing updates by itself.** A changed note shows as Changed, and goes out with the next Publish.
- Only the user can pick, publish or take down. No assistant tool can, or can read the settings of a site.

## What goes in _(Proposed)_

The builder starts from an empty folder and adds what was picked. It never starts from everything and takes things away.

| In the note | On the site |
|---|---|
| Words, headings, footnotes, drawings | As in the baseline |
| A link to a picked note | A link to its page |
| A link to any other note | Its words stay, without the link. The check lists them, because the words can be that note's title |
| Something shown in the text (#3459) | Only if its original is picked too. Otherwise the user adds it or takes it out first |
| A table | The rows and columns that the user ticked. A new row is listed before it goes out |
| Fields and tags | Off until ticked |
| A photo | A new copy without its place, camera or other details, under a new file name. The original does not change |
| Any other file | Off until ticked, with a warning that a file can hold names and earlier text |

**Never in it:** comments, history, who changed what, suggestions, highlights, "Linked with", "used in" and other lists that the app makes, note ids, `tk:` addresses, vault paths, the name of the workspace, and any count of what was left out.

**So these can't be reused as they are.** The Markdown copy (`web/note-markdown.js`) lists the titles of linked notes. The screen called Publish (`web/publisher-view.js`) shows comments and marks private items. That screen puts nothing online, so it needs another name before this one ships.

## Private notes

This is a rule, not a proposal.

- The builder reads the research notes only. It has no way to open the private vault, locked or not.
- A place or link that leads to a private note, or to a kept copy of one, **stops the publish**. The message shows on the user's own screen, and in no log, file or answer to an assistant.
- Search, the site map and any picture of links are made from the finished pages, never from the vault.
- After the build, a second check reads every file in the folder for ids, `tk:` addresses, local addresses and paths. One hit stops the publish.

## The pages _(Proposed)_

- Plain web pages in one folder, which any host can serve. They work without scripts. Search is the only script.
- They ask no other server for anything: no tracking, no outside fonts, no forms, no cookies.
- Text from a note is always text. HTML in a note is never run.
- The site meets WCAG AA, since its readers can't turn on the app's Accessibility view. Animations are still, unless a visitor starts them.
- Each page has a language, a title and a description that the user can edit.

## Going online _(Proposed)_

1. **Check:** a list of what is new, changed and removed, with anything that must be fixed first.
2. **Preview:** the finished folder, opened on this Mac.
3. **Publish:** sends exactly the folder that was previewed. If a note changed since, the preview is made again.

- It is all or nothing. If sending fails, the old site stays.
- Before the first publish the app says that **a public page can be copied, and taking it down does not recall the copies**.
- **Take down** works for one page or the whole site, and closes older copies on the host too.
- The key to the host has the narrowest rights the host allows. It is kept with the app's other secrets, and never in a note, a log or a backup in plain text.
- 🟠 TEST sends to a test address that search engines are told to skip. **It can't send to thoughtknot.app.**

### Host

The folder does not depend on the host, so this can wait until step 3. Prices and rules were read in December 2026. Check them again then.

| | [Cloudflare](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations) (Claude's choice) | [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) |
|---|---|---|
| Cost | $0 | $0 from a public repository |
| thoughtknot.app | Has to be moved there | Named in this repository's settings already |
| A site for named people later | Yes, [free up to 50 people](https://www.cloudflare.com/plans/sase-zero-trust.md) | Not without an [Enterprise plan](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) |
| Taking a page down | Addresses of [older versions](https://developers.cloudflare.com/workers/versions-and-deployments/preview-urls/) have to be switched off | Pages kept in a public repository stay in its history |
| Limits | [20,000 files, 25 MiB each](https://developers.cloudflare.com/changelog/post/2025-09-02-increased-static-asset-limits/) | 1 GB in all. Not for running an online business |

## thoughtknot.app

- Roger already owns the name, so there is nothing to buy. Where it is registered is asked at step 4, when the site is set up.
- `.github/settings/pages.json` names it as this repository's GitHub Pages address. The pages and the workflow that sent them were archived with the old app, at the tag `archive/pre-studio-streamline`. **What it shows today has not been checked.**
- Its new pages are made from notes in a workspace of their own, so nothing else is near the picker.
- `/privacy.html` has to keep working, because the README links to it. Its words must be true of today's app. The other old addresses, such as `/notation.html`, keep working or lead to the home page.

## Steps

0. This page, then an adversarial review of it: privacy and security, data safety, first-time user.
1. The builder and both checks, with tests. Nothing on screen, nothing online.
2. Pick, check, preview and save the folder.
3. Publish and take down, at a test address. Roger picks the host first.
4. The pages of thoughtknot.app. They go online only on Roger's yes.
5. Later: a site for named people, links that expire, more designs, visitor counts without tracking.

What has to be true before it is done is in #3561.
