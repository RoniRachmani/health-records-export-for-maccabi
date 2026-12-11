# Terminal export

`npm run export` is an internal tool for checking the collector on your own Maccabi account. It runs without the
extension and writes the files a popup ZIP would contain directly to a folder.
[Contributor ground rules](../CONTRIBUTING.md#ground-rules)

Run `npm run export -- --help` for options and examples. Help exits before signing in or creating an export.
[Example terminal output (PNG)](images/cli-help.png)

## Export test results and lab histories

From a repository checkout, install the dependencies with `npm install` and run:

```sh
npm run export
```

The default export collects test results and lab histories. The CLI never orders a medical file, so it never
triggers the medical-file SMS.

## Choose sections and an output folder

```sh
npm run export -- --all
npm run export -- --steps visits,referrals
npm run export -- --out ~/health
```

| Option | What it does |
| --- | --- |
| `--all` | Runs every collection step, including downloading a medical file if one is already available on Maccabi Online. |
| `--steps visits,referrals` | Runs the named steps in the collector's order and includes their prerequisites. For example, vaccinations also collect the member profile for the birth date. `--help` lists the step names, and a mistyped one is refused with the name it was likely meant to be (a slip of case included), or with the list. The progress names the prerequisites it added. |
| `--out ~/health` | Writes under `~/health` instead of the current directory. |
| `--refresh DIR` | Updates an existing export folder at that exact path. Cannot be combined with `--out`. |
| `--keep-browser` (also `--keep`) | Leaves the browser open after the command exits, when running with a browser, Ctrl-C included. |
| `--timeout SECONDS` | Gives up on one Maccabi answer after that many seconds. The default, 600, is the time the extension gives a request. |
| `-q`, `--quiet` | Prints no progress: only errors, warnings and prompts (the SMS code, the phone list) reach stderr. |
| `-d`, `--debug` | Prints the full error behind a failure to stderr. It can include details from your records, so it is off unless asked for. |
| `--version` | Prints the repository's version and exits. |

The output folder is named `maccabi-export-YYYY-MM-DD` using the date in Israel. It includes `README.md`,
`CLAUDE.md`, `AGENTS.md` and `export-errors.json`. The README lists the sections the run left out.
Choose one of `--all` and `--steps` when changing the default section selection.

## Sign in

Use Node.js 22.12 or newer. The exporter uses the Maccabi ID and password from the 1Password references in
`.env`, or from the item named by `MACCABI_OP_ITEM` (default `Maccabi`). A new sign-in ends your other Maccabi
sessions. Before it reads 1Password it says so, since 1Password may ask you to allow the CLI in its own window;
it waits up to two minutes for that, and a refusal is reported with 1Password's own reason. Ctrl-C works while it
waits. [1Password setup](../CONTRIBUTING.md#1password-setup)

### With a browser

By default the exporter opens Chrome, Chromium or Edge. Use `CHROME_PATH` to choose the executable. It reuses
an active session from `~/.hrem-live-profile` (or the path set by `LIVE_PROFILE`). If the session has ended,
it signs in with the password.

### Without a browser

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

## Rerun an export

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
updated ones. A rerun minutes later still updates a few files in `profile/` and `my-doctor/`: their answers carry
fields that move with every sign-in (the last visit, the doctor list's ids, the next assignment date). It also
reports problems from this run separately from problems kept from earlier runs.

While a section works through a long list (73 lab histories, say), the progress prints its count every five
seconds, and a no-browser sign-in says when it starts, so the run is never quiet for long.

Ctrl-C during the collection stops it the same way: at the next request or wait, the run writes the root files
for what it has, records the interruption in `export-errors.json`, and a rerun picks up from there. A second
Ctrl-C, or saving that takes longer than ten seconds, quits without updating the root files. Every file is
written whole, so nothing is left half-written either way. Before the collection starts, Ctrl-C quits at once,
and a sign-in that fails leaves no empty export folder behind.

## Output and exit status

The scripts follow the [Command Line Interface Guidelines](https://clig.dev/) on output, errors and exit statuses.
Progress and errors go to stderr. When the run ends, stdout gets one line, the export folder's path, so a script
can use it: `open "$(npm run -s export)"`.

| Status | Meaning |
| --- | --- |
| 0 | Complete. |
| 1 | Stopped or failed. Files collected so far are kept. |
| 2 | The command line was refused (an unknown option or step, a missing value, a conflict). Nothing ran. |
| 3 | Complete, with collection problems listed in `export-errors.json`. |
| 130 | Interrupted with Ctrl-C (143 for SIGTERM). Files collected so far are kept. |

The options go after `--`, as `npm run export -- --all`: without it npm takes them as its own settings and passes
the script nothing, so `npm run export --all` would run the default export. Every script spots that (npm leaves
each such option in an `npm_config_<name>` variable) and refuses the command line instead, with the same status as
any other refused one.

The other terminal scripts (`npm run live`, `npm run drift`, `npm run endpoints`, `scripts/discover-login.mjs`) read their options the same
way: each has `--help`, which leads with examples and lists its exit statuses, and `--version`, and an option it does not know or a value it cannot use (a step,
a schedule, a folder) is refused before it signs in. Errors go to stderr and start with `Error:`. Every one of them
exits with the same statuses (`EXIT` in `scripts/cli-args.mjs`), so a script or an agent reads them alike:

| Status | Every script |
| --- | --- |
| 0 | Done: the export complete, nothing differs, every mapped request still in the code, the live run ended as asked. |
| 1 | Failed or stopped: the sign-in, the browser, a run that stopped, a drift check that could not check. |
| 2 | The command line was refused. Nothing ran. |
| 3 | Done, with findings: collection problems (export), differences (drift), a mapped request gone or called another way (endpoints). |
| 130, 143 | Stopped with Ctrl-C or SIGTERM. |

The scheduled drift check's updater adds 0 for "no check was due" and 1 for a checkout it could not update. Ctrl-C or SIGTERM stops them
at once with 130 or 143, and closes the browser they opened unless `--keep` (or `--keep-browser`) asked to leave it,
and the `rea` processes the endpoint scan started.
Each writes what it is for to stdout and its progress, warnings and errors to stderr: the drift check's report, the
endpoint scan's list (or with `--json -` its JSON, the list then going to stderr), the live run's report and
discover-login's request shapes. The sign-in's own messages go to stderr in all of them, and so does the live run's
progress. The options they share mean the same in each: `-q` leaves the progress out, `-d` (`--debug`) prints the full
error behind a failure, `--timeout SECONDS` sets the wait for one answer (one script file, in the endpoint scan), and
`--json FILE` (the drift check, the live run, the endpoint scan) also writes the outcome as JSON, with `-` for stdout,
the report then going to stderr, or with `-q` as well nowhere: what an agent or a pipe reads. The live run has no
`--timeout`: its requests are the extension's, with the extension's own. The scheduled drift check's updater passes a signal on to the check it runs.
A prompt that needs someone at the terminal (live's "press Enter" when the development build is not loaded) stops
with what to do instead of waiting, when there is no terminal.

## How it works

The exporter bundles the shared collector into `dist-cli/`. Browser mode sends requests from the Maccabi
page using the same functions as the extension. [Browser transport and folder sink](../scripts/headless-lib.mjs) ·
[Synthetic browser-mode test](../test/headless.test.ts)

Node mode follows Maccabi's SAML handoff with a cookie jar, following the flow documented by
[maccabi-health](sources.md#maccabi-health). It uses the portal's navigation session to load the legacy summary
page when a step needs it. Its requests, including sign-in and redirect hops, go through one queue and are
spaced by `PACE_MS` after the preceding response. The script shares the collector's signed-out markers, origins
and legacy page. [Node session](../scripts/maccabi-session.mjs) ·
[Script requests](endpoints/scripts-endpoints.json) · [Synthetic session tests](../test/session.test.ts)

For checking the development extension against your own account, see
[the live run](../CONTRIBUTING.md#a-live-run-from-the-terminal). For checking whether Maccabi's endpoints
have changed, see [the weekly drift check](../CONTRIBUTING.md#a-weekly-drift-check).
