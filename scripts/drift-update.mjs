// The weekly drift check's entry for a checkout kept only for the check: brings that checkout to GitHub's main, and
// its dependencies with it, then runs scripts/drift-check.mjs with the arguments it was given, as a new process from
// what is now on disk. It imports nothing but Node's own modules (and drift-due.mjs and cli-args.mjs, which import only those), so it
// runs in a checkout whose node_modules is missing or stale, which drift-check.mjs cannot. It refuses a checkout with
// changes of its own (ignored files, such as .env and .cache, don't count): those are someone's work, not this
// script's to move.
//
//   node scripts/drift-update.mjs --notify --due tue@03:30   what the agent runs, after `npm run drift -- --install --repo DIR --update`
//   node scripts/drift-update.mjs --notify     the same, now, whether or not it is due
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandLine, EXIT, UsageError } from './cli-args.mjs';
import { parseDue, whenDue, withoutDue } from './drift-due.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const HELP = `Usage: node scripts/drift-update.mjs [--notify] [--due DAY@HH:MM]

The scheduled drift check's entry for a checkout kept only for it: brings the
checkout to GitHub's main and its dependencies with it, then runs
scripts/drift-check.mjs with the same options. Installed by
npm run drift -- --install --repo DIR --update.

  --notify             Show a macOS notification with the outcome.
  --due DAY@HH:MM      Run only when no check has begun since that time.
  -h, --help           Show this help, then exit.
  --version            Print the version, then exit.

Exit status
  The check's own (npm run drift -- --help), and also:
  0    No check was due, so nothing ran.
  1    The checkout could not be updated, or the check could not start.
  2    The command line was refused. Nothing ran.
`;
commandLine(args, { notify: { type: 'boolean' }, due: { type: 'string' } },
  { help: HELP, command: 'node scripts/drift-update.mjs' }, (v) => {
    try {
      if (v.due !== undefined) parseDue(String(v.due));
    } catch (e) {
      throw new UsageError(/** @type {Error} */ (e).message);
    }
    return v;
  });

// Started at login as well as weekly (drift-due.mjs): nothing to do, and nothing fetched, unless a check is due.
const due = whenDue(args, root);
if (!due.run) {
  console.log(new Date().toISOString() + ' ' + due.why);
  process.exit(0);
}

/** @param {string[]} a */
function git(...a) {
  return execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
}

function update() {
  if (git('status', '--porcelain')) throw new Error('it runs only in a checkout with no changes of its own, and ' + root + ' has some.');
  const lock = git('rev-parse', 'HEAD:package-lock.json');
  git('fetch', '--quiet', 'origin', 'main');
  git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  if (git('rev-parse', 'HEAD:package-lock.json') !== lock || !existsSync(join(root, 'node_modules'))) {
    // launchd's PATH may not reach the npm that came with this node, nor the node that npm's `#!/usr/bin/env node`
    // looks for: put this node's folder first on the PATH npm gets.
    const bin = dirname(process.execPath);
    const npm = join(bin, 'npm');
    const PATH = [bin, process.env.PATH].filter(Boolean).join(delimiter);
    // Nobody is at the machine, and .env beside it holds the sign-in: no package's install script runs here. None of
    // the dependencies needs one (the tests and the bundle the check builds work without).
    execFileSync(existsSync(npm) ? npm : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', env: { ...process.env, PATH } });
  }
}

try {
  update();
} catch (e) {
  console.error('Error: Could not update the checkout: ' + (e instanceof Error ? e.message : String(e)));
  if (args.includes('--notify')) {
    try {
      execFileSync('osascript', ['-e', 'display notification "Could not update its checkout. See .cache/drift/launchd.log" with title "Maccabi drift check"'], { timeout: 10_000 });
    } catch { /* not on a Mac, or no session to show it in: the log has it */ }
  }
  process.exit(EXIT.failed);
}
// Not spawnSync: while it waits, this process could take no signal. A Ctrl-C or SIGTERM sent to this process alone
// (as launchd stops a job) is passed on, and the check stops as it would on its own (130 or 143, notifying under --notify).
const check = spawn(process.execPath, [join(root, 'scripts', 'drift-check.mjs'), ...withoutDue(args)], { stdio: 'inherit' });
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) process.on(signal, () => check.kill(signal));
check.on('error', (e) => {
  console.error('Error: Could not start the drift check: ' + e.message);
  process.exit(EXIT.failed);
});
check.on('exit', (code, signal) => process.exit(code ?? (signal === 'SIGTERM' ? EXIT.terminated : signal === 'SIGINT' ? EXIT.interrupted : EXIT.failed)));
