/* The export run: a checkpointed walk through PLAN. The state lives in
   chrome.storage.local (so the popup can show it and a restarted service
   worker can pick it up); the member's session token lives only in
   chrome.storage.session; exported files live in IndexedDB staging. */
import {
  apiPath, CancelledError, Collector, countOf, earlierFileUntil, israelToday, LEGACY_STEPS, MEDICAL_FILE, newCtx, orderSettled, parseJson, placeOrder, runStep,
  SessionEndedError, sha256Hex, waitMedicalFile, keepListedMedicalFile, orderRefused, type Json, type Session, type StepName, type Transport,
} from '../../core';
import {
  abandoned, alignToPlan, canMove, exportName, FILE_LAYOUT, isDriven, isUnderway, LABELS, LAST_ORDER, MACCABI_ORIGIN, nextStatus, OFFLINE_MESSAGE, percentOf, PLAN, resumeIndex, sameLayout, savingOutcome, SESSION_ENDED_MESSAGE, SONLINE_PAGE, STAGING_TTL_DAYS, STAGING_TTL_MS, stepFailure,
  SUMMARY_PAGE, lateFileNotice, withoutLateFile, OTHER_MEMBER, type LastOrder, type OtherMember, type PlanStep, type RunEvent, type RunState,
} from '../shared/state';
import {
  clearProblemsOfStep, clearStaging, getFile, listMeta, listProblems, putTextDirect, setCurrentPart, setCurrentStep, stagedTotals, stagingKey, stagingSink,
} from '../shared/staging';
import { measureQuality, readForQuality } from '../shared/quality';
import { pdfPageCount } from '../shared/pdfPages';
import { EXPORT_ERRORS, exportErrors, exportReadme, INSTRUCTION_POINTERS, type ExportError } from '../shared/readme';
import { callOffscreen, closeOffscreen, offscreenHtml, revokeBlob } from './offscreenClient';
import { capturingTransport, rawDumpOn } from './rawDump';
import { recordingTransport, shapesOn } from './shapeDump';
import { currentRoutes, currentSession, extensionFetch, isVisible, keepSessionAlive, navigate, routedTransport, showsOtherMember, snapshot } from './tab';
import { updateBadge, notify } from './ui';

const HEARTBEAT = 'hrem-heartbeat';
/** Wakes a worker when a run nobody came back to is due to be discarded (STAGING_TTL_MS). */
export const EXPIRY = 'hrem-expiry';
/** Comfortably inside the site's idle logouts, 330 s on legacy pages and 360 s elsewhere (see keepSessionAlive). */
const ACTIVITY_MS = 240_000;

let state: RunState | null = null;
let active: Promise<void> | null = null;
let cancelRequested = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let loaded: Promise<void> | null = null;
/** When the EXPIRY alarm is set for (0: not set), so save() touches it only when that changes. */
let expiryAt = -1;
/** Wakes whatever the run is sleeping on, so Cancel does not sit through a long wait. */
const sleepers = new Set<() => void>();

const otherMemberMessage = (kind: OtherMember): string =>
  'Maccabi Online is showing ' + OTHER_MEMBER[kind].who + '. The export saves only your own records: switch back to yourself on the site first.';
const OLD_VERSION_MESSAGE =
  'An earlier version of the extension started this export, so it can’t be continued. Delete its files and start a new export.';

// ---- state ------------------------------------------------------------
function move(run: RunState, event: RunEvent): void {
  run.status = nextStatus(run.status, event);
}

export async function loadRun(): Promise<RunState | null> {
  // Read once per worker, and shared: at a browser start the start-up and the heartbeat recovery both get here at once.
  await (loaded ??= (async () => {
    try {
      state = ((await chrome.storage.local.get('run')).run as RunState | undefined) ?? null;
    } catch (e) {
      // Not kept as this worker's answer: the next caller reads again.
      loaded = null;
      throw e;
    }
    // A run stored before this field existed has no name to check against, and keeps its index.
    if (state && (!alignToPlan(state) || !sameLayout(state))) {
      state.planMismatch = true;
      move(state, 'obsolete');
      state.message = OLD_VERSION_MESSAGE;
    }
  })());
  if (state && !active && abandoned(state, Date.now())) await expire();
  return state;
}

/** Discards a run nobody came back to for STAGING_TTL_MS, and tells the member when it still held their files. */
async function expire(): Promise<void> {
  const held = state?.status !== 'done'; // a finished run's files went with the download
  await discard(); // clears state before its first await, so a second caller finds nothing to expire
  if (held) {
    await notify(
      'attention',
      'Export deleted',
      'An export left unfinished for ' + STAGING_TTL_DAYS + ' days was deleted, with the files it had collected. Start a new one whenever you like.',
    );
  }
}

