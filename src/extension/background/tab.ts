/* The Maccabi tab: reading its session, moving it between pages, and sending
   requests from inside it. Functions passed to executeScript run in the page
   and must be self-contained. */
import { apiPath, b64bytes, jwtClaims, LOGIN_ORIGIN, memberFirstName, SessionEndedError, sessionFrom, type HttpRequest, type HttpResponse, type Session, type Transport } from '../../core';
import { MACCABI_ORIGIN, type OtherMember, type TabInfo } from '../shared/state';

const SCRIPT_TIMEOUT_MS = 60_000;

interface PageSnapshot {
  host: string;
  path: string;
  cookieMid: string | null;
  jwt: string | null;
  /**
   * Who the site shows when it is not the signed-in member (picked in its switcher; docs/members-and-hosts.md), or
   * false. Decided in the page, so no member id leaves it for this.
   */
  otherMember: OtherMember | false;
}

async function inTab<A extends unknown[], R>(tabId: number, func: (...args: A) => R | Promise<R>, args: A, timeoutMs = SCRIPT_TIMEOUT_MS): Promise<R> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SessionEndedError('the Maccabi Online tab did not respond for ' + timeoutMs / 1000 + ' s')), timeoutMs);
  });
  try {
    const run = chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args }).then((res) => {
      if (!res || !res.length) throw new SessionEndedError('could not run in the Maccabi Online tab');
      return res[0].result as R;
    }, (e: unknown) => {
      // No tab, a tab on another site, or an error page.
      throw new SessionEndedError('the Maccabi Online tab is not available (' + (e instanceof Error ? e.message : String(e)) + ')');
    });
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function snapshotInPage(): PageSnapshot {
  return {
    host: location.hostname,
    path: location.pathname,
    cookieMid: (document.cookie.match(/cookie_sessionId_0_(\d+)/) || [])[1] || null,
    jwt: sessionStorage.getItem('token'),
    // customerData is the site's whole sign-in answer. Like the site's own isParentAsChild, someone else is on screen
    // when the member id or its code differs; like its switcher, a family member is looked up first, then an account
    // the member manages (authorization_to_account), each by member_id.
    otherMember: ((): 'family' | 'managed' | 'other' | false => {
      try {
        const c = JSON.parse(sessionStorage.getItem('customerData') || 'null');
        const signedIn = c && c.logged_customer_info;
        const onScreen = c && c.current_customer_info;
        if (!signedIn || !onScreen || !signedIn.member_id || !onScreen.member_id) return false;
        const sameCode = signedIn.member_id_code == null || onScreen.member_id_code == null ||
          String(signedIn.member_id_code) === String(onScreen.member_id_code);
        if (String(signedIn.member_id) === String(onScreen.member_id) && sameCode) return false;
        const listed = (list: unknown): boolean =>
          Array.isArray(list) && list.some((m) => !!m && String((m as { member_id?: unknown }).member_id) === String(onScreen.member_id));
        if (listed(c.family_data && c.family_data.family_members)) return 'family';
        if (listed(c.authorization_to_account && c.authorization_to_account.accounts)) return 'managed';
        return 'other';
      } catch {
        return false;
      }
    })(),
  };
}

export function snapshot(tabId: number): Promise<PageSnapshot> {
  return inTab(tabId, snapshotInPage, []);
}

export function sessionOf(s: PageSnapshot): Session {
  const { mid, gender } = sessionFrom(s.cookieMid, s.jwt);
  return { mid, jwt: s.jwt, gender };
}

function clearTokenInPage(): void {
  sessionStorage.removeItem('token');
}

const ACTIVITY_TIMEOUT_MS = 5000;

export function activityInPage(): void {
  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  // Legacy /online/ pages run a second idle timer of their own, which mouse events do not reach.
  const page = window as unknown as {
    resetActive?: () => void;
    closedialog?: () => void;
    countDownStarted?: boolean;
  };
  if (typeof page.resetActive !== 'function') return;
  // Once its countdown has started, resetActive leaves it running: stop it the way the dialog's own
  // "keep browsing" button (renewSession) does, without that button's extra request.
  const counting = page.countDownStarted === true;
  if (counting) page.countDownStarted = false;
  page.resetActive();
  if (counting && typeof page.closedialog === 'function') page.closedialog();
}

/**
 * Keeps the site's own idle logouts from cutting an export in half. Maccabi logs the tab out 6 min
 * after the last keydown or mousedown in a /sonline/ page, with a 25 s warning dialog (measured
 * 2026-09-18); requests do not count towards it, from the page or from here, and neither does the tab
 * being visible. A legacy /online/ page has a shorter timer of its own: a dialog 330 s after the
 * page's last jQuery request, then 31 s to SessionCleaner.aspx; it ignores mouse events and the
 * extension's requests, and its reset is the page's resetActive (measured 2026-09-27). So a run that
 * asks nothing of the user looks idle to the site and dies partway. This gives each kind of page the
 * signal it watches for, and only while a run is using the session.
 * Failures are ignored: the run's next request reports a tab or session that has gone.
 */
