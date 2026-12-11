// How the terminal scripts read their command line, so each one behaves the same (clig.dev's basics): -h or
// --help anywhere prints the script's usage and exits 0 before it does anything; an option it does not know, a
// value missing or given to a switch, or a stray argument is refused before it does anything, naming the closest
// option it does know, with exit status 2. A mistyped flag never runs a different mode against the account.
//
// It imports nothing but Node's own modules: drift-update.mjs uses it before the checkout's dependencies exist.
import { writeSync } from 'node:fs';
import { parseArgs } from 'node:util';

/** A mistake in the command line. Its message names options and values the user typed, never a record. */
export class UsageError extends Error {}

/**
 * The exit status of a command line that was refused. The drift check, whose 2 already means "could not check",
 * passes 64 (sysexits' EX_USAGE) instead, so a scheduled run with a bad flag does not read as a failed check.
 */
export const USAGE_EXIT = 2;

/**
 * The edit distance between two words, an adjacent swap counted as one edit (optimal string alignment).
 * @param {string} a
 * @param {string} b
 */
export function distance(a, b) {
  /** @type {number[][]} */
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * The one of `choices` that `word` is most likely a typo of, or undefined when none is close: a third of the
 * word's length in edits, and at least one.
 * @param {string} word
 * @param {readonly string[]} choices
 */
export function closest(word, choices) {
  let best;
  let bestDistance = Infinity;
  for (const choice of choices) {
    const d = distance(word.toLowerCase(), choice.toLowerCase());
    if (d < bestDistance) [best, bestDistance] = [choice, d];
  }
  return bestDistance > 0 && bestDistance <= Math.max(1, Math.floor(word.length / 3)) ? best : undefined;
}

/** @typedef {Record<string, { type: 'string' | 'boolean'; short?: string }>} Options */

/**
 * The command line's options, by Node's parseArgs, strict and with no positional arguments; its errors as
 * UsageErrors that say what to type instead.
 * @param {string[]} args
 * @param {Options} options
 * @returns {Record<string, string | boolean | undefined>}
 */
export function readArgs(args, options) {
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new UsageError(usageMessage(/** @type {any} */ (error), options));
  }
}

/** @param {{ code?: string; message: string }} error @param {Options} options */
function usageMessage(error, options) {
  const quoted = error.message.match(/'([^']+)'/)?.[1] ?? '';
  if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
    const name = quoted.split('=')[0];
    const near = closest(name, Object.keys(options).map((o) => '--' + o));
    return `Unknown option ${name}.` + (near ? ` Did you mean ${near}?` : '');
  }
  if (error.code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
    return `Unexpected argument ${JSON.stringify(quoted)}. This command takes options only.`;
  }
  if (error.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
    const name = quoted.split(' ')[0];
    if (/does not take an argument/.test(error.message)) return `Option ${name} does not take a value.`;
    return `Option ${name} requires a value.`;
  }
  return error.message;
}

/**
 * Reads the command line for a script: prints `help` and exits 0 on -h or --help; otherwise returns what
 * `check` makes of the options, or prints the mistake and where the usage is, and exits 2.
 * @template T
 * @param {string[]} args
 * @param {Options} options
 * @param {{ help: string; command: string; exit?: number }} usage `command` as the user types it before --help, such as
 *   `npm run drift --`; `exit` the status for a refused command line, USAGE_EXIT unless given
 * @param {(values: Record<string, string | boolean | undefined>) => T} check further rules, throwing UsageError
 * @returns {T}
 */
export function commandLine(args, options, { help, command, exit = USAGE_EXIT }, check) {
  if (args.includes('-h') || args.includes('--help')) {
    writeSync(1, help);
    process.exit(0);
  }
  try {
    return check(readArgs(args, options));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    writeSync(2, `Error: ${error.message}\nRun ${command} --help for usage.\n`);
    process.exit(exit);
  }
}

/**
 * Ctrl-C and SIGTERM for a script with nothing to save on the way out: it says so and exits at once, 130 or 143, as a
 * shell reports those signals. Exiting runs Node's 'exit' handlers, which Node skips when a signal kills it, so the
 * browser openBrowser started is closed (unless --keep) instead of being left holding the live profile.
 * @param {(signal: NodeJS.Signals) => void} [before] what to do first, such as a notification; its errors are ignored
 */
export function exitOnSignal(before) {
  // Kept listening while it stops, so a second signal (a Ctrl-C passed on by drift-update.mjs on top of the
  // terminal's own) is ignored instead of killing the process in the middle of `before`.
  let stopping = false;
  /** @param {NodeJS.Signals} signal */
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    writeSync(2, '\nStopped.\n');
    try {
      before?.(signal);
    } catch { /* stopping matters more */ }
    process.exit(signal === 'SIGTERM' ? 143 : 130);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
