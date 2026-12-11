// An export from the terminal, with no extension: the same collector the extension runs (src/core/),
// driven from Node against a browser this script opens and signs in to, writing the same folder the
// ZIP would hold. For working on the collector.
//
// Run npm run export -- --help for options, or see docs/cli.md for setup and reruns.
//
// Without a browser (--no-browser), the sign-in and the requests are scripts/maccabi-session.mjs: the
// SAML sign-in replayed over fetch with a cookie jar, as Oren Yomtov's maccabi-health first did, and the
// portal's own bootstrap for the API token. It needs no Chrome and no extension, and works wherever Node
// does -- a server, a container, a cron job. The ID number and the password come from .env or 1Password
// exactly as for the browser (credentials() in maccabi-browser.mjs, unchanged); with --sms only the ID
// number is read (idNumber()), and the code is asked for once and never stored. Every request it sends,
// the sign-in chain included, is paced like the extension's (core.PACE_MS, one at a time), and listed in
// docs/endpoints/scripts-endpoints.json.
//
// With a browser (the default), the browser and the sign-in are scripts/maccabi-browser.mjs: a real Chrome, Chromium or Edge with a
// profile outside the repo, so a live session is reused, and the username and password from 1Password
// references in .env, filled once. The requests themselves are sent from inside the Maccabi Online
// page, as the extension sends them from the tab: the site's bot protection accepts page requests, and
// the legacy /online/ services answer only a tab that has their page loaded. So the browser window is
// real and visible; nothing here is headless in the --headless sense, only in that no one has to click.
//
// What the extension's run does and this does not: order the medical file (the one request that changes
// anything on the account, and what makes Maccabi send an SMS), pause when the tab is hidden (the script
// keeps the window; leave it be), resume a run across sessions (a rerun into the same folder skips the
// files it already has, which is the same thing for an export that takes minutes), and build the ZIP (a
// folder is what the assistants open anyway; zip it yourself if you want one).
//
// HREM_FAKE_SITE=1 runs it against the test suite's fake Maccabi (fakeMaccabi in test/fakes.ts, with the
// real-sized lists of test/demoMember.ts) instead: a pretend sign-in and no network, made-up records written by the real collector, paced as a real run. It is for showing
// the export (docs/cli.md's recording), and for trying a change to this script without signing in.
//
// Nothing here prints a credential or a record: what it reports is step names, counts and problem lines,
// with the member id written as {mid} as the export's own files write it. The one exception is --debug, which
// prints a failure's own error, and says so in the help. Progress goes to stderr; stdout gets only the export
// folder's path at the end, so a script can take it. The exit statuses are EXIT in cli-args.mjs, every script's.
import { existsSync, mkdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commandLine } from './cli-args.mjs';
import { EXIT, EXPORT_ARGS, ExportMessage, exportChecks, HELP, phoneLabel, readSmsCode, terminalChecks } from './headless-console.mjs';

const options = commandLine(process.argv.slice(2), EXPORT_ARGS, { help: HELP, command: 'npm run export --' },
  (values) => terminalChecks(exportChecks(values), Boolean(process.stdin.isTTY)));

/** Errors, warnings and prompts, for the person at the terminal: stderr, so stdout is the folder's path alone. */
const say = (/** @type {string} */ line) => writeSync(2, line + '\n');
/** Progress, which --quiet leaves out. */
const progress = (/** @type {string} */ line) => {
  if (!options.quiet) say(line);
};

/** With --debug, the error behind a failure. It can carry record details, so only when asked. @param {unknown} error */
function debugDetail(error) {
  if (options.debug) say(String((/** @type {any} */ (error))?.stack || error));
}

// ---- --json ----------------------------------------------------------------------------------------

const startMs = Date.now();
/**
 * What --json writes, filled in as the run goes, for a script or an agent: the same facts the summary prints, and
 * nothing from the records (problems are counted by step; their text stays in export-errors.json).
 */
