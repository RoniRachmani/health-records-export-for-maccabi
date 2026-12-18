# Popup sections: steps, parts and files

While an export runs, the popup lists the export's sections, one line per thing the member gets. This maps each
line to the run steps behind it, the parts of a step it stands for, and what those steps write into the ZIP.

- **Step**: an entry in `PLAN` (`src/extension/shared/state.ts`), the run's ordered unit of work; the runner
  checkpoints after each one.
- **Parts**: the name a step gives each phase in its progress detail (`c.progress(done, total, part)`). A line with
  `parts` in `STAGES` (`src/extension/popup/model.ts`) is current only while its step reports one of them; `''` is
  the step before its first report. The part also picks the description the panel shows for the current line
  (`DESCRIPTIONS`), and it keys the files the part writes, which the line counts once it is done.
- **Writes**: paths inside the ZIP, from `src/core/sections/`. A folder exists only when the site returned
  something. `docs/endpoints/endpoints.json` lists every request with the file it produces.

| # | Line | Step | Parts | Writes |
|---|---|---|---|---|
| 1 | Ordering your medical file | `openLegacyPage`, `orderMedicalFile` | – | nothing: it places the order (and the SMS) |
| 2 | Your details and doctor | `profileAndDoctors`, `emptySections` | – | `profile/member.json`, `entitlement.json`, `insurance-seniority.json`, `providers.json`; `my-doctor/assigned-practitioners.json`, `eligibilities.json`, `ascribed.json`; `allergies-sensitivity/list.json` whenever the site answers, even when empty; and, each only when not empty, `appointments/list.json`, `requests-approvals/list.json` |
| 3 | Prescriptions | `medications` | `prescriptions` | `medications-and-prescriptions/list.json`, `files/<visit>.pdf`, one per visit |
| 4 | Medication purchases | `purchases` | `purchase history`, `purchase report` | `medications-and-prescriptions/purchased-history.html`, `purchased-report.json`, `files/purchased-report.pdf` |
| 5 | Hospital stays | `hospitalStays` | `hospital stays`, `hospital letters` | `hospital-stays/list.json`, `files/` (discharge letters) |
| 6 | Your uploads | `savedDocuments` | `saved documents` | `uploads/details/`, `uploads/files/` |
| 7 | Test results | `returnToSonline`, `testResults` | `''`, `test results` | `test-results/list.json`, `latest-lab-results.json`, `followed-counter.json`, `details/`, `files/` |
| 8 | Lab histories | `testResults` | `lab histories` | `test-results/history/<test_id>_<name>.json` |
| 9 | Visit summaries | `visits` | `visits` | `visit-summaries/list.json`, `details/`, `files/` |
| 10 | Referrals | `referrals` | `referrals` | `referrals/list.json`, `files/` |
| 11 | Approvals | `approvals` | `approvals` | `approvals/list.json`, `files/` |
| 12 | Vaccinations | `vaccinations` | `vaccinations` | `vaccinations/list.json`, `details/`, `flu-eligibility.json`, `vaccination-booklet-report.json`, `files/vaccination-booklet-report.pdf` |
| 13 | Letters | `letters` | `letters` | `letters/list.json`, `files/` |
| 14 | Messages with your doctor | `doctorCommunications` | `doctor inquiries` | `communication-with-doctor/list.json`, `details/`, `files/` (a form whose bytes are already in the export is not written again); `visit-summaries/details/`, `files/` for a visit an inquiry links to that the visit list no longer has |
| 15 | Information pages | `infoPages` | `information pages` | `info-pages/list.json`, `files/` |
| 16 | Collecting your medical file | `waitMedicalFile` | `waiting for the medical file to appear`, `medical file status …`, `letters` | `<date>_medical-file.pdf`, at the root |
| 17 | Saving the ZIP | `save` | – | `README.md`, `CLAUDE.md`, `AGENTS.md` at the root, then the ZIP |

Lines 1–6 run with the tab on the old site's page: the order, purchases, hospital stays and uploads need it, and
the details and prescriptions come from the REST API, which answers from any page. Line 7 starts with the tab's way
back to `/sonline/`.

Three shapes:

- **Several steps, one line** (1, 2, 7): `openLegacyPage` and `returnToSonline` only move the tab between the two
  sites, so they share the line of the step they serve. `emptySections` (allergies and sensitivities, upcoming
  appointments and requests: three requests, usually empty) rides along on line 2, and keeps its own name in errors
  and the problems list: "Allergies, sensitivities, appointments and requests". Its parts (`allergies`, `appointments`, `requests`) only pick the
  description under the line.
- **One step, several lines** (7–8): a step split by the parts it reports. `LABELS` names the whole step, as errors
  and the problems list show it: "Test results".
- **Several lines, one folder** (3–4, 9 and 14): prescriptions and purchases both write to
  `medications-and-prescriptions/`; the visits and the doctor messages both write to `visit-summaries/`.

## How long each line takes