export async function keepSessionAlive(tabId: number): Promise<void> {
  try {
    await inTab(tabId, activityInPage, [], ACTIVITY_TIMEOUT_MS);
  } catch {
    /* nothing to do here */
  }
}

/**
 * Enough token left to run an export on; below this, take a fresh one instead. A token is issued
 * with about 10 h of life (measured 2026-09-18), so this only rejects a tab left open all day.
 */
const REUSE_MIN_LIFE_S = 1800;
const REUSE_CHECK_MS = 3000;

/** The member record the export also reads, from the extension; rejects after timeoutMs. */
async function fetchMember(s: Session, timeoutMs: number): Promise<HttpResponse> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      extensionFetch({
        url: apiPath('MainAppAPI/v1/members/0/{mid}', s.mid),
        method: 'GET',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.jwt },
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The token already in the tab, when it can be taken as it is: it belongs to the member whose
 * cookie is in the same page, it is not about to expire, and the REST API still answers it. Then
 * there is nothing for a reload to fix, and skipping it leaves the popup open -- Chrome closes a
 * popup when the tab under it navigates. Null whenever anything is off, and the caller reloads.
 */
/** Who the site shows in the tab now when it is not the signed-in member, or false. */
export async function showsOtherMember(tabId: number): Promise<OtherMember | false> {
  return (await snapshot(tabId)).otherMember;
}

async function reusableSession(tabId: number): Promise<Session | null> {
  const snap = await snapshot(tabId);
  if (snap.host !== new URL(MACCABI_ORIGIN).hostname || !/^\/sonline\//i.test(snap.path)) return null;
  // Both, and equal: a tab left open while someone logged out and in again in another tab keeps
  // the old member's token and loses the cookie (seen 2026-09-17), and either alone would pass.
  const claims = jwtClaims(snap.jwt);
  if (!snap.cookieMid || !claims || String(claims.mem_id || '') !== snap.cookieMid) return null;
  if (typeof claims.exp !== 'number' || claims.exp - Date.now() / 1000 < REUSE_MIN_LIFE_S) return null;
  const s = sessionOf(snap);
  try {
    // The claims say who the token is for; only the site says whether it still works.
    return (await fetchMember(s, REUSE_CHECK_MS)).status === 200 ? s : null;
  } catch {
    return null;
  }
}

/**
 * The session of whoever is logged in now. The token lives in the tab's sessionStorage, so a
 * tab left open while someone logged out and in again in another tab still holds the previous
 * member's token (seen 2026-09-17). Loading a /sonline/ page without one makes the site issue
 * the current one (about 2 s after navigation start). Null when nobody is logged in.
 *
 * reuse keeps a token that is already the current member's and still works, so pressing Start on
 * a tab in normal use costs no reload; the run's own reconnects always take a fresh one.
 */
/** How often, and how many times, to look for the token a fresh /sonline/ page is issued: 15 s in all. */
const TOKEN_POLL_MS = 500;
const TOKEN_POLLS = 30;

export async function currentSession(tabId: number, sonlineUrl: string, reuse = false): Promise<Session | null> {
  try {
    if (reuse) {
      const s = await reusableSession(tabId);
      if (s) return s;
    }
    await inTab(tabId, clearTokenInPage, []);
    await navigate(tabId, sonlineUrl, /^\/sonline\//i);
    for (let i = 0; i < TOKEN_POLLS; i++) {
      const s = sessionOf(await snapshot(tabId));
      if (s.mid && s.jwt) return s;
      await new Promise((r) => setTimeout(r, TOKEN_POLL_MS));
    }
  } catch (e) {
    if (!(e as SessionEndedError).sessionEnded) throw e;
  }
  return null;
}

const NAME_TIMEOUT_MS = 3000;

/**
 * The member's first name, from the member endpoint the export also reads. Kept per member in
 * chrome.storage.session (memory only), so the popup asks once per browser session.
 */
async function memberName(s: Session): Promise<string | undefined> {
  const cached = (await chrome.storage.session.get('member')).member as { mid: string; name: string } | undefined;
  if (cached && cached.mid === s.mid) return cached.name;
  try {
    const r = await fetchMember(s, NAME_TIMEOUT_MS);
    if (r.status !== 200) return undefined;
    const name = memberFirstName(JSON.parse(new TextDecoder().decode(r.bytes)));
    if (!name) return undefined;
    await chrome.storage.session.set({ member: { mid: s.mid, name } });
    return name;
  } catch {
    return undefined; // the popup just leaves the name out
  }
}

/**
 * Logged in as far as the REST API is concerned: a member id and the SPA token.
 * withName also reads the member's first name (a request to the site on a cache miss).
 */
export async function tabInfo(tab: chrome.tabs.Tab | undefined, withName = false): Promise<TabInfo> {
  // activeTab lets tab.url be read when the popup opens on mac.maccabi4u.co.il, so we can recognize
  // the sign-in page without requesting host permission or running scripts there.
  if (tab && tab.id !== undefined && tab.url && tab.url.startsWith(LOGIN_ORIGIN + '/')) {
    return { onMaccabi: false, onLogin: true, loggedIn: false, tabId: tab.id };
  }
  if (!tab || tab.id === undefined || !tab.url || !tab.url.startsWith(MACCABI_ORIGIN + '/')) return { onMaccabi: false, loggedIn: false, tabId: tab?.id };
  try {
    const snap = await snapshot(tab.id);
    const s = sessionOf(snap);
    const loggedIn = !!(s.mid && s.jwt);
    const name = loggedIn && withName ? await memberName(s) : undefined;
    return { onMaccabi: true, loggedIn, tabId: tab.id, ...(name ? { name } : {}), ...(loggedIn && snap.otherMember ? { otherMember: snap.otherMember } : {}) };
  } catch {
    return { onMaccabi: true, loggedIn: false, tabId: tab.id };
  }
}

export async function isVisible(tabId: number): Promise<boolean> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    throw new SessionEndedError('the Maccabi Online tab was closed');
  }
  if (!tab.active) return false;
  const win = await chrome.windows.get(tab.windowId);
  return win.state !== 'minimized';
}

const PAGE_LOAD_TIMEOUT_MS = 90_000;
const LEGACY_PATH = /^\/online\//i;
const LEGACY_SETTLE_MS = 1500;

/** Loads url in the tab and checks where it ended up; a redirect elsewhere (the login page) ends the session. */
export async function navigate(tabId: number, url: string, expectPath: RegExp): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new SessionEndedError('the page ' + url + ' did not finish loading'));
    }, PAGE_LOAD_TIMEOUT_MS);
    let started = false;
    function listener(id: number, info: chrome.tabs.OnUpdatedInfo) {
      if (id !== tabId) return;
      if (info.status === 'loading') started = true;
      if (info.status === 'complete' && started) {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.update(tabId, { url }).catch((e) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new SessionEndedError('the Maccabi Online tab was closed (' + e.message + ')'));
    });
  });
  const s = await snapshot(tabId);
  if (s.host !== new URL(MACCABI_ORIGIN).hostname || !expectPath.test(s.path)) {
    throw new SessionEndedError('opening ' + new URL(url).pathname + ' led to ' + s.path + ' (logged out?)');
  }
  // Let a legacy page register itself in the server session before its services are called. A /sonline/
  // page needs no such wait: currentSession polls for the token it is issued.
  if (LEGACY_PATH.test(s.path)) await new Promise((r) => setTimeout(r, LEGACY_SETTLE_MS));
}