const result = {
  outcome: 'failed', exit: EXIT.failed, folder: /** @type {string | null} */ (null), refresh: Boolean(options.refresh),
  steps: /** @type {string[]} */ ([]),
  files: { added: 0, updated: 0, unchanged: 0, updatedIn: /** @type {Record<string, number>} */ ({}) },
  problems: { thisRun: 0, earlier: 0, byStep: /** @type {Record<string, number>} */ ({}), file: /** @type {string | null} */ (null) },
  resume: /** @type {string | null} */ (null),
  error: /** @type {string | null} */ (null),
  seconds: 0,
};
let jsonWritten = false;
/** Writes --json once, however the run ends: with -, to stdout in place of the folder's path. */
function writeJson(/** @type {string} */ outcome, /** @type {number} */ exit) {
  if (!options.json || jsonWritten) return;
  jsonWritten = true;
  Object.assign(result, { outcome, exit, seconds: Math.round((Date.now() - startMs) / 1000) });
  const json = JSON.stringify(result, null, 2) + '\n';
  try {
    if (options.json === '-') writeSync(1, json);
    else writeFileSync(resolve(options.json), json);
  } catch (e) {
    say('Error: could not write --json: ' + (/** @type {any} */ (e)?.code || 'unknown error') + '.');
  }
}

// ---- Ctrl-C ----------------------------------------------------------------------------------------

/**
 * Ctrl-C (or SIGTERM). Before the collection starts there is nothing to keep, so it quits at once. During it, the
 * first one stops the run at its next request or wait, and the run writes the root files for what it has, as it
 * does for any stop; a rerun skips what is kept. A second one, or saving that takes longer than SAVE_MS, quits
 * without them: every file is written whole (a .part renamed), so nothing is left half-written.
 */
const interrupt = new AbortController();
let collecting = false;
/** Which signal stopped the collection, for its exit status: 130 for Ctrl-C, 143 for SIGTERM. */
let interruptedBy = '';
const SAVE_MS = 10_000;
/** @param {NodeJS.Signals} signal */
function onSignal(signal) {
  const status = signal === 'SIGTERM' ? EXIT.terminated : EXIT.interrupted;
  if (!collecting || interrupt.signal.aborted) {
    say('\nStopped.');
    writeJson('interrupted', status);
    process.exit(status);
  }
  interruptedBy = signal;
  say('\nStopping, and saving what was collected. Press Ctrl-C again to quit at once.');
  interrupt.abort();
  setTimeout(() => {
    say('Saving took too long. Stopped without updating the root files.');
    writeJson('interrupted', status);
    process.exit(status);
  }, SAVE_MS).unref();
}
process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);

const [
  { loadCore, loadFakeSite },
  { folderSink, keepAlive, pageTransport, refreshFolder, sessionOf },
  { START, credentials, idNumber, MaccabiBrowserError, openBrowser, signIn },
  { MaccabiSession, SignInError, choosePhone },
  { root, sleep },
] = await Promise.all([
  import('./cli-core.mjs'),
  import('./headless-lib.mjs'),
  import('./maccabi-browser.mjs'),
  import('./maccabi-session.mjs'),
  import('./stage.mjs'),
]).catch((error) => {
  say('Error: ' + (error?.code === 'ERR_MODULE_NOT_FOUND'
    ? 'A dependency is missing. Run npm install.'
    : 'Could not load the exporter scripts.' + (options.debug ? '' : ' Rerun with --debug to see why.')));
  debugDetail(error);
  writeJson('failed', EXIT.failed);
  process.exit(EXIT.failed);
});

/** The site logs the tab out after ~6 min without a click; a mousedown every 2 min keeps it (see keepSessionAlive in tab.ts). A browser's timer: a Node session has no page to go idle, and its own requests reset the gateway's clock. */
const ALIVE_MS = 120_000;

// ---- the run --------------------------------------------------------------------------------------

/** How long a loaded legacy page is left to register itself in the server session before its services are called (as navigate in tab.ts). */
const SETTLE_MS = 1500;