async function save(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (state && isDriven(state.status)) {
    const t = await stagedTotals();
    // The run may have been discarded meanwhile.
    if (state) {
      state.fileCount = t.files;
      state.byteCount = t.bytes;
      state.filesByKey = t.byKey;
    }
  }
  if (state) {
    state.nextStep = state.next < PLAN.length ? PLAN[state.next] : undefined;
    state.heartbeatAt = Date.now();
    await chrome.storage.local.set({ run: state });
  } else {
    await chrome.storage.local.remove('run');
  }
  await updateBadge(state);
  // A run no loop drives may never wake a worker again on its own: the alarm does, when it is due to be discarded.
  const at = state && !isDriven(state.status) ? state.heartbeatAt! + STAGING_TTL_MS + 60_000 : 0;
  if (at !== expiryAt) {
    expiryAt = at;
    if (at) await chrome.alarms.create(EXPIRY, { when: at });
    else await chrome.alarms.clear(EXPIRY);
  }
}

function saveSoon(): void {
  if (!saveTimer) saveTimer = setTimeout(() => void save(), 400);
}

async function getSession(): Promise<Session | null> {
  return ((await chrome.storage.session.get('session')).session as Session | undefined) ?? null;
}

async function setSession(s: Session): Promise<void> {
  await chrome.storage.session.set({ session: s });
}

export async function midHash(mid: string | null): Promise<string> {
  return sha256Hex(new TextEncoder().encode('hrem|' + (mid || '')));
}

/** Whether a session is the member the run was started for (a run stored without a hash takes anyone). */
async function sameMember(run: RunState, s: Session): Promise<boolean> {
  return !run.memberHash || run.memberHash === (await midHash(s.mid));
}

// ---- entry points (popup / dev bridge) ---------------------------------
export class UserError extends Error {}

/**
 * The /sonline/ section the member started on, for returning the tab there: origin and path only, cut before the first
 * part of the path that is not a plain word (an id, a date, anything with a digit), so no identifier is stored. Undefined
 * when that leaves just /sonline/, which is where the tab goes anyway.
 */
export function sonlineReturnUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.origin !== MACCABI_ORIGIN) return undefined;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] !== 'sonline') return undefined;
    const kept: string[] = [];
    for (const p of parts.slice(1)) {
      if (!/^[A-Za-z][A-Za-z_-]*$/.test(p)) break;
      kept.push(p);
    }
    return kept.length ? SONLINE_PAGE + kept.join('/') + '/' : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A fresh session from the tab, taken on the member's own section when there is one. A section that issues no token
 * (one that needed its query, or is gone) falls back to /sonline/ itself, which always does.
 */
async function sessionOnReturn(tabId: number, returnUrl: string | undefined): Promise<Session | null> {
  const s = await currentSession(tabId, returnUrl || SONLINE_PAGE);
  if (s || !returnUrl) return s;
  return currentSession(tabId, SONLINE_PAGE);
}

async function loggedInSession(tabId: number): Promise<{ session: Session; returnUrl?: string }> {
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!tab || !tab.url || !tab.url.startsWith(MACCABI_ORIGIN + '/')) throw new UserError('Open Maccabi Online in this tab first.');
  const onSonline = new URL(tab.url).pathname.startsWith('/sonline/');
  const session = await currentSession(tabId, onSonline ? tab.url : SONLINE_PAGE, true);
  if (!session) throw new UserError('Log in to Maccabi Online in this tab first.');
  // Requests go out as the signed-in member, but the legacy pages run on the site's own session, which may answer for
  // whoever is on screen: rather than risk mixing a family member's records into the export, wait until it is back.
  const other = await showsOtherMember(tabId);
  if (other) throw new UserError(otherMemberMessage(other));
  return { session, returnUrl: sonlineReturnUrl(tab.url) };
}

export async function start(tabId: number): Promise<void> {
  const run = await loadRun();
  if (run && isUnderway(run.status)) {
    throw new UserError('An export is already in progress. Resume or cancel it first.');
  }
  const { session: s, returnUrl } = await loggedInSession(tabId);
  await clearStaging();
  await setSession(s);
  cancelRequested = false;
  state = {
    id: crypto.randomUUID(),
    status: 'running',
    tabId,
    ...(returnUrl ? { returnUrl } : {}),
    startedAt: new Date().toISOString(),
    next: 0,
    ctx: { ...newCtx(), skipExistingMedicalFile: true },
    stepDone: 0,
    stepTotal: 0,
    percent: 0,
    memberHash: await midHash(s.mid),
    layout: FILE_LAYOUT,
  };
  await save();
  void loop();
}

