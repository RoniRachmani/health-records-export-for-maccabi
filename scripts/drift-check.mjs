// The weekly drift check: has Maccabi Online changed in a way that could break the export? Signs in with no
// browser, as `npm run export -- --no-browser` does, runs every section of the collector, never ordering, and keeps
// nothing it collected; records the field names and types of every answer and compares them with
// docs/endpoints/shapes.json; reads the site's feature flags and compares them with the last check's; reads the
// site's front-end scripts, as `npm run endpoints` does, for the requests the export makes; and writes a short report
// of what differs.
//
// Its options are in HELP below (npm run drift -- --help).
//
// It exits with the statuses every terminal script shares (EXIT in cli-args.mjs): 0 when nothing differs, 3 when
// something does, 1 when it could not check (a sign-in that failed, the credentials out of reach, a run that
// stopped), 2 when its command line was refused, and 130 or 143 when Ctrl-C or SIGTERM stopped it (with a
// notification under --notify). What counts as a difference is in driftReport (drift-lib.mjs). It
// never writes shapes.json: what moved is for a person to read, then accept with `npm run live -- --shapes` and a
// change to the fake site or the collector. It keeps no record: the run's sink holds JSON in memory and documents
// as digests, and the scan's scripts are held in memory too. The report names endpoints, fields, steps, folders,
// statuses and counts, never a value, and a line of the report with Hebrew or a long number in it is left out (but a
// changed feature flag's, which names the site's own setting, unless it holds the member's id).
//
// Like the no-browser export, it signs in once with the password from .env or 1Password, never resubmits it, and
// so ends the member's other Maccabi sessions; every request goes through MaccabiSession.request's one queue, paced
// core.PACE_MS apart, and the ones it sends itself are in docs/endpoints/scripts-endpoints.json.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { closest, commandLine, EXIT, exitOnSignal, UsageError } from './cli-args.mjs';
import { loadCore } from './cli-core.mjs';
import { LABEL, countingTransport, driftJson, driftReport, featureFlags, launchAgent, memorySink, missingFields, pageScripts, problemKey, readScripts, runSteps, safeToWrite, scanFindings, sessionGet, withoutUnsafeLines } from './drift-lib.mjs';
import { parseDue, parseSchedule, whenDue } from './drift-due.mjs';
import { DEFAULT_TIMEOUT_S, seconds, STEP_LIST, STEP_NAMES } from './headless-console.mjs';
import { credentials } from './maccabi-browser.mjs';
import { MaccabiSession } from './maccabi-session.mjs';
import { root, sleep } from './stage.mjs';

const HELP = `Usage: npm run drift -- [options]

Checks whether Maccabi Online has changed in a way that could break the
export: signs in without a browser, runs every section without ordering or
keeping anything, and compares the answers' shapes, the site's feature flags
and its scripts with what docs/endpoints/ has. The report goes to
.cache/drift/latest.md, with a dated copy beside it, and to stdout; progress
and errors go to stderr. A check of some steps (--steps) writes
.cache/drift/partial-DATE.md instead, and leaves the last whole check's report
and state alone. Signing in ends your other Maccabi Online sessions.

Examples
  npm run drift
  npm run drift -- --steps visits,referrals --no-scan
  npm run drift -- --install --day tue --time 03:30
  npm run drift -- --uninstall

The check
  --notify             Also show a macOS notification with the outcome.
  --steps STEP[,STEP…] Only those steps and the steps they read from: a try-out,
                       kept apart from the whole checks.
  --no-scan            Leave out the scan of the site's scripts.
  --timeout SECONDS    Give up on one Maccabi answer after SECONDS.
                       Default ${DEFAULT_TIMEOUT_S} (ten minutes).
  --json FILE          Also write the outcome and its differences to FILE as
                       JSON. With -, the JSON goes to stdout and the report to
                       stderr.
  -q, --quiet          Print no progress: the report, errors and warnings only.
                       With --json -, leave the report out too.
  -d, --debug          Print the full error behind a failure to stderr.
                       It can include details from your records.

Running it on a schedule (launchd)
  --install --day DAY --time HH:MM
                       Run it every DAY (mon … sun, or daily) at HH:MM from
                       this checkout, with --notify, and at login when that
                       run was missed.
  --repo DIR           With --install: run it from the checkout at DIR.
  --update             With --install: run scripts/drift-update.mjs, which first
                       brings that checkout to GitHub's main.
  --uninstall          Stop the scheduled check.
  --due DAY@HH:MM      What the scheduled agent passes: run only when no check
                       has begun since that time.

  -h, --help           Show this help, then exit.
  --version            Print the version, then exit.

Steps, in run order
${STEP_LIST}

Exit status
  0    Nothing differs.
  1    Could not check (sign-in failed, or the run stopped).
  2    The command line was refused. Nothing ran.
  3    Something differs.
  130  Stopped with Ctrl-C (143 for SIGTERM).
`;

