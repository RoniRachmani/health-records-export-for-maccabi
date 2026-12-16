// scripts/headless-export.mjs puts two seams of its own under the collector: the Maccabi Online page as
// a Transport (requests evaluated inside the page) and a folder as a Sink. Here the "page" evaluates the
// in-page sources for real, with fetch answered by the fake Maccabi, and the folder is a temp dir; the
// collector's own test-results step runs over them and writes what the extension would write.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Collector, newCtx, runStep, type HttpRequest, type HttpResponse } from '../src/core';
// What the script bundles into dist-cli/, from the sources.
import * as core from '../src/cli/index';
import { EXPORT_ERRORS, INSTRUCTION_POINTERS } from '../src/extension/shared/readme';
import { FILE_LAYOUT } from '../src/extension/shared/state';
import { TAB_FETCH_TIMEOUT_MS } from '../src/extension/background/tab';
import { folderSink, keepAlive, pageTransport, refreshFolder, sessionOf, SINK_STATE } from '../scripts/headless-lib.mjs';
import { DEFAULT_TIMEOUT_S, EXPORT_ARGS, exportOptions, HELP, phoneLabel, seconds, STEP_NAMES, terminalChecks } from '../scripts/headless-console.mjs';
import { closest, distance, npmTook, readArgs, VERSION } from '../scripts/cli-args.mjs';
import { fakeMaccabi, htmlParser, MID } from './fakes';