export async function resume(tabId: number): Promise<void> {
  if (active) return; // still running, e.g. waiting for the tab to come back to the front
  const run = await loadRun();
  if (!run || !canMove(run.status, 'resume')) throw new UserError('There is no paused export to resume.');
  if (run.planMismatch) throw new UserError(OLD_VERSION_MESSAGE);
  const { session: s, returnUrl } = await loggedInSession(tabId);
  if (!(await sameMember(run, s))) {
    throw new UserError('This export belongs to a different member. Log in as them to resume it, or cancel it to start a new one.');
  }
  await setSession(s);
  cancelRequested = false;
  run.tabId = tabId;
  // The tab it resumes in is the one to come back to: its section, or none.
  if (returnUrl) run.returnUrl = returnUrl;
  else delete run.returnUrl;
  run.next = resumeIndex(run.next);
  move(run, 'resume');
  run.message = undefined;
  run.errorDetail = undefined;
  await save();
  void loop();
}

export async function cancel(): Promise<void> {
  cancelRequested = true;
  wakeSleepers();
  if (active) {
    // The loop stops at its next request and cleans up; a worker that dies first leaves this for the next to finish.
    if (state) {
      state.cancelling = true;
      await save();
    }
    return;
  }
  await discard();
}

/** Stops waiting for the medical file: the run takes the file Maccabi lists and goes on to the ZIP. */
export async function saveNow(): Promise<void> {
  const run = await loadRun();
  if (run?.status !== 'running' || PLAN[run.next] !== 'waitMedicalFile') throw new UserError('The export is not waiting for the medical file.');
  run.saveNow = true;
  await save();
  wakeSleepers();
}

function wakeSleepers(): void {
  for (const wake of [...sleepers]) wake();
}

async function discard(): Promise<void> {
  state = null;
  await save();
  await release();
}

/** Lets go of what only a run in progress needs: the staged files, the session token, the heartbeat, the offscreen document. */
async function release(): Promise<void> {
  await clearStaging();
  await chrome.storage.session.remove('session');
  await chrome.alarms.clear(HEARTBEAT);
  await closeOffscreen();
}

export async function dismiss(): Promise<void> {
  const run = await loadRun();
  if (run && (run.status === 'done' || run.status === 'error')) await discard();
}

/** The recoveries asked for so far, one after another. */
let recovering: Promise<void> = Promise.resolve();

/**
 * Called on service-worker start-up and by the heartbeat: continue a run this worker instance isn't driving. One at a
 * time: a browser start asks twice at once (the worker's own, as it loads, and onStartup's), and each decides from the
 * run as the one before left it, so the member is told of a pause once.
 */
export function recover(reason: 'startup' | 'heartbeat'): Promise<void> {
  const mine = recovering.then(() => recoverOnce(reason));
  recovering = mine.catch(() => undefined);
  return mine;
}

async function recoverOnce(reason: 'startup' | 'heartbeat'): Promise<void> {
  const run = await loadRun();
  if (!run || active) return;
  if (run.cancelling) {
    await discard();
    return;
  }
  if (run.status === 'saving') {
    await settleSave(run);
    return;
  }
  if (run.status === 'running' || run.status === 'paused_hidden') {
    if (reason === 'startup' || !(await getSession())) {
      await pause('paused_session', 'Chrome was restarted during the export. Log in to Maccabi Online, then click the extension’s icon on the Maccabi Online tab and press Resume. Files collected so far are kept.');
      return;
    }
    move(run, 'resume');
    void loop();
  }
}

// ---- the loop ----------------------------------------------------------
async function pause(status: 'paused_session' | 'paused_hidden', message: string): Promise<void> {
  if (!state) return;
  move(state, status === 'paused_session' ? 'pause' : 'hide');
  state.message = message;
  await save();
  await notify('attention', 'Export paused', message);
}