const values = commandLine(process.argv.slice(2), {
  notify: { type: 'boolean' }, steps: { type: 'string' }, 'no-scan': { type: 'boolean' },
  install: { type: 'boolean' }, uninstall: { type: 'boolean' }, day: { type: 'string' }, time: { type: 'string' },
  repo: { type: 'string' }, update: { type: 'boolean' }, due: { type: 'string' }, timeout: { type: 'string' },
  quiet: { type: 'boolean', short: 'q' }, debug: { type: 'boolean', short: 'd' }, json: { type: 'string' },
}, { help: HELP, command: 'npm run drift --' }, (v) => {
  if (v.install && v.uninstall) throw new UsageError('Choose either --install or --uninstall.');
  for (const name of ['day', 'time', 'repo', 'update']) {
    if (v[name] !== undefined && !v.install) throw new UsageError(`--${name} only goes with --install.`);
  }
  if ((v.install || v.uninstall) && (v.steps !== undefined || v['no-scan'] || v.due !== undefined || v.timeout !== undefined || v.quiet || v.json !== undefined)) {
    throw new UsageError('--steps, --no-scan, --due, --timeout, --json and --quiet are for a check, not for --install or --uninstall.');
  }
  if (v.json === '') throw new UsageError('--json requires a path, or - for stdout.');
  if (v.timeout !== undefined) seconds('--timeout', String(v.timeout));
  if (v.install && (v.day === undefined || v.time === undefined)) {
    throw new UsageError('--install takes a day (or daily) and a time: --install --day tue --time 03:30');
  }
  try {
    if (v.install) parseSchedule(String(v.day), String(v.time));
    if (v.due !== undefined) parseDue(String(v.due));
  } catch (e) {
    throw new UsageError(/** @type {Error} */ (e).message);
  }
  if (v.repo !== undefined && !existsSync(join(resolve(String(v.repo)), 'package.json'))) {
    throw new UsageError('--repo takes a checkout of this repository: ' + resolve(String(v.repo)) + ' has no package.json.');
  }
  const steps = v.steps === undefined ? undefined : String(v.steps).split(',').map((s) => s.trim());
  if (steps?.some((s) => !s)) throw new UsageError('--steps requires comma-separated step names, for example visits,referrals.');
  for (const s of steps ?? []) {
    if (STEP_NAMES.includes(s)) continue;
    const near = closest(s, STEP_NAMES);
    throw new UsageError(`Unknown step ${JSON.stringify(s)}.` + (near ? ` Did you mean ${near}?` : ' Steps: ' + STEP_NAMES.join(', ') + '.'));
  }
  return v;
});
const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => Boolean(values[name.replace(/^--/, '')]);
const option = (/** @type {string} */ name) => /** @type {string | undefined} */ (values[name.replace(/^--/, '')]);
const OUT = join(root, '.cache', 'drift');
/**
 * A check of some steps is a try-out: its report goes beside the whole checks' as partial-DATE.md, and it leaves
 * latest.md, the dated report, shapes-seen.json and state.json (what the next whole check compares with) alone.
 */
