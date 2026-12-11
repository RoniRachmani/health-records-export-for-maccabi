import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { closest, EXIT, readArgs, UsageError } from './cli-args.mjs';

/**
 * The collector's step names in run order, as STEP_ORDER in src/core/steps.ts has them (test/headless.test.ts holds
 * the two in step). Kept here so --help and a mistyped --steps are answered before the collector is bundled.
 */
export const STEP_NAMES = [
  'profileAndDoctors', 'emptySections', 'medications', 'purchases', 'hospitalStays', 'savedDocuments', 'testResults',
  'visits', 'referrals', 'approvals', 'vaccinations', 'letters', 'doctorCommunications', 'infoPages',
];

/**
 * How long one answer from Maccabi may take, in seconds, unless --timeout says otherwise: the extension's
 * TAB_FETCH_TIMEOUT_MS (src/extension/background/tab.ts), which test/headless.test.ts holds this to.
 */
export const DEFAULT_TIMEOUT_S = 600;

// The statuses every terminal script shares, so the export's help and its runs say the same numbers as the rest.
export { EXIT };

/** @param {string[]} words @param {string} indent @param {number} width */
function wrap(words, indent, width = 78) {
  const lines = [indent];
  for (const word of words) {
    const last = lines.length - 1;
    if (lines[last].length > indent.length && lines[last].length + 1 + word.length > width) lines.push(indent + word);
    else lines[last] += (lines[last].length > indent.length ? ' ' : '') + word;
  }
  return lines.join('\n');
}

/** The step names, wrapped for a help screen, as the export and the drift check list them. */
export const STEP_LIST = wrap(STEP_NAMES.map((name, i) => name + (i < STEP_NAMES.length - 1 ? ',' : '')), '  ');

export const HELP = `Usage: npm run export -- [options]

Export your Maccabi Online records to a folder, as the extension's ZIP would
hold them. By default it exports test results and lab histories, opens a
browser, and writes ./maccabi-export-YYYY-MM-DD/ (the date in Israel). It never
orders a medical file. A new sign-in ends your other Maccabi Online sessions.

Examples
  npm run export                                # test results, in a browser
  npm run export -- --no-browser                # the same, signed in from Node
  npm run export -- --steps visits,referrals    # two sections and their needs
  npm run export -- --all --refresh maccabi-export-2026-12-01  # refresh it all
  npm run export -- --no-browser -q --json -    # for a script: JSON on stdout

Sections and output
  --all                   Export all sections and any available medical file.
  --steps STEP[,STEP…]    Export selected steps and their prerequisites.
                          Step names are listed below.
  --out PARENT_DIR        Put the dated export folder inside PARENT_DIR.
                          Default is the current directory.
  --refresh EXPORT_DIR    Update the selected sections in an existing folder,
                          keeping what it has. Defaults to test results and
                          lab histories. Cannot be combined with --out.
  --json FILE             Also write the outcome as JSON: the folder, file
                          counts, problems by step, the resume command.
                          Progress goes to stderr; stdout gets the folder's
                          path, or with --json -, the JSON instead.

Sign-in
  --no-browser            Run without a browser, and sign in with the
                          password unless --sms is given.
  --sms                   Sign in with a six-digit code typed in the terminal.
                          Requires --no-browser and a terminal on stdin.
  --phone N               Use entry N from the phone list, starting at 1.
                          Requires --sms.
  --keep-browser, --keep  Leave the browser open after the run.

Requests
  --timeout SECONDS       Give up on one Maccabi answer after SECONDS.
                          Default ${DEFAULT_TIMEOUT_S} (ten minutes).

Messages and help
  -q, --quiet             Print only errors, warnings and prompts to stderr.
  -d, --debug             Print the full error behind a failure to stderr.
                          It can include details from your records.
  -h, --help              Show usage and examples, then exit.
  --version               Print the version, then exit.

Steps, in run order
${STEP_LIST}
  testResults includes lab histories; emptySections checks allergies,
  appointments and requests. Each section's steps: docs/sections.md.

Ctrl-C stops the run, saves what it collected and prints the command that
picks up from there. Press Ctrl-C again to quit at once.

Exit status
  ${EXIT.ok}    Complete.
  ${EXIT.failed}    Stopped or failed. Files collected so far are kept.
  ${EXIT.usage}    The command line was refused. Nothing ran.
  ${EXIT.findings}    Complete, with collection problems listed in export-errors.json.
  ${EXIT.interrupted}  Interrupted (${EXIT.terminated} for SIGTERM). Files so far are kept.

Setup, sign-in, reruns and every script's options: docs/cli.md
`;

/** The message is written for the terminal and contains no record details. */
export class ExportMessage extends Error {}