function loop(): Promise<void> {
  if (active) return active;
  active = (async () => {
    await chrome.alarms.create(HEARTBEAT, { periodInMinutes: 0.5 });
    // Extension API calls keep the service worker alive between requests.
    const keepAlive = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
    // The same for the site's session, which watches the page for interaction rather than requests.
    // While a hidden tab pauses the run, nothing else reaches the site, and its gateway ends a session
    // after 6-8 min without a request: send the site's own keep-alive request as well.
    const poke = () => {
      if (state && state.status === 'running') void keepSessionAlive(state.tabId);
      else if (state && state.status === 'paused_hidden') void keepSessionAlive(state.tabId).then(renewSession);
    };
    poke(); // Start was clicked in the popup, not the page: the site's idle timer may be minutes in already.
    const activity = setInterval(poke, ACTIVITY_MS);
    let reconnects = 0;
    let reconnectedAt = -1; // PLAN index of the step that last failed with an ended session
    try {
      while (state && state.status === 'running' && state.next < PLAN.length && !cancelRequested) {
        const step = PLAN[state.next];
        state.stepDone = 0;
        state.stepTotal = 0;
        state.items = undefined;
        state.detail = LABELS[step];
        state.percent = percentOf(state.next, 0, 0);
        await save();
        if (__DEV_BRIDGE__ && (await chrome.storage.local.get('devStopBefore')).devStopBefore === step) {
          await pause('paused_session', 'Stopped before ' + step + ' (dev:stopBefore).');
          return;
        }
        setCurrentStep(step);
        // A settled order is not asked again, so what it filed would not be filed again either.
        if (!(step === 'orderMedicalFile' && orderSettled(state.order))) await clearProblemsOfStep(step);
        timeUnder(stagingKey(step, ''));
        try {
          await runPlanStep(step);
          timeUnder(null);
          // Only once past the step that failed: after a rewind, the page-opening step passing proves nothing.
          if (state && state.next >= reconnectedAt) reconnects = 0;
        } catch (e) {
          timeUnder(null); // before anything below saves the state, so a pause or an error keeps the time too
          const failure = stepFailure(e, { step, cancelRequested, reconnects });
          if (failure.action === 'cancel') break;
          const offline = navigator.onLine === false;
          if (failure.action === 'reconnect' && state) {
            reconnectedAt = state.next;
            // Offline, a reload would only swap the tab for an error page.
            if (!offline && (await reconnect())) {
              reconnects++;
              continue;
            }
            if (cancelRequested) break;
          }
          if (failure.action === 'stop') {
            if (state) {
              move(state, 'stop');
              state.message = failure.message;
              state.errorDetail = failure.detail;
              await save();
              await notify('attention', 'Export stopped', state.message);
            }
            return;
          }
          await pause('paused_session', offline ? OFFLINE_MESSAGE : failure.action === 'pause' ? failure.message : SESSION_ENDED_MESSAGE);
          return;
        }
        if (state && state.status === 'running') {
          state.next++;
          await save(); // checkpoint
        }
      }
      if (cancelRequested) await discard();
    } finally {
      clearInterval(keepAlive);
      clearInterval(activity);
      if (!state || !isDriven(state.status)) await chrome.alarms.clear(HEARTBEAT);
      active = null;
    }
  })();
  return active;
}

/** A fresh token from the tab, as Resume gets one. False when nobody (or another member) is logged in. */
async function reconnect(): Promise<boolean> {
  try {
    await waitVisible();
    if (!state) return false;
    const s = await sessionOnReturn(state.tabId, state.returnUrl);
    if (!s || !state || !(await sameMember(state, s))) return false;
    await setSession(s);
    // The tab is on /sonline/ now: a step that needs another page opens it again.
    state.next = resumeIndex(state.next);
    return true;
  } catch {
    return false;
  }
}

/** How often a run paused on a hidden tab looks again. */
const VISIBLE_POLL_MS = 1000;

async function waitVisible(): Promise<void> {
  if (!state || (await isVisible(state.tabId))) return;
  await pause('paused_hidden', 'Bring the Maccabi Online tab back to the front to continue. Chrome pauses hidden tabs, which can end your session.');
  while (state && !(await isVisible(state.tabId))) {
    if (cancelRequested) throw new CancelledError();
    await new Promise((r) => setTimeout(r, VISIBLE_POLL_MS));
  }
  if (state) {
    move(state, 'show');
    state.message = undefined;
    state.errorDetail = undefined;
    await save();
    // A frozen tab's idle timers fire as soon as it runs again.
    await keepSessionAlive(state.tabId);
  }
}

/** The portal's own keep-alive request (MainAppAPI .../alive), from the extension. Failures are ignored. */
async function renewSession(): Promise<void> {
  const s = await getSession();
  if (!s) return;
  try {
    await extensionFetch({
      url: apiPath('MainAppAPI/v1/members/0/{mid}/alive', s.mid),
      method: 'GET',
      redirect: 'manual',
      headers: { Authorization: 'Bearer ' + s.jwt },
    });
  } catch {
    /* the run's next request reports an ended session */
  }
}