const PARTIAL = values.steps !== undefined;
const JSON_TO = /** @type {string | undefined} */ (values.json);
const TIMEOUT_MS = (values.timeout === undefined ? DEFAULT_TIMEOUT_S : Number(values.timeout)) * 1000;
/** Progress, on stderr with the errors, so stdout is the report alone; --quiet leaves it out. */
const progress = (/** @type {string} */ line) => {
  if (!flag('--quiet')) console.error(line);
};
/** With --debug, the error behind a failure. Only when asked: Maccabi's own messages can name the member. @param {unknown} e */
const debugDetail = (e) => {
  if (flag('--debug')) console.error(String((/** @type {any} */ (e))?.stack || e));
};
const PLIST = join(homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
/** The site's feature flags (docs/endpoints/scripts-endpoints.json), {mid} filled in only when it is sent. */
const FEATURES = '/sonline/MainAppAPI/webapi/mac/v1/members/0/{mid}/features';
/** Past Maccabi's hour, a run is stuck rather than slow: it reports so and ends. */
const WATCHDOG_MS = 80 * 60_000;

/** What a refused sign-in means; any other code is printed as it is. Nothing is retried. */
const SIGN_IN_SAYS = {
  PASSWORD_REJECTED: 'Maccabi refused the password. It was not retried; check MACCABI_PASSWORD (or the 1Password item).',
  LOGIN_BLOCKED: 'Maccabi has blocked signing in to this account for now. Sign in on the website to see why.',
  LOGIN_NOT_AVAILABLE: 'Maccabi does not offer this account an online sign-in.',
  LOGIN_PAGE_CHANGED: 'the login page has changed: it no longer carries the originJWT the sign-in starts from.',
  AUTH_RESPONSE_CHANGED: 'the sign-in service answered in a shape the script does not know.',
  SAML_RESPONSE_CHANGED: 'the SAML handoff answered in a shape the script does not know.',
  BOOTSTRAP_CHANGED: 'the portal\'s token bootstrap answered in a shape the script does not know.',
};

function notify(title, text) {
  const q = (/** @type {string} */ s) => '"' + s.replace(/["\\]/g, '') + '"';
  try {
    execFileSync('osascript', ['-e', `display notification ${q(text)} with title ${q(title)}`], { timeout: 10_000 });
  } catch { /* not on a Mac, or no session to show it in: the report is still there */ }
}

function schedule() {
  if (flag('--uninstall')) {
    try {
      execFileSync('launchctl', ['bootout', `gui/${process.getuid?.()}`, PLIST], { stdio: 'ignore' });
    } catch { /* not loaded */ }
    rmSync(PLIST, { force: true });
    console.log('The scheduled drift check is off (' + PLIST + ' removed).');
    return;
  }
  const day = option('--day');
  const time = option('--time');
  if (!day || !time) throw new Error('--install takes a day (or daily) and a time: --install --day tue --time 03:30');
  // The checkout the agent runs in: this one, or one that lasts longer than a worktree (--repo, the main checkout).
  const repo = resolve(option('--repo') || root);
  if (!existsSync(join(repo, 'package.json'))) throw new Error('--repo takes a checkout of this repository: ' + repo + ' has no package.json.');
  const out = join(repo, '.cache', 'drift');
  mkdirSync(out, { recursive: true });
  const plist = launchAgent({
    node: process.execPath, script: join(repo, 'scripts', flag('--update') ? 'drift-update.mjs' : 'drift-check.mjs'), cwd: repo, log: join(out, 'launchd.log'), day, time,
    path: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
  });
  mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
  try {
    execFileSync('launchctl', ['bootout', `gui/${process.getuid?.()}`, PLIST], { stdio: 'ignore' });
  } catch { /* not loaded yet */ }
  writeFileSync(PLIST, plist);
  execFileSync('launchctl', ['bootstrap', `gui/${process.getuid?.()}`, PLIST]);
  const every = day.toLowerCase() === 'daily' ? 'every day' : 'every ' + day;
  console.log(`The drift check runs ${every} at ${time} from ${repo} (and at login when the last scheduled run was missed)` +
    (flag('--update') ? ', bringing it to GitHub\'s main first.' : '.'));
  if (!existsSync(join(repo, 'scripts', 'drift-check.mjs'))) console.log('That checkout has no scripts/drift-check.mjs yet: the runs fail, in the log, until it does.');
  console.log('Its output goes to ' + join(out, 'launchd.log') + '; turn it off with npm run drift -- --uninstall.');
}

async function check() {
  const started = Date.now();
  // The day in Israel, as the export and the medical file are dated: a night run is still the day it began there.
  const date = new Date(started).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  mkdirSync(OUT, { recursive: true });
  const read = (/** @type {string} */ f, /** @type {any} */ fallback) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'));
    } catch {
      return fallback;
    }
  };
  const before = read(join(OUT, 'state.json'), null);
  const known = read(join(root, 'docs', 'endpoints', 'shapes.json'), {});
  const maps = { endpoints: read(join(root, 'docs', 'endpoints', 'endpoints.json'), {}), baseline: read(join(root, 'docs', 'endpoints', 'scan-baseline.json'), {})['endpoints.json'] || [] };

  const core = await loadCore();
  const steps = stepsFor(core);
  /** @type {Parameters<typeof driftReport>[0]} */
  const r = {
    date, seconds: 0, requests: 0, stopped: null, signIn: null, drift: [], missing: [], endpoints: 0,
    problems: [], before, statuses: {}, counts: {}, scan: null, flags: null,
  };
  /** The signed-in member's id, once there is one: a changed flag's line holding it is still left out. */
  /** @type {string | null} */
  let mid = null;
  const finish = () => {
    r.seconds = (Date.now() - started) / 1000;
    const report = driftReport(r);
    const safe = withoutUnsafeLines(report.text, mid);
    if (safe.left) console.error(`${safe.left} line${safe.left > 1 ? 's' : ''} of the report held Hebrew or a long number, and ${safe.left > 1 ? 'were' : 'was'} left out.`);
    report.text = safe.text;
    // A try-out leaves state.json alone, so the report's last line, about what the next check compares with, is not true of it.
    if (PARTIAL) report.text = report.text.replace(/; the next check compares problems with this one\.\n$/, '. A check of some steps is not one the next check compares with.\n');
    const reportFile = join(OUT, PARTIAL ? `partial-${date}.md` : 'latest.md');
    writeFileSync(reportFile, report.text);
    if (!PARTIAL) {
      writeFileSync(join(OUT, date + '.md'), report.text);
      if (report.state) writeFileSync(join(OUT, 'state.json'), JSON.stringify(report.state, null, 2) + '\n');
    } else progress(`A check of some steps: the report is ${reportFile}; latest.md and state.json are still the last whole check's.`);
    // With --json -, stdout is the JSON alone: the report goes to stderr, or with --quiet nowhere but its file.
    if (JSON_TO !== '-') process.stdout.write(report.text);
    else if (!flag('--quiet')) process.stderr.write(report.text);
    const shown = relative(root, reportFile);
    const n = (report.text.match(/^\*\*(\d+) difference/m) || [])[1];
    if (flag('--notify')) {
      notify('Maccabi drift check', report.failed && !n ? `Could not check. See ${shown}` : n ? `${n} difference${n === '1' ? '' : 's'}. See ${shown}` : 'No differences.');
    }
    // A run that stopped also counts as a difference, but it is a check that could not finish: failed wins.
    const exit = report.failed ? EXIT.failed : report.differs ? EXIT.findings : EXIT.ok;
    if (JSON_TO) {
      const json = JSON.stringify(driftJson(report, r, { exit, partial: PARTIAL, reportFile: shown, mid }), null, 2) + '\n';
      if (JSON_TO === '-') process.stdout.write(json);
      else writeFileSync(resolve(JSON_TO), json);
    }
    return exit;
  };

  let creds;
  try {
    creds = await credentials();
  } catch {
    r.signIn = 'could not read the credentials. If .env holds 1Password references, the app must be unlocked; `npm run env` writes the values into .env instead.';
    return finish();
  }
  const m = new MaccabiSession({ core, sleep, timeoutMs: TIMEOUT_MS });
  progress('Signing in to Maccabi Online (about ten seconds)…');
  try {
    await m.beginSignIn(creds.username);
    await m.finishSignInWithPassword(creds.password);
  } catch (e) {
    // A request past its timeout rejects with the DOMException TimeoutError, whose legacy `code` is the number 23.
    const why = e?.name === 'TimeoutError'
      ? `Maccabi did not answer within ${TIMEOUT_MS / 1000} seconds. Nothing was resent; the next run signs in again.`
      : SIGN_IN_SAYS[e.code] || e.code || 'no answer from Maccabi';
    r.signIn = 'the sign-in failed: ' + why + (e.status ? ` (HTTP ${e.status})` : '');
    debugDetail(e);
    return finish();
  }
  progress('Signed in. The session ends on its own within the hour.');
  mid = m.mid ?? null;

  const scan = { files: new Map(), failed: new Map(), capped: false };
  const get = sessionGet(m);
  /** @type {string | null} */
  let scanError = null;
  /** Whether the legacy page's scripts were read: only when a step opened the page. */
  let legacyRead = false;
  if (!flag('--no-scan')) {
    try {
      const portal = await m.request('/sonline/');
      await readScripts(get, pageScripts(await portal.text(), portal.finalUrl), scan);
      progress(`Read ${scan.files.size} of the portal's script files.`);
    } catch (e) {
      scanError = 'the portal page did not open (' + (e.sessionEnded ? 'session ended' : 'no answer') + ')';
    }
  }

  /** @type {Record<string, Record<string, string[]>>} */
  const seen = {};
  const counting = countingTransport(m.transport(), core, m.mid);
  const transport = core.shapeTransport(counting, m.mid, (s) => { core.mergeShapes(seen, s); });

  // The site's feature flags, read once before the steps, past the shapes (whose shapes.json the collector's answers
  // fill): which download routes the site's own page takes, compared flag by flag with the last completed check.
  try {
    r.flags = featureFlags(await counting.fetch({
      url: FEATURES.split('{mid}').join(m.mid ?? ''),
      method: 'GET',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + m.session?.jwt },
    }));
  } catch (e) {
    r.flags = { error: e?.sessionEnded ? 'session ended' : 'no answer' };
  }
  const sink = memorySink(core);
  const deps = {
    transport,
    sink,
    html: core.domHtmlParser(new (await import('happy-dom')).Window().DOMParser),
    clock: { now: () => Date.now(), sleep },
    progress: () => {},
  };
  const collector = new core.Collector(deps, m.session);
  const done = await runSteps(core, {
    collector, ctx: core.newCtx(), sink, steps, log: progress,
    async primeLegacy() {
      const html = await m.primeLegacy();
      if (!flag('--no-scan') && !scanError) {
        await readScripts(get, pageScripts(html, core.SUMMARY_PAGE), scan);
        legacyRead = true;
        progress(`Read ${scan.files.size} script files, the legacy page's included.`);
      }
    },
    async backToPortal() {
      m.backToPortal();
      return m.bootstrap();
    },
  });

  r.stopped = done.stopped;
  r.problems = sink.problems.map(problemKey);
  r.statuses = counting.statuses;
  r.requests = Object.values(counting.statuses).reduce((a, s) => a + Object.values(s).reduce((x, y) => x + y, 0), 0) + scan.files.size + scan.failed.size;
  r.counts = sink.counts();
  r.drift = core.shapeDrift(known, seen);
  r.missing = missingFields(known, seen);
  r.endpoints = Object.keys(seen).length;
  // The shapes this run saw, for whoever reads the drift: field names and types only, like shapes.json.
  const shapes = JSON.stringify(core.sortedShapes(seen), null, 2) + '\n';
  if (safeToWrite(shapes)) writeFileSync(join(OUT, PARTIAL ? 'partial-shapes-seen.json' : 'shapes-seen.json'), shapes);
  if (scanError) r.scan = { error: scanError };
  else if (!flag('--no-scan')) {
    const why = {};
    for (const w of scan.failed.values()) why[w] = (why[w] || 0) + 1;
    r.scan = { ...scanFindings(scan.files, maps, before?.calls ?? null, { legacy: legacyRead }), read: scan.files.size, failed: why, capped: scan.capped };
  }
  return finish();
}