/** The export's options, for readArgs. */
export const EXPORT_ARGS = /** @type {const} */ ({
  all: { type: 'boolean' },
  steps: { type: 'string' },
  out: { type: 'string' },
  refresh: { type: 'string' },
  keep: { type: 'boolean' },
  'keep-browser': { type: 'boolean' },
  'no-browser': { type: 'boolean' },
  sms: { type: 'boolean' },
  phone: { type: 'string' },
  timeout: { type: 'string' },
  json: { type: 'string' },
  quiet: { type: 'boolean', short: 'q' },
  debug: { type: 'boolean', short: 'd' },
});

/**
 * The export's rules over its parsed options, as UsageErrors.
 * @param {Record<string, string | boolean | undefined>} raw
 */
export function exportChecks(raw) {
  const values = /** @type {{ all?: boolean; steps?: string; out?: string; refresh?: string; keep?: boolean; 'keep-browser'?: boolean;
    'no-browser'?: boolean; sms?: boolean; phone?: string; timeout?: string; json?: string; quiet?: boolean; debug?: boolean }} */ (raw);
  const steps = values.steps?.split(',').map((step) => step.trim());
  if (steps?.some((step) => !step)) {
    throw new UsageError('--steps requires comma-separated step names, for example visits,referrals.');
  }
  for (const step of steps ?? []) {
    if (STEP_NAMES.includes(step)) continue;
    const near = closest(step, STEP_NAMES);
    throw new UsageError(`Unknown step ${JSON.stringify(step)}.` + (near ? ` Did you mean ${near}?` : ` Steps: ${STEP_NAMES.join(', ')}.`));
  }
  if (values.all && steps) throw new UsageError('Choose either --all or --steps.');
  if (values.out === '' || values.refresh === '') {
    throw new UsageError(values.out === '' ? '--out requires a parent directory.' : '--refresh requires an existing export folder.');
  }
  if (values.out && values.refresh) throw new UsageError('Choose either --refresh or --out.');
  if (values.json === '') throw new UsageError('--json requires a path, or - for stdout.');
  if (values.sms && !values['no-browser']) throw new UsageError('--sms requires --no-browser.');
  if (values.phone !== undefined && !values.sms) throw new UsageError('--phone requires --sms.');
  const phone = values.phone === undefined ? undefined : Number(values.phone);
  if (phone !== undefined && (!/^\d+$/.test(values.phone ?? '') || !Number.isSafeInteger(phone) || phone < 1)) {
    throw new UsageError('--phone requires a phone-list entry number of 1 or higher.');
  }
  const timeout = values.timeout === undefined ? DEFAULT_TIMEOUT_S : seconds('--timeout', values.timeout);
  return {
    all: values.all ?? false, steps: steps ?? ['testResults'], out: values.out ?? '.',
    refresh: values.refresh, keep: values['keep-browser'] || values.keep || false,
    noBrowser: values['no-browser'] ?? false, sms: values.sms ?? false, phone, timeoutMs: timeout * 1000,
    json: values.json, quiet: values.quiet ?? false, debug: values.debug ?? false,
  };
}

/**
 * A whole number of seconds, at least one, for an option such as --timeout, or a UsageError.
 * @param {string} name @param {string} value
 */
export function seconds(name, value) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < 1) {
    throw new UsageError(`${name} takes a whole number of seconds of 1 or more, such as ${name} 120.`);
  }
  return n;
}

/** The export's options from its command line, or a UsageError. @param {string[]} args */
export const exportOptions = (args) => exportChecks(readArgs(args, EXPORT_ARGS));

/**
 * The rule the terminal itself decides: --sms reads the code from the terminal, so with no terminal on stdin (a
 * pipe, a schedule, </dev/null) it is refused before the sign-in, when no code has been sent yet. The code exists
 * only once Maccabi sends it, so there is nothing a pipe could have held.
 * @template {{ sms: boolean }} T @param {T} options @param {boolean} stdinIsTerminal
 */
export function terminalChecks(options, stdinIsTerminal) {
  if (options.sms && !stdinIsTerminal) {
    throw new UsageError('--sms asks for the code in the terminal, and input is not a terminal. No code was sent. '
      + 'Run it in a terminal, or sign in with the password.');
  }
  return options;
}

/** @param {string} number */
export function phoneLabel(number) {
  const last = number.match(/\d{2}$/)?.[0];
  return last ? 'number ending in ' + last : 'number hidden';
}

/** @param {string} prompt */
export async function readSmsCode(prompt) {
  // Let readline manage the terminal and line editing, but discard its echo and history.
  const output = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY), historySize: 0 });
  const closed = new AbortController();
  input.once('close', () => closed.abort());
  // The prompt goes to stderr with the progress, so it shows when stdout is redirected.
  process.stderr.write(prompt);
  try {
    return await input.question('', { signal: closed.signal });
  } catch {
    throw new ExportMessage('SMS sign-in stopped before a code was submitted.');
  } finally {
    input.close();
    process.stderr.write('\n');
  }
}