/** A wait Cancel can cut short; the request after it then stops the run. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (cancelRequested) {
      resolve();
      return;
    }
    const wake = () => {
      clearTimeout(timer);
      sleepers.delete(wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    sleepers.add(wake);
  });
}

async function collector(): Promise<Collector> {
  const run = state as RunState;
  const session = await getSession();
  if (!session) throw new SessionEndedError('no session token');
  let transport = routedTransport(run.tabId, await currentRoutes(), waitVisible);
  if (__DEV_BRIDGE__ && (await rawDumpOn())) transport = capturingTransport(transport, session.mid);
  if (__DEV_BRIDGE__ && (await shapesOn())) transport = recordingTransport(transport, session.mid);
  return new Collector(
    {
      transport: counted(transport),
      sink: stagingSink,
      html: offscreenHtml,
      clock: { now: () => Date.now(), sleep },
      progress: (ev) => {
        if (!state) return;
        state.stepDone = ev.done;
        state.stepTotal = ev.total;
        state.items = ev.items;
        setCurrentPart(ev.detail ?? '');
        const key = stagingKey(PLAN[state.next], ev.detail ?? '');
        if (key !== timing?.key) timeUnder(key);
        state.detail = ev.detail ? LABELS[PLAN[state.next]] + ': ' + ev.detail : LABELS[PLAN[state.next]];
        // A part that starts its own count (the medical file's download, after the wait) holds the bar; it never
        // steps back within a step. The step's start set it, so a step that runs again starts over.
        state.percent = Math.max(state.percent, percentOf(state.next, ev.done, ev.total));
        saveSoon();
      },
      shouldStop: () => cancelRequested,
    },
    session,
  );
}

// The clock runs for one stagingKey at a time: the step's, then each part it reports, until the step ends.
let timing: { key: string; since: number } | null = null;

/** Adds the time since the last switch to the key the clock was on, and starts it on `key` (null stops it). */
function timeUnder(key: string | null): void {
  if (state && timing) {
    const t = state.timings?.[timing.key] ?? { ms: 0, requests: 0 };
    state.timings = { ...state.timings, [timing.key]: { ...t, ms: t.ms + Date.now() - timing.since } };
  }
  timing = key === null ? null : { key, since: Date.now() };
}

function countRequest(): void {
  if (!state || !timing) return;
  const t = state.timings?.[timing.key] ?? { ms: 0, requests: 0 };
  state.timings = { ...state.timings, [timing.key]: { ...t, requests: t.requests + 1 } };
}

function counted(t: Transport): Transport {
  return {
    fetch: (req) => (countRequest(), t.fetch(req)),
    xhr: (req) => (countRequest(), t.xhr(req)),
    pagePath: () => t.pagePath(),
  };
}

const SUMMARY_PATH = /^\/online\/medicalfile\/summary\/?$/i;

/**
 * Sends the order from the summary page, opening it first when the tab is elsewhere, and keeps the answer. Both the
 * sending and the answer are checkpointed as they happen, not when the step ends: a worker killed in between would
 * otherwise come back with no order on record, and order again (and Maccabi text the member again). What outlives the
 * run is LAST_ORDER, for a new run the same day, or one in the days after while no export has that order's file.
 */
async function orderMedicalFile(run: RunState): Promise<void> {
  // Normally the tab is still on the page openLegacyPage opened; after a Resume or a reconnect it
  // is back on /sonline/, and the order needs this page again.
  if (!SUMMARY_PATH.test((await snapshot(run.tabId)).path)) await navigate(run.tabId, SUMMARY_PAGE, SUMMARY_PATH);
  const c = await collector();
  const reorder = __DEV_BRIDGE__ && !!(await chrome.storage.local.get('devReorder')).devReorder;
  const earlier = await lastOrder(run);
  const noSend = __DEV_BRIDGE__ && !!(await chrome.storage.local.get('devNoSend')).devNoSend;
  // Until the answer is in, the run holds an order that went out with no answer, which orderSettled never repeats.
  const beforeSend = async ({ retry }: { retry: boolean }) => {
    // dev:noSend: first of all, before the run or LAST_ORDER records anything as sent, and before the request.
    if (noSend) throw new DevNoSendError(retry);
    // Here, not in the request: a tab that is gone, or a Cancel, then leaves an order that was never sent as just that.
    await waitVisible();
    run.order = { ordered: false, sent: true, ...(retry && { retry: true }) };
    await rememberOrder(run, false, undefined, retry);
    await save();
  };
  try {
    run.order = await placeOrder(c, { reorder, beforeSend, earlier });
  } catch (e) {
    if (!(__DEV_BRIDGE__ && e instanceof DevNoSendError)) throw e;
    // Nothing was sent, so the run holds no order, as one that never went out; the script reads what was stopped.
    await chrome.storage.local.set({ devBlockedOrder: { retry: e.retry, at: new Date().toISOString() } });
    await c.problem(MEDICAL_FILE, 'dev:noSend stopped an order before it was sent' + (e.retry ? ' (the day’s retry after a refusal)' : ''));
    return;
  }
  if (run.order.ordered) run.orderedAt = (run.order.earlier_order && earlier?.at) || new Date().toISOString();
  if (run.order.sent) await rememberOrder(run, !!run.order.ordered, run.order.success_code, !!run.order.retry);
  await save();
  if (run.order.error) await c.problem(MEDICAL_FILE, 'medical file not ordered: ' + run.order.error);
}