interface PageResult {
  ok: boolean;
  error?: string;
  status?: number;
  redirected?: boolean;
  contentType?: string;
  retryAfter?: string;
  url?: string;
  b64?: string;
  /** The body was over maxBytes, and was left behind. */
  tooLarge?: boolean;
}

/**
 * The largest body a request from the tab brings back. It returns through executeScript as base64, a third bigger,
 * and Chrome refuses a result over 64 MiB: a larger file would fail every time, and read as a tab that stopped answering.
 */
export const TAB_MAX_BYTES = 32 * 1024 * 1024;
/**
 * The longest a request from the tab may take in all. The page gives up on its own after STALL_MS without a byte;
 * this is only for a tab that stops answering altogether, and is long enough for TAB_MAX_BYTES on a slow line.
 */
export const TAB_FETCH_TIMEOUT_MS = 10 * 60_000;

/**
 * Runs in the page. Like extensionFetch, it gives up only when nothing has arrived for stallMs, so a large file on a slow
 * line is not cut off while it is still arriving, and it leaves a body over maxBytes behind rather than read it.
 */
export async function fetchInPage(req: HttpRequest, stallMs: number, maxBytes: number): Promise<PageResult> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), stallMs);
  };
  try {
    alive();
    const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, credentials: 'include', redirect: req.redirect || 'follow', signal: abort.signal });
    const head = { ok: true, status: r.status, redirected: r.type === 'opaqueredirect', contentType: r.headers.get('content-type') || '', retryAfter: r.headers.get('retry-after') || undefined, url: r.url };
    if (Number(r.headers.get('content-length')) > maxBytes) {
      abort.abort();
      return { ...head, tooLarge: true };
    }
    const parts: Uint8Array[] = [];
    let length = 0;
    if (r.body) {
      const reader = r.body.getReader();
      for (;;) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > maxBytes) {
          abort.abort();
          return { ...head, tooLarge: true };
        }
        parts.push(value);
      }
    }
    const buf = new Uint8Array(length);
    let at = 0;
    for (const p of parts) {
      buf.set(p, at);
      at += p.length;
    }
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 0x8000)));
    return { ...head, b64: btoa(bin) };
  } catch (e) {
    return { ok: false, error: abort.signal.aborted ? 'Maccabi Healthcare Services sent nothing for ' + stallMs / 1000 + ' s' : e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export function xhrInPage(req: HttpRequest): Promise<{ status: number; text: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open(req.method, req.url, true);
    const h = req.headers || {};
    for (const k in h) x.setRequestHeader(k, h[k]);
    x.onload = () => resolve({ status: x.status, text: x.responseText });
    x.onerror = () => resolve({ status: 0, text: '' });
    x.send(req.body);
  });
}

