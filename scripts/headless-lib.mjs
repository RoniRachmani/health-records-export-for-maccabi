// The two seams scripts/headless-export.mjs puts under the collector (src/core/): the Maccabi Online
// page as its Transport, and a folder as its Sink. Kept apart from the script so the tests can run them
// without a browser. `core` is the bundled src/cli/index.ts (or, in the tests, the sources themselves).
import { createHash } from 'node:crypto';
import {
  closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { ExportMessage } from './headless-console.mjs';
import { call } from './in-page.mjs';

/** @import { HttpRequest, HttpResponse, Problem, Session, Sink } from '../src/core' */
/**
 * A page the script drives: an expression evaluated in it, or probed with a fallback for a page between documents.
 * @typedef {{ evaluate(expression: string, timeoutMs?: number): Promise<any>; probe(expression: string, fallback: unknown): Promise<any> }} Page
 */
/**
 * The export folder as the collector's Sink, with the problems it was told of and the root files it writes.
 * @typedef {Sink & {
 *   problems: (Problem & { step: string })[];
 *   setStep(name: string): void;
 *   writeRootFiles(startedAt: string, ran: readonly string[]): {
 *     files: Record<string, number>; errors: unknown[]; retainedProblems: number;
 *     changes: { added: number; updated: number; existing: number; updatedIn: Record<string, number> };
 *   };
 * }} FolderSink
 */
/** What these take from core: the bundled src/cli/index.ts, or the sources in a test. @typedef {any} Core */

// ---- the page as a Transport ------------------------------------------------------------------

/**
 * Requests sent from inside the page, by the functions the extension runs in the tab (fetchInPage and
 * xhrInPage in src/extension/background/tab.ts), with its limits: a request is given up after STALL_MS
 * without a byte, a body over TAB_MAX_BYTES is left behind, and the page gets `timeoutMs` in all
 * (TAB_FETCH_TIMEOUT_MS unless the export's --timeout says otherwise). A request past it rejects with a
 * TimeoutError, as one from Node does.
 * @param {Page} page
 * @param {Core} core
 * @param {number} [timeoutMs]
 * @returns {{ fetch(req: HttpRequest): Promise<HttpResponse>; xhr(req: HttpRequest): Promise<{ status: number; text: string }>; pagePath(): Promise<string> }}
 */
export function pageTransport(page, core, timeoutMs = core.TAB_FETCH_TIMEOUT_MS) {
  const absolute = (/** @type {HttpRequest} */ req) => ({ ...req, url: new URL(req.url, core.MACCABI_ORIGIN).toString() });
  return {
    async fetch(req) {
      const r = await page.evaluate(call(core.fetchInPage, absolute(req), core.STALL_MS, core.TAB_MAX_BYTES), timeoutMs)
        .catch((/** @type {Error} */ e) => {
          // The protocol's own wait (devtools.mjs) ran out before the page answered.
          throw /no reply in/.test(e?.message) ? Object.assign(new Error(e.message), { name: 'TimeoutError' }) : e;
        });
      if (!r.ok) throw new Error(r.error);
      const { b64, ...head } = r;
      return { ...head, bytes: b64 ? new Uint8Array(Buffer.from(b64, 'base64')) : new Uint8Array() };
    },
    xhr(req) {
      return page.evaluate(call(core.xhrInPage, absolute(req)));
    },
    pagePath: () => page.evaluate('location.pathname'),
  };
}

/**
 * The click the site's idle timers listen for (activityInPage in tab.ts); a page between documents is left alone.
 * @param {Page} page
 * @param {Core} core
 */
export function keepAlive(page, core) {
  return page.probe(call(core.activityInPage), undefined);
}

/**
 * The member's session as the page holds it (token and member id), or null when nobody is signed in.
 * @param {Page} page
 * @param {Core} core
 * @param {number} [tries]
 * @returns {Promise<Session | null>}
 */
export async function sessionOf(page, core, tries = 30) {
  for (let i = 0; i < tries; i++) {
    const s = await page.probe(call(core.snapshotInPage), null);
    if (s && s.host === new URL(core.MACCABI_ORIGIN).hostname && s.jwt) {
      const { mid, gender } = core.sessionFrom(s.cookieMid, s.jwt);
      if (mid) return { mid, jwt: s.jwt, gender };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

// ---- a folder as a Sink -------------------------------------------------------------------------

/**
 * What the folder sink keeps for itself, beside the export's files: which documents were not written
 * because the folder already held their bytes under another name. The extension keeps this in its
 * staging; a folder has to keep it in the folder, or a rerun would ask for each of them again.
 */
export const SINK_STATE = '.export-state.json';
/** A file being written. It takes its name only once it is whole, so a run cut off mid-write leaves no half document. */
const PART = '.part';

/** Open once so the regular-file check and the read refer to the same file. @param {string} path */
function readRegularFile(path) {
  let fd;
  try {
    // Avoid following a leaf symlink or blocking on a FIFO before fstatSync can check the file type.
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    return fstatSync(fd).isFile() ? readFileSync(fd) : undefined;
  } finally {
    closeSync(fd);
  }
}

/**
 * Validate an extracted export before sign-in, and return its member check for after sign-in.
 * @param {Core} core
 * @param {string} dir
 */
export function refreshFolder(core, dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ExportMessage('--refresh needs an existing export folder. If you have a ZIP, extract it first.');
  }
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  if (entries.some((entry) => !entry.isDirectory() && !entry.isFile())) {
    throw new ExportMessage('--refresh requires regular files and directories. Choose an export folder without symbolic links or special files.');
  }
  const readme = readRegularFile(join(dir, 'README.md'))?.toString('utf8');
  if (readme === undefined) {
    throw new ExportMessage('Pass the export folder that contains its generated README.md.');
  }
  const layout = readme.match(/^Exported [^\r\n]+ from online\.maccabi4u\.co\.il with the\r?\n[^\r\n]+ browser extension, version [^\r\n]+?, file layout (\d+)\b/m);
  if (Number(layout?.[1]) !== core.FILE_LAYOUT) {
    const found = layout ? 'This export uses file layout ' + layout[1] + '.' : 'Could not read the file layout from README.md.';
    throw new ExportMessage(found + ' This CLI can refresh file layout ' + core.FILE_LAYOUT + '.');
  }

  /** @param {string} path */
  const read = (path) => core.parseJson(readRegularFile(join(dir, path)))?.data;
  const profileId = read('profile/member.json')?.id_number;
  const tests = profileId ? undefined : read('test-results/list.json')?.tests;
  const ids = profileId ? [profileId] : Array.isArray(tests) ? tests.map((test) => test?.member_id).filter(Boolean) : [];
  // With nothing to compare, any account would pass and the refresh could mix two members' records: refuse instead.
  if (!ids.length) {
    throw new ExportMessage('Could not tell whose records are in this folder: it has no profile/member.json or test-results/list.json. '
      + 'Refresh only an export that includes your details or test results.');
  }
  /** @param {string} id */
  const normalize = (id) => id.trim().replace(/^0+(?=\d)/, '');
  /** @param {string | null} mid */
  return (mid) => {
    if (!mid || ids.some((id) => normalize(String(id)) !== normalize(mid))) {
      throw new ExportMessage('The signed-in member does not match the existing export. Sign in as the member whose records are in the folder.');
    }
  };
}

/**
 * The export folder, with the extension's write rules: JSON rewritten only when changed, documents kept.
 * @param {Core} core
 * @param {string} dir
 * @param {string} version
 * @param {boolean} [refresh]
 * @returns {FolderSink}
 */
export function folderSink(core, dir, version, refresh = false) {
  /** @type {Map<string, string>} sha256 -> rel, of the documents already in the folder */
  const shas = new Map();
  /** @type {Map<string, string>} */
  const aliases = new Map();
  /** @type {FolderSink['problems']} */
  const problems = [];
  let step = '';
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  /** Every file of the export under d, as [rel, full]; the sink's own state is not one, and a leftover part is removed. */
  /** @type {(d: string, rel?: string) => [string, string][]} */
  const files = (d, rel = '') => {
    /** @type {[string, string][]} */
    const out = [];
    for (const name of existsSync(d) ? readdirSync(d) : []) {
      const full = join(d, name);
      const r = rel ? rel + '/' + name : name;
      if (statSync(full).isDirectory()) out.push(...files(full, r));
      else if (name.endsWith(PART)) rmSync(full, { force: true });
      else if (r !== SINK_STATE) out.push([r, full]);
    }
    return out;
  };
  const initialFiles = new Set();
  const saved = new Set();
  for (const [r, full] of files(dir)) {
    initialFiles.add(r);
    if (!r.endsWith('.json') && !r.endsWith('.md')) shas.set(sha(readFileSync(full)), r);
  }
  const read = (rel) => (existsSync(join(dir, rel)) ? new Uint8Array(readFileSync(join(dir, rel))) : undefined);
  const previousErrors = refresh ? core.parseJson(read(core.EXPORT_ERRORS)) : undefined;
  const write = (rel, bytes) => {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full + PART, bytes);
    renameSync(full + PART, full);
  };
  try {
    // An alias whose file has gone says nothing any more: the document is asked for again.
    for (const [rel, existing] of Object.entries(JSON.parse(readFileSync(join(dir, SINK_STATE), 'utf8')).aliases || {})) {
      if (existsSync(join(dir, existing))) aliases.set(rel, existing);
    }
  } catch {
    /* no state yet, or not ours to read: start without */
  }
  return {
    problems,
    /** The step whose problems are filed from here on, as the extension's staging is told. */
    setStep(name) {
      step = name;
    },
    async exists(rel) {
      return existsSync(join(dir, rel));
    },
    async readJson(rel) {
      return core.parseJson(read(rel));
    },
    async putJson(rel, obj) {
      const bad = core.badPath(rel);
      if (bad) return { error: bad };
      const result = core.jsonResult(read(rel), obj);
      if (result !== 'unchanged') {
        write(rel, core.jsonBytes(obj));
        saved.add(rel);
      }
      return { result };
    },
    async putBin(rel, bytes, replace) {
      const bad = core.badPath(rel);
      if (bad) return { error: bad };
      const result = core.binResult(read(rel), bytes, replace);
      if (result === 'written' || result === 'updated') {
        for (const [s, at] of shas) if (at === rel) shas.delete(s);
        write(rel, bytes);
        saved.add(rel);
        shas.set(sha(bytes), rel);
      }
      return { result };
    },
    async findBySha256(s) {
      return shas.get(s) ?? null;
    },
    async putAlias(rel, existing) {
      aliases.set(rel, existing);
      write(SINK_STATE, Buffer.from(JSON.stringify({ aliases: Object.fromEntries(aliases) }, null, 2) + '\n'));
    },
    async aliasOf(rel) {
      return aliases.get(rel) ?? null;
    },
    async problem(p) {
      problems.push({ ...p, step });
    },
    /**
     * The root files the extension's save step writes, from what the folder holds. `ran` is the steps this
     * run took: the README says of the rest that they were not collected, not that the site had nothing.
     */
    writeRootFiles(startedAt, ran) {
      /** @type {Record<string, number>} */
      const counts = {};
      /** @type {string | null} */
      let medicalFile = null;
      const rels = files(dir).map(([r]) => r);
      const docs = new Map(rels.filter(core.readForQuality).map((r) => [r, core.parseJson(read(r))]));
      for (const r of rels) {
        if (r.includes('/')) counts[r.split('/')[0]] = (counts[r.split('/')[0]] || 0) + 1;
        else if (r.endsWith('_medical-file.pdf') && (!medicalFile || r > medicalFile)) medicalFile = r;
      }
      const retained = Array.isArray(previousErrors) ? previousErrors.filter((error) =>
        typeof error?.step === 'string' && typeof error.where === 'string' && Array.isArray(error.folders) &&
        !ran.includes(error.step)) : [];
      const errors = [...retained, ...core.exportErrors(problems)];
      write(core.EXPORT_ERRORS, Buffer.from(JSON.stringify(errors, null, 2) + '\n'));
      const made = { version: version + ' (headless-export)', layout: core.FILE_LAYOUT, startedAt, dev: false };
      const quality = core.measureQuality(rels, docs);
      const pdf = medicalFile ? read(medicalFile) : undefined;
      const pages = pdf ? core.pdfPageCount(pdf) : null;
      const readme = core.exportReadme(core.israelToday(Date.now()), counts, medicalFile, errors, made, core.notCollected(ran), quality, pages);
      write('README.md', Buffer.from(readme));
      for (const [name, text] of Object.entries(core.INSTRUCTION_POINTERS)) write(name, Buffer.from(text));
      const recordFolders = new Set(core.notCollected([]));
      const changes = { added: 0, updated: 0, existing: 0, updatedIn: /** @type {Record<string, number>} */ ({}) };
      for (const rel of rels) {
        if (saved.has(rel) && initialFiles.has(rel)) {
          changes.updated++;
          const folder = rel.includes('/') ? rel.split('/')[0] : rel;
          changes.updatedIn[folder] = (changes.updatedIn[folder] || 0) + 1;
        } else if (saved.has(rel)) changes.added++;
        else if (initialFiles.has(rel) &&
          (recordFolders.has(rel.split('/')[0]) || (!rel.includes('/') && rel.endsWith('_medical-file.pdf')))) changes.existing++;
      }
      return { files: counts, errors, retainedProblems: retained.length, changes };
    },
  };
}
