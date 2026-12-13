import type { Ctx, Deps, DocRef, HttpResponse, Json, Problem, SaveReply, SaveResult, Session, Sink } from './types';
import { charset, isPdf, mimeType, retryAfterMs, sha256Hex } from './util';

export const PACE_MS = 300;

/** How a 'shape' problem begins (Collector.listIn): what the member reads in the popup and in export-errors.json. */
const SHAPE_CHANGED = 'Maccabi answered in a shape the extension does not know, so the site may have changed';

/** How long to wait on a 429 that carries no Retry-After, and the longest wait the run sits through. */
const RATE_LIMIT_WAIT_MS = 30_000;
const RATE_LIMIT_MAX_MS = 120_000;

/**
 * api() and fetchBin() send a request up to TRIES times when no response comes or the server answers
 * 500, 502, 503 or 504, RETRY_WAIT_MS apart; a 504 only once, since the gateway gave up on a request the
 * server may still be working through. The medical-file order is sent outside them, once.
 */
const TRIES = 4;
const RETRY_WAIT_MS = 2500;

/**
 * The answers that say the server is struggling for a moment, not that the request is wrong. A 502 or
 * 504 is the gateway failing to reach it: one cost a refresh its appointments list (2026-12-14).
 */
function isBusy(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

export class SessionEndedError extends Error {
  readonly sessionEnded = true;
  constructor(msg: string) {
    super('SESSION ENDED: ' + msg + ' -- log in again and rerun; finished files are kept');
  }
}

/** The sign-in site. A redirect there from the portal is the portal saying the session has ended. */
export const LOGIN_ORIGIN = 'https://mac.maccabi4u.co.il';

/**
 * Where an ended session lands: the login site, or the gateway's logout or policy page. The one list,
 * for every client of the site in this repo: the collector's followed redirects below, and the
 * terminal session (scripts/maccabi-session.mjs), which sees each redirect as it is sent. Returns
 * what to say about it, or null when the URL is not one of them (or not a URL at all).
 */
export function signedOutUrl(url: string | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const path = u.pathname.toLowerCase();
  if (u.hostname === new URL(LOGIN_ORIGIN).hostname || path === '/my.logout.php3' || path === '/my.policy') return 'redirected to ' + u.hostname + u.pathname;
  return null;
}

/**
 * A followed redirect that ended on the gateway's logout or policy page, or on the login site, is an
 * ended session. Legacy requests follow redirects, so without this it would arrive as a 200 web page
 * (seen 2026-09-27: /my.logout.php3) and be filed as a bad response instead of stopping the run.
 */
function signedOut(r: HttpResponse): string | null {
  return signedOutUrl(r.url);
}

export class CancelledError extends Error {
  readonly cancelled = true;
  constructor() {
    super('cancelled');
  }
}

/** Maccabi answered 429: it is asking for a pause longer than the run is willing to wait out. */
export class RateLimitedError extends Error {
  readonly rateLimited = true;
  constructor(waitS: number) {
    super('RATE LIMITED: Maccabi Healthcare Services asked for a pause of ' + waitS + ' s -- the export stops here; finished files are kept');
  }
}

/**
 * Maccabi's gateway is refusing this network's address: its own *403 Forbidden* web page, twice in a row. A block
 * refuses every request, so sending the rest of the run would only knock on it ~250 times more, which can prolong it.
 * One refused file is not a block: the site can refuse a single document, and that stays the document's problem.
 */
export class BlockedError extends Error {
  readonly blocked = true;
  constructor(status: number) {
    super('BLOCKED: Maccabi Online answered HTTP ' + status + ' with its own web page to two requests in a row -- the export stops here; finished files are kept');
  }
}

/** How many refusals in a row, each Maccabi's own web page, make a block. */
const BLOCKED_AFTER = 2;

/** A refusal as the gateway sends it: 403 with a web page, where the API and the documents answer otherwise. */
function gatewayRefusal(r: HttpResponse): boolean {
  return r.status === 403 && /html/i.test(r.contentType || '');
}

/**
 * The sink could not read or write: the disk is full, or the browser's storage failed. Nothing a step does next can be
 * kept either, so it ends the run where it is. Filed as a problem instead, each record after it would fail the same
 * way and the export would come out as a list of failures with nothing said about why.
 */
export class StorageError extends Error {
  readonly storageFailed = true;
  constructor(msg: string) {
    super('STORAGE FAILED: ' + msg + ' -- the export stops here; finished files are kept');
  }
}

/** Errors that end a step instead of being recorded as a problem inside it. */
export function isControl(e: unknown): boolean {
  return !!e && typeof e === 'object' && ('sessionEnded' in e || 'cancelled' in e || 'rateLimited' in e || 'storageFailed' in e || 'blocked' in e);
}

/** The sink with every failure of its own thrown as a StorageError. What it answers ({ error } for a bad path) is not one. */
function guarded(sink: Sink): Sink {
  const guard = <A extends unknown[], R>(op: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    try {
      return await op(...args);
    } catch (e) {
      throw isControl(e) ? e : new StorageError(errMessage(e));
    }
  };
  return {
    exists: guard((rel) => sink.exists(rel)),
    readJson: guard((rel) => sink.readJson(rel)),
    putJson: guard((rel, obj) => sink.putJson(rel, obj)),
    putBin: guard((rel, bytes, replace) => sink.putBin(rel, bytes, replace)),
    problem: guard((p) => sink.problem(p)),
    findBySha256: guard((sha) => sink.findBySha256(sha)),
    putAlias: guard((rel, existing) => sink.putAlias(rel, existing)),
    aliasOf: guard((rel) => sink.aliasOf(rel)),
  };
}

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The problem a PDF that could not be saved files, as the popup lists it. A 404 is Maccabi saying it has no file
 * there: the site itself says "לא נמצא המידע הנדרש" for such a document (an information page, 2026-09-30), so the
 * member is told that, and the status stays for whoever reads export-errors.json. Anything else is the extension's
 * to explain, so it keeps the details.
 */
function pdfFailure(b: { status: number; type: string; tooLarge?: boolean }): string {
  if (b.tooLarge) return TOO_LARGE;
  if (b.status === 404) return 'Maccabi has no PDF for this, and the site cannot open it either (HTTP 404)';
  return 'PDF download: HTTP ' + b.status + ' ' + b.type;
}

interface ApiResult {
  status: number;
  /** undefined when the body was not JSON; null when empty. */
  data: Json;
}

/** The problem a file too large to bring back from the tab files. Asking again would only fail the same way. */
export const TOO_LARGE = 'too large for the extension to bring back from the Maccabi Online tab; download it from the site';

interface BinResult {
  status: number;
  type: string;
  bytes: Uint8Array;
  tooLarge?: boolean;
}

/** One export session: the seams, the member's session and the per-phase log. */
export class Collector {
  log: [string, string][] = [];
  /** Problems filed so far, so a step can tell whether a record went through without one. */
  problemCount = 0;
  /** Gateway refusals in a row (gatewayRefusal); any other answer starts the count again. */
  private refusals = 0;

  readonly deps: Deps;

  constructor(deps: Deps, public session: Session) {
    this.deps = { ...deps, sink: guarded(deps.sink) };
  }

  now(): number {
    return this.deps.clock.now();
  }

  sleep(ms: number): Promise<void> {
    return this.deps.clock.sleep(ms);
  }

  progress(done: number, total: number, detail?: string, items?: { done: number; total: number }): void {
    this.deps.progress?.({ done, total, detail, items });
  }

  private checkStop(): void {
    if (this.deps.shouldStop?.()) throw new CancelledError();
  }

  /** Counts a gateway refusal, and stops the run at the second in a row. */
  private checkBlocked(r: HttpResponse): void {
    this.refusals = gatewayRefusal(r) ? this.refusals + 1 : 0;
    if (this.refusals >= BLOCKED_AFTER) throw new BlockedError(r.status);
  }

  // ---- sink -----------------------------------------------------------
  exists(rel: string): Promise<boolean> {
    return this.deps.sink.exists(rel);
  }

  async save(rel: string, obj: Json): Promise<SaveResult | undefined> {
    return this.saved(rel, await this.deps.sink.putJson(rel, obj));
  }

  async saveBin(rel: string, bytes: Uint8Array, replace = false): Promise<SaveResult | undefined> {
    return this.saved(rel, await this.deps.sink.putBin(rel, bytes, replace));
  }

  /** A file the sink refused is a problem like any other: the export has to say it is missing. */
  private async saved(rel: string, res: SaveReply): Promise<SaveResult | undefined> {
    if (res.error) await this.problem(rel, res.error);
    else this.log.push([rel, res.result as string]);
    return res.result;
  }

  /**
   * Files a problem under the current step. An error message can quote a request URL, and problems are
   * shown in the popup and written into the export, so the member id becomes {mid} as in a record's endpoint.
   */
  async problem(where: string, what: unknown, kind?: Problem['kind']): Promise<void> {
    const mid = this.session.mid;
    const scrub = (s: string) => (mid ? s.split(mid).join('{mid}') : s);
    where = scrub(where);
    const text = scrub(String(what));
    this.log.push([where, 'PROBLEM: ' + text]);
    this.problemCount++;
    await this.deps.sink.problem({ where, what: text.slice(0, 300), at: new Date(this.now()).toISOString(), ...(kind && { kind }) });
  }

  /**
   * The list under `key` in an answer a step goes on to collect records from. Answers are not typed, so a key the site
   * renamed would read as an empty list, and the export would say the section had nothing on record. An answer that is
   * plainly no list -- an empty body, a 204, `{}`, the key null -- is an empty list. One with other keys and not this
   * one, or with this one as something other than a list, files a 'shape' problem under `where` (a folder: the list
   * itself was saved) that names the keys it does have, never their values. A failed request filed its own problem.
   */
  async listIn(where: string, r: ApiResult, key: string): Promise<Json[]> {
    const d = r.data;
    if (r.status !== 200 || d === null || d === undefined) return [];
    let found: string;
    if (Array.isArray(d)) found = 'a list';
    else if (typeof d !== 'object') found = typeof d;
    else {
      const v = d[key];
      if (Array.isArray(v)) return v;
      const keys = Object.keys(d);
      if (v === null || (v === undefined && !keys.length)) return [];
      found = v === undefined ? 'only ' + keys.slice(0, 8).join(', ') + (keys.length > 8 ? ', …' : '') : '`' + key + '` as ' + typeof v;
    }
    await this.problem(where, SHAPE_CHANGED + ': expected a `' + key + '` list, found ' + found, 'shape');
    return [];
  }

  // ---- resuming inside a step ------------------------------------------
  /**
   * What a record of `step` left earlier in this run, by its file name: 1 or 0 when it was collected whole (1: it
   * changed a file), undefined when it is still to collect. The name is kept as a digest, so the run's stored state
   * stays small however many records there are. Problems are cleared when a step starts again, so only a record that
   * filed none is marked (markDone), and one that did is asked for again and files it again.
   */
  async marked(ctx: Ctx, step: string, rel: string): Promise<0 | 1 | undefined> {
    return ctx.marks?.[step]?.[await markKey(rel)];
  }

  async markDone(ctx: Ctx, step: string, rel: string, changedFile: boolean): Promise<void> {
    ((ctx.marks ??= {})[step] ??= {})[await markKey(rel)] = changedFile ? 1 : 0;
  }

  /** The step has gone through its records: the next time it runs is a new pass, and asks for all of them. */
  finishMarks(ctx: Ctx, step: string): void {
    if (ctx.marks) delete ctx.marks[step];
  }

  // ---- Maccabi --------------------------------------------------------
  apiUrl(path: string): string {
    return apiPath(path, this.session.mid);
  }

  async api(method: string, path: string, body?: Json): Promise<ApiResult> {
    if (!this.session.jwt || !this.session.mid) {
      throw new SessionEndedError('no session token on this page -- run API steps from a /sonline/ page');
    }
    let r: HttpResponse;
    let timedOut = false;
    for (let tries = TRIES; ; tries--) {
      this.checkStop();
      try {
        r = await this.deps.transport.fetch({
          url: this.apiUrl(path),
          method,
          redirect: 'manual',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.session.jwt },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (e) {
        if (isControl(e)) throw e;
        // No response at all is usually momentary: retry like a 503 before calling the session ended.
        if (await this.again(tries)) continue;
        throw new SessionEndedError('request failed (' + errMessage(e) + ')');
      }
      this.checkBlocked(r);
      if (r.redirected || r.status === 401) throw new SessionEndedError('HTTP ' + (r.status || 'redirect to login'));
      // A 429 spends one of the tries, so the last one stops the run instead of waiting again.
      if (r.status === 429) {
        await this.rateLimitPause(r, tries);
        continue;
      }
      if (isBusy(r.status) && !(r.status === 504 && timedOut) && (await this.again(tries))) {
        timedOut ||= r.status === 504;
        continue;
      }
      break;
    }
    const text = new TextDecoder().decode(r.bytes);
    let data: Json = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = undefined;
    }
    await this.sleep(PACE_MS);
    return { status: r.status, data };
  }

  // Wrapped record as stored on disk. The endpoint keeps {mid} as a placeholder.
  rec(method: string, path: string, r: ApiResult, extra?: Record<string, Json>): Json {
    return Object.assign({ endpoint: method + ' ' + path.split('?')[0] }, extra || {}, {
      fetched_at: new Date(this.now()).toISOString(),
      status: r.status,
      data: r.data === undefined ? null : r.data,
    });
  }

  async getSave(
    rel: string,
    method: string,
    path: string,
    body?: Json,
    extra?: Record<string, Json>,
  ): Promise<{ r: ApiResult; result: SaveResult | undefined | null }> {
    const { r, ok } = await this.fetchRec(rel, method, path, body);
    if (!ok) return { r, result: null };
    return { r, result: await this.saveRec(rel, method, path, r, body, extra) };
  }

  /**
   * getSave's request half, for a record whose file name or wrapper depends on what comes after the
   * response. ok is false when a problem was filed under rel: the answer is not a record to save.
   */
  async fetchRec(rel: string, method: string, path: string, body?: Json): Promise<{ r: ApiResult; ok: boolean }> {
    const r = await this.api(method, path, body);
    if (r.status !== 200 && r.status !== 204) {
      await this.problem(rel, 'HTTP ' + r.status);
      return { r, ok: false };
    }
    if (r.data === undefined) {
      await this.problem(rel, 'response was not JSON');
      return { r, ok: false };
    }
    return { r, ok: true };
  }

  /** getSave's saving half: the response wrapped as a record, with the request body it was sent with. */
  saveRec(rel: string, method: string, path: string, r: ApiResult, body?: Json, extra?: Record<string, Json>): Promise<SaveResult | undefined> {
    const e = Object.assign({}, extra || {});
    if (body !== undefined && !e.request_body) e.request_body = body;
    return this.save(rel, this.rec(method, path, r, e));
  }

  /**
   * A 429 is Maccabi asking the extension to slow down: wait exactly as long as it says and try once
   * more, and stop the whole run rather than keep knocking if it asks again or asks for a long wait.
   */
  /** One more try when any are left: after the wait a dropped request or a busy answer gets. */
  private async again(tries: number): Promise<boolean> {
    if (tries <= 1) return false;
    await this.sleep(RETRY_WAIT_MS);
    return true;
  }

  private async rateLimitPause(r: HttpResponse, tries: number): Promise<void> {
    const waitMs = retryAfterMs(r.retryAfter, this.now(), RATE_LIMIT_WAIT_MS);
    if (tries <= 1 || waitMs > RATE_LIMIT_MAX_MS) throw new RateLimitedError(Math.round(waitMs / 1000));
    await this.sleep(waitMs);
  }

  /**
   * A file download. Retried like api() when no response comes or the server is busy (isBusy), so one
   * dropped PDF does not end the step it is in; a 429 is waited out once. A 401 ends the session only
   * when the request carried the token: links signed with their own hash are sent without one.
   */
  async fetchBin(url: string, headers?: Record<string, string>): Promise<BinResult> {
    const req = { url, method: 'GET', headers: headers || { Authorization: 'Bearer ' + this.session.jwt } };
    let waited = false;
    let timedOut = false;
    for (let tries = TRIES; ; tries--) {
      this.checkStop();
      let r: HttpResponse;
      try {
        r = await this.deps.transport.fetch(req);
      } catch (e) {
        if (isControl(e)) throw e;
        if (await this.again(tries)) continue;
        throw new SessionEndedError('request failed (' + errMessage(e) + ')');
      }
      const out = signedOut(r);
      if (out) throw new SessionEndedError(out);
      this.checkBlocked(r);
      if (r.status === 401 && !headers) throw new SessionEndedError('HTTP 401');
      if (r.tooLarge) {
        await this.sleep(PACE_MS);
        return { status: r.status, type: mimeType(r.contentType), bytes: r.bytes, tooLarge: true };
      }
      if (r.status === 429) {
        await this.rateLimitPause(r, waited ? 1 : 2);
        waited = true;
        continue;
      }
      if (isBusy(r.status) && !(r.status === 504 && timedOut) && (await this.again(tries))) {
        timedOut ||= r.status === 504;
        continue;
      }
      await this.sleep(PACE_MS);
      return { status: r.status, type: mimeType(r.contentType), bytes: r.bytes };
    }
  }

  async pdfIfMissing(rel: string, url: string, headers?: Record<string, string>): Promise<SaveResult | null | undefined> {
    if (await this.exists(rel)) return 'kept_existing';
    const bytes = await this.fetchPdf(rel, url, headers);
    return bytes && this.saveBin(rel, bytes);
  }

  /** A PDF's bytes, or null with a problem filed against rel when the answer is not one. */
  private async fetchPdf(rel: string, url: string, headers?: Record<string, string>): Promise<Uint8Array | null> {
    const b = await this.fetchBin(url, headers);
    if (b.status === 200 && isPdf(b.bytes)) return b.bytes;
    await this.problem(rel, pdfFailure(b));
    return null;
  }

  /**
   * What an earlier run already did with rel: saved it, or found its bytes in another file and
   * recorded that instead. null when rel is still to be fetched.
   */
  async docAlready(rel: string): Promise<DocRef | null> {
    if (await this.exists(rel)) return { file: rel };
    const twin = await this.deps.sink.aliasOf(rel);
    return twin ? { same_as: twin } : null;
  }

  /**
   * Saves a document unless the export already holds the same bytes under another name: then
   * nothing is written, the sink records rel as a copy of that file, and the caller's record points
   * to it. The first file saved keeps its place.
   */
  async saveOnce(rel: string, bytes: Uint8Array): Promise<DocRef | null> {
    const twin = await this.deps.sink.findBySha256(await sha256Hex(bytes));
    if (twin && twin !== rel) {
      await this.deps.sink.putAlias(rel, twin);
      this.log.push([rel, 'same_as']);
      return { same_as: twin };
    }
    const result = await this.saveBin(rel, bytes);
    return result ? { file: rel } : null;
  }

  /**
   * pdfIfMissing for a document that can also live elsewhere in the export (an inquiry's form, a
   * linked visit's summary): saved once, and a re-run makes no request for it either way.
   */
  async pdfOnce(rel: string, url: string, headers?: Record<string, string>): Promise<DocRef | null> {
    const had = await this.docAlready(rel);
    if (had) return had;
    const bytes = await this.fetchPdf(rel, url, headers);
    return bytes && this.saveOnce(rel, bytes);
  }

  /** A legacy /online/ request: session cookies only, no Bearer, redirects followed. */
  async legacy(url: string, method: string, headers: Record<string, string>, body?: string): Promise<HttpResponse> {
    this.checkStop();
    const r = await this.deps.transport.fetch({ url, method, headers, body });
    const out = signedOut(r);
    if (out) throw new SessionEndedError(out);
    this.checkBlocked(r);
    return r;
  }

  /** A legacy body in the charset its Content-Type declares, else `fallback`: what that service is
   *  known to send (the .asmx services windows-1255, the /online/webapi/ ones utf-8; measured
   *  2026-09-27, every one declared it). Fatal, so a wrong charset is reported against the step
   *  instead of being saved as U+FFFD. */
  legacyText(r: HttpResponse, fallback: string): { text: string; charset: string } {
    const cs = charset(r.contentType, fallback).toLowerCase();
    try {
      return { text: new TextDecoder(cs, { fatal: true }).decode(r.bytes), charset: cs };
    } catch {
      throw new Error('response is not valid ' + cs + ' (' + (r.contentType || 'no content type') + ')');
    }
  }
}

/** A REST path as endpoints.json writes it, on the site: "MedicalFileAPI/v1/members/0/{mid}/x" -> "/sonline/MedicalFileAPI/webapi/mac/v1/members/0/<mid>/x". */
export function apiPath(path: string, mid: string | null): string {
  const svc = path.split('/')[0];
  return '/sonline/' + svc + '/webapi/mac/' + path.slice(svc.length + 1).split('{mid}').join(mid ?? '');
}

/** 12 hex digits of a record's file name: a chance of two names in a run of 2,000 meeting about 1 in 10^8. */
async function markKey(rel: string): Promise<string> {
  return (await sha256Hex(new TextEncoder().encode(rel))).slice(0, 12);
}

export function changed(result: SaveResult | null | undefined): boolean {
  return result === 'written' || result === 'updated';
}