The run keeps `timings`: the time and the requests of each step, or `step:part` (the keys the popup counts files
by), summed over every time a step ran. `npm run live` prints them. The time is wall-clock, so it includes the
`PACE_MS` (300 ms) between requests and any wait. `alive` pings are not counted.

Measured on 2026-10-10 (0.8.5) by `npm run live -- --export` on one account: a real export, with the order and the ZIP
(232 files, 15.8 MB), and the Maccabi tab in front throughout:

| # | Line | Keys | Time | Requests |
|---|---|---|---|---|
| 1 | Ordering your medical file | `openLegacyPage` (5.1 s), `orderMedicalFile` | 7.2 s | 2 |
| 2 | Your details and doctor | `profileAndDoctors`, `emptySections:*` | 6.4 s | 10 |
| 3 | Prescriptions | `medications`, `medications:prescriptions` | 3.7 s | 3 |
| 4 | Medication purchases | `purchases:purchase history`, `purchases:purchase report` | 2.1 s | 3 |
| 5 | Hospital stays | `hospitalStays:hospital stays` | 0.6 s | 1 |
| 6 | Your uploads | `savedDocuments`, `savedDocuments:saved documents` | 10.9 s | 9 |
| 7 | Test results | `returnToSonline` (2.6 s), `testResults`, `testResults:test results` | 35.3 s | 31 |
| 8 | Lab histories | `testResults:lab histories` | 43.5 s | 73 |
| 9 | Visit summaries | `visits`, `visits:visits` | 8.4 s | 17 |
| 10 | Referrals | `referrals`, `referrals:referrals` | 16.8 s | 32 |
| 11 | Approvals | `approvals`, `approvals:approvals` | 3.1 s | 6 |
| 12 | Vaccinations | `vaccinations`, `vaccinations:vaccinations` | 5.2 s | 9 |
| 13 | Letters | `letters`, `letters:letters` | 2.9 s | 4 |
| 14 | Messages with your doctor | `doctorCommunications`, `doctorCommunications:doctor inquiries` | 24.8 s | 48 |
| 15 | Information pages | `infoPages`, `infoPages:information pages` | 1.1 s | 2 |
| 16 | Collecting your medical file | `waitMedicalFile`, `waitMedicalFile:medical file status 1`, `waitMedicalFile:letters` | 9.1 s | 4 |
| 17 | Saving the ZIP | `save:root files`, `save:zip` (0.2 s), `save:download` (0.2 s) | 0.4 s | 0 |
| | All | | 3 min 1 s | 254 |

The same export on 2026-09-29 took 2 min 59 s and the same 254 requests, with no line more than 2.3 s from the
table.

On 2026-09-30, `npm run live` on two more accounts, both with a longer history (these tests skip the order and the
ZIP), took 3 min 24 s (263 files, 282 requests) and 4 min 8 s (288 files, 330 requests). Where they differ most from
the table:

| # | Line | Above | Second account | Third account |
|---|---|---|---|---|
| 3 | Prescriptions | 3.7 s, 3 requests | 19.5 s, 31 requests | 13.3 s, 20 requests |
| 7–8 | Test results and lab histories | 79 s | 87 s | 101 s |
| 9 | Visit summaries | 8.4 s | 6.1 s | 18.5 s |
| 10 | Referrals | 16.8 s | 29.8 s | 32.2 s |
| 14 | Messages with your doctor | 24.8 s | 23.6 s | 38.9 s |
| 6 | Your uploads | 10.9 s | 0.6 s | 0.4 s |