/** Thrown by beforeSend under dev:noSend, so placeOrder never reaches its request. */
class DevNoSendError extends Error {
  constructor(readonly retry: boolean) {
    super('dev:noSend');
  }
}

/** The last order this member sent, from this run or one since discarded; placeOrder goes by its day. */
async function lastOrder(run: RunState): Promise<LastOrder | undefined> {
  const last = (await chrome.storage.local.get(LAST_ORDER))[LAST_ORDER] as LastOrder | undefined;
  return last && last.memberHash === run.memberHash ? last : undefined;
}

/** This run has the file of the order sent on `day`: if that is the last order, a later day orders afresh. */
async function collectedOrder(run: RunState, day: string | undefined): Promise<void> {
  const last = await lastOrder(run);
  if (!last || !day || last.day !== day || last.collected !== false) return;
  await chrome.storage.local.set({ [LAST_ORDER]: { ...last, collected: true } });
}

async function rememberOrder(run: RunState, confirmed: boolean, code?: string, retried?: boolean): Promise<void> {
  if (!run.memberHash) return;
  const last: LastOrder = {
    day: israelToday(Date.now()), memberHash: run.memberHash, at: run.orderedAt ?? new Date().toISOString(), confirmed, collected: false,
    ...(code ? { code } : {}), ...(retried ? { retried } : {}),
  };
  await chrome.storage.local.set({ [LAST_ORDER]: last });
}

/** Takes the tab back to /sonline/ and its fresh token, refusing another member's session. */
async function backToSonline(run: RunState, ended: string): Promise<void> {
  const s = await sessionOnReturn(run.tabId, run.returnUrl);
  if (!s || !(await sameMember(run, s))) throw new SessionEndedError(ended);
  await setSession(s);
}

async function runPlanStep(step: PlanStep): Promise<void> {
  const run = state as RunState;
  switch (step) {
    case 'openLegacyPage':
      await navigate(run.tabId, SUMMARY_PAGE, SUMMARY_PATH);
      return;
    case 'orderMedicalFile': {
      // The steps that follow rewind to openLegacyPage when a paused run resumes, which comes back
      // through here: one order per run, or Maccabi would build the file again and text again. That holds for an
      // order whose answer was lost or unclear too, since Maccabi may have taken it.
      if (orderSettled(run.order)) return;
      if (__DEV_BRIDGE__) {
        // dev:pretendOrder: the run behaves as if an order to this day went out and Maccabi confirmed it, so the wait
        // polls for a file that never comes. Nothing is sent, and LAST_ORDER is not written.
        const pretend = (await chrome.storage.local.get('devPretendOrder')).devPretendOrder as string | undefined;
        if (pretend) {
          run.order = { ordered: true, sent: true, to_date: pretend, from_date: '1900-01-01' };
          run.orderedAt = new Date().toISOString();
          return;
        }
      }
      // dev:skipOrder: a test run collects everything else without ordering, and waitMedicalFile then keeps
      // the file Maccabi already has, as it does when an order fails.
      // dev:noSend lets the order step decide all the same, and stops any order before it goes out.
      if (__DEV_BRIDGE__ && (await chrome.storage.local.get('devSkipOrder')).devSkipOrder && !(await chrome.storage.local.get('devNoSend')).devNoSend) return;
      await orderMedicalFile(run);
      return;
    }
    case 'returnToSonline':
      // What is left needs only the REST API, and the site renews the SPA token only on /sonline/
      // pages: cross back before the longest wait of the run instead of letting the token age out.
      await backToSonline(run, 'the session ended while the medical file was being ordered');
      return;
    case 'waitMedicalFile': {
      const c = await collector();
      run.medicalFileLate = undefined; // a step run again decides afresh
      if (run.order && run.order.ordered) {
        // A run stored before same_range_before existed goes by same_day_before, as it did then.
        const waited = await waitMedicalFile(c, {
          toDate: run.order.to_date,
          fromDate: run.order.from_date,
          mustSeePending: run.order.same_range_before ?? run.order.same_day_before,
          orderedAt: run.orderedAt ? Date.parse(run.orderedAt) : undefined,
          giveUp: () => !!run.saveNow,
        });
        if (waited.ready && run.orderedAt) run.medicalFileMs = Date.now() - Date.parse(run.orderedAt);
        if (waited.ready) await collectedOrder(run, run.order.to_date);
        else run.medicalFileLate = { kept: waited.kept, until: earlierFileUntil(run.order.to_date ?? israelToday(Date.now())) };
      } else {
        // No new file was ordered: keep the one Maccabi already has, if any, and say which it is.
        const kept = await keepListedMedicalFile(c, run.order);
        // A ready file that is an order's own, today's or an earlier day's, was used: that order is collected.
        if (kept && (run.order?.skipped_ready_today || run.order?.skipped_ready_earlier)) await collectedOrder(run, run.order.to_date);
        // An order that went out, unconfirmed or refused, may still be carried out, with its text.
        if (run.order?.sent || run.order?.earlier_order) {
          run.medicalFileLate = {
            kept, until: earlierFileUntil(run.order.to_date ?? israelToday(Date.now())),
            ...(orderRefused(run.order) && { refused: true, ...(run.order.retry_at && { retryAt: run.order.retry_at }) }),
          };
        }
      }
      return;
    }
    case 'save':
      await saveZip();
      return;
    default: {
      const c = await collector();
      await runStep(c, run.ctx, step as StepName);
      // Legacy services don't report an ended session; a failed request is the sign of one.
      if (LEGACY_STEPS.includes(step as StepName) && c.log.some((x) => /PROBLEM: .*Failed to fetch/.test(x[1]))) {
        throw new SessionEndedError('the old site’s pages stopped answering');
      }
    }
  }
}