function pathInPage(): string {
  return location.pathname;
}

/**
 * Requests sent by the page itself. waitVisible
 * runs first: Chrome freezes hidden tabs, and a frozen tab never answers.
 */
export function tabTransport(tabId: number, waitVisible: () => Promise<void>): Transport {
  return {
    async fetch(req) {
      await waitVisible();
      const r = await inTab(tabId, fetchInPage, [req, STALL_MS, TAB_MAX_BYTES], TAB_FETCH_TIMEOUT_MS);
      if (!r.ok) throw new Error(r.error);
      return {
        status: r.status as number, redirected: !!r.redirected, contentType: r.contentType || '', retryAfter: r.retryAfter, url: r.url,
        bytes: b64bytes(r.b64 || ''), ...(r.tooLarge ? { tooLarge: true } : {}),
      };
    },
    async xhr(req) {
      await waitVisible();
      return inTab(tabId, xhrInPage, [req]);
    },
    async pagePath() {
      return inTab(tabId, pathInPage, []);
    },
  };
}

/**
 * How long a request from the extension may go without receiving anything, before its headers or
 * between parts of its body, before it is given up on as a network error (which the collector
 * retries). Counted from the last bytes rather than from the start, so a large PDF on a slow line
 * is not cut off while it is still arriving.
 */
export const STALL_MS = 60_000;

/** Requests sent by the extension itself, with the site's cookies (host permission). */
export async function extensionFetch(req: HttpRequest): Promise<HttpResponse> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(new Error('Maccabi Healthcare Services sent nothing for ' + STALL_MS / 1000 + ' s')), STALL_MS);
  };
  alive();
  try {
    const r = await fetch(new URL(req.url, MACCABI_ORIGIN).toString(), {
      method: req.method,
      headers: req.headers,
      body: req.body,
      credentials: 'include',
      redirect: req.redirect || 'follow',
      signal: abort.signal,
    });
    alive();
    return {
      status: r.status,
      redirected: r.type === 'opaqueredirect',
      contentType: r.headers.get('content-type') || '',
      retryAfter: r.headers.get('retry-after') || undefined,
      url: r.url,
      bytes: await readBody(r, alive),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** The whole body, calling alive() as each part arrives. */
async function readBody(r: Response, alive: () => void): Promise<Uint8Array> {
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    alive();
    parts.push(value);
    length += value.length;
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return bytes;
}

type Route = 'extension' | 'tab';
interface Routes {
  /** REST API and its PDFs (/sonline/...). */
  sonline: Route;
  /** Legacy services (/online/...). */
  online: Route;
}

/** Checked 2026-09-17 (docs/endpoints/endpoints.json auth.extension): the REST API works from the extension; ajax.ashx answers the page differently. */
export const DEFAULT_ROUTES: Routes = { sonline: 'extension', online: 'tab' };

/** The routes a run takes: DEFAULT_ROUTES, unless the development build's dev:routes stored others. */
export async function currentRoutes(): Promise<Routes> {
  if (!__DEV_BRIDGE__) return DEFAULT_ROUTES;
  return ((await chrome.storage.local.get('routes')).routes as Routes | undefined) ?? DEFAULT_ROUTES;
}

export function routedTransport(tabId: number, routes: Routes, waitVisible: () => Promise<void>): Transport {
  const tab = tabTransport(tabId, waitVisible);
  return {
    fetch(req) {
      const route = new URL(req.url, MACCABI_ORIGIN).pathname.startsWith('/sonline/') ? routes.sonline : routes.online;
      return route === 'extension' ? extensionFetch(req) : tab.fetch(req);
    },
    xhr: tab.xhr,
    pagePath: tab.pagePath,
  };
}
