---
name: keeping-sources
description: >-
  Add, check or trim an entry in docs/sources.md, the outside pages, documents and
  people this project learned from. Use when a page, paper, product or person shapes a
  decision or backs a fact the repo states, when a source's link or fact may have changed,
  or when the file needs tidying.
---

# Keeping docs/sources.md

`docs/sources.md` says where the repo's outside facts and decisions came from. The repo is
public, so everything in it is public too.

## What goes where

- **Add a source** when it shapes a decision or backs a fact a file in the repo states.
  Put it in the section it belongs to and say what it was used for.
- **Every source sits in the section it belongs to**: there is no separate list for what
  was only read. Say in a few words what it was read for, and mark one nothing depends on
  (sponsored, totals only, considered and not used) so no one cites it as backing.
- **What a source decided** gets one line for each decision: what was decided, the file
  or commit that carries it, and a link to the entry. The detail stays in the entry, and
  a fact is stated once.
- **Cited in …** names the files in the repo that link to the source. Don't drop a cited
  source without changing the file that cites it.
- Findings of the project's own (a live run, an account's records) don't go here: they
  go beside the code or the doc they concern.

## How an entry reads

- Never name anyone who gave feedback, and never link to their post, comment or chat, or
  to anyone's own records. The authors of published work may be named and linked.
- Give a Hebrew source its own Hebrew title, untranslated; a note after it may say in
  English what it was used for.
- Describe paid material in your own words and never quote it.
- Work a number out again from its source, and give the source and the method.
- Keep version numbers (IL Core 0.22.0, a plugin's 3.0.2): they are facts, not dates.
- Similar projects carry no state, date or licence: GitHub shows those.
- Don't define a term anyone can look up online (an acronym, a standard, a product): the file keeps no glossary.

## Links

- Link the root of a group of pages (a product's docs, a help center), with a note naming
  the facts the group backs and the pages they come from, by title.
- A link that redirects becomes the page it lands on; if that page is already listed, the
  two merge. A dead page is removed, with no note that it died.
- Renaming a heading means updating every link to it in the same change
  (`positioning.md` links `sources.md#health-apps`).

## Dates

- One *Checked* date sits under each section heading and holds for the whole section.
  Recheck the whole section when one entry in it is rechecked, or split the section.
- Recheck a fact older than a few months before repeating it: products, plans and
  availability change.

## Checking a page

- Check with a GET request, never HEAD alone: several sites answer HEAD with 404 or 405
  while the page loads (`curl -sL -A 'Mozilla/5.0' -o /dev/null -w '%{http_code} %{url_effective}'`).
- gov.il, Cloudflare-protected sites and pages a script builds refuse plain fetches: open
  them in a browser before calling one gone.
- Read the page for the fact the entry states, not only for a 200.