/** Every step, or the ones --steps names with what they read from, in the run's order. */
function stepsFor(core) {
  const asked = option('--steps')?.split(',').map((s) => s.trim()).filter(Boolean);
  if (!asked) return core.STEP_ORDER;
  for (const s of asked) {
    if (core.STEP_ORDER.includes(s)) continue;
    const near = closest(s, core.STEP_ORDER);
    throw new Error('No such step: ' + s + '.' + (near ? ` Did you mean ${near}?` : '') + ' Steps: ' + core.STEP_ORDER.join(', '));
  }
  const needed = asked.flatMap((s) => core.STEP_NEEDS[s] || []);
  return core.STEP_ORDER.filter((s) => asked.includes(s) || needed.includes(s));
}

if (flag('--install') || flag('--uninstall')) {
  try {
    schedule();
  } catch (e) {
    console.error('Error: ' + e.message);
    debugDetail(e);
    process.exit(EXIT.failed);
  }
} else {
  // The agent installed without --update starts here, at login as well as weekly (drift-due.mjs).
  const due = whenDue(args, root);
  if (!due.run) {
    console.log(new Date().toISOString() + ' ' + due.why);
    process.exit(0);
  }
  exitOnSignal(() => {
    if (flag('--notify')) notify('Maccabi drift check', 'Stopped before it finished. See .cache/drift/launchd.log');
  });
  setTimeout(() => {
    console.error('Error: The drift check took longer than Maccabi\'s hour, and was stopped.');
    if (flag('--notify')) notify('Maccabi drift check', 'Could not check: it ran past the hour. See .cache/drift/launchd.log');
    process.exit(EXIT.failed);
  }, WATCHDOG_MS).unref();
  check().then(
    // stdout drained first, so a piped report or --json - arrives whole.
    (code) => {
      process.exitCode = code;
      process.stdout.write('', () => process.exit());
    },
    (e) => {
      console.error('Error: ' + e.message);
      debugDetail(e);
      if (flag('--notify')) notify('Maccabi drift check', 'Could not check. See .cache/drift/launchd.log');
      process.exit(EXIT.failed);
    },
  );
}