`WEIGHTS` (each step's `weight` in `STEP_ROWS`, `state.ts`) are fitted to the three accounts, the first as measured on 2026-09-29: the whole numbers that keep the progress bar closest to
the elapsed time on the worst of them, at each line's end and halfway through test results. That is within about
5 points, where the weights set from the table alone were 6.7 points behind on the second account and held the bar on
one percent through its 20 s of prescriptions. It assumes the medical file is ready when line 16 comes. Re-measure
before changing them.

About 0.71 s a request: the 300 ms of pacing and about 0.4 s of the site's answer. Test results, lab histories, the
doctor messages and referrals are about two thirds of the time; each grows with the member's history. Building and
downloading the ZIP is under a second.

The medical file overlaps the whole run: it is ordered on line 1 and collected on line 16. The run keeps
`orderedAt` and `medicalFileMs`, the time from the order until the run has the PDF: here 2 min 54 s. Line 16's first
check already found the file ready, so Maccabi took at most that, and the line waited only for the PDF. A file Maccabi is slower with makes line 16 poll every 15 s, up to 30 minutes (`waitMedicalFile`'s
`timeoutMs`), and the parts then name each status it waited in.

The download itself is the `letters` part: about 8 s here, two requests of which the first was most likely answered
202, with the 5 s before the second. The table's run was measured before the wait announced that part, so there the
download and the letters list are under `medical file status 1`, and `waitMedicalFile:letters` is empty.

A second export the same day found today's file over the same range already ready and placed no order: line 1 made
one request, not two (0.7 s after the page change), line 16 went straight to the download with no status part (8.6 s,
3 requests), and the run took 2 min 53 s and 252 requests.

How the wait tells the new file from an earlier one: Maccabi swaps the new file into the list's one medical-file
entry in place, without listing it pending first, and nothing in the entry but its range tells a new file from an
earlier one (`timestamp`, `hash` and `link` change on every read). So `waitMedicalFile`:

- takes a ready file from today over the export's whole range as soon as it sees it. When such a file was already ready
  before the order (only `--reorder`, `dev:reorder`, orders past one), it takes a ready file as the new one only after
  it has seen the new order pending (`mustSeePending`), or once 2 minutes (`appearMs`) have passed since the order
  (`orderedAt`). The rest of the run has usually used those up, so the first check takes the file.
- waits past any other listed file, an earlier day's or today's over a narrower range (the site's own order form asks
  for one), for up to 30 minutes: while it is listed, Maccabi has not swapped the new one in. The member can leave the wait with
  Save now (`giveUp`), once the first check has found the file not ready; a file ready at that moment is still taken.
- gives up after `appearMs` only when the list is empty.
- when it gives up, keeps the file Maccabi still lists and names it in `export-errors.json` (with its range when that is
  narrower than the whole history), and says to export again once Maccabi texts, by a day 3 days after the order's
  (`earlierFileUntil`): that export takes the file without ordering, the same day (`skipped_ready_today`) or later
  (`skipped_ready_earlier`, which goes straight to the download, as above). A run the next day that finds a confirmed
  order still unbuilt waits for it here, to that order's `to_date`, instead of ordering again; a day after that, it orders.

The runs behind those rules:

- On 2026-09-29, after that day's export, `--export --reorder` took 5 min 2 s and 262 requests. Line 1 was 13.0 s, of
  which the order request took 8.9 s, against 1.5 s in the export before it. Line 16 was 2 min 15 s, and the run had
  the new PDF 4 min 49 s after the order. The 2 minutes were then counted from the start of the wait, and every check
  showed a ready file, so the run waited them out, though the new file may have been ready when the wait began, 2 min
  35 s after the order. The ZIP's PDF did differ from the earlier one. Two such runs on 2026-10-10 were the same: 2 min
  5 s on line 16, and the new PDF 4 min 47 s and 4 min 53 s after the order.
- The first reorder with the 2 minutes counted from the order, on 2026-10-10 too, took 2 min 48 s and 254 requests: the
  first check, 2 min 34 s after the order, took the file, the run had the PDF 2 min 42 s after the order, and it was a
  new one. That rests on Maccabi having swapped the new file in by then: an order with no same-day file has been found
  ready 2 min 43 s after it at the earliest check, and nothing measures how much sooner it is. A reorder that got the
  old file would show in the PDF, which is byte for byte the same when a file is used again and differs after each
  order.
- Until 2026-10-26 an earlier day's file was given only `appearMs` too, counted from the start of the wait. That day's
  first export ordered, Maccabi confirmed it, and the list still showed the file from eight days before at every
  check: the wait gave up 127 s in, and the export had no medical file at all, since a run that orders leaves the
  listed one out while it collects the letters. That is why only an empty list gives up early now.

The next day's first export (2026-09-30, `--export`, no same-day file) ordered in 1.5 s, and line 16's first check,
2 min 43 s after the order, found the file ready: the run had the PDF 2 min 51 s after the order, in 2 min 58 s and
254 requests all told. So Maccabi builds this member's file in less time than the rest of the run takes, and the
line waits only for the download. The run does not check earlier, so how much less is not measured. With the
weights above, the bar was within about 2 points of the elapsed time throughout: 16% where test results began at
18% of the time, 94% where line 16 began at 94%.

Maccabi sends one SMS per order it carries out, a minute or two after it. On 2026-10-16 (0.8.11) an order at 11:38
brought one text, at 11:40. On 2026-10-18 the day's first export on 0.8.12 (`--export`) ordered on the first try and
had the PDF 3 min 1 s after the order, in 3 min 7 s and 257 requests (236 files, 16.1 MB, no problems), and exactly
one text came, at 14:10. The bursts of two to four texts in the weeks before fit as many orders close together:
test exports, `--reorder` and 0.8.11's second try at a refused order. A refusal (`Success 3`) is no proof that nothing
was ordered: on 2026-10-15 one was followed by its text 21 minutes later, which is why 0.8.12 never asks again in the same run, and a later run asks
once more only an hour after a refusal (see *How a run works* in `CONTRIBUTING.md`).

What the text says, and the sign-in codes Maccabi texts from another sender, are in [sms.md](sms.md).

A live test without `--export` never orders (`dev:skipOrder`) and stops before `save`: its line 1 is only the page
change, and its line 16 collects whatever medical file Maccabi already has.

The popup lists all seventeen lines while collecting. During the medical-file wait they sit under **Export sections**.
Chrome caps the popup at 600px (`npm run site-check -- popup` measures it). Keep this table in step with `STAGES`
and the collectors.
