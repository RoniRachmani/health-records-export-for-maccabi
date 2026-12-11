// The browser side shared by the terminal scripts that run against a member's own account:
// scripts/live-run.mjs (an export through the development build) and scripts/headless-export.mjs
// (an export with no extension at all). A real Chrome, Chromium or Edge (CHROME_PATH picks one) with a
// profile kept outside the repo (LIVE_PROFILE, default ~/.hrem-live-profile), driven over the DevTools
// Protocol with nothing but Node's own WebSocket; and Maccabi's three-page sign-in, with the username and
// password from 1Password secret references in .env (MACCABI_USERNAME, MACCABI_PASSWORD) or the item
// MACCABI_OP_ITEM names (default "Maccabi"), read only when a page asks for them and submitted once.
//
// Nothing here prints a credential: what the sign-in logs is which page it answered.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { lit } from './in-page.mjs';
import { connect, devToolsUrl } from './devtools.mjs';
import { BROWSERS, isFile, root, sleep } from './stage.mjs';

export { lit };

if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

export const ORIGIN = 'https://online.maccabi4u.co.il';
export const START = ORIGIN + '/sonline/';
const PROFILE = process.env.LIVE_PROFILE || join(homedir(), '.hrem-live-profile');

const ITEM = process.env.MACCABI_OP_ITEM || 'Maccabi';
const SIGN_IN_WAIT_MS = 3 * 60_000;
const POLL_MS = 5000;
/** How long the browser has to answer a protocol command, unless the caller gives it longer. */
const REPLY_MS = 30_000;

/** How long op may wait for the 1Password app (unlocked, and the CLI allowed): a run nobody is at must not hang on it. */
const OP_TIMEOUT_MS = 120_000;

const NO_OP = 'Install the 1Password CLI (op), then turn on Integrate with 1Password CLI in Settings > Developer.';
const CHECK_OP = 'Unlock 1Password and check Settings > Developer > Integrate with 1Password CLI.';

/** The message contains only setup instructions and field names. */
export class MaccabiBrowserError extends Error {}

const OP_SLOW = `1Password did not answer within ${OP_TIMEOUT_MS / 60_000} minutes. ${CHECK_OP}`;

/** The op processes running now, ended if this one exits first (on a signal, say), so none is left asking. */
const opRunning = new Set();
process.on('exit', () => {
  for (const child of opRunning) child.kill();
});
let opAnnounced = false;

/**
 * What op prints for `args`. Not execFileSync: op can wait minutes on 1Password (locked, or asking to let the CLI
 * in), and a process blocked in a synchronous call takes no signal, so Ctrl-C and SIGTERM would wait with it. It
 * says so on stderr before the first call, since that wait is on an app outside the terminal. Rejects with
 * `code` ENOENT (no op), ETIMEDOUT, or op's exit status.
 * @param {string[]} args
 * @returns {Promise<string>}
 */
function op(args) {
  if (!opAnnounced) {
    opAnnounced = true;
    process.stderr.write('Reading the Maccabi sign-in from 1Password. If 1Password asks, allow it there.\n');
  }
  return new Promise((resolve, reject) => {
    const child = spawn('op', args, { stdio: ['inherit', 'pipe', 'pipe'] });
    opRunning.add(child);
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    const timer = setTimeout(() => {
      child.kill();
      reject(Object.assign(new Error('op timed out'), { code: 'ETIMEDOUT' }));
    }, OP_TIMEOUT_MS);
    const end = () => {
      clearTimeout(timer);
      opRunning.delete(child);
    };
    child.on('error', (e) => {
      end();
      reject(e);
    });
    child.on('close', (status) => {
      end();
      if (status === 0) resolve(out);
      // op's own reason, its last line without the log prefix: names no secret, and says what 1Password wants.
      else reject(Object.assign(new Error('op failed'), { code: status, said: opReason(err) }));
    });
  });
}

/** The last line op wrote to stderr, without its `[ERROR] 2026/12/11 03:50:00` prefix, or '' when it wrote none. @param {string} text */
export function opReason(text) {
  const last = text.trim().split('\n').pop()?.trim() ?? '';
  return last.replace(/^\[ERROR\]\s*(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d\s*)?/, '').slice(0, 200);
}

/** What op said, as a sentence to add to a message, or '' when it said nothing. @param {any} e */
const opSaid = (e) => (e.said ? ` 1Password said: ${e.said.replace(/\.?$/, '.')}` : '');

/** A secret reference's value; anything else is taken as the value itself (as `op run` passes it). */
async function resolve(name) {
  const value = /** @type {string} */ (process.env[name]);
  if (!value.startsWith('op://')) return value;
  try {
    return await op(['read', '--no-newline', value]);
  } catch (e) {
    if (e.code === 'ENOENT') throw new MaccabiBrowserError(NO_OP);
    if (e.code === 'ETIMEDOUT') throw new MaccabiBrowserError(OP_SLOW);
    throw new MaccabiBrowserError(`1Password could not read ${name}.${opSaid(e)} ${CHECK_OP} Check the reference in .env.`);
  }
}

/** The 1Password item's fields (username, password), read with op. */
async function opItem() {
  let out;
  try {
    out = await op(['item', 'get', ITEM, '--format', 'json', '--reveal']);
  } catch (e) {
    if (e.code === 'ENOENT') throw new MaccabiBrowserError(NO_OP);
    if (e.code === 'ETIMEDOUT') throw new MaccabiBrowserError(OP_SLOW);
    throw new MaccabiBrowserError(`1Password could not read the Maccabi item.${opSaid(e)} ${CHECK_OP} Check MACCABI_OP_ITEM.`);
  }
  const fields = JSON.parse(out).fields || [];
  return { username: fields.find((f) => f.purpose === 'USERNAME')?.value, password: fields.find((f) => f.purpose === 'PASSWORD')?.value };
}

/** Username and password, from the references in .env or the 1Password item, read only when the page asks for them. */
export async function credentials() {
  if (process.env.MACCABI_USERNAME && process.env.MACCABI_PASSWORD) {
    return { username: await resolve('MACCABI_USERNAME'), password: await resolve('MACCABI_PASSWORD') };
  }
  const { username, password } = await opItem();
  if (!username) throw new MaccabiBrowserError('Add the Maccabi ID to the 1Password item or set MACCABI_USERNAME.');
  if (!password) throw new MaccabiBrowserError('Add a password to the 1Password item or set MACCABI_PASSWORD. For SMS, run npm run export -- --no-browser --sms.');
  return { username, password };
}

/**
 * The ID number alone, for a sign-in that asks Maccabi for an SMS code instead of the password
 * (headless-export --no-browser --sms): MACCABI_USERNAME when set, else the 1Password item's username.
 * The password is not read, whether or not there is one.
 */
export async function idNumber() {
  if (process.env.MACCABI_USERNAME) return resolve('MACCABI_USERNAME');
  const { username } = await opItem();
  if (!username) throw new MaccabiBrowserError('Add the Maccabi ID to the 1Password item or set MACCABI_USERNAME.');
  return username;
}

/**
 * Opens the browser on `startUrl` and attaches to its page. `extension` is a folder to load unpacked
 * (branded Chrome ignores the flag; the profile then keeps one loaded by hand). `keep` leaves the
 * browser open when the process exits; otherwise it is killed. Returns the page (evaluate, probe,
 * navigate, insertText, pressEnter) with the raw protocol `send`, its `sessionId` and `targetId`,
 * and `on` for protocol events, for what the page object does not cover.
 * @param {{ startUrl?: string; extension?: string | null; keep?: boolean }} [options]
 */
export async function openBrowser({ startUrl = START, extension = null, keep = false } = {}) {
  const exe = BROWSERS.find(isFile);
  if (!exe) throw new MaccabiBrowserError('No Chrome, Chromium, or Edge found. Set CHROME_PATH to the browser executable.');
  mkdirSync(PROFILE, { recursive: true });
  const browser = spawn(exe, [
    '--remote-debugging-port=0',
    '--user-data-dir=' + PROFILE,
    '--no-first-run',
    '--no-default-browser-check',
    // Branded Chrome ignores this flag; the profile then keeps an extension loaded by hand instead.
    ...(extension ? ['--load-extension=' + extension] : []),
    startUrl,
  ], {
    // A browser that is to stay gets a process group of its own, so the terminal's Ctrl-C does not close it too.
    detached: keep,
  });
  process.once('exit', () => { if (!keep) browser.kill(); });

  const wsUrl = await devToolsUrl(browser, 'The browser did not start. Is a window on '
    + PROFILE + ' already open? Close it and run again.');
  // A browser closed or crashed mid-run fails what is waiting, and what is sent after, at once and saying so.
  const { send, on } = await connect(wsUrl, browser, { replyMs: REPLY_MS });

  let target;
  for (let i = 0; !target; i++) {
    const { targetInfos } = await send('Target.getTargets');
    target = targetInfos.find((t) => t.type === 'page' && t.url.startsWith('https://'))
      || (i > 20 && targetInfos.find((t) => t.type === 'page'));
    if (!target) await sleep(500);
  }
  const target0 = target;
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });

  const page = {
    /**
     * Evaluates in the page. A page that navigates mid-call throws; callers poll, so they retry. timeoutMs is
     * how long the page has to answer: longer than the default for a request it sends and waits on.
     */
    async evaluate(expression, timeoutMs) {
      const { result, exceptionDetails } = await send(
        'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId, timeoutMs);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    },
    /** Like evaluate, but a page between documents answers `fallback` instead of throwing. */
    async probe(expression, fallback) {
      try {
        return await page.evaluate(expression);
      } catch {
        return fallback;
      }
    },
    navigate: (url) => send('Page.navigate', { url }, sessionId),
    insertText: (text) => send('Input.insertText', { text }, sessionId),
    async pressEnter() {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key }, sessionId);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key }, sessionId);
    },
    send,
    sessionId,
    targetId: target0.targetId,
    /** Subscribes to a protocol event (enable its domain with send() first); returns the unsubscribe. */
    on,
  };
  return page;
}

// Maccabi's sign-in (mac.maccabi4u.co.il/login) takes three pages: the ID number and המשך
// ("continue"); a choice of SMS code, voice-call code or כניסה עם סיסמה ("sign in with password");
// then the ID and password and המשך again, which lands on /sonline/. Fields are found by shape and
// buttons by their text, in the page and inside any shadow root, since the first pages are drawn in one.
const CONTINUE = 'המשך';
const WITH_PASSWORD = 'כניסה עם סיסמה';
const HELPERS = `
  const all = (sel, root = document) => {
    const out = [...root.querySelectorAll(sel)];
    for (const e of root.querySelectorAll('*')) if (e.shadowRoot) out.push(...all(sel, e.shadowRoot));
    return out;
  };
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const textFields = () => all('input').filter((e) => shown(e) && ['text', 'email', 'tel', 'number', ''].includes(e.type));
  const passwordField = () => all('input[type=password]').find(shown);
  const byText = (text) => all('a, button, [role=button]').find((e) => shown(e) && e.textContent.trim() === text);
  const focus = (e) => { if (!e) return false; e.focus(); e.select?.(); return true; };
`;
const inPage = (body) => `(() => {${HELPERS}${body}})()`;

/** Which of the three sign-in pages the tab is on, or 'signedIn', or 'other' (between pages). */
const STAGE = inPage(`
  if (location.origin === ${lit(ORIGIN)} && sessionStorage.getItem('token')) return 'signedIn';
  if (passwordField()) return 'password';
  if (byText(${lit(WITH_PASSWORD)})) return 'choose';
  if (location.host === 'mac.maccabi4u.co.il' && textFields().length) return 'id';
  return 'other';
`);
const FOCUS_ID = inPage(`return focus(textFields()[0]);`);
// On the password page, the ID field is the text field before the password; it is usually filled already.
const ID_BEFORE_PASSWORD_EMPTY = inPage(`
  const p = passwordField();
  const u = textFields().filter((e) => e.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
  if (!u || u.value) return false;
  return focus(u);
`);
const FOCUS_PASSWORD = inPage(`return focus(passwordField());`);
const clickText = (text) => inPage(`const b = byText(${lit(text)}); if (!b) return false; b.click(); return true;`);
const PAGE_SHAPE = inPage(`
  const inputs = {};
  for (const e of all('input')) {
    const k = (e.type || 'text') + (shown(e) ? '' : ' (hidden)');
    inputs[k] = (inputs[k] || 0) + 1;
  }
  const frames = all('iframe').map((f) => { try { return new URL(f.src).host; } catch { return '(no src)'; } });
  return { at: location.host + location.pathname, inputs, frames };
`);

/** Signs in if the page asks for it. Returns when the page is on /sonline/ with a token. */
export async function signIn(page, { diagnostics = true } = {}) {
  const until = Date.now() + SIGN_IN_WAIT_MS;
  let creds;
  const done = new Set(); // each page is answered once: nothing is submitted twice
  let hinted = false;
  let redirected = false;
  let lastChange = Date.now();
  while (Date.now() < until) {
    const stage = await page.probe(STAGE, 'other');
    if (stage === 'signedIn') return;
    if (stage !== 'other' && !done.has(stage)) {
      creds ||= await credentials();
      if (stage === 'id') {
        if (!(await page.probe(FOCUS_ID, false))) throw new MaccabiBrowserError('Could not use the ID field. Check the Maccabi sign-in page in the browser.');
        await page.insertText(creds.username);
        if (!(await page.probe(clickText(CONTINUE), false))) await page.pressEnter();
        if (diagnostics) console.error('Sign-in: entered the ID number.');
      } else if (stage === 'choose') {
        await page.probe(clickText(WITH_PASSWORD), false);
        if (diagnostics) console.error('Sign-in: chose to sign in with a password.');
      } else if (stage === 'password') {
        if (await page.probe(ID_BEFORE_PASSWORD_EMPTY, false)) await page.insertText(creds.username);
        // As on the ID page: typed only into its own field, never into whatever happens to have the focus.
        if (!(await page.probe(FOCUS_PASSWORD, false))) throw new MaccabiBrowserError('Could not use the password field. Check the Maccabi sign-in page in the browser.');
        await page.insertText(creds.password);
        if (!(await page.probe(clickText(CONTINUE), false))) await page.pressEnter();
        if (diagnostics) console.error('Sign-in: entered the password; waiting for the site.');
      }
      done.add(stage);
      lastChange = Date.now();
    } else if (done.has('password') && !redirected && (await page.probe('location.origin', '')) === ORIGIN) {
      // Signed in, but landed on a page without the token (the legacy site): the token is issued on /sonline/.
      await sleep(POLL_MS);
      if ((await page.probe(STAGE, 'other')) !== 'signedIn') {
        await page.navigate(START);
        redirected = true;
      }
    } else if (!hinted && Date.now() - lastChange > 20_000) {
      console.error('Still waiting for Maccabi sign-in. Check the browser for any prompts.');
      // Shape only: the address without its query, counts of inputs, and the hosts of frames.
      if (diagnostics) console.error('  page: ' + JSON.stringify(await page.probe(PAGE_SHAPE, null)));
      hinted = true;
    }
    await sleep(1000);
  }
  throw new MaccabiBrowserError('Maccabi sign-in did not finish within ' + SIGN_IN_WAIT_MS / 60_000 + ' minutes. Check the sign-in page before rerunning.');
}