/** Navigates and waits until the page has loaded at a matching path; the token is only issued and renewed on /sonline/. */
async function goTo(page, url, pathRe) {
  await page.navigate(url);
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const at = await page.probe('({ path: location.pathname, state: document.readyState })', null);
    if (at && pathRe.test(at.path) && at.state === 'complete') {
      await sleep(SETTLE_MS);
      return;
    }
  }
  throw new ExportMessage('Maccabi did not open the required page. Check the browser session before rerunning.');
}

/**
 * The browser as the run's driver: sign-in through the page, requests from the page, the page's own
 * idle-timer click, the legacy page loaded in the tab.
 */
async function browserDriver(core) {
  const page = await openBrowser({ startUrl: START, keep: options.keep }).catch((error) => {
    if (error instanceof MaccabiBrowserError) throw error;
    throw new ExportMessage('Could not start the browser. Close any browser window using the export profile and check CHROME_PATH.');
  });
  await sleep(2000);
  await signIn(page, { diagnostics: false });
  const session = await sessionOf(page, core);
  if (!session) throw new ExportMessage('Could not confirm the Maccabi Online session. Check the browser before rerunning.');
  progress('Signed in to Maccabi Online.');
  return {
    session,
    transport: pageTransport(page, core, options.timeoutMs),
    aliveMs: ALIVE_MS,
    keepAlive: () => keepAlive(page, core),
    primeLegacy: () => goTo(page, core.SUMMARY_PAGE, /^\/online\//i),
    async backToPortal() {
      await goTo(page, START, /^\/sonline\//i);
      return sessionOf(page, core);
    },
  };
}

/**
 * Node as the run's driver: the sign-in over fetch with the password, or with the ID number and an SMS
 * code (--sms), requests with the cookie jar and the bearer token, the legacy page fetched. No keep-alive:
 * the run's own requests are never further apart than the gateway's idle window (the longest wait inside
 * one is the collector's RATE_LIMIT_MAX_MS), and Maccabi's hour cannot be extended by anything.
 */
async function nodeDriver(core) {
  const m = new MaccabiSession({ core, sleep, timeoutMs: options.timeoutMs });
  if (!options.sms) {
    const creds = await credentials();
    progress('Signing in to Maccabi Online (about ten seconds)…');
    await m.beginSignIn(creds.username);
    await m.finishSignInWithPassword(creds.password);
    progress('Signed in with the password.');
  } else {
    const phones = await m.beginSignIn(await idNumber());
    /** @type {number | null} */
    let index = null;
    try {
      index = choosePhone(phones, options.phone);
    } catch (e) {
      if (e.code !== 'INVALID_PHONE_CHOICE') throw e;
    }
    if (index === null) {
      const eligible = phones.filter((entry) => entry.sms);
      if (!eligible.length) throw new SignInError('SMS_NOT_AVAILABLE');
      for (const entry of eligible) say(`  ${entry.index + 1}. ${phoneLabel(entry.number)}`);
      const reason = options.phone === undefined ? 'More than one phone can receive a code.' : 'That phone-list entry cannot receive a code.';
      throw new ExportMessage(reason + ' Rerun with --phone N using one of the entries above. No code was sent.');
    }
    await m.sendCode(index);
    say('Maccabi sent a code to your selected phone.');
    for (;;) {
      const code = (await readSmsCode('Enter the six-digit Maccabi code (input hidden): ')).replace(/\s+/g, '');
      try {
        await m.finishSignIn(code);
        break;
      } catch (e) {
        if (e.code !== 'INVALID_CODE_FORMAT') throw e;
        say('Enter all six digits. The code has not been submitted.');
      }
    }
    progress('Signed in with the SMS code.');
  }
  return {
    session: m.session,
    transport: m.transport(),
    primeLegacy: () => m.primeLegacy(),
    async backToPortal() {
      m.backToPortal();
      return m.bootstrap(); // a fresh token, as the tab gets one on returning to /sonline/
    },
  };
}

/** HREM_FAKE_SITE=1: the test suite's made-up member and site, answered in-process. */
const FAKE_SITE = process.env.HREM_FAKE_SITE === '1';

/** The fake site as the run's driver: a pretend sign-in that says so, and no page to change. */
async function fakeDriver() {
  const fakes = await loadFakeSite();
  progress('Signing in to the fake Maccabi Online…');
  await sleep(1000);
  const session = fakes.fakeSession();
  progress('Signed in as the made-up member.');
  return {
    session,
    transport: fakes.fakeTransport(fakes.demoMaccabi().routes),
    primeLegacy: async () => {},
    backToPortal: async () => session,
  };
}

/** The steps to run for what was asked (exportChecks has checked the names), in the run's order, with the steps they read from. */
function stepsFor(core) {
  if (options.all) return core.STEP_ORDER;
  const asked = options.steps;
  const needed = asked.flatMap((s) => core.STEP_NEEDS[s] || []).filter((s) => !asked.includes(s));
  return core.STEP_ORDER.filter((s) => asked.includes(s) || needed.includes(s));
}

async function main() {
  const core = await loadCore();
  const wanted = stepsFor(core);
  const legacy = wanted.filter((s) => core.LEGACY_STEPS.includes(s));
  const rest = wanted.filter((s) => !core.LEGACY_STEPS.includes(s));

  const dir = options.refresh ? resolve(options.refresh) : join(resolve(options.out), core.exportName(Date.now()));
  const checkMember = options.refresh ? refreshFolder(core, dir) : undefined;
  const action = options.refresh ? 'Refresh' : 'Export';
  const label = (/** @type {string} */ name) => (name === 'testResults' ? 'Test results and lab histories' : core.LABELS[name]);
  // The steps asked for, then the ones they read from, said as such: --steps vaccinations also runs profileAndDoctors.
  const added = options.all ? [] : wanted.filter((name) => !options.steps.includes(name));
  const selected = options.all ? 'All sections' : options.steps.map(label).join(', ')
    + (added.length ? `, with ${added.map((n) => label(n).replace(/^\w/, (c) => c.toLowerCase())).join(', ')}, which ${options.steps.length > 1 ? 'they need' : 'it needs'}` : '');
  progress(`${action} folder: ${dir}\nSections: ${selected}`);
  if (!options.refresh && existsSync(dir)) progress('That folder is already there: this run adds to it, and keeps the files it has.');
  progress(FAKE_SITE ? 'Using the test suite\'s fake Maccabi Online (HREM_FAKE_SITE): made-up records, nothing sent anywhere.'
    : `Connecting to Maccabi Online ${options.noBrowser ? 'without a browser' : 'in the browser'}…`);
  const driver = FAKE_SITE ? await fakeDriver() : options.noBrowser ? await nodeDriver(core) : await browserDriver(core);
  let session = driver.session;
  checkMember?.(session.mid);
  // Only once signed in, so a sign-in that fails leaves no empty folder behind.
  if (!options.refresh) mkdirSync(dir, { recursive: true });
  result.folder = dir;
  const sink = folderSink(core, dir, JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, Boolean(options.refresh));

  const startedAt = new Date().toISOString();
  let lastDetail = '';
  let lastCountAt = 0;
  const deps = {
    transport: interruptible(driver.transport, core),
    sink,
    html: core.domHtmlParser(await htmlParser(legacy.length > 0)),
    clock: { now: () => Date.now(), sleep: (/** @type {number} */ ms) => interruptibleSleep(ms, core) },
    // A line when a part starts, with what it found, then its count every PROGRESS_MS while it works through them,
    // so a long part (73 lab histories) is never a minute of silence.
    progress: (ev) => {
      if (!ev.detail) return;
      const detail = ev.detail[0].toUpperCase() + ev.detail.slice(1);
      if (ev.detail !== lastDetail) {
        lastDetail = ev.detail;
        lastCountAt = Date.now();
        progress('  ' + detail + (ev.items ? ` (${ev.items.total} found)` : ''));
      } else if (ev.items && ev.items.done < ev.items.total && Date.now() - lastCountAt >= PROGRESS_MS) {
        lastCountAt = Date.now();
        progress(`  ${detail}: ${ev.items.done} of ${ev.items.total}`);
      }
    },
  };
  const c = new core.Collector(deps, session);
  const ctx = core.newCtx();
  // The page's idle timer is the browser driver's to hold off; the Node driver has none.
  const alive = driver.keepAlive ? setInterval(() => driver.keepAlive(), driver.aliveMs) : null;

  const ran = [];
  // The step a failure is filed under: the one running, or the one a page change was for.
  let current = '';
  let stopped = false;
  const run = async (name) => {
    const t = Date.now();
    const before = sink.problems.length;
    lastDetail = '';
    progress('Collecting ' + core.LABELS[name].toLowerCase() + '…');
    current = name;
    ran.push(name);
    sink.setStep(name);
    await core.runStep(c, ctx, name);
    const filed = sink.problems.length - before;
    const result = filed ? `Finished with ${filed} problem${filed === 1 ? '' : 's'}` : 'Finished';
    progress(`  ${result} in ${((Date.now() - t) / 1000).toFixed(1)} s.`);
  };
  collecting = true;
  try {
    if (legacy.length) {
      // The legacy services answer only after a /online/ page has loaded in the session, and the requests go from it.
      current = legacy[0];
      // Page changes are no requests of the collector's: Ctrl-C cuts their wait short here instead.
      await Promise.race([driver.primeLegacy(), cancelled(core)]);
      for (const name of legacy) await run(name);
      current = rest[0] || '';
      session = (await Promise.race([driver.backToPortal(), cancelled(core)])) || session;
      c.session = session;
    }
    for (const name of rest) await run(name);
  } catch (e) {
    // Whatever stopped the run (an ended session, a 429, a page that would not open) is a problem of the step
    // it stopped in, so the folder's README and export-errors.json say the step failed, and the files it did
    // collect are kept and described. The steps after it never ran: the README says they were not collected.
    // A stop asked for with Ctrl-C is no error, and onSignal has already said what happens next.
    if (!e?.cancelled) {
      result.error = failureMessage(e);
      say('Error: ' + failureMessage(e));
      debugDetail(e);
    }
    if (current && !ran.includes(current)) ran.push(current);
    sink.setStep(current);
    await c.problem(current || 'run', e?.cancelled ? 'interrupted from the terminal' : e.message);
    stopped = true;
  } finally {
    if (alive) clearInterval(alive);
  }

  const { changes, errors, retainedProblems } = sink.writeRootFiles(startedAt, ran);
  const wasInterrupted = interrupt.signal.aborted;
  const outcome = wasInterrupted ? 'interrupted. Partial results saved.' : stopped ? 'stopped. Partial results saved.' :
    sink.problems.length ? 'completed with problems.' : 'complete.';
  process.exitCode = wasInterrupted ? (interruptedBy === 'SIGTERM' ? EXIT.terminated : EXIT.interrupted)
    : stopped ? EXIT.failed : sink.problems.length ? EXIT.findings : EXIT.ok;
  progress(`\n${action} ${outcome}`);
  // Which folders changed, not only how many files: the profile and my-doctor answers carry a field or two that move
  // with every sign-in (the last visit, the next assignment date), so "updated" alone reads as changed records.
  const where = Object.entries(changes.updatedIn).map(([folder, n]) => `${folder} ${n}`).join(', ');
  progress(`Record and document files: ${changes.added} new, ${changes.updated} updated${where ? ` (${where})` : ''}, ${changes.existing} existing left unchanged.`);
  if (errors.length) {
    say(`Problems: ${sink.problems.length} this run, ${retainedProblems} from earlier runs. See ${core.EXPORT_ERRORS} in the export folder.`);
  }
  // A run cut short says how to finish it: a refresh of the same folder skips what it has. A plain rerun would
  // start a new dated folder on another day.
  if (wasInterrupted || stopped) say(`To pick up where it stopped: ${resumeCommand(dir)}`);
  /** @type {Record<string, number>} */
  const byStep = {};
  for (const p of sink.problems) byStep[p.step || 'run'] = (byStep[p.step || 'run'] || 0) + 1;
  Object.assign(result, {
    folder: dir, steps: ran,
    files: { added: changes.added, updated: changes.updated, unchanged: changes.existing, updatedIn: changes.updatedIn },
    problems: { thisRun: sink.problems.length, earlier: retainedProblems, byStep, file: errors.length ? join(dir, core.EXPORT_ERRORS) : null },
    resume: wasInterrupted || stopped ? resumeCommand(dir) : null,
  });
  const exit = /** @type {number} */ (process.exitCode);
  writeJson(wasInterrupted ? 'interrupted' : stopped ? 'stopped' : sink.problems.length ? 'problems' : 'complete', exit);
  // The one line on stdout: where the export is, for a script or `open "$(npm run -s export)"`. With --json -, the
  // JSON has it instead, so stdout parses.
  if (options.json !== '-') writeSync(1, dir + '\n');
}

/** How often a long part's count is printed while it works. */
const PROGRESS_MS = 5000;

/**
 * The command that carries on a run into `dir`: the same sections and sign-in, as a refresh of that folder.
 * @param {string} dir
 */
function resumeCommand(dir) {
  const quote = (/** @type {string} */ s) => (/^[\w./~-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
  const sections = options.all ? ['--all'] : options.steps.join(',') === 'testResults' ? [] : ['--steps', options.steps.join(',')];
  const signIn = options.noBrowser ? ['--no-browser', ...(options.sms ? ['--sms'] : [])] : [];
  return ['npm run export --', '--refresh', quote(dir), ...sections, ...signIn].join(' ');
}

/** @type {Promise<never> | undefined} */
let whenCancelled;
/**
 * Rejects with the collector's CancelledError once Ctrl-C is pressed, so a step stops as it does for Cancel in the
 * popup. One promise for the whole run, so a request adds no listener of its own.
 */
function cancelled(core) {
  if (!whenCancelled) {
    whenCancelled = new Promise((_, fail) => {
      const stop = () => fail(new core.CancelledError());
      if (interrupt.signal.aborted) stop();
      else interrupt.signal.addEventListener('abort', stop, { once: true });
    });
    whenCancelled.catch(() => {}); // handled by whichever race is waiting on it
  }
  return whenCancelled;
}

/** The driver's transport, each request given up when Ctrl-C is pressed. */
function interruptible(transport, core) {
  return {
    fetch: (req) => Promise.race([transport.fetch(req), cancelled(core)]),
    xhr: (req) => Promise.race([transport.xhr(req), cancelled(core)]),
    pagePath: () => Promise.race([transport.pagePath(), cancelled(core)]),
  };
}

/** The collector's waits (pacing, a rate limit's back-off), cut short by Ctrl-C. @param {number} ms */
function interruptibleSleep(ms, core) {
  return Promise.race([sleep(ms), cancelled(core)]);
}

/** happy-dom's DOMParser, for the two legacy HTML tables; a dev dependency, and only loaded when a legacy step runs. */
async function htmlParser(needed) {
  try {
    if (needed) return new (await import('happy-dom')).Window().DOMParser;
  } catch {
    /* the legacy steps say so below */
  }
  return class {
    parseFromString() {
      throw new Error('happy-dom is not installed (npm install), which the legacy steps need to parse HTML');
    }
  };
}

/** What the sign-in errors from maccabi-session.mjs mean to someone running an export. */
const SIGN_IN_SAYS = {
  INVALID_ID_FORMAT: 'The configured Maccabi ID must be 5 to 9 digits. Check MACCABI_USERNAME or the 1Password item.',
  NO_PASSWORD: 'The configured password is empty. Check MACCABI_PASSWORD or the 1Password item.',
  PASSWORD_REJECTED: 'Maccabi rejected the password. Check MACCABI_PASSWORD or the 1Password item before rerunning.',
  SMS_NOT_AVAILABLE: 'Maccabi has no phone that can receive a code for this account. Use password sign-in.',
  OTP_REJECTED: 'Maccabi rejected the code. Start a new sign-in to request another code.',
  OTP_EXPIRED: 'The SMS code expired. Start a new sign-in to request another code.',
  LOGIN_BLOCKED: 'Maccabi blocked sign-in for this account. Check the sign-in page on Maccabi Online.',
  LOGIN_NOT_AVAILABLE: 'Maccabi Online sign-in is unavailable for this account. Check the account on the website.',
  LOGIN_PAGE_UNAVAILABLE: 'Maccabi’s sign-in page is unavailable. Check that you can open Maccabi Online.',
  LOGIN_PAGE_CHANGED: 'The Maccabi sign-in page may have changed. Check whether browser sign-in works.',
  AUTHENTICATION_FAILED: 'Maccabi could not complete sign-in. Check the sign-in page on Maccabi Online.',
  AUTH_RESPONSE_CHANGED: 'Maccabi returned an unexpected response during sign-in. Check whether browser sign-in works.',
  SAML_RESPONSE_CHANGED: 'Maccabi returned an unexpected response after sign-in. Check whether browser sign-in works.',
  PORTAL_SESSION_UNCONFIRMED: 'Could not confirm the Maccabi Online session. Check whether browser sign-in works.',
  BOOTSTRAP_CHANGED: 'Could not start the Maccabi Online session. Check whether browser sign-in works.',
  TOKEN_UNAVAILABLE: 'Could not start the Maccabi Online session. Check whether browser sign-in works.',
  DEPENDENT_SELECTED: 'Maccabi is showing another member’s account. Switch to your own records before rerunning.',
  NO_LEGACY_SESSION: 'Could not open the older Maccabi pages needed for the selected sections.',
};

/** Use safe terminal messages. Collection errors with record details go into the export folder. */
function failureMessage(error) {
  if (error instanceof ExportMessage || error instanceof MaccabiBrowserError) return error.message;
  if (error instanceof SignInError) {
    if (error.status === 403 && error.code === 'LOGIN_PAGE_UNAVAILABLE') {
      return 'Maccabi refused the sign-in request (HTTP 403). Check Maccabi Online before rerunning.';
    }
    return SIGN_IN_SAYS[error.code] ?? 'Maccabi sign-in could not be completed. Check the sign-in page on Maccabi Online.';
  }
  if (error?.sessionEnded) return 'The Maccabi session ended. Sign in again and rerun.';
  if (error?.rateLimited) return 'Maccabi asked the exporter to slow down. Wait before rerunning.';
  if (error?.blocked) return 'Maccabi refused requests from this network (HTTP 403). Check Maccabi Online before rerunning.';
  if (error?.cancelled) return 'Interrupted. Saving what was collected.';
  if (error?.storageFailed || ['EACCES', 'EPERM', 'ENOSPC', 'ENOTDIR', 'EROFS'].includes(error?.code)) {
    return 'Could not read or write the export folder. Check permissions and available disk space.';
  }
  if (error?.name === 'TimeoutError') {
    return `Maccabi did not answer within ${options.timeoutMs / 1000} seconds. Check Maccabi Online, or rerun with a longer --timeout.`;
  }
  if (error?.message === 'fetch failed') return 'Could not connect to Maccabi Online. Check that the site opens.';
  return 'Something unexpected stopped the export.' + (options.debug ? '' : ' Rerun with --debug to see the error.');
}

// Exiting kills the browser (see openBrowser), unless --keep asked for it to stay.
main().then(
  () => process.stdout.write('', () => process.exit()),
  (e) => {
    say('Error: ' + failureMessage(e));
    debugDetail(e);
    result.error = failureMessage(e);
    writeJson('failed', EXIT.failed);
    process.exit(EXIT.failed);
  },
);