// ---- finishing ---------------------------------------------------------
/**
 * The export's own data dictionary and an assistant's instructions, at the root of the ZIP, with the
 * files that point Claude Code and Codex at it, and the list of what the run failed to collect.
 * Counts describe what this run got; the version is the one running, whose FILE_LAYOUT the run's
 * files have (sameLayout discards a run started under another).
 */
async function writeReadme(root: string, run: RunState): Promise<{ readme: string; errors: ExportError[] }> {
  const files: Record<string, number> = {};
  let medicalFile: string | null = null;
  const metas = await listMeta();
  const docs = new Map<string, Json | undefined>();
  for (const m of metas) {
    const top = m.rel.split('/')[0];
    if (readForQuality(m.rel)) docs.set(m.rel, parseJson(await getFile(m.rel)));
    if (m.rel.includes('/')) files[top] = (files[top] || 0) + 1;
    // Named by date, so the newest sorts last.
    else if (m.rel.endsWith('_medical-file.pdf') && (!medicalFile || m.rel > medicalFile)) medicalFile = m.rel;
  }
  // Always written: an empty list says nothing failed, where a missing one is an export from before it existed.
  const errors = exportErrors(await listProblems());
  await putTextDirect(EXPORT_ERRORS, JSON.stringify(errors, null, 2) + '\n');
  const made = { version: chrome.runtime.getManifest().version, layout: FILE_LAYOUT, startedAt: run.startedAt, dev: __DEV_BRIDGE__ };
  const quality = measureQuality(metas.map((m) => m.rel), docs);
  const pdf = medicalFile ? await getFile(medicalFile) : undefined;
  const pages = pdf ? pdfPageCount(pdf) : null;
  const readme = exportReadme(root.replace(/^maccabi-export-/, ''), files, medicalFile, errors, made, [], quality, pages);
  await putTextDirect('README.md', readme);
  for (const [name, text] of Object.entries(INSTRUCTION_POINTERS)) await putTextDirect(name, text);
  return { readme, errors };
}

/**
 * The root files the save step writes, written into staging as it writes them, for the dev bridge:
 * a live test checks them without building a ZIP or downloading the member's records.
 */
export async function writeRootFiles(): Promise<{ readme: string; errors: ExportError[] }> {
  const run = await loadRun();
  if (!run) throw new UserError('There is no export to write the root files of.');
  return writeReadme(exportName(Date.now()), run);
}

async function saveZip(): Promise<void> {
  const run = state as RunState;
  move(run, 'save');
  run.detail = LABELS.save;
  // Save again builds a new ZIP: the one that did not make it would otherwise stay in memory beside it.
  await dropBlob(run);
  await save();
  const root = exportName(Date.now());
  timeUnder(stagingKey('save', 'root files'));
  await writeReadme(root, run);
  timeUnder(stagingKey('save', 'zip'));
  const zip = await callOffscreen<{ url: string; bytes: number; files: number }>({ type: 'zip', root });
  // Kept before the download is asked for, which can fail, so the blob can always be let go of.
  run.blobUrl = zip.url;
  run.zipName = root + '.zip';
  run.fileCount = zip.files;
  run.zipBytes = zip.bytes;
  // The download finishes after this step returns: onDownloadChanged times it.
  timeUnder(null);
  run.downloadStartedAt = Date.now();
  run.downloadId = await chrome.downloads.download({ url: zip.url, filename: run.zipName, conflictAction: 'uniquify', saveAs: false });
  await save();
  // Completion arrives through chrome.downloads.onChanged (onDownloadChanged).
}

