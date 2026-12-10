import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';

export const HELP = `Usage: npm run export -- [options]

Export test results and lab histories by default. The exporter opens a
browser and writes to ./maccabi-export-YYYY-MM-DD/ using the date in Israel.
It never orders a medical file.

Sections and output
  --all                   Export all sections and any available medical file.
  --steps STEP[,STEP…]    Export selected steps and their prerequisites.
                          See src/core/steps.ts for step names.
  --out PARENT_DIR        Put the dated export folder inside PARENT_DIR.
                          Default is the current directory.
  --refresh EXPORT_DIR    Refresh selected sections in an existing folder.
                          Defaults to test results and lab histories. Reuses
                          existing PDFs. Cannot be combined with --out.

Browser and sign-in
  --keep-browser, --keep  Leave the browser open after the run.
  --no-browser            Run without a browser. Uses password sign-in by default.
  --sms                   Sign in with a six-digit code. Requires --no-browser.
  --phone N               Use entry N from the phone list, starting at 1.
                          Requires --sms.
  -h, --help              Show usage and examples, then exit.

Examples
  npm run export
  npm run export -- --steps visits,referrals --out ~/health
  npm run export -- --refresh ~/health/maccabi-export-2026-12-01
  npm run export -- --all --refresh ~/health/maccabi-export-2026-12-01
  npm run export -- --no-browser --sms

Setup and reruns in docs/cli.md
`;

/** The message is written for the terminal and contains no record details. */
export class ExportMessage extends Error {}

/** @param {string[]} args */
export function exportOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      all: { type: 'boolean' },
      steps: { type: 'string' },
      out: { type: 'string' },
      refresh: { type: 'string' },
      keep: { type: 'boolean' },
      'keep-browser': { type: 'boolean' },
      'no-browser': { type: 'boolean' },
      sms: { type: 'boolean' },
      phone: { type: 'string' },
    },
  });
  const steps = values.steps?.split(',').map((step) => step.trim());
  if (steps?.some((step) => !step)) {
    throw new ExportMessage('--steps requires comma-separated step names, for example visits,referrals.');
  }
  if (values.all && steps) throw new ExportMessage('Choose either --all or --steps.');
  if (values.out === '' || values.refresh === '') {
    throw new ExportMessage(values.out === '' ? '--out requires a parent directory.' : '--refresh requires an existing export folder.');
  }
  if (values.out && values.refresh) throw new ExportMessage('Choose either --refresh or --out.');
  if (values.sms && !values['no-browser']) throw new ExportMessage('--sms requires --no-browser.');
  if (values.phone !== undefined && !values.sms) throw new ExportMessage('--phone requires --sms.');
  const phone = values.phone === undefined ? undefined : Number(values.phone);
  if (phone !== undefined && (!/^\d+$/.test(values.phone ?? '') || !Number.isSafeInteger(phone) || phone < 1)) {
    throw new ExportMessage('--phone requires a phone-list entry number of 1 or higher.');
  }
  return {
    all: values.all ?? false, steps: steps ?? ['testResults'], out: values.out ?? '.',
    refresh: values.refresh, keep: values['keep-browser'] || values.keep || false,
    noBrowser: values['no-browser'] ?? false, sms: values.sms ?? false, phone,
  };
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
  process.stdout.write(prompt);
  try {
    return await input.question('', { signal: closed.signal });
  } catch {
    throw new ExportMessage('SMS sign-in stopped before a code was submitted.');
  } finally {
    input.close();
    process.stdout.write('\n');
  }
}
