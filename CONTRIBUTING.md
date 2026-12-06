# Contributing

How the extension is built, run, tested and released. The [README](README.md) is for people who use it; `CLAUDE.md`
is the short version of this page for an AI coding assistant. [docs/](docs/README.md) says what each of the other
documents is for.

[Pull requests](#pull-requests) · [Setup](#setup) · [How a run works](#how-a-run-works) · [The look](#the-look) ·
[Driving a run from the console](#driving-a-run-from-the-console) ·
[A live run from the terminal](#a-live-run-from-the-terminal) ·
[An export from the terminal](#an-export-from-the-terminal-without-the-extension) ·
[A weekly drift check](#a-weekly-drift-check) ·
[Finding what the export could add](#finding-what-the-export-could-add) · [Releasing](#releasing) ·
[Ground rules](#ground-rules)

## Pull requests

Branch from `main` and open a pull request for changes. The `check` CI job must pass against the latest
`main` before merging. No second-person approval is required. Resolve review conversations before merging.
A pull request merges by squash or rebase: there are no merge commits, `main`'s history stays linear, and the branch
is deleted on merge. A workflow may use GitHub's own actions and `dependabot/fetch-metadata` only, each pinned to a
full commit SHA with its version in a comment, as the existing ones are; Dependabot keeps the pins current.
Never include real medical records, account details, tokens, exports or HAR files in a pull request.

## Setup

You need Node.js 22.12 or newer (what Vite and Vitest ask for; CI runs 24) and Chrome.

```sh
npm install
npm test               # unit tests (synthetic data only)
npm run coverage       # the same, with a coverage report (text, and coverage/index.html), held to its floors as CI is
npm run typecheck      # the extension and tests, the scripts (JSDoc) and store/
npm run dev            # development build in dist-dev/, rebuilt on change
npm run build          # store build in dist/
```

Load `dist-dev/` (or `dist/`) unpacked at `chrome://extensions`. The development build shows up as
"Maccabi Health Records Takeout - Ready for AI (dev)". There is no linter or formatter. The gate is `typecheck` and
`coverage` (the tests, held to the floors in `vitest.config.ts`): CI runs both and `build`, then
`npm run site-check -- popup`, which measures every popup state against Chrome's 600px. Run `typecheck` and `test` (or
`coverage`) before every push.

`test/runner.test.ts` drives the run loop with `chrome.*` faked: a whole run, reconnecting, a rewind that does not
order again, a new run the same day, rate limits, going offline, Cancel, a worker restart at a checkpoint or while the
medical file is being ordered, the heartbeat's `recover` of a running run (and two recoveries at once, as a browser start has), a disk that fills up, Save again, a run found `saving` after a
restart (`settleSave`), and a hidden tab's pause (and Cancel during it). Some of it is not covered there: the real
Chrome parts the test fakes (the tab's navigation and `executeScript`, the offscreen ZIP, the download). A change to any of these, or to `runner.ts`,
needs a run of the development build as well (`npm run live`, and a pause and Resume from the console), and a test here when
one can be written.

## How a run works

The README's [How it works](README.md#how-it-works) has the diagram of the parts and the table of where each lives.

The service worker walks a fixed plan (`PLAN` in `src/extension/shared/state.ts`): one crossing to the old site to
order the medical file and collect purchases, hospital stays and uploads (with the member's details and prescriptions,
which the REST API answers from any page), back to `/sonline/` for the other REST API sections, and the medical file collected last, by which time Maccabi Healthcare Services has had the whole run to build it. Each finished step is
checkpointed in `chrome.storage.local`, so a paused run, or a restarted service worker, continues from there. The
medical file is ordered at most once per run: once the order has gone out, a resume or a reconnect that comes back
through that step skips it, even when Maccabi Healthcare Services' answer was lost or was a refusal (`Success 3`, where the site's own button says to try again later): on 2026-10-15 a refused order was followed by its SMS 21 minutes later, so Maccabi may still carry one out, and asking again could text the member twice. So the order is not left for the step's checkpoint: the run is saved as the request goes out, and again with the answer, and a service worker killed in between comes back knowing it ordered. The same goes across runs: the list shows no pending order, so `LAST_ORDER` in `chrome.storage.local`, which Cancel does not delete, keeps the day and the member of the last order sent, and a new run that day sends none. It waits for that order's file if Maccabi confirmed it, and otherwise keeps the listed file and says so. A refusal is the one exception that day, since the site asks the member to try again and an order that was refused and never carried out would otherwise leave them without a file until the next day: a new run that day still checks the list first, and takes a ready file over the same range without ordering, since that is the refused order carried out after all; with none, it orders once more if `REFUSAL_RETRY_MS` (an hour, about three times the 21 minutes above) has passed since the refusal, and says from when if not. That order is `retry` on the run and `retried` in `LAST_ORDER`, both written before it goes out, so a day has at most two orders, and an order with no answer or an unclear one is never retried. `LAST_ORDER` is also written with `collected: false` and marked `collected` once a run has that order's file (the wait got it, or a ready one was taken; one an earlier version stored has no mark, and is never carried over), and until then it holds on later days too, since Maccabi has built a file overnight after the export gave up on it (2026-10-26): for 3 days (`EARLIER_FILE_DAYS`), a run that finds that order's file ready (its `to_date` that day, over the whole history) takes it without ordering (`skipped_ready_earlier`), whatever the order's answer was, refused included, and the next day a run that finds a confirmed one not built yet waits for it instead of ordering (`EARLIER_WAIT_DAYS`). Past that, once collected, or for a refused or unanswered order not built by the next day, a run orders as usual, so a member who exports every day still gets a fresh file each day: a second text is better than days without one. Maccabi's build has taken from under 3 minutes to, once, the next day, so the wait lasts up to 30 minutes, and from the first check that finds the file not ready the popup offers Save now, which ends the wait with the file already listed. Whenever the order's file did not make it, `medicalFileLate` makes the finished view and the notification say what the ZIP holds and to export again once Maccabi texts, by the last day that export takes the file without ordering. When no new file was ordered, the run keeps the file Maccabi already lists and files a problem that names it, so an earlier file is never taken for today's. After a refusal it tells the member to export again once the SMS comes, since that export takes the ready file without ordering, and otherwise from when an export orders once more, or, after the day's retry, to try again tomorrow.

A step that continues is run again from its start, so every step is safe to repeat: JSON is rewritten only when
its content changed, and a document already staged is not asked for again. Staging also keeps a SHA-256 index of the
documents it holds, written in the same transaction as the document, so a worker killed mid-write leaves both or neither: `Collector.pdfOnce` saves a form, an upload or a linked visit's summary only when no staged file
has its bytes, and otherwise records it as a copy of that file, so a repeat makes no request for it either. The two
longest steps, test results and the doctor messages, also mark each record they collect whole, with no problem filed,
in the run's `ctx.marks` (`Collector.markDone`, a 12-digit digest of the record's file name): a step run again skips
those instead of asking for each one's details again, reading a test's values back from its staged file
(`Sink.readJson`) for the lab histories, and clears its marks once it gets through its list. `test/sinkContract.test.ts` runs these write rules against the staging itself, on `fake-indexeddb`, beside the
tests' in-memory sink and the terminal export's folder, so the three cannot drift apart. Each staged
file also keeps the step, and the part of it, that first wrote it: the popup counts the files each finished section
collected from those, so a resumed run's sections still show what they hold. A run
paused before an update that renames files (`FILE_LAYOUT`) can't be continued, only discarded, or it would stage the
same records twice under two names. A run nobody comes back to is discarded, as Cancel would, a week after it was last
saved (`STAGING_TTL_MS`, `abandoned` in `shared/state.ts`): the staged files are health records at rest in the browser
profile. Any worker that loads the run checks, and an `hrem-expiry` alarm set for the day it is due wakes one if none
starts sooner; the member gets an *Export deleted* notification.

A request that fails inside a step is filed as a problem under that step (and cleared when the step runs again), with
the member id written as `{mid}`. A file that cannot be staged is not one of those: when the sink itself fails (a full
disk, IndexedDB giving up), every record after it would fail the same way, so the collector throws a `StorageError`,
the run stops where it is with what it has, and the popup says the disk may be full; Try again goes on from that step.
The same goes for a network Maccabi refuses: two answers in a row that are the gateway's own *403 Forbidden* web page
stop the run (`BlockedError`) instead of sending the rest of it at the block, and it does not reconnect, which would
reload the page into it. One refused document is still that document's problem. Every section writes its folder whenever the site answers, and files a problem when
it doesn't, so when the ZIP is written the problems become `export-errors.json`, each put against the folder it is
about (`STEP_FOLDERS` in `src/extension/shared/readme.ts`), and the export's `README.md` says of each missing folder
whether it failed or had nothing on record. A section reads the list it collects from with `Collector.listIn`, which
takes an empty answer (204, `{}`, the key null) as an empty list but files a `kind: 'shape'` problem, naming the keys
the answer has and never their values, when the list's key is missing or not a list. A renamed field then reads as
"the site may have changed" in the popup, `export-errors.json` and the export's `README.md`, not as a section with
nothing on record. A test walks every record a fake run writes and checks that each file it
names (`file`, `same_as`, `visit`, `linked_from`) is in the export, with and without failures, and across a resume.
What did arrive is counted too: `shared/quality.ts` reads the lab histories, the visit details and the file names as
the root files are written, and the export's `README.md` says how many lab values are text only or have no range, how
many visits name no diagnosis, and how far each folder reaches. It describes the records' form, never whether they are
right.

The tab visits a single legacy page, `/online/medicalfile/summary/`. The legacy services answer only after some
`/online/` page has been loaded in the session, and the medical file order has to be sent from that one, so the four
steps that need the old site share it. The run returns to `/sonline/` before waiting for the medical file: the site
renews the session token only there, and the wait is the longest part of the run.

REST API requests (`/sonline/`) go from the service worker, with the session token read from the tab. Legacy requests
(`/online/`) and the medical file order go from inside the Maccabi Online tab, where the site requires them to originate.
Like the service worker's own requests, a download from the tab gives up only after 60 s with nothing arriving, so a large
upload on a slow line still finishes; a file over 32 MB, more than the tab can hand back, is filed as a problem instead.

## The look

The popup and the pages that ship with it share one design system: navy headings over white, one bright blue
for actions and progress, magenta for links, pale-blue cards at a 20px radius, pill buttons, and a soft
navy-tinted shadow. The register is meant to feel at home next to Maccabi Online rather than foreign to it, while
staying plainly the extension's own — there is no Maccabi Healthcare Services logo or wordmark anywhere, and the header says
*Unofficial* on every screen, in a chip beside the name whose tooltip, and what a screen reader reads, is the whole
disclaimer: "Not affiliated with Maccabi Healthcare Services".

The stylesheets ask for Roboto first and fall back to the system face. That is a local lookup only: the extension
ships no fonts and downloads none.

The tokens live at the top of `src/extension/popup/popup.css`, with `public/pages.css` repeating the ones the privacy
and terms pages need (`public/` is copied verbatim, so it cannot import them). `.github/workflows/pages.yml` publishes `public/` on GitHub
Pages whenever it changes on `main`, so the policies can be read before installing. The same
workflow puts the landing page, `site/`, at the site's root: it is for the web only, so it is kept out of `public/`.
It adds `site/ai-assistant.css` and `site/site.css` for its wider, picture-led layout: its pictures are HTML and inline
SVG with made-up records, and it runs no script (the tabs of its Ask section are radio buttons). Its footer loads one image from
GoatCounter, a cookieless visit counter and the page's only request to another host; the footer and the Privacy Policy
say so. Its last sections are
the guide to opening an export in an AI assistant, which the popup and every export's README link to; the guide's old
address, `ai-assistant.html`, is a redirect there. `popup.css` and `pages.css` both pin `color-scheme: light` —
there is no dark theme, and pinning it keeps Chrome's auto-dark-mode from repainting controls and scrollbars
against a light page. Every text colour meets WCAG AA on the surface it sits on. Chrome caps a popup at 600px
tall, so keep the states that are not disclosures under it; `npm run site-check -- popup` checks.

The store images use the same palette and typography; their layout and design rules are in
[the artwork guide](store/README.md).

## Driving a run from the console

The development build adds a bridge content script, so you can run and inspect an export from the Maccabi Healthcare Services page's
DevTools console:

```js
const dev = (msg) => new Promise((ok) => { const id = Math.random(); addEventListener('message', function f(e) { if (e.data?.__hremDev === 'res' && e.data.id === id) { removeEventListener('message', f); ok(e.data.res); } }); postMessage({ __hremDev: 'req', id, msg }, '*'); });

await dev({ type: 'dev:state' });
await dev({ type: 'dev:skipOrder', on: true });                  // test a full run without ordering
```

| Command | Does |
|---|---|
| `dev:state` | Run state, staged files per folder, token status |
| `dev:start`, `dev:resume`, `dev:cancel`, `dev:dismiss`, `dev:retrySave` | What the popup's buttons do |
| `dev:problems` | Items that failed so far |
| `dev:rootFiles` | Write the ZIP's root files as `save` does, without the ZIP, and reply with the README's version line, its failed-to-collect and numbers sections and `export-errors.json` |
| `dev:titleFields` | Which response fields hold a display string, and in which language. Field names only. |
| `dev:names` | Every staged file's path, sorted, to check how files are named |
| `dev:stopBefore` `{step}` | Pause before a plan step. Without `step`, clears it. |
| `dev:skipOrder` `{on}` | `orderMedicalFile` does nothing while on, and `waitMedicalFile` keeps the file Maccabi already has. Stays set until turned off. |
| `dev:reorder` `{on}` | `orderMedicalFile` orders even when a file from today over the same range is already ready (normally it uses that one), so a real order can be timed again the same day. Stays set until turned off. |
| `dev:pretendOrder` `{on, toDate}` | The order step records an order to `toDate` (default today in Israel) as sent and confirmed, sending nothing and writing no `LAST_ORDER`, so the wait polls for a file that never comes and offers Save now. Pick a day the list has no file for. Stays set until turned off. |
| `dev:noSend` `{on}` | The order step decides as a real run's would, even under `dev:skipOrder`, and its `beforeSend` throws before anything is sent or recorded as sent: the run files a problem, and `dev:state`'s `blockedOrder` says what was stopped (`retry` for the day's retry after a refusal). Stays set until turned off. |
| `dev:saveNow` | What the popup's Save now does, only while the popup offers it (`dev:state`'s `saveNowOffered`); replies `{offered}`. |
| `dev:medicalFileDates` | The medical file the site lists now: its status, `to_date` and `from_date`, and today in Israel. |
| `dev:getLastOrder`, `dev:setLastOrder` `{order, agoMinutes}` or `{restore}` | Read `LAST_ORDER` (`saved` as stored, `shown` with the member hash replaced by whose it is); set one for the member logged in, on `order.day` (default today), sent `agoMinutes` ago, or put back what was read. |
| `dev:breakSession` | Invalidate the stored token, to test reconnecting |
| `dev:rawDump` `{on}` | Stage every response of the next run under `_raw/` in the ZIP, byte for byte, beside the export. Set it before `dev:start`. |
| `dev:shapes` `{on}` | Keep the field names and types of every answer of the next run, never a value. Set it before `dev:start`. |
| `dev:shapesSeen` `{known}` | What that run showed that the snapshot `known` has not, and the two merged. |
| `dev:routes` `{routes}` | Choose whether `/sonline/` and `/online/` requests go from the extension or the tab |
| `dev:spike` `{url, method, route, auth}` | Send one request and report its status and shape |
| `dev:reload` | Reload the extension |

Replies carry statuses, sizes and counts, never record contents; file paths (`dev:names`, and the problems' places)
carry records' titles. None of this is in the store build.

## A live run from the terminal

`npm run live` builds the development build and runs an export against your own account: it opens a browser
(Chrome, Chromium or Edge; `CHROME_PATH` picks one) with `dist-dev/` loaded, signs in if the session has ended,
and drives the run through the commands above, printing the step, file count and problems as it goes. It always
turns on `dev:skipOrder` first, and will not start unless the extension confirms it, so a test never orders the
medical file or makes Maccabi send an SMS; the script itself never orders, with or without `--export` below. It stops before `save`, prints the
files collected per folder and the time and requests of each step and part (the run's `timings`, which
`docs/sections.md` tabulates), and discards the run, so nothing is downloaded.

| `npm run live -- …` | Does |
|---|---|
| `--export` | Starts nothing: turns both test switches off, waits for you to press Start in the popup, then follows that export. It is a real one: it orders the medical file, so Maccabi sends an SMS, and downloads the ZIP. Prints its timings, what the order did (placed, or skipped because today's file was already ready), the time from the order to the file being ready, and the ZIP's size. |
| `--export --reorder` | The same, ordering even when today's file is already ready, to time a real order again the same day (`dev:reorder`, turned off again at the end). |
| `--keep` | Leaves the browser and the paused run in place, to look at them. |
| `--root-files` | Also writes the ZIP's root files before discarding the run (`dev:rootFiles`), and prints the README's version line, what it says failed, its numbers section, and `export-errors.json` beside the popup's problem count. |
| `--names` | Prints every staged file's path (`dev:names`), to check how files are named. |
| `--shapes` | Records the field names and types of every answer, prints what [docs/endpoints/shapes.json](docs/endpoints/shapes.json) has not seen, and adds it there. See below. |
| `--pretend-late` | Runs the export as if an order went out that Maccabi has not built (`dev:pretendOrder`, to a day with no listed file), presses Save now once the popup offers it, saves the ZIP, and prints the finish's problems (`dev:problems`, from the finished run), its late-file note and its notification. Nothing is ordered. |
| `--no-send` | Lets the order step decide (`dev:noSend`): an order it would send is stopped before it goes out, and printed. |
| `--last-order '{"order":{…},"agoMinutes":61}'` | Sets `LAST_ORDER` for this member first (`dev:setLastOrder`), to stage a refusal or an earlier day's order. Every test run prints `LAST_ORDER` before and after, without the member hash, and puts back the one it found. |
| `--dates` | Prints the listed medical file's status and dates, and `LAST_ORDER`, and runs nothing. |
| `--screenshots` | Photographs the popup before the start and at every step, into `.cache/live-screenshots/` (gitignored, since the problems it lists come from your records). It opens the toolbar popup itself, so leave the browser window in front while it runs. |

The username and password come from 1Password through its CLI (`brew install 1password-cli`, then
*Settings > Developer > Integrate with 1Password CLI* in the app), and only when the page asks for them. Put
their secret references in `.env` (gitignored), so the file says where the credentials are and never holds them:

```sh
MACCABI_USERNAME=op://<vault>/<item>/username
MACCABI_PASSWORD=op://<vault>/<item>/password
```

(`op item get <item> --format json` lists each field's `reference`; IDs in place of names survive a rename).
The maintainer's references, and those of the ElevenLabs and GoatCounter keys, are kept in `.env.tpl`, and `npm run env:refs` copies them
to `.env`. `store-video` resolves no reference, so its npm scripts run it under `op run --env-file=.env.tpl`, which
hands it the key for that run only and writes nothing to disk. `npm run env` writes `.env` with the values themselves
(`op inject`): keep that for the unattended drift checkout below. Keep every key the scripts read in 1Password and
its reference in `.env.tpl`.
Without them, the item named by `MACCABI_OP_ITEM` (default `Maccabi`) is used. The script walks Maccabi's three sign-in pages itself:
the ID number, then *sign in with password* (never the SMS or voice-call code), then the password. They are filled once and never re-submitted, since a
script retrying a wrong password is how an account gets locked. The browser profile lives outside the repo
(`~/.hrem-live-profile`, or `LIVE_PROFILE`) and is kept between runs, so a session that is still alive is
reused: every new sign-in ends your other sessions. Branded Chrome ignores `--load-extension`; there, load
`dist-dev/` by hand once in that profile, and the script says so when it finds no extension answering.

If Maccabi Online answers with its own *403 Forbidden* page and a Transaction ID, it is refusing your network's
address, not your account: a clean browser on the same network gets the same page. Don't retry it and don't route
around it (a VPN, another network). Stop, wait (one block lifted within a day), check the site in your everyday
browser, and keep the Transaction ID in case you need to ask Maccabi about it.

The tests only meet the fake site, so `--shapes` is what ties it to the real one. `docs/endpoints/shapes.json` holds,
per endpoint, each field's path and types: a value never gets in (`src/extension/shared/shapes.ts`), a key that is not
plainly a field name becomes `<key>`, an id in a path becomes `{id}`, and the script refuses to write Hebrew or a long
number. It is only added to, since a field one account lacks has not left the site. `test/shapes.test.ts` then fails when
`fakeMaccabi` answers with a field or type the snapshot has not seen: correct the fake, or the collector if the site
moved. Read the printed differences as the first sign of a change on the site, and run it before a release.
[A weekly drift check](#a-weekly-drift-check) makes the same comparison with nobody at the machine.

## An export from the terminal, without the extension

The live run above, this export (with or without a browser) and the endpoint scan below are internal research tools:
see [Ground rules](#ground-rules).

`npm run export` makes an export with no extension installed: it opens the same browser and signs in the same way as
`npm run live` (the profile, `.env` and 1Password references above), then runs the collector in Node — `src/core/`
bundled for it into `dist-cli/` — with the requests sent from inside the Maccabi Online page, as the extension sends
them from the tab (by the same functions: the script evaluates the source of `fetchInPage` and the others in `tab.ts`),
and writes the folder the ZIP would hold into `./maccabi-export-<today>/`, root files included: the `README.md`,
`CLAUDE.md`, `AGENTS.md` and `export-errors.json` of a popup export. A run of only some sections says so in its
`README.md`: the sections it left out were not collected, which is not the site having nothing on record for them.

```sh
npm run export                          # test results and lab histories: about a minute, and nothing on the account changes
npm run export -- --all                 # every section the extension collects
npm run export -- --steps visits,referrals   # just those (the names in STEPS, src/core/steps.ts), in the run's order
npm run export -- --out ~/health        # the folder goes under that directory; --keep leaves the browser open
```

It never orders the medical file — the one request that changes anything, and what makes Maccabi send an SMS — so
`--all` takes the medical file already on the site, if there is one. A step that reads from another brings it along
(`STEP_NEEDS`: the vaccination details need the birth date in the member record). A rerun into the same folder
rewrites only the JSON that changed and asks for no document it already has, which is what Resume does for a popup
run; the documents it found to be copies of another are remembered in `.export-state.json`, the one file in the
folder that is the script's and not the export's. A run that is stopped (an ended session, a 429, a page that will not
open) keeps what it collected and still writes the root files, with the stop filed against the step it happened in.
Like the popup, it ends the member's other Maccabi sessions when it has to sign in, and a wrong password is never
resubmitted. It is a tool for working on the collector; the popup is the way to export. `scripts/headless-lib.mjs` holds the two seams it puts under the collector, the page
as `Transport` and a folder as `Sink`, and `test/headless.test.ts` runs the test-results step through them against
the fake site.

### Without a browser at all

```sh
npm run export -- --no-browser          # sign in with the password and send every request from Node: no one has to be there
npm run export -- --no-browser --all    # the same, every section
npm run export -- --no-browser --sms    # sign in with an SMS code instead: Maccabi texts it, the script asks for it; --phone 2 picks between different numbers
```

`--no-browser` needs no Chrome and no extension: the sign-in and the requests run in Node, which is what lets the
collector be checked against the site with nothing else in the way. The sign-in is
Maccabi's own SAML handoff replayed over `fetch` with a cookie jar (`scripts/maccabi-session.mjs`): the chain that
[Oren Yomtov's maccabi-health](https://github.com/orenyomtov/maccabi-health) (MIT) first worked out and documented
in its [AUTH.md](https://github.com/orenyomtov/maccabi-health/blob/main/docs/AUTH.md), and where that project showed
that Maccabi's bot protection leaves the authenticated API alone, which is what makes this possible at all; its
[SESSION-LIFETIME.md](https://github.com/orenyomtov/maccabi-health/blob/main/docs/research/SESSION-LIFETIME.md) is
where the hour below comes from. By default the script takes the site's "sign in with password" road, recorded from
the page itself with `scripts/discover-login.mjs`, with the ID number and password exactly as the browser run reads
them (`.env` or the 1Password item): no SMS, nothing to type. `--sms` takes the SMS road maccabi-health replays
instead: only the ID number is read (`MACCABI_USERNAME`, else the item's username; a password is ignored), and the
code is asked for in the terminal, once, and never stored. [docs/sms.md](docs/sms.md) shows the texts Maccabi sends,
the code and the medical file's.

Two things Maccabi decides. Every session ends 3600 seconds after it began, whatever happens, and nothing extends it;
an export fits easily inside the hour, and needs no keep-alive of its own, since the run's requests are never further
apart than the gateway's idle window. And one wrong password, or one wrong code, ends that sign-in — the script never
resubmits either, because repeated attempts are what lock an account; it starts a fresh sign-in next time (a code that
is not six digits, or an empty password, is refused before anything is sent and leaves the sign-in open). Like the
browser run, this one ends the member's other Maccabi sessions when it signs in, and orders nothing. The legacy
`/online/` steps (`--all`) load the summary page under the navigation session the portal's bootstrap hands out, as
the tab would. The ground rules below cover this road as they do the extension, with the one exception they name:
every request it sends, the sign-in chain included, goes out one at a time, `PACE_MS` after the previous, through the
single queue in `MaccabiSession.request`; an ended session is recognised by the collector's own markers
(`signedOutUrl`), and the origins and the legacy page are `core`'s; and every request the script sends itself is listed
in [docs/endpoints/scripts-endpoints.json](docs/endpoints/scripts-endpoints.json). `test/session.test.ts` runs the
sign-in on both roads and the test-results step through the Node transport against a fake of the login origin and
the fake site, and holds the script to each of these.

## A weekly drift check

The extension has no telemetry, so a change on Maccabi's side is otherwise found by a member whose export broke.
`npm run drift` looks first, on your own account, with nobody at the machine:

```sh
npm run drift                                         # the check, into .cache/drift/ (gitignored)
npm run drift -- --notify                             # the same, and a macOS notification with the outcome
npm run drift -- --steps visits,referrals             # only those steps, to try it out; --no-scan skips the scan
npm run drift -- --install --day tue --time 03:30     # every week, with --notify, from this checkout (launchd)
npm run drift -- --install --day daily --time 03:30   # the same, every day
npm run drift -- --install --repo DIR --update ...    # the same for a checkout kept only for the check (below)
npm run drift -- --uninstall                          # turns that off
```

It signs in [without a browser](#without-a-browser-at-all), with the password (never SMS), then:

- runs every section of the collector, never ordering, over a sink that keeps nothing: JSON in memory for the steps
  that read back an earlier one's, and a document as its digest alone, so no record is written anywhere;
- records the field names and types of every answer (`shapeTransport`, as `--shapes` does) and compares them with
  `docs/endpoints/shapes.json` (`shapeDrift`), and lists the fields that file has which this run's answers lacked;
- counts every answer's status per endpoint, and every problem the run filed, by step, folder and kind of failure:
  `kind: 'shape'` ones (`Collector.listIn`, a list key the site renamed) above all;
- reads the site's front-end scripts, as [the endpoint scan](#finding-what-the-export-could-add) does, but over the
  session's own requests from the scripts the portal page and the legacy summary page load, and says which requests
  of `endpoints.json` the code no longer makes (beyond `scan-baseline.json`'s) or makes with another method;
- reads the site's feature flags (`MainAppAPI/v1/members/0/{mid}/features`, once, before the steps) and names every
  flag that turned, appeared or went since the last completed check, marking `isOpenPdfByLinkHandlerV2` and
  `IshurMakdim`, the two the export's downloads depend on.

It writes `.cache/drift/latest.md`, a dated copy beside it, `shapes-seen.json` (this run's shapes, names and types
only) and `state.json`, the problem kinds, the calls in the code and the flags that the next check compares against, so a
problem that comes back every week is said once. It exits 0 when nothing differs, 1 when something does (a shape
drift line, a shape problem, a problem the last completed check did not have, a request gone from the site's code, a
feature flag that changed or could not be read, or a run that stopped), and 2 when it could not check (the sign-in, the credentials, a run past the hour). A
sign-in Maccabi gives no answer to within the request timeout (`TAB_FETCH_TIMEOUT_MS`) is said as that, and never
resent. The report names endpoints, field paths, steps, folders, statuses and counts, never a value (but the site's
own flags, which are its settings), a title or a file name, and a line of it that holds Hebrew or a long number (a
value that got past the rules above) is left out, with a note where it was, so the rest is still written. A changed
feature flag's line is the exception and is kept whole, a ticket number or Hebrew in its name included, since it names
the site's own setting and `state.json` keeps the names anyway; only the signed-in member's id in it still takes it out. It never writes `shapes.json`: a difference is for you to read, then
fix the fake site or the collector and record the shapes with `npm run live -- --shapes`.

Its rules are the no-browser export's: one sign-in, never resubmitted, which ends your other Maccabi sessions (so the
schedule wants a quiet hour); every request through `MaccabiSession.request`'s one queue, `PACE_MS` apart; and the
pages and scripts it reads itself listed in [scripts-endpoints.json](docs/endpoints/scripts-endpoints.json) under
`drift`. A run takes Maccabi's hour at most, and stops itself past 80 minutes.

The schedule is a launchd agent, `~/Library/LaunchAgents/com.ronirachmani.hrem.drift.plist`, running Node on
`scripts/drift-check.mjs` in the checkout it was installed from, with its output in `.cache/drift/launchd.log`.
launchd runs it in your login session, which is what lets it show a notification, and runs a week's check that
the Mac slept through once it wakes. A check whose time passed while the Mac was shut down it does not run, so the
agent also starts at login (`RunAtLoad`), with `--due tue@03:30` (or `daily@03:30`): `scripts/drift-due.mjs` lets a
run go ahead only when none has begun since the latest scheduled time (kept in `.cache/drift/last-run.json`), so the
first login after a missed one runs it once and every other login does nothing. A run counts from when it begins, so one Maccabi broke
off is not tried again at each login, since each sign-in ends your other sessions. Installing starts it too, under
the same rule. To run it now whatever the time, run the agent's command without `--due`, or `npm run drift`.
(cron does neither, and a Claude scheduled task would need the app open and put
the run through a model for no gain.) Nobody is there to unlock 1Password, so give it the values: `npm run env`
writes them into `.env`. With references there instead, a locked app makes `op` give up after two minutes, and the
check reports that it could not read the credentials and sends nothing to Maccabi.

Install it for a checkout kept only for the check, not a worktree and not the one you work in, which can hold
half-finished work on the night it runs: clone the repository to `~/.hrem-drift`, give it a `.env` with the values,
and install with `--repo ~/.hrem-drift --update`. The agent then runs `scripts/drift-update.mjs`, which brings that
checkout to GitHub's main (and runs `npm ci --ignore-scripts` when the lockfile changed, or `node_modules` is missing: no
package's install script runs unattended beside the `.env` that holds the sign-in), refuses to run
if the checkout has changes of its own, and then runs the check from what is now on disk. It imports nothing but Node's
own modules, since it runs before the dependencies it installs. `--repo DIR` alone installs it for another checkout as
it stands.

## Finding what the export could add

`npm run endpoints` lists what Maccabi Online's own front-end code can call that `docs/endpoints/endpoints.json` does
not map, and which mapped requests the code has dropped. It reads static script files only and calls no API.
[tools/endpoint-scan/README.md](tools/endpoint-scan/README.md) says how it reads the code and what each option does.

## Releasing

GitHub releases are published from a draft after their ZIP has uploaded, so future releases can be immutable.
Published release tags and assets cannot be replaced; create a new version for corrections. Existing releases
are not retroactively made immutable.

A release, in order:

1. **What's in it.** `git fetch`, then read every commit since the last tag (`git log v<last>..origin/main`), not just
   the ones you remember: the notes are written from that list. Check that `check` is green on `main`'s head.
2. **The bump and the notes.** `npm version <version> --no-git-tag-version` bumps `package.json` and its lock (the
   manifest takes its version from there). Write `docs/releases/<version>.md` in the last release's shape: the first
   line `# v<version> — <title>` (the release's name), what changed for a member, whether a paused export resumes
   across the update (it doesn't if `FILE_LAYOUT` moved) and whether the policies changed (and if `TERMS_EFFECTIVE`
   moved, so everyone accepts again), then the install, *Before you start* and privacy sections, with every link to the
   repo pinned to `v<version>`. `repoRules.test.ts` holds the notes to the product's name too, so a rename is described
   without its old one.
3. **A live run.** The tests only meet the fake site, so when the run changed (`runner.ts`, `tab.ts`, `collector.ts`, a
   section) run `npm run live` on your own account before releasing it. Then load `dist/` unpacked once and look at
   the name, the version, the *Unofficial* chip and the policy pages.
4. **Publish.** Push the bump and the notes to `main`, wait for `check`, then run the *Release* workflow from the
   Actions tab with the version. It refuses a version whose notes are missing or whose tag exists, runs the gate,
   packages, tags `main`'s head and publishes the release with the ZIP. This is the step that can't be undone.
5. **The Chrome Web Store.** Upload the release's own ZIP through the store's API (the service account is described in
   *Reading the numbers* in [docs/launch.md](docs/launch.md); uploading needs the full scope, not `.readonly`), then
   check that the answer says `"uploadState": "SUCCEEDED"` and the new `crxVersion`:

   ```sh
   T=$(gcloud auth print-access-token --scopes=https://www.googleapis.com/auth/chromewebstore \
     --impersonate-service-account=cws-publisher@hrem-chrome-web-store.iam.gserviceaccount.com)
   N=publishers/e24b428f-1d4b-49ad-99fc-9c4b6e03eda8/items/lmjcbhajlnbpldofejcglcdclceampjp
   gh release download v<version> -p '*.zip' -D /tmp/rel
   curl -s -X POST -H "Authorization: Bearer $T" -T /tmp/rel/health-records-export-for-maccabi-<version>.zip \
     "https://chromewebstore.googleapis.com/upload/v2/${N}:upload"
   ```

   The upload is a draft until it is submitted. The API can't change the dashboard's other fields, so first, by hand on the
   dashboard: a new permission's justification (*Permission justifications* in [docs/store-listing.md](docs/store-listing.md))
   under *Privacy practices*, and, if `git diff v<last> -- docs/store-listing.md store/assets/` shows anything, the
   listing (paste the whole description block rather than editing the dashboard's copy line by line, so the two can't
   drift, and upload a re-rendered video, its captions and its thumbnail on YouTube). A listing change can slow review.
   Then submit it for review, which publishes it once approved: `curl -s -X POST -H "Authorization: Bearer $T"
   "https://chromewebstore.googleapis.com/v2/${N}:publish"`. A GET of `${N}:fetchStatus` on the same host shows the
   review's state.
6. **After.** Check the website and its policy pages. Once the store approves the update, install it from the store
   and run one export.

There is no rollback. A published release can't be replaced and the store keeps serving the previous version until
review approves the new one, so a fault is fixed forward, in the next version. Watch for a run that stops or loops on
reconnect, a second SMS from one export, a missing medical file where the previous version got one, and a rejected
review.

Locally, these build and check a release, and render what the store needs:

```sh
npm run release        # all of it from clean: tests, dist-dev/, the release ZIP, the store images and the video
npm run release:zip    # the same without the store images and the video
npm run clean          # remove dist/, dist-dev/, dist-store/, dist-cli/, release/ and coverage/
npm run package        # release/health-records-export-for-maccabi-<version>.zip for the Chrome Web Store and GitHub release
npm run store-assets   # approved store/assets/ images at store size, upload bundle, video poster and web link previews (Chrome; CHROME_PATH)
node scripts/check-store-assets.mjs # validate eight listing PNGs, dimensions, manifest and ZIP
npm run store-video    # store/assets/promo-video.mp4, the promo video (same browser; ffmpeg if you have it)
npm run icons          # hand-tuned public/icons/; the store icon is `npm run store-assets -- icon`
```

`package` builds `dist/` first, and refuses a development build. Every entry of its ZIP carries one fixed time, so the
same `dist/` gives the same ZIP byte for byte: a release's ZIP can be checked against a build of its tag. Everything about the store images, the video
poster and the link previews (rendering them on a Mac without Roboto, the outputs, the upload bundle, the *Store
images* workflow, checking them) is in [the artwork guide](store/README.md); [docs/store-listing.md](docs/store-listing.md)
has everything to fill in on the store dashboard.

The promo video, its soundtrack and the *Before Thursday* draft film are in
[the artwork guide's *The promo video*](store/README.md#the-promo-video).

## Ground rules

- **Never commit real data.** No responses, exports, PDFs or anything else taken from a real account. Test fixtures are
  synthetic.
- **The research tools stay internal.** The no-browser SAML/SMS sign-in, the export from the terminal
  (`npm run export`), the live run (`npm run live`), the drift check (`npm run drift`), the sign-in recorder
  (`scripts/discover-login.mjs`) and the endpoint scan with REA (`npm run endpoints`) are for researching the site and checking the collector on your own
  account. They never ship in the extension, the store package, a release or the website, and nothing a member reads
  (the README's parts for members, the store listing, the landing page, the popup, an export's README) offers or mentions them. A
  change for them stays out of the code that ships: `src/extension/`, and `src/core/` beyond what the extension needs
  too.
- **List every request in [docs/endpoints/](docs/endpoints/).** The collector's, whether a tab or Node sends them, in
  [endpoints.json](docs/endpoints/endpoints.json), which the privacy policy and the store review rely on being complete;
  the ones the terminal scripts send themselves (the sign-in chain, the token bootstrap, the legacy page prime) in
  [scripts-endpoints.json](docs/endpoints/scripts-endpoints.json), with what each sends and returns as names and shapes,
  never values. `test/endpoints.test.ts` checks both.
- **The rules cover the scripts too.** What holds for the extension holds for `npm run export` and `npm run live`,
  with one exception: the extension never calls anything that returns credentials, and the no-browser export must, once
  per sign-in, for the API token (the portal's own bootstrap, in `scripts-endpoints.json`). Nothing else is excepted:
  nothing ordered, nothing marked read, every request paced and one at a time, no credential or record printed.
- **Keep the policies in sync.** Edit `docs/privacy.md` and `docs/terms.md`, never their pages: `node scripts/policy-pages.mjs`
  writes `public/privacy.html` and `public/terms.html` from them, and `test/repoRules.test.ts` fails while a page differs from
  what it writes. Change the effective date when you change either. For a material change, also set
  `TERMS_EFFECTIVE` in `src/extension/shared/state.ts` to the new date, so the popup asks users to accept again.
  The landing page's guide to opening an export (`site/index.html`, from `#where`), which the popup's "Open it in an
  AI" opens, must agree with the README's *Hand it to an AI assistant* on the facts that section keeps: the apps, the first
  message and the safeguards. The Privacy Policy lists the links the extension opens: add to it before adding another.
- **Keep [public/third-party-notices.txt](public/third-party-notices.txt) current.** It carries the licenses of
  third-party code bundled into the package (fflate, and Vite's module preload polyfill). Update it when a runtime
  dependency is added or upgraded; `test/repoRules.test.ts` checks the names and versions.
- **Regenerate the store images** with `npm run store-assets` when their copy, illustrations or popup change.
  Inspect the eight canonical images and run `node scripts/check-store-assets.mjs` to validate the upload bundle.