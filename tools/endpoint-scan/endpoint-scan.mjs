// Lists what Maccabi Online's own front-end code can call that docs/endpoints/endpoints.json does not map, with the
// HTTP method of each call and the place in the code that makes it, and which of the requests the maps write
// out the code no longer makes. For finding records the export could add, and for seeing what moved after the
// site changes. How it reads the code and how long a run takes are in the README beside it; what it
// decides is in endpoint-scan-lib.mjs.
//
// Its options are in HELP below (npm run endpoints -- --help).
//
// It opens the browser and signs in as `npm run export` does (scripts/maccabi-browser.mjs), then reads only
// static files: the scripts the /sonline/ app loads, the chunks they name, and the scripts of the legacy
// summary page the extension itself opens, plus the addresses that page links to. With --legacy-pages it
// opens three more legacy pages, which the extension never does. It calls no API, so a
// call it prints is a candidate to look at by hand, in the site, never something to try from here: an
// unknown call may change something on the account (see "Read-only" in CLAUDE.md), and one that is not a
// GET is marked for that. Script files hold no member's data, and links are kept without their query
// strings, so what it prints and writes is the site's code, not the account's. rea, when asked for, runs on
// this machine, on those files alone; its first run downloads it from npm (REA_VERSION below; REA_BIN names
// an installed one).
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { commandLine, EXIT, exitOnSignal, UsageError } from '../../scripts/cli-args.mjs';
import { seconds } from '../../scripts/headless-console.mjs';
import { call } from '../../scripts/in-page.mjs';
/** @import { Evidence } from './endpoint-scan-lib.mjs' */
import { ORIGIN, START, openBrowser, signIn } from '../../scripts/maccabi-browser.mjs';
import { REA_FILTER, batches, candidates, chunkFiles, chunkUrl, coverage, mappedRequests, readEvidence, routesIn, servicesIn, knownFrom, isKnown } from './endpoint-scan-lib.mjs';
import { root, sleep } from '../../scripts/stage.mjs';

/** The rea release this was written against: its result's shape is what readEvidence reads. */
const REA_VERSION = '6.4.0';
/** Requests are paced as the collector's are (PACE_MS in src/core), one at a time. */
const PACE_MS = 300;
/** Enough for any bundle split; a scan that reaches it says so. */
const MAX_FILES = 600;
const LEGACY_PAGE = ORIGIN + '/online/medicalfile/summary/';
/**
 * The pages of the three legacy sections the export reads through their services (purchased drugs, uploads,
 * hospital stays). The extension opens none of them: any legacy page registers the session, so it asks those
 * services from the summary page. Opening one is what a member's click on its menu entry does, and the page
 * then loads its own data, which is why they are only opened when asked for. Only script files are read from
 * them: a page's inline scripts can hold the member's details, and nothing of those is kept.
 */
const LEGACY_MORE = ['/online/medicalfile/patientdrugs/', '/online/medicalfile/documentsandmedicalrecords/', '/online/medicalfile/mailingsfromhospitals/'];
/** The maps beside endpoints.json: requests other clients make, which the export does not. */
const OTHER_MAPS = ['other-endpoints.json', 'MedDream-endpoints.json'];
/** How long a page is left to load its scripts before they are listed. */
const SETTLE_MS = 5000;

/** What the scan prints. The report goes to stdout (stderr when --json - takes it); progress and warnings to stderr. */
const say = {
  quiet: false,
  debug: false,
  /** How long one script file may take to arrive (--file-timeout). */
  timeoutMs: 60_000,
  /** @type {(line: string) => void} */
  report: (line) => console.log(line),
  /** Progress, which --quiet leaves out. @param {string} line */
  progress(line) {
    if (!say.quiet) console.error(line);
  },
  /** Something left out of the scan: said even with --quiet. @param {string} line */
  warn: (line) => console.error(line),
};

// ---- in the page ---------------------------------------------------------------------------------

/** In the page: the script files it has loaded. Self-contained, as call() needs. */
function loadedScripts() {
  const urls = [...document.scripts].map((s) => s.src).filter(Boolean);
  for (const e of performance.getEntriesByType('resource')) {
    if (/** @type {PerformanceResourceTiming} */ (e).initiatorType === 'script' || /\.m?js(\?|$)/.test(e.name)) urls.push(e.name);
  }
  return [...new Set(urls)];
}

/** In the page: the addresses its links and forms go to, on this site, without queries. */
function pageLinks(origin) {
  const out = new Set();
  const add = (u) => {
    try {
      const url = new URL(u, location.href);
      if (url.origin === origin) out.add(url.pathname);
    } catch { /* not an address */ }
  };
  document.querySelectorAll('a[href]').forEach((a) => add(a.getAttribute('href')));
  document.querySelectorAll('form[action]').forEach((f) => add(f.getAttribute('action')));
  return [...out];
}

/**
 * In the page: one static file's text, or why not. A redirect is not followed: Maccabi's gateway answers an
 * address it does not serve, or an ended session, by sending the page to its logout address.
 */
async function fetchText(url) {
  try {
    const r = await fetch(url, { credentials: 'same-origin', redirect: 'manual' });
    if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { failed: 'redirect' };
    if (!r.ok) return { failed: String(r.status) };
    const text = await r.text();
    return /^\s*</.test(text) ? { failed: 'a web page, not a script' } : { text };
  } catch (e) {
    return { failed: String(e && e.message || e) };
  }
}

const ours = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'maccabi4u.co.il' || u.hostname.endsWith('.maccabi4u.co.il'));
  } catch {
    return false;
  }
};

/**
 * Where a script is kept: its path on the site, under `dir`. One the site serves under another ending
 * (/online/languagepack.ashx) is kept as .js too, which is how rea and a later --from know it for a script.
 */
function fileFor(dir, url) {
  const rel = new URL(url).pathname.split('/').filter(Boolean).map((s) => s.replace(/[^\w.@-]+/g, '_')).join('/');
  const file = resolve(dir, !rel ? 'index.js' : /\.m?js$/.test(rel) ? rel : rel + '.js');
  return file.startsWith(dir + sep) ? file : null;
}

/** Reads the scripts in `start` and every script they name, into `dir`. */
async function readScripts(page, start, dir, found) {
  const queue = [...start];
  let redirects = 0;
  while (queue.length && found.read.size + found.failed.size < MAX_FILES) {
    const url = queue.shift();
    if (found.read.has(url) || found.failed.has(url) || !ours(url)) continue;
    const got = await page.evaluate(call(fetchText, url), say.timeoutMs);
    await sleep(PACE_MS);
    if (got.failed) {
      found.failed.set(url, got.failed);
      redirects = got.failed === 'redirect' ? redirects + 1 : 0;
      if (redirects >= 3) {
        say.warn('  Three files in a row were redirected: the session may have ended. Stopped reading.');
        return;
      }
      continue;
    }
    redirects = 0;
    found.read.add(url);
    const file = fileFor(dir, url);
    if (file) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, got.text);
    }
    for (const f of chunkFiles(got.text)) {
      const next = chunkUrl(f, url);
      if (!found.read.has(next) && !found.failed.has(next) && !queue.includes(next)) queue.push(next);
    }
    if (found.read.size % 10 === 0) say.progress(`  ${found.read.size} read, ${found.failed.size} would not load, ${queue.length} to go`);
  }
  say.progress(`  Done: ${found.read.size} read, ${found.failed.size} would not load.`);
  if (queue.some((u) => ours(u) && !found.read.has(u) && !found.failed.has(u))) found.capped = true;
}

// ---- rea -----------------------------------------------------------------------------------------

/** The rea processes running, stopped with the scan however it ends (a signal to the scan alone reaches no child). */
const running = new Set();
/** The scan's own temporary folders, removed however it ends, a stopped or failed scan included. */
const temporary = new Set();
/** @param {string} prefix */
const temporaryFolder = (prefix) => {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  temporary.add(folder);
  return folder;
};
process.once('exit', () => {
  for (const child of running) child.kill();
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

/** Runs rea on one folder and gives its result, or throws with what it said. */
function rea(dir) {
  const args = ['analyze-javascript-application', dir, '--format', 'json', '--filter-output', REA_FILTER];
  const [cmd, pre] = process.env.REA_BIN ? [process.env.REA_BIN, []] : ['npx', ['-y', `rea-agents@${REA_VERSION}`]];
  return new Promise((done, fail) => {
    const child = spawn(cmd, [...pre, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    running.add(child);
    child.on('close', () => running.delete(child));
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    // rea reports its progress here, a line of JSON per phase; only the end of it is kept, for a failure.
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', (e) => fail(new Error(/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT' ? `${cmd} is not installed.` : e.message)));
    child.on('close', (code) => {
      if (code !== 0) return fail(new Error(`rea ended with ${code}: ${err.trim().split('\n').pop()}`));
      try {
        done(JSON.parse(Buffer.concat(out).toString('utf8')));
      } catch {
        fail(new Error('rea did not answer in JSON.'));
      }
    });
  });
}

/** rea's findings over every file, a few folders of them at a time. */
async function analyze(dir, files, jobs) {
  const sizes = new Map([...files].map(([file, text]) => [file, Buffer.byteLength(text)]));
  const groups = batches(sizes);
  /** @type {Evidence & { failed: string[] }} */
  const merged = { endpoints: [], routes: new Set(), sourceMaps: [], partial: [], unparsed: [], parsed: 0, failed: [] };
  const work = temporaryFolder('endpoint-scan-rea-');
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < groups.length) {
      const i = next++;
      const batch = join(work, String(i));
      for (const file of groups[i]) cpSync(join(dir, file), join(batch, file), { recursive: true });
      try {
        const found = readEvidence(await rea(batch));
        for (const key of ['endpoints', 'sourceMaps', 'partial', 'unparsed']) merged[key].push(...found[key]);
        found.routes.forEach((r) => merged.routes.add(r));
        merged.parsed += found.parsed;
      } catch (e) {
        merged.failed.push(...groups[i]);
        // The first failure is the one to read: without rea at all, every batch says the same.
        if (merged.failed.length === groups[i].length) say.warn('  ' + e.message);
      }
      rmSync(batch, { recursive: true, force: true });
      say.progress(`  rea: ${++finished} of ${groups.length} groups of files`);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(jobs, groups.length) }, worker));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return merged;
}

// ---- the run -------------------------------------------------------------------------------------

/** Every script under a folder, by its path in it. */
function scriptsIn(dir) {
  const files = new Map();
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.m?js$/.test(entry.name) && entry.isFile()) files.set(relative(dir, path).split(sep).join('/'), readFileSync(path, 'utf8'));
    }
  };
  walk(dir);
  return files;
}

const HELP = `Usage: npm run endpoints -- [options]

Lists what Maccabi Online's own front-end code can call that
docs/endpoints/endpoints.json does not map, with each call's HTTP method and
where in the code it is made, and the mapped requests the code no longer makes.
It signs in as npm run export does (ending your other Maccabi Online sessions)
and reads only the site's script files: it calls no API. The report goes to
stdout, progress and warnings to stderr; what matters most, the requests
endpoints.json maps, comes last.

Examples
  npm run endpoints
  npm run endpoints -- --save ~/maccabi-scripts
  npm run endpoints -- --from ~/maccabi-scripts --rea --json scan.json

What to list
  --all                The calls endpoints.json has too, marked, and the app's
                       own page routes.
  --rea                Also analyze the files with rea: about four minutes more.
  --jobs N             How many rea processes run at once (default 3).
  --legacy-pages       Also open three more legacy pages, for their scripts.

Files
  --json FILE          Also write everything found to FILE as JSON. With -,
                       the JSON goes to stdout and the report to stderr.
  --save DIR           Also keep the script files read in DIR (new or empty,
                       outside the repository), laid out as on the site.
  --from DIR           Analyze the scripts a --save kept, with no browser and
                       no sign-in.

Browser and messages
  --keep-browser, --keep
                       Leave the browser open at the end.
  --file-timeout SECONDS
                       Give up on one script file after SECONDS (default 60).
  -q, --quiet          Print no progress: the report, errors and warnings only.
                       With --json -, leave the report out too.
  -d, --debug          Print the full error behind a failure to stderr.
  -h, --help           Show this help, then exit.
  --version            Print the version, then exit.

Exit status
  0    Every request endpoints.json maps is still in the code.
  1    The scan failed (the sign-in, the browser or a file).
  2    The command line was refused. Nothing ran.
  3    A request endpoints.json maps is no longer in the code, or is made
       with another method.
  130  Stopped with Ctrl-C (143 for SIGTERM).
`;

async function main() {
  const values = commandLine(process.argv.slice(2), {
    all: { type: 'boolean' }, keep: { type: 'boolean' }, 'keep-browser': { type: 'boolean' }, rea: { type: 'boolean' },
    'legacy-pages': { type: 'boolean' }, json: { type: 'string' }, save: { type: 'string' }, from: { type: 'string' },
    jobs: { type: 'string' }, quiet: { type: 'boolean', short: 'q' }, debug: { type: 'boolean', short: 'd' },
    'file-timeout': { type: 'string' },
    // Old names, kept only to say so: --timeout in the other scripts is the wait for one answer from Maccabi.
    timeout: { type: 'string' },
    // The old name of --json, kept only to say so: --out is the export's parent folder.
    out: { type: 'string' },
  }, { help: HELP, command: 'npm run endpoints --' }, (v) => {
    if (v.out !== undefined) throw new UsageError('--out is now --json FILE (or --json - for stdout).');
    for (const name of ['json', 'save', 'from']) if (v[name] === '') throw new UsageError(`--${name} requires a path.`);
    if (v.jobs !== undefined && !/^[1-9]\d*$/.test(String(v.jobs))) throw new UsageError('--jobs takes a whole number of 1 or more, such as --jobs 2.');
    if (v.timeout !== undefined) throw new UsageError('--timeout is now --file-timeout SECONDS: how long one script file may take.');
    if (v['file-timeout'] !== undefined) seconds('--file-timeout', String(v['file-timeout']));
    if (v.from && v['legacy-pages']) throw new UsageError('--legacy-pages opens pages in the browser; --from has none.');
    if (v.from && v.save) throw new UsageError('--from reads a folder --save kept; it has nothing to save.');
    // What an earlier save left would be read as this run's: a file the site has since dropped, or renamed.
    const save = v.save === undefined ? undefined : resolve(String(v.save));
    if (save && (save + sep).startsWith(resolve(root) + sep)) throw new UsageError('--save takes a folder outside the repository: the site\'s scripts are not ours to commit.');
    if (save && existsSync(save) && readdirSync(save).length) throw new UsageError(`--save takes a new or empty folder: ${save} has files in it.`);
    if (v.from && !existsSync(resolve(String(v.from)))) throw new UsageError(`--from takes the folder a --save kept: ${resolve(String(v.from))} does not exist.`);
    return v;
  });
  exitOnSignal();
  const ALL = Boolean(values.all);
  const KEEP = Boolean(values.keep || values['keep-browser']);
  const REA = Boolean(values.rea);
  const MORE = Boolean(values['legacy-pages']);
  const JSON_TO = /** @type {string | undefined} */ (values.json);
  say.quiet = Boolean(values.quiet);
  say.debug = Boolean(values.debug);
  if (values['file-timeout'] !== undefined) say.timeoutMs = Number(values['file-timeout']) * 1000;
  // With --json -, stdout is the JSON alone, so the report moves to stderr beside the progress; with -q as well, an
  // agent or a pipe asked for the JSON alone, and the report is left out.
  if (JSON_TO === '-') say.report = say.quiet ? () => {} : (line) => console.error(line);
  const SAVE = /** @type {string | undefined} */ (values.save);
  const FROM = /** @type {string | undefined} */ (values.from);
  const JOBS = Number(values.jobs ?? 3);

  const map = (name) => JSON.parse(readFileSync(join(root, 'docs/endpoints', name), 'utf8'));
  const known = knownFrom(map('endpoints.json'));
  const dir = FROM ? resolve(FROM) : SAVE ? resolve(SAVE) : temporaryFolder('maccabi-scripts-');
  const found = { read: new Set(), failed: new Map(), legacyPages: [], capped: false };

  if (!FROM) {
    mkdirSync(dir, { recursive: true });
    const page = await openBrowser({ startUrl: START, keep: KEEP });
    await signIn(page);
    say.progress('Signed in. Reading the /sonline/ app\'s scripts (no API is called).');
    await sleep(SETTLE_MS);
    const scripts = await page.evaluate(call(loadedScripts));
    say.progress(`  The page loaded ${scripts.filter(ours).length} script files from Maccabi's own servers.`);
    await readScripts(page, scripts, dir, found);

    say.progress('Reading the legacy summary page\'s scripts and links.');
    await page.navigate(LEGACY_PAGE);
    await sleep(SETTLE_MS);
    if ((await page.probe('location.pathname', '')).startsWith('/online/')) {
      found.legacyPages = (await page.probe(call(pageLinks, ORIGIN), [])).filter((p) => p.startsWith('/online/')).sort();
      await readScripts(page, await page.probe(call(loadedScripts), []), dir, found);
    } else {
      say.warn('  The legacy page did not open (logged out?); its part is left out.');
    }
    for (const path of MORE ? LEGACY_MORE : []) {
      say.progress(`Reading the scripts of ${path}.`);
      await page.navigate(ORIGIN + path);
      await sleep(SETTLE_MS);
      const at = (await page.probe('location.pathname', '')).toLowerCase();
      if (at.startsWith(path)) await readScripts(page, await page.probe(call(loadedScripts), []), dir, found);
      else say.warn(`  It did not open (the site went to ${at || 'no page'}); left out.`);
    }
  }

  const files = scriptsIn(dir);
  if (!files.size) throw new Error(`No script files in ${dir}.`);
  /** @type {Evidence & { failed: string[] }} */
  let evidence = { endpoints: [], routes: new Set(), sourceMaps: [], partial: [], unparsed: [], parsed: 0, failed: [] };
  if (REA) {
    say.progress(`Analyzing ${files.size} script files with rea ${REA_VERSION} (parsed, never run; about four minutes for the whole app).`);
    evidence = await analyze(dir, files, JOBS);
  }
  const all = candidates(files, evidence, known);
  const calls = all.filter((p) => p.kind === 'api');
  const pages = all.filter((p) => p.kind === 'page');
  const app = all.filter((p) => p.kind === 'app');
  const services = servicesIn(files, known);
  // The routes a router's table spells out, read here, and with --rea its own, which also follow the ones built in code.
  const routes = new Set(evidence.routes);
  for (const text of files.values()) routesIn(text).forEach((r) => routes.add(r));
  const legacy = found.legacyPages.map((path) => ({ path, known: isKnown(path, known) }));

  const show = (list, label, line) => {
    const shown = ALL ? list : list.filter((x) => !x.known);
    say.report(`\n${label}: ${list.filter((x) => !x.known).length} not in endpoints.json, of ${list.length}`);
    for (const x of shown) say.report('  ' + (ALL ? (x.known ? '  known ' : '  NEW   ') : '') + line(x));
  };
  // A call that is not a GET may change something: the one thing the export must never do by accident.
  // A legacy service whose call was not read is not known to be one: most of them are POSTs.
  const callLine = (p) => `${(p.method || '?').padEnd(6)} ${p.path}    [${p.proof}] ${p.where}`
    + (p.method && p.method !== 'GET' ? '    not a GET' : !p.method && /\.as[mh]x/i.test(p.path) ? '    method not read: may not be a GET' : '');
  // The requests a default run never finds, by map: what is absent beyond them is what changed.
  const baseline = map('scan-baseline.json');
  const mapped = Object.fromEntries(['endpoints.json', ...OTHER_MAPS].map((name) => [name, coverage(mappedRequests(map(name)), all, baseline[name])]));
  const showMapped = (name, list) => {
    const n = (status) => list.filter((r) => r.status === status).length;
    const fresh = list.filter((r) => r.status === 'absent' && !r.expected).length;
    say.report(`\n${name} maps ${list.length} requests: ${n('call')} are calls in the code, ${n('named')} an address with no call seen`
      + (n('method') ? `, ${n('method')} a call with another method` : '') + `, ${n('absent')} not in it`
      + (!n('absent') ? '' : !fresh ? ' (as scan-baseline.json expects)' : ` (${fresh} of them NEW: not in scan-baseline.json)`)
      + (n('elsewhere') ? `, ${n('elsewhere')} another site's` : '') + '.');
    for (const r of list) {
      if (r.status === 'absent' && !r.expected) say.report(`  NEW: not in the code   ${r.method.padEnd(6)} ${r.path}    (${r.where})`);
      else if (ALL && r.status === 'absent') say.report(`  not in the code   ${r.method.padEnd(6)} ${r.path}    (${r.where})`);
      else if (r.status === 'method') say.report(`  another method    ${r.method.padEnd(6)} ${r.path}    (${r.where}): ${r.calledAs} at ${r.at}`);
      else if (ALL && r.status === 'named') say.report(`  address only      ${r.method.padEnd(6)} ${r.path}    (${r.where}): ${r.at}`);
    }
  };

  if (!FROM) {
    const why = {};
    for (const r of found.failed.values()) why[r] = (why[r] || 0) + 1;
    say.report(`\nRead ${found.read.size} script files` + (found.failed.size ? `; ${found.failed.size} would not load (${Object.entries(why).map(([r, n]) => `${n} ${r}`).join(', ')})` : '')
      + (found.capped ? `; stopped at ${MAX_FILES}, so some were left unread` : '') + '.');
    // A few of the addresses that failed, by reason: what to look at when the scan builds a chunk's address wrong.
    for (const r of Object.keys(why)) {
      say.report(`  ${r}: ${[...found.failed].filter(([, w]) => w === r).slice(0, 3).map(([u]) => new URL(u).pathname).join('  ')}`);
    }
  }
  if (REA) {
    say.report(`\nrea parsed ${evidence.parsed + evidence.partial.length} of ${files.size} files`
      + (evidence.partial.length ? `, ${evidence.partial.length} of them around a syntax error (${evidence.partial.slice(0, 3).join('  ')})` : '')
      + (evidence.failed.length ? `; ${evidence.failed.length} it failed on, read by this scan alone` : '')
      + (evidence.unparsed.length ? `; ${evidence.unparsed.length} it could not parse (${evidence.unparsed.slice(0, 3).join('  ')})` : '') + '.');
  }
  if (evidence.sourceMaps.length) say.report(`${evidence.sourceMaps.length} files declare a source map (the code as it was written): ${evidence.sourceMaps.slice(0, 3).map((m) => m.url).join('  ')}`);

  show(services, 'Services', (s) => s.name);
  show(calls, 'API calls in the code', callLine);
  show(pages, 'Legacy pages and popups in the code', (p) => `${p.path}    [${p.proof}] ${p.where}`);
  show(legacy, 'Legacy pages linked from the summary page', (p) => p.path);
  if (ALL) OTHER_MAPS.forEach((name) => showMapped(name, mapped[name]));
  if (ALL) {
    say.report(`\nThe app's own pages and service bases (${app.length}): ${app.map((p) => p.path).join('  ')}`);
    say.report(`\nThe app's page routes (${routes.size}${REA ? '' : '; --rea also follows the ones built in code'}): ${[...routes].sort().join('  ')}`);
  }
  say.report('\n[ast] rea parsed the call, its address a literal (with --rea); [call] a call read here, its address built from parts ({})'
    + '\nor taken from the value just above it;'
    + '\n[named] a string that reads as an address, no call seen: a table of paths, or the address of a call that takes it'
    + '\nfrom a variable. These are candidates, not calls to try: open the matching section in the site and record its traffic.');
  // Last, where the eye lands when the scan ends: the requests the export sends, and whether any has left the code.
  showMapped('endpoints.json', mapped['endpoints.json']);
  const changed = mapped['endpoints.json'].filter((r) => (r.status === 'absent' && !r.expected) || r.status === 'method').length;
  say.report(changed
    ? `\n${changed} request${changed === 1 ? '' : 's'} the export sends ${changed === 1 ? 'is' : 'are'} gone from the site's code or called another way: see NEW and "another method" above.`
    : '\nEvery request the export sends is still in the site\'s code.');

  if (JSON_TO) {
    const json = JSON.stringify({
      scanned: new Date().toISOString(),
      rea: REA ? REA_VERSION : null,
      files: [...files.keys()],
      failed: [...found.failed].map(([u, why]) => ({ file: new URL(u).pathname, why })),
      services, calls, pages, app, legacyPages: legacy, routes: [...routes].sort(), mapped,
      sourceMaps: evidence.sourceMaps, parsedInPart: evidence.partial, unparsed: evidence.unparsed, notAnalyzed: evidence.failed,
    }, null, 2) + '\n';
    if (JSON_TO === '-') process.stdout.write(json);
    else {
      writeFileSync(resolve(JSON_TO), json);
      say.progress('Wrote ' + resolve(JSON_TO));
    }
  }
  if (!FROM && !SAVE) rmSync(dir, { recursive: true, force: true });
  else if (SAVE) say.progress(`Kept the scripts in ${dir} (site code, not records; still, keep it out of the repository). Run again on them with --from.`);
  // The scan's finding that matters to the collector: a request it sends that the site's code has dropped or changed.
  process.exitCode = changed ? EXIT.findings : EXIT.ok;
  // Exiting closes the browser; stdout is drained first, so a piped --json - arrives whole.
  if (!KEEP) process.stdout.write('', () => process.exit());
}

main().catch((e) => {
  console.error('Error: ' + (e?.message || e));
  if (say.debug) console.error(String(e?.stack || e));
  process.exit(EXIT.failed);
});