/**
 * A run left saving that this worker is not driving: Chrome was closed or crashed with the ZIP on its way, or the
 * download's last event never arrived. Without this it would stay saving for good, with no Cancel or Save again to
 * leave it by, and Start refused.
 */
async function settleSave(run: RunState): Promise<void> {
  const id = run.downloadId;
  const [item] = id === undefined ? [] : await chrome.downloads.search({ id }).catch(() => []);
  // The download's own event may have settled the run while Chrome was asked.
  if (run.status !== 'saving') return;
  const outcome = savingOutcome(item?.state);
  if (outcome === 'complete') await onDownloadChanged({ id: id as number, state: { current: 'complete' } });
  else if (outcome === 'interrupted') await saveFailed(run, item?.error || 'it stopped before it finished, perhaps when Chrome closed');
}

/** Lets go of the run's ZIP blob, if it holds one. */
async function dropBlob(run: RunState): Promise<void> {
  if (!run.blobUrl) return;
  await revokeBlob(run.blobUrl);
  run.blobUrl = undefined;
}

async function saveFailed(run: RunState, reason: string): Promise<void> {
  move(run, 'saveFailed');
  // Save again builds the ZIP afresh from staging: this one is no use, and holds the whole export in memory.
  await dropBlob(run);
  run.message = 'The ZIP could not be saved (' + reason + '). Your files are still collected: press “Save again”.';
  await save();
  await notify('attention', 'Export not saved', run.message);
}

export async function onDownloadChanged(delta: chrome.downloads.DownloadDelta): Promise<void> {
  const run = await loadRun();
  if (!run || run.downloadId !== delta.id || run.status !== 'saving') return;
  if (delta.state?.current === 'complete') {
    // Before anything is awaited: settleSave and the download's own event can both get here, and only one finishes.
    move(run, 'saved');
    const problems = await listProblems();
    run.problems = problems.slice(0, 50);
    run.problemCount = problems.length;
    run.finishedAt = new Date().toISOString();
    if (run.downloadStartedAt) run.timings = { ...run.timings, 'save:download': { ms: Date.now() - run.downloadStartedAt, requests: 0 } };
    run.percent = 100;
    run.next = PLAN.length;
    run.message = undefined;
    run.errorDetail = undefined;
    await dropBlob(run);
    await save();
    await release();
    const p = withoutLateFile(problems, run).length;
    const late = run.medicalFileLate;
    const title = late ? 'Export saved, without the new medical file' : 'Export ready';
    const message = run.zipName + ': ' + countOf(run.fileCount ?? 0, 'file', 'files') + '.' +
      (p ? ' ' + countOf(p, 'item', 'items') + ' couldn’t be exported.' : '') + (late ? ' ' + lateFileNotice(late) : '');
    // So a live test can read what the notification said (dev:state).
    if (__DEV_BRIDGE__) await chrome.storage.local.set({ devLastNotice: { title, message } });
    await notify('ready', title, message);
  } else if (delta.state?.current === 'interrupted') {
    await saveFailed(run, delta.error?.current || 'interrupted');
  }
}

export async function retrySave(): Promise<void> {
  const run = await loadRun();
  if (!run || !canMove(run.status, 'retrySave') || run.next !== PLAN.indexOf('save')) throw new UserError('Nothing to save again.');
  move(run, 'retrySave');
  run.message = undefined;
  run.errorDetail = undefined;
  await save();
  void loop();
}

export async function showFile(): Promise<void> {
  const run = await loadRun();
  if (run?.downloadId !== undefined) chrome.downloads.show(run.downloadId);
}

/** Brings the export's Maccabi tab to the front (which also lets a run waiting for it continue), or opens the site if that tab is gone. */
export async function focusRunTab(): Promise<void> {
  const run = await loadRun();
  const tab = run ? await chrome.tabs.get(run.tabId).catch(() => undefined) : undefined;
  if (tab?.id !== undefined) {
    try {
      await chrome.tabs.update(tab.id, { active: true });
      const win = await chrome.windows.get(tab.windowId);
      await chrome.windows.update(tab.windowId, win.state === 'minimized' ? { focused: true, state: 'normal' } : { focused: true });
      return;
    } catch {
      /* tab or window closed meanwhile: open a fresh one below */
    }
  }
  await chrome.tabs.create({ url: MACCABI_ORIGIN + '/' });
}
