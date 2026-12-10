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
// Nothing here prints a credential or a record: what it reports is step names, counts and problem lines,
// with the member id written as {mid} as the export's own files write it.
import { mkdirSync, readFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ExportMessage, exportOptions, HELP, phoneLabel, readSmsCode } from './headless-console.mjs';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  writeSync(1, HELP);
  process.exit(0);
}

const options = (() => {
  try {
    return exportOptions(args);
  } catch (error) {
    const message = error.code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL'
      ? 'Unexpected argument. This command accepts options only.'
      : error.message.replace(/Option '([^']+)' argument is ambiguous\.[\s\S]*/, 'Option $1 requires a value.');
    writeSync(2, 'Error: ' + message + '\nRun npm run export -- --help for usage.\n');
    process.exit(1);
  }
})();

const [
  { loadCore },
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
]).catch(() => {
  writeSync(2, 'Error: Could not load the exporter. Run npm install and check .env setup in docs/cli.md.\n');
  process.exit(1);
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
  console.log('Signed in to Maccabi Online.');
  return {
    session,
    transport: pageTransport(page, core),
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
  const m = new MaccabiSession({ core, sleep });
  if (!options.sms) {
    const creds = credentials();
    await m.beginSignIn(creds.username);
    await m.finishSignInWithPassword(creds.password);
    console.log('Signed in with the password.');
  } else {
    const phones = await m.beginSignIn(idNumber());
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
      for (const entry of eligible) console.log(`  ${entry.index + 1}. ${phoneLabel(entry.number)}`);
      const reason = options.phone === undefined ? 'More than one phone can receive a code.' : 'That phone-list entry cannot receive a code.';
      throw new ExportMessage(reason + ' Rerun with --phone N using one of the entries above. No code was sent.');
    }
    await m.sendCode(index);
    console.log('Maccabi sent a code to your selected phone.');
    for (;;) {
      const code = (await readSmsCode('Enter the six-digit Maccabi code (input hidden): ')).replace(/\s+/g, '');
      try {
        await m.finishSignIn(code);
        break;
      } catch (e) {
        if (e.code !== 'INVALID_CODE_FORMAT') throw e;
        console.log('Enter all six digits. The code has not been submitted.');
      }
    }
    console.log('Signed in with the SMS code.');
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

/** The steps to run for what was asked, in the run's order, with the steps they read from. */
function stepsFor(core) {
  if (options.all) return core.STEP_ORDER;
  const asked = options.steps;
  for (const step of asked) {
    if (!core.STEP_ORDER.includes(step)) {
      throw new ExportMessage('Unknown step ' + JSON.stringify(step) + '. Choose from ' + core.STEP_ORDER.join(', ') + '.');
    }
  }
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
  const selected = options.all ? 'All sections' : wanted.map((name) =>
    name === 'testResults' ? 'Test results and lab histories' : core.LABELS[name]).join(', ');
  console.log(`${action} folder: ${dir}\nSections: ${selected}`);
  if (!options.refresh) mkdirSync(dir, { recursive: true });
  console.log(`Connecting to Maccabi Online ${options.noBrowser ? 'without a browser' : 'in the browser'}…`);
  const driver = options.noBrowser ? await nodeDriver(core) : await browserDriver(core);
  let session = driver.session;
  checkMember?.(session.mid);
  const sink = folderSink(core, dir, JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version, Boolean(options.refresh));

  const startedAt = new Date().toISOString();
  let lastDetail = '';
  const deps = {
    transport: driver.transport,
    sink,
    html: core.domHtmlParser(await htmlParser(legacy.length > 0)),
    clock: { now: () => Date.now(), sleep },
    progress: (ev) => {
      if (ev.detail && ev.detail !== lastDetail) {
        lastDetail = ev.detail;
        const detail = ev.detail[0].toUpperCase() + ev.detail.slice(1);
        console.log('  ' + detail + (ev.items ? ` (${ev.items.total} found)` : ''));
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
    console.log('Collecting ' + core.LABELS[name].toLowerCase() + '…');
    current = name;
    ran.push(name);
    sink.setStep(name);
    await core.runStep(c, ctx, name);
    const filed = sink.problems.length - before;
    const result = filed ? `Finished with ${filed} problem${filed === 1 ? '' : 's'}` : 'Finished';
    console.log(`  ${result} in ${((Date.now() - t) / 1000).toFixed(1)} s.`);
  };
  try {
    if (legacy.length) {
      // The legacy services answer only after a /online/ page has loaded in the session, and the requests go from it.
      current = legacy[0];
      await driver.primeLegacy();
      for (const name of legacy) await run(name);
      current = rest[0] || '';
      session = (await driver.backToPortal()) || session;
      c.session = session;
    }
    for (const name of rest) await run(name);
  } catch (e) {
    // Whatever stopped the run (an ended session, a 429, a page that would not open) is a problem of the step
    // it stopped in, so the folder's README and export-errors.json say the step failed, and the files it did
    // collect are kept and described. The steps after it never ran: the README says they were not collected.
    console.error('Error: ' + failureMessage(e));
    if (current && !ran.includes(current)) ran.push(current);
    sink.setStep(current);
    await c.problem(current || 'run', e.message);
    stopped = true;
    process.exitCode = 1;
  } finally {
    if (alive) clearInterval(alive);
  }

  const { changes, errors, retainedProblems } = sink.writeRootFiles(startedAt, ran);
  const outcome = stopped ? 'stopped. Partial results saved.' :
    sink.problems.length ? 'completed with problems.' : 'complete.';
  console.log(`\n${action} ${outcome}\nFolder: ${dir}`);
  console.log(`Record and document files: ${changes.added} new, ${changes.updated} updated, ${changes.existing} existing left unchanged.`);
  if (errors.length) {
    console.log(`Problems: ${sink.problems.length} this run, ${retainedProblems} from earlier runs. See ${core.EXPORT_ERRORS} in the export folder.`);
  }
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
  if (error?.cancelled) return 'The export was cancelled.';
  if (error?.storageFailed || ['EACCES', 'EPERM', 'ENOSPC', 'ENOTDIR', 'EROFS'].includes(error?.code)) {
    return 'Could not read or write the export folder. Check permissions and available disk space.';
  }
  if (error?.name === 'TimeoutError') return 'Maccabi did not answer in time. Check Maccabi Online before rerunning.';
  if (error?.message === 'fetch failed') return 'Could not connect to Maccabi Online. Check that the site opens.';
  return 'Something unexpected stopped the export. Check the browser or setup in docs/cli.md.';
}

// Exiting kills the browser (see openBrowser), unless --keep asked for it to stay.
main().then(
  () => process.stdout.write('', () => process.exit()),
  (e) => {
    writeSync(2, 'Error: ' + failureMessage(e) + '\n');
    process.exit(1);
  },
);
