# Maccabi Online from the command line (CLI)

A command-line export of your Maccabi Online medical records (`npm run export`), and the other terminal scripts.
These scripts research Maccabi Online and check the collector on your own account. They are internal: they never
ship in the extension, a release or the website. [Contributor ground rules](../CONTRIBUTING.md#ground-rules)

| Command | What it does | Documented in |
| --- | --- | --- |
| `npm run export` | Exports your records to a folder, with no extension | This page |
| `npm run live` | Runs the development extension against your account, without ordering or saving a ZIP | [CONTRIBUTING: a live run](../CONTRIBUTING.md#a-live-run-from-the-terminal) |
| `npm run drift` | Checks whether Maccabi's answers, front-end code or flags have changed | [CONTRIBUTING: the drift check](../CONTRIBUTING.md#a-weekly-drift-check) |
| `npm run endpoints` | Lists what the site's own code can call that `endpoints.json` does not map | [The scan's README](../tools/endpoint-scan/README.md) |
| `node scripts/discover-login.mjs` | Records the browser sign-in's request shapes, secrets replaced | Its `--help` |

Each one's `--help` leads with examples and lists its options and exit statuses, before anything signs in. What they
share is under [Output and exit status](#output-and-exit-status) and [From a script or an agent](#from-a-script-or-an-agent).

## Before the first run

1. Node.js 22.12 or newer.
2. `npm install` in the repository checkout.
3. `npm run env:refs`, which copies the 1Password references in `.env.tpl` to `.env`. No secret is written to disk.
4. The 1Password CLI, signed in through the desktop app: [1Password setup](../CONTRIBUTING.md#1password-setup).

A sign-in ends your other Maccabi Online sessions, so run one command at a time.

## The export

```sh
npm run export
```

The default export collects test results and lab histories into `./maccabi-export-YYYY-MM-DD/`. It writes the
files a popup ZIP would hold, with three differences from the extension: it never orders the medical file, so it
never triggers the medical-file SMS; it writes a folder rather than a ZIP; and with a browser, it keeps going
when the window is hidden, where the extension pauses.

![A full export in the terminal: stopped with Ctrl-C partway through, resumed with the command it prints, the test-result PDFs listed, then a refresh's outcome read as JSON with jq](images/cli-export.gif)

The recording above is a real run against the test suite's fake Maccabi Online, so every record in it is made
up. With `HREM_FAKE_SITE=1` set, the export only pretends to sign in and sends nothing over the network: the
collector runs against `fakeMaccabi` from `test/fakes.ts`, with the real-sized lists of `test/demoMember.ts`
(22 test results, 73 lab histories), paced as a real run, and writes a real folder. Use it to try a change to the
export script, or to record it again, without touching an account. Pauses in the recording are shortened to half
a second.

`npm run export -- --help` lists the options:

![The export's --help output](images/cli-help.png)

### Choose sections and an output folder

```sh
npm run export -- --all
npm run export -- --steps visits,referrals
npm run export -- --out ~/health
```

| Option | What it does |
| --- | --- |
| `--all` | Runs every collection step, including downloading a medical file if one is already available on Maccabi Online. |
| `--steps visits,referrals` | Runs the named steps in the collector's order, with their prerequisites: vaccinations also collect the profile, for the birth date. `--help` lists the step names. |
| `--out ~/health` | Writes under `~/health` instead of the current directory. |
| `--refresh DIR` | Updates an existing export folder at that exact path. Cannot be combined with `--out`. |
| `--keep-browser` (also `--keep`) | Leaves the browser open after the command exits, when running with a browser, Ctrl-C included. |
| `--timeout SECONDS` | Gives up on one Maccabi answer after that many seconds. The default, 600, is the time the extension gives a request. |
| `--json FILE` | Also writes the outcome as JSON: the folder, file counts, problems counted by step, the resume command and any error. `--json -` puts it on stdout in place of the folder's path. |
| `-q`, `--quiet` | Prints no progress: only errors, warnings and prompts (the SMS code, the phone list) reach stderr. |
| `-d`, `--debug` | Prints the full error behind a failure to stderr. It can include details from your records, so it is off unless asked for. |
| `--version` | Prints the repository's version and exits. |

The output folder is named `maccabi-export-YYYY-MM-DD` using the date in Israel. It includes `README.md`,
`CLAUDE.md`, `AGENTS.md` and `export-errors.json`. The README lists the sections the run left out.
`--all` and `--steps` cannot be combined.

### Sign in

The exporter uses the Maccabi ID and password from the 1Password references in
`.env`, or from the item named by `MACCABI_OP_ITEM` (default `Maccabi`). A new sign-in ends your other Maccabi
sessions. Before it reads 1Password it says so, since 1Password may ask you to allow the CLI in its own window;
it waits up to two minutes for that, and a refusal is reported with 1Password's own reason. Ctrl-C works while it
waits. [1Password setup](../CONTRIBUTING.md#1password-setup)

#### With a browser

By default the exporter opens Chrome, Chromium or Edge. Use `CHROME_PATH` to choose the executable. It reuses
an active session from `~/.hrem-live-profile` (or the path set by `LIVE_PROFILE`). If the session has ended,
it signs in with the password.

#### Without a browser

```sh
npm run export -- --no-browser
npm run export -- --no-browser --all
npm run export -- --no-browser --sms
npm run export -- --no-browser --sms --phone 2
```

With `--no-browser`, the sign-in and all requests run in Node. The default is password sign-in with the same
credentials as the browser mode. With `--sms`, the exporter uses only the Maccabi ID (`MACCABI_USERNAME` or
the 1Password item's username). Maccabi texts a code and the terminal prompts for it with input hidden. So `--sms`
needs a terminal on stdin: from a pipe, a schedule or `</dev/null` it is refused (status 2) before the sign-in, when
no code has been sent.
If several numbers can receive the code, use `--phone N` with the number shown in the terminal's list.
[Maccabi's SMS messages](sms.md)

The exporter submits each password or code once. An empty password or a code that is not six digits is caught
before submission. The no-browser session lasts an hour from sign-in.
[maccabi-health authentication notes](https://github.com/orenyomtov/maccabi-health/blob/main/docs/AUTH.md) ·
[Session lifetime research](https://github.com/orenyomtov/maccabi-health/blob/main/docs/research/SESSION-LIFETIME.md)

### Rerun an export

Use `--refresh` to update a previous export on any date. Pass the export folder itself, including its generated
`README.md`. It can come from the CLI or an extracted extension ZIP with the current file layout.

```sh
npm run export -- --refresh ~/health/maccabi-export-2026-12-01
npm run export -- --all --refresh ~/health/maccabi-export-2026-12-01
```

Use the same Maccabi account that made the export. The CLI reads the member from the saved profile, or else the
test list, and rejects a mismatch. A folder with neither is refused before sign-in, since nothing in it says whose
records it holds. Section selection works as usual. The default refreshes test results and lab
histories, and `--all` checks every section the CLI collects.

The collector checks Maccabi again and rewrites record JSON only when its content changes. It reuses documents
already present and remembers duplicate-document paths in `.export-state.json`. For test results, it fetches
the list and individual test details again, skips existing PDFs, and refreshes histories when the associated
result data changes or the history file is missing. Records no longer returned by Maccabi stay in the folder.
The generated root files reflect the refresh and retain error entries for sections it skipped.

Without `--refresh`, the export folder follows the current date. A rerun with the same output parent on the
same day reuses that day's folder, and says so before it signs in.

If a run stops mid-collection, for example after a session ends, it keeps the files already collected and
writes the root files with the stop recorded under the affected step in `export-errors.json`, and prints the
command that picks up from there: a `--refresh` of that folder with the same sections and sign-in.
The terminal summary reports new, updated and unchanged record and document files, and names the folders of the
updated ones. A file counts as updated only when its content changed: fields that move with every sign-in (signed
links and hashes, the last visit, the doctors' encrypted ids, the next assignment date's time of day) and those
counted from today (a letter's "today" or "yesterday", a prescription's days left to buy it) are not compared,
so a rerun minutes later reports every file unchanged unless Maccabi added or changed a record. It also
reports problems from this run separately from problems kept from earlier runs.

While a section works through a long list (73 lab histories, say), the progress prints its count every five
seconds, and a no-browser sign-in says when it starts, so the run is never quiet for long.

Ctrl-C during the collection stops it the same way: at the next request or wait, the run writes the root files
for what it has, records the interruption in `export-errors.json`, and prints the same `--refresh` command. A second
Ctrl-C, or saving that takes longer than ten seconds, quits without updating the root files. Every file is
written whole, so nothing is left half-written either way. Before the collection starts, Ctrl-C quits at once,
and a sign-in that fails leaves no empty export folder behind.

## Output and exit status

The scripts follow the [Command Line Interface Guidelines](https://clig.dev/) on output, errors and exit statuses.
What each is for goes to stdout; progress, warnings, errors and the sign-in's messages go to stderr.

| Script | stdout | stderr |
| --- | --- | --- |
| export | The export folder's path, one line, when the run ends; with `--json -`, the JSON instead | Progress, the summary, the resume command |
| live | The report: files by folder, timings, how the run ended | Progress |
| drift | The report, also saved in `.cache/drift/` | Progress |
| endpoints | The list of calls, then the account of `endpoints.json` | Progress |
| discover-login | The request shapes | Progress |

In live, drift and endpoints, `--json -` gives stdout to the JSON and moves the report to stderr; add `-q` to drop the
report too.

Every script exits with the same statuses (`EXIT` in `scripts/cli-args.mjs`):

| Status | Meaning | Export | Drift | Endpoints |
| --- | --- | --- | --- | --- |
| 0 | Done | Complete | Nothing differs | Every mapped request is still in the code |
| 1 | Failed or stopped | Files collected so far are kept | Could not check: the sign-in, the credentials, a stopped run | The scan failed |
| 2 | The command line was refused. Nothing ran | | | |
| 3 | Done, with findings | Problems listed in `export-errors.json` | Something differs | A mapped request is gone, or called another way |
| 130, 143 | Stopped by Ctrl-C or SIGTERM | Files collected so far are kept | | |

The live run exits 0 when the run ended as asked and 1 otherwise. The scheduled drift check's updater exits 0 when
no check was due and 1 when it could not update the checkout.

The options they share mean the same in each:

| Option | export | live | drift | endpoints | discover-login |
| --- | --- | --- | --- | --- | --- |
| `-q`, `--quiet`: no progress | ✓ | ✓ | ✓ | ✓ | ✓ |
| `-d`, `--debug`: the full error behind a failure | ✓ | ✓ | ✓ | ✓ | ✓ |
| `--timeout SECONDS`: the wait for one answer from Maccabi | ✓ | | ✓ | | |
| `--json FILE`: the outcome as JSON, `-` for stdout | ✓ | ✓ | ✓ | ✓ | |
| `--keep-browser`, `--keep`: leave the browser open | ✓ | ✓ | | ✓ | |

The live run has no `--timeout`: its requests are the extension's, with the extension's own. The endpoint scan's
wait is for a script file rather than an answer, so it has its own name, `--file-timeout`.

An option a script does not know, or a value it cannot use (a step, a schedule, a folder), is refused before it
signs in. A mistyped name is refused with the one it was likely meant to be, a slip of case included, or with the
list. Errors start with `Error:`.

The options go after `--`, as `npm run export -- --all`. Without it, npm takes them as its own settings and passes
the script nothing, so `npm run export --all` would run the default export. Every script spots that (npm leaves
each such option in an `npm_config_<name>` variable) and refuses the command line instead.

Ctrl-C or SIGTERM stops a script with 130 or 143. Most stop at once; the export first saves what it collected
(see [Rerun an export](#rerun-an-export)), and a second Ctrl-C quits at once. A script closes the browser it opened,
unless `--keep` asked to leave it, and the `rea` processes the endpoint scan started. The scheduled drift check's
updater passes a signal on to the check it runs. A prompt that needs someone at the terminal (live's "press Enter"
when the development build is not loaded) stops with what to do instead of waiting, when there is no terminal.

## From a script or an agent

- Read the exit status first: 0 done, 3 done with findings, 1 failed, 2 refused command line.
- Every script but discover-login gives its outcome as JSON with `--json -`; add `-q` so stderr carries only
  warnings and errors. The export's JSON counts problems by step; their text is in `export-errors.json`.
- After a stop, the export's JSON has the command that picks up from there in `resume`.
- Two modes wait for a person: `--sms` needs someone to type the code, and is refused with status 2 without a
  terminal on stdin, before any SMS is sent; `npm run live -- --export` waits up to ten minutes for someone to press
  Start in the popup. Use the password sign-in, and `npm run live` without `--export`.
- Run one command at a time: each sign-in ends the session of the one before.

The examples read the JSON with [jq](https://jqlang.org/):

```sh
npm run -s export -- --no-browser -q --steps vaccinations --json - | jq '.outcome, .problems, .resume'
npm run -s drift -- --json - -q | jq '.outcome, .differences'
```

## How the export works

The exporter bundles the shared collector into `dist-cli/`. Browser mode sends requests from the Maccabi
page using the same functions as the extension. [Browser transport and folder sink](../scripts/headless-lib.mjs) ·
[Synthetic browser-mode test](../test/headless.test.ts)

Node mode follows Maccabi's SAML handoff with a cookie jar, following the flow documented by
[maccabi-health](sources.md#maccabi-health). It uses the portal's navigation session to load the legacy summary
page when a step needs it. Its requests, including sign-in and redirect hops, go through one queue and are
spaced by `PACE_MS` after the preceding response. The script shares the collector's signed-out markers, origins
and legacy page. [Node session](../scripts/maccabi-session.mjs) ·
[Script requests](endpoints/scripts-endpoints.json) · [Synthetic session tests](../test/session.test.ts)