/** A page whose evaluate runs the expression as the browser would, with fetch and XMLHttpRequest answered by routes. */
function fakePage(routes: ReturnType<typeof fakeMaccabi>['routes'], snapshot: Record<string, unknown>) {
  const answer = (req: HttpRequest): HttpResponse => {
    const url = new URL(req.url);
    for (const r of routes) {
      const res = r({ ...req, url: url.pathname + url.search }, url);
      if (res) return res;
    }
    return { status: 404, redirected: false, contentType: 'text/html', bytes: new TextEncoder().encode('not found') };
  };
  const fetch = async (url: string, init: RequestInit) => {
    const r = answer({ url, method: init.method as string, headers: init.headers as Record<string, string>, body: init.body as string });
    return new Response(r.bytes as BodyInit, { status: r.status, headers: { 'content-type': r.contentType } });
  };
  class XMLHttpRequest {
    status = 0;
    responseText = '';
    onload: (() => void) | null = null;
    private req: HttpRequest = { url: '', method: 'GET', headers: {} };
    open(method: string, url: string) { this.req = { ...this.req, method, url }; }
    setRequestHeader(k: string, v: string) { this.req.headers![k] = v; }
    send(body?: string) {
      const r = answer({ ...this.req, body });
      this.status = r.status;
      this.responseText = new TextDecoder().decode(r.bytes);
      this.onload?.();
    }
  }
  const events: string[] = [];
  const timeouts: (number | undefined)[] = [];
  const scope = { fetch, XMLHttpRequest, location: { hostname: snapshot.host, pathname: snapshot.path },
    document: { cookie: snapshot.cookie, dispatchEvent: (e: { type: string }) => events.push(e.type) },
    sessionStorage: { getItem: () => snapshot.jwt }, window: {}, MouseEvent: class { constructor(readonly type: string) {} },
    AbortController, setTimeout, clearTimeout, btoa, String, Number, Array, Uint8Array, Promise, URL };
  const evaluate = (expression: string, timeoutMs?: number) => {
    timeouts.push(timeoutMs);
    return new Function(...Object.keys(scope), 'return (' + expression + ')')(...Object.values(scope));
  };
  return { evaluate, events, timeouts, probe: async (e: string, fallback: unknown) => { try { return await evaluate(e); } catch { return fallback; } } };
}

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('headless export', () => {
  it('validates option values and conflicts while keeping the browser flag alias', () => {
    expect(exportOptions(['--keep-browser']).keep).toBe(true);
    expect(exportOptions(['--keep']).keep).toBe(true);
    expect(exportOptions(['--steps', 'visits, referrals']).steps).toEqual(['visits', 'referrals']);
    expect(exportOptions(['--refresh', 'export folder']).steps).toEqual(['testResults']);
    expect(exportOptions(['--no-browser', '--sms', '--phone', '2']).phone).toBe(2);
    expect(() => exportOptions(['--refersh'])).toThrow('Unknown option');
    expect(() => exportOptions(['--out', '--keep'])).toThrow('--out');
    expect(() => exportOptions(['--steps', ',,'])).toThrow('comma-separated');
    expect(() => exportOptions(['--all', '--steps', 'visits'])).toThrow('Choose either --all or --steps');
    expect(() => exportOptions(['--refresh', 'export', '--out', '.'])).toThrow('Choose either --refresh or --out');
    expect(() => exportOptions(['--sms'])).toThrow('--sms requires --no-browser');
    expect(() => exportOptions(['--phone', '2'])).toThrow('--phone requires --sms');
    expect(() => exportOptions(['--no-browser', '--sms', '--phone', '0'])).toThrow('1 or higher');
    expect(phoneLabel('052-0000039')).toBe('number ending in 39');
  });

  it('takes the standard short flags, a timeout in seconds, and quiet', () => {
    expect(exportOptions([])).toMatchObject({ quiet: false, debug: false, timeoutMs: DEFAULT_TIMEOUT_S * 1000 });
    expect(exportOptions(['-q', '-d'])).toMatchObject({ quiet: true, debug: true });
    expect(exportOptions(['--quiet', '--timeout', '90']).timeoutMs).toBe(90_000);
    expect(() => exportOptions(['--timeout', '0'])).toThrow('--timeout takes a whole number of seconds of 1 or more');
    expect(() => exportOptions(['--timeout', '1.5'])).toThrow('whole number');
    expect(() => seconds('--timeout', '1e3')).toThrow('whole number');
    // --json takes a file or - for stdout, and an empty one is refused rather than read as stdout.
    expect(exportOptions([]).json).toBeUndefined();
    expect(exportOptions(['--json', '-']).json).toBe('-');
    expect(exportOptions(['--json', 'out.json']).json).toBe('out.json');
    expect(() => exportOptions(['--json', ''])).toThrow('--json requires a path, or - for stdout.');
    // The default is the time the extension gives one request in the tab.
    expect(DEFAULT_TIMEOUT_S * 1000).toBe(TAB_FETCH_TIMEOUT_MS);
  });

  it('suggests the option or step a typo meant, and refuses what it cannot place', () => {
    expect(() => exportOptions(['--refersh'])).toThrow('Unknown option --refersh. Did you mean --refresh?');
    expect(() => exportOptions(['--al'])).toThrow('Did you mean --all?');
    expect(() => exportOptions(['--steps', 'vists'])).toThrow('Unknown step "vists". Did you mean visits?');
    expect(() => exportOptions(['--steps', 'xyzzy'])).toThrow('Steps: profileAndDoctors, emptySections,');
    // A slip of case is a typo too: camelCase step names invite it.
    expect(() => exportOptions(['--steps', 'testresults'])).toThrow('Did you mean testResults?');
    expect(() => exportOptions(['--steps', 'Visits'])).toThrow('Did you mean visits?');
    expect(() => exportOptions(['--Steps', 'visits'])).toThrow('Did you mean --steps?');
    expect(() => exportOptions(['export'])).toThrow('Unexpected argument "export"');
    expect(() => exportOptions(['--keep=1'])).toThrow('Option --keep does not take a value.');
    expect(() => exportOptions(['--out'])).toThrow('Option --out requires a value.');
    expect(exportOptions(['--debug']).debug).toBe(true);
    expect(distance('refersh', 'refresh')).toBe(1);
    expect(closest('--xyz', ['--all', '--out'])).toBeUndefined();
    expect(readArgs(['--n', 'x'], { n: { type: 'string' } })).toEqual({ n: 'x' });
  });

  it('exits on a signal through the exit handlers, and refuses a command line with status 2 in every script', async () => {
    const { spawn, spawnSync } = await import('node:child_process');
    const args = new URL('../scripts/cli-args.mjs', import.meta.url).href;
    const waiting = `import { exitOnSignal } from ${JSON.stringify(args)};
      exitOnSignal(() => process.stdout.write('before;'));
      process.on('exit', () => process.stdout.write('exit handler'));
      setInterval(() => {}, 1000); process.stdout.write('ready;');`;
    for (const [signal, status] of [['SIGTERM', 143], ['SIGINT', 130]] as const) {
      const child = spawn(process.execPath, ['--input-type=module', '-e', waiting]);
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        if (out === 'ready;') child.kill(signal);
      });
      const code = await new Promise((done) => child.on('exit', done));
      expect([code, out]).toEqual([status, 'ready;before;exit handler']);
    }
    const refused = spawnSync(process.execPath, ['--input-type=module', '-e', `import { commandLine } from ${JSON.stringify(args)};
      commandLine(['--nope'], {}, { help: '', command: 'drift --' }, (v) => v);`], { encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('Unknown option --nope.');
    const swallowed = spawnSync(process.execPath, ['--input-type=module', '-e', `import { commandLine } from ${JSON.stringify(args)};
      commandLine([], { all: { type: 'boolean' } }, { help: '', command: 'npm run export --' }, (v) => v);`],
    { encoding: 'utf8', env: { ...process.env, npm_lifecycle_event: 'export', npm_config_user_agent: 'npm/11.19.0', npm_config_all: 'true' } });
    expect(swallowed.status).toBe(2);
    expect(swallowed.stderr).toContain('npm took --all as its own setting');
    expect(swallowed.stderr).toContain('npm run export -- OPTIONS');
    // --version anywhere prints the repository's version and exits 0 before anything is checked.
    const version = spawnSync(process.execPath, ['--input-type=module', '-e', `import { commandLine } from ${JSON.stringify(args)};
      commandLine(['--nope', '--version'], {}, { help: '', command: 'npm run export --' }, (v) => v);`], { encoding: 'utf8' });
    expect([version.status, version.stdout]).toEqual([0, VERSION + '\n']);
    expect(VERSION).toBe(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  });

  it('refuses --sms with no terminal to type the code in, before anything is sent', () => {
    const sms = exportOptions(['--no-browser', '--sms']);
    expect(terminalChecks(sms, true)).toBe(sms);
    expect(() => terminalChecks(sms, false)).toThrow('No code was sent.');
    expect(terminalChecks(exportOptions(['--no-browser']), false).sms).toBe(false);
  });

  it('exports the fake site end to end with HREM_FAKE_SITE=1: no sign-in, a folder, the JSON outcome', async () => {
    const { spawnSync } = await import('node:child_process');
    const out = mkdtempSync(join(tmpdir(), 'fake-export-'));
    try {
      const run = spawnSync(process.execPath, [new URL('../scripts/headless-export.mjs', import.meta.url).pathname,
        '--steps', 'vaccinations', '--out', out, '-q', '--json', '-'], {
        encoding: 'utf8', timeout: 90_000, env: { ...process.env, HREM_FAKE_SITE: '1', MACCABI_USERNAME: '', MACCABI_PASSWORD: '' },
      });
      expect(run.stderr).toBe('');
      expect(run.status).toBe(0);
      const result = JSON.parse(run.stdout);
      expect(result).toMatchObject({ outcome: 'complete', exit: 0, steps: ['profileAndDoctors', 'vaccinations'], problems: { thisRun: 0 } });
      expect(result.files.added).toBeGreaterThan(0);
      expect(readdirSync(result.folder)).toEqual(expect.arrayContaining(['README.md', 'profile', 'vaccinations']));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 120_000);

  it('reads 1Password without blocking, says so first, and leaves no op behind when it exits', async () => {
    const { spawnSync } = await import('node:child_process');
    const bin = mkdtempSync(join(tmpdir(), 'fake-op-'));
    // A stand-in op: `read` prints the reference's last part; a reference to "slow" waits, as op does on a locked app.
    writeFileSync(join(bin, 'op'), `#!/bin/sh\necho $$ > "${bin}/pid"\ncase "$3" in *slow*) sleep 30;; *refused*) echo "[ERROR] 2026/12/11 03:50:00 authorization prompt dismissed, please try again" >&2; exit 1;; esac\nprintf %s "\${3##*/}"\n`, { mode: 0o755 });
    const browser = new URL('../scripts/maccabi-browser.mjs', import.meta.url).href;
    const run = (user: string, then: string) => spawnSync(process.execPath, ['--input-type=module', '-e',
      `import { credentials } from ${JSON.stringify(browser)}; ${then}`], {
      encoding: 'utf8', timeout: 10_000,
      env: { ...process.env, PATH: bin + ':' + process.env.PATH, MACCABI_USERNAME: user, MACCABI_PASSWORD: 'op://v/i/secret' },
    });
    try {
      const read = run('op://v/i/someone', 'process.stdout.write(JSON.stringify(await credentials()));');
      expect(JSON.parse(read.stdout)).toEqual({ username: 'someone', password: 'secret' });
      expect(read.stderr).toBe('Reading the Maccabi sign-in from 1Password. If 1Password asks, allow it there.\n');
      // A refusal says op's own reason, without its log prefix.
      const refused = run('op://v/i/refused', 'await credentials().catch((e) => process.stdout.write(e.message));');
      expect(refused.stdout).toMatch(/^1Password could not read MACCABI_USERNAME\. 1Password said: authorization prompt dismissed, please try again\. Unlock/);
      // Exiting while op waits (as a signal handler does) ends op too.
      const left = run('op://v/i/slow', 'credentials(); setTimeout(() => process.exit(0), 500);');
      expect(left.status).toBe(0);
      const pid = Number(readFileSync(join(bin, 'pid'), 'utf8'));
      await new Promise((done) => setTimeout(done, 200));
      expect(() => process.kill(pid, 0)).toThrow();
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('names the options npm took for itself when they came without --', () => {
    // As npm 11 sets them (measured): `npm run export --all --no-browser --out /tmp/x --phone=2`.
    const npm = { npm_lifecycle_event: 'export', npm_config_user_agent: 'npm/11.19.0 node/v24.21.0 darwin arm64' };
    expect(npmTook(EXPORT_ARGS, { ...npm, npm_config_all: 'true', npm_config_browser: '', npm_config_out: 'true', npm_config_phone: '2' }))
      .toEqual(['--all', '--out …', '--no-browser', '--phone=2']);
    // `--no-browser --sms`: npm reads --sms as the browser setting's value.
    expect(npmTook(EXPORT_ARGS, { ...npm, npm_config_browser: 'true' })).toEqual(['--no-browser']);
    // `--sms` alone is npm's abbreviation of --message; `--rea` of --read-only.
    expect(npmTook(EXPORT_ARGS, { ...npm, npm_config_message: '' })).toEqual(['--sms']);
    expect(npmTook({ rea: { type: 'boolean' } }, { ...npm, npm_config_read_only: 'true' })).toEqual(['--rea']);
    expect(npmTook(EXPORT_ARGS, { ...npm, npm_config_message: '%s', npm_config_keep: '' })).toEqual([]);
    // With the --, or not started by npm, there is nothing of the script's in npm's settings.
    expect(npmTook(EXPORT_ARGS, npm)).toEqual([]);
    expect(npmTook(EXPORT_ARGS, { npm_config_all: 'true' })).toEqual([]);
    expect(npmTook(EXPORT_ARGS, { ...npm, npm_config_user_agent: 'yarn/4.0.0', npm_config_all: 'true' })).toEqual([]);
  });

  it('knows the collector\'s steps before bundling it, and lists them in its help', () => {
    expect(STEP_NAMES).toEqual(core.STEP_ORDER);
    for (const step of STEP_NAMES) expect(HELP).toContain(step);
    for (const line of HELP.split('\n')) expect(line.length).toBeLessThanOrEqual(80);
  });

  it('runs the test-results step through the page transport and the folder sink, and writes the root files', async () => {
    const { routes } = fakeMaccabi();
    const jwt = 'h.' + btoa(JSON.stringify({ mem_id: MID, gender: 'F' })).replace(/=+$/, '') + '.s';
    const page = fakePage(routes, { host: 'online.maccabi4u.co.il', path: '/sonline/', cookie: '', jwt });
    const session = await sessionOf(page, core);
    expect(session).toEqual({ mid: MID, jwt, gender: 'F' });

    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    const sink = folderSink(core, dir, '0.0.0');
    const c = new Collector({ transport: pageTransport(page, core), sink, html: htmlParser(), clock: { now: () => Date.now(), sleep: async () => {} } }, session!);
    await runStep(c, newCtx(), 'testResults');

    const files = readdirSync(join(dir, 'test-results'));
    expect(files.sort()).toEqual(['details', 'files', 'followed-counter.json', 'history', 'latest-lab-results.json', 'list.json']);
    const list = JSON.parse(readFileSync(join(dir, 'test-results/list.json'), 'utf8'));
    expect(list.endpoint).toBe('POST TestResultsAPI/v1/members/0/{mid}/tests');
    expect(list.data.tests).toHaveLength(4);
    expect(readdirSync(join(dir, 'test-results/details'))).toHaveLength(4);
    expect(readdirSync(join(dir, 'test-results/history'))).toEqual(['HGB_המוגלובין.json']);
    // A PDF came back through the page as base64 and landed byte for byte.
    const pdfs = readdirSync(join(dir, 'test-results/files'));
    expect(pdfs.length).toBeGreaterThan(0);
    expect(readFileSync(join(dir, 'test-results/files', pdfs[0])).subarray(0, 5).toString()).toBe('%PDF-');
    expect(sink.problems).toEqual([]);

    const { files: counts, errors, changes } = sink.writeRootFiles(new Date().toISOString(), ['testResults']);
    expect(errors).toEqual([]);
    const onDisk = (d: string): number => readdirSync(d).reduce((n, f) => n + (statSync(join(d, f)).isDirectory() ? onDisk(join(d, f)) : 1), 0);
    expect(counts).toEqual({ 'test-results': onDisk(join(dir, 'test-results')) });
    expect(changes).toEqual({ added: counts['test-results'], updated: 0, existing: 0, updatedIn: {} });
    const readme = readFileSync(join(dir, 'README.md'), 'utf8');
    expect(readme).toContain('version 0.0.0 (headless-export), file layout ' + FILE_LAYOUT);
    expect(readme).toContain('`test-results/`');
    // Only this step ran: the README says the other sections were left out, never that the site had nothing there.
    expect(readme).toMatch(/This export has no `profile\/`, .*`visit-summaries\/`.* they were not collected in this run/);
    expect(readme).not.toContain('nothing on record for');
    expect(readme).toContain('This run did not order one, and took none from the\nsite.');
    expect(readme).not.toContain('Ordering or downloading it failed');
    expect(JSON.parse(readFileSync(join(dir, EXPORT_ERRORS), 'utf8'))).toEqual([]);
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe(INSTRUCTION_POINTERS['CLAUDE.md']);

    // A refresh into the same folder changes nothing and asks for no document again.
    refreshFolder(core, dir)(session!.mid);
    const refresh = folderSink(core, dir, '0.0.0', true);
    const c2 = new Collector({ transport: pageTransport(page, core), sink: refresh, html: htmlParser(), clock: { now: () => Date.now(), sleep: async () => {} } }, session!);
    await runStep(c2, newCtx(), 'testResults');
    // Documents already there are not asked for (pdfIfMissing returns before the sink), so the log is JSON only, all unchanged.
    expect(new Set(c2.log.map(([, r]) => r))).toEqual(new Set(['unchanged']));
    expect(refresh.writeRootFiles(new Date().toISOString(), ['testResults']).changes)
      .toEqual({ added: 0, updated: 0, existing: counts['test-results'], updatedIn: {} });

    // A record that changed on the site since is counted by its folder, so the summary can say where.
    const json = readdirSync(join(dir, 'test-results')).find((f) => f.endsWith('.json'))!;
    writeFileSync(join(dir, 'test-results', json), '{"changed": true}\n');
    const again = folderSink(core, dir, '0.0.0', true);
    const c3 = new Collector({ transport: pageTransport(page, core), sink: again, html: htmlParser(), clock: { now: () => Date.now(), sleep: async () => {} } }, session!);
    await runStep(c3, newCtx(), 'testResults');
    expect(again.writeRootFiles(new Date().toISOString(), ['testResults']).changes)
      .toMatchObject({ added: 0, updated: 1, updatedIn: { 'test-results': 1 } });
  });

  it('validates a refresh target and checks the member from saved records when available', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    expect(() => refreshFolder(core, dir)).toThrow('generated README.md');
    const sink = folderSink(core, dir, '0.0.0');
    sink.writeRootFiles(new Date().toISOString(), ['visits']);
    // Nothing says whose records these are, so no signed-in member may refresh them.
    expect(() => refreshFolder(core, dir)).toThrow('Could not tell whose records');
    await sink.putJson('test-results/list.json', { data: { tests: [{ member_id: '0' + MID }] } });
    sink.writeRootFiles(new Date().toISOString(), ['testResults']);

    const checkMember = refreshFolder(core, dir);
    expect(() => checkMember(MID)).not.toThrow();
    expect(() => checkMember('99999')).toThrow('does not match');

    // A directory at the optional profile path still falls back to the saved test results.
    mkdirSync(join(dir, 'profile', 'member.json'), { recursive: true });
    expect(() => refreshFolder(core, dir)(MID)).not.toThrow();

    const readme = join(dir, 'README.md');
    writeFileSync(readme, readFileSync(readme, 'utf8').replace('file layout ' + FILE_LAYOUT, 'file layout 0'));
    expect(() => refreshFolder(core, dir)).toThrow('file layout ' + FILE_LAYOUT);
  });

  it('brings a redirect, a failure and an XHR back the way the extension does', async () => {
    const page = fakePage([
      (req) => (req.url.startsWith('/x/redirect') ? { status: 302, redirected: true, contentType: '', bytes: new Uint8Array() } : undefined),
      (req) => (req.url.startsWith('/x/json') ? { status: 200, redirected: false, contentType: 'application/json', bytes: new TextEncoder().encode('{"a":1}') } : undefined),
    ], { host: 'online.maccabi4u.co.il', path: '/sonline/', cookie: '', jwt: null });
    const t = pageTransport(page, core);
    expect(await pageTransport(page, core, 5000).fetch({ url: '/x/json', method: 'GET' })).toMatchObject({ status: 200 });
    expect(page.timeouts.splice(0).filter((ms) => ms !== undefined)).toEqual([5000]);
    expect(await t.pagePath()).toBe('/sonline/');
    const ok = await t.fetch({ url: '/x/json', method: 'GET' });
    expect(ok.status).toBe(200);
    expect(new TextDecoder().decode(ok.bytes)).toBe('{"a":1}');
    expect(await t.xhr({ url: '/x/json', method: 'GET' })).toEqual({ status: 200, text: '{"a":1}' });
    expect(await sessionOf(page, core, 1)).toBeNull(); // no token on the page
    // A request gets the time the extension gives the tab, not the protocol's default; the rest take the default.
    expect(page.timeouts.filter((ms) => ms !== undefined)).toEqual([TAB_FETCH_TIMEOUT_MS]);
    await keepAlive(page, core);
    expect(page.events).toEqual(['mousedown']);
  });

  it('gives up a page request past its time as a TimeoutError, as a Node request does', async () => {
    const slow = { evaluate: async () => { throw new Error('Runtime.evaluate: no reply in 5 s'); }, probe: async () => null };
    await expect(pageTransport(slow, core, 5000).fetch({ url: '/x', method: 'GET' })).rejects.toMatchObject({ name: 'TimeoutError' });
    const broken = { evaluate: async () => { throw new Error('Target closed'); }, probe: async () => null };
    await expect(pageTransport(broken, core).fetch({ url: '/x', method: 'GET' })).rejects.toMatchObject({ name: 'Error', message: 'Target closed' });
  });

  it('files a problem under the step it was told, so a step that failed whole is put against its folders', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    const sink = folderSink(core, dir, '0.0.0');
    await sink.putJson('test-results/list.json', { x: 1 });
    sink.setStep('visits');
    await sink.problem({ where: 'visits', what: 'SESSION ENDED: HTTP 401', at: '2026-09-18T07:00:00.000Z' });
    const { errors } = sink.writeRootFiles('2026-09-18T06:00:00.000Z', ['testResults', 'visits']);
    expect(errors).toEqual([{ folders: ['visit-summaries'], step: 'visits', where: 'visits', what: 'SESSION ENDED: HTTP 401', at: '2026-09-18T07:00:00.000Z' }]);
    const readme = readFileSync(join(dir, 'README.md'), 'utf8');
    expect(readme).toMatch(/This export has no `visit-summaries\/` because collecting it failed/);
    expect(readme).toMatch(/This export has no `profile\/`.* they were not collected in this run/);
    expect(readme).not.toContain('nothing on record for');
  });

  it('keeps prior errors for skipped sections and clears errors for the refreshed sections', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    const initial = folderSink(core, dir, '0.0.0');
    const at = '2026-09-18T07:00:00.000Z';
    initial.setStep('visits');
    await initial.problem({ where: 'visits', what: 'visits failed', at });
    initial.setStep('testResults');
    await initial.problem({ where: 'test-results', what: 'tests failed', at });
    initial.writeRootFiles(at, ['visits', 'testResults']);

    const refreshed = folderSink(core, dir, '0.0.0', true);
    const { errors, retainedProblems } = refreshed.writeRootFiles(at, ['testResults']);
    expect(errors).toEqual([{ folders: ['visit-summaries'], step: 'visits', where: 'visits', what: 'visits failed', at }]);
    expect(retainedProblems).toBe(1);
  });

  it('remembers across runs which documents were copies, and never keeps a file cut off mid-write', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    const sink = folderSink(core, dir, '0.0.0');
    const pdf = new TextEncoder().encode('%PDF-1.4 x');
    await sink.putBin('a/f.pdf', pdf, false);
    await sink.putBin('a/h.pdf', new TextEncoder().encode('%PDF-1.4 h'), false);
    await sink.putAlias('b/g.pdf', 'a/f.pdf');
    await sink.putAlias('b/i.pdf', 'a/h.pdf');
    expect(readdirSync(join(dir, 'a')).sort()).toEqual(['f.pdf', 'h.pdf']); // nothing left under a part's name
    // What a run killed inside a write leaves behind: the part, and no file under the document's name.
    writeFileSync(join(dir, 'a/cut.pdf.part'), '%PDF-1.4 half');
    rmSync(join(dir, 'a/h.pdf'));

    const again = folderSink(core, dir, '0.0.0');
    expect(await again.aliasOf('b/g.pdf')).toBe('a/f.pdf');
    expect(await again.aliasOf('b/i.pdf')).toBeNull(); // its file has gone: asked for again
    expect(await again.exists('a/cut.pdf')).toBe(false);
    expect(existsSync(join(dir, 'a/cut.pdf.part'))).toBe(false);
    // The sink's own state is not a file of the export: not counted, and not indexed as a document.
    expect(again.writeRootFiles('2026-09-18T06:00:00.000Z', []).files).toEqual({ a: 1 });
    expect(existsSync(join(dir, SINK_STATE))).toBe(true);
  });

  it('refuses a bad path and keeps a document it already holds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hrem-headless-'));
    dirs.push(dir);
    const sink = folderSink(core, dir, '0.0.0');
    expect(await sink.putJson('../x.json', {})).toEqual({ error: 'bad path: "../x.json"' });
    expect(await sink.putJson('a/b.json', { x: 1 })).toEqual({ result: 'written' });
    expect(await sink.putJson('a/b.json', { x: 1 })).toEqual({ result: 'unchanged' });
    expect(await sink.putJson('a/b.json', { x: 2 })).toEqual({ result: 'updated' });
    const pdf = new TextEncoder().encode('%PDF-1.4 x');
    expect(await sink.putBin('a/f.pdf', pdf, false)).toEqual({ result: 'written' });
    expect(await sink.putBin('a/f.pdf', new TextEncoder().encode('%PDF-1.4 y'), false)).toEqual({ result: 'kept_existing' });
    // The folder's documents are indexed by content when the sink opens, so a rerun finds them.
    const again = folderSink(core, dir, '0.0.0');
    const { createHash } = await import('node:crypto');
    expect(await again.findBySha256(createHash('sha256').update(pdf).digest('hex'))).toBe('a/f.pdf');
    await again.putAlias('a/g.pdf', 'a/f.pdf');
    expect(await again.aliasOf('a/g.pdf')).toBe('a/f.pdf');
  });
});
