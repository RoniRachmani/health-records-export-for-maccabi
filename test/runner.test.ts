// The run loop (src/extension/background/runner.ts) decides what happens when something goes wrong partway: a
// session that ends, a site that asks to slow down, a step that throws, a Cancel, a service worker that restarts,
// a download that fails. It is the extension's wiring, so it is tested as it is, with chrome.* and the modules
// around it replaced: the tab, the staging, the offscreen document, and the collector's steps, scripted per test.
// What is real is runner.ts itself, PLAN and its resume rules (shared/state.ts), and core's errors and order rules.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_LAYOUT, LAST_ORDER, PLAN, SONLINE_PAGE, type LastOrder, type PlanStep, type RunState } from '../src/extension/shared/state';
import { earlierFileUntil, israelToday, BlockedError, RateLimitedError, REFUSAL_RETRY_MS, SessionEndedError, StorageError, type Collector, type EarlierOrder, type OrderResult, type Session } from '../src/core';

const MEMBER: Session = { mid: '123456789', jwt: 'jwt', gender: 'F' };
const TAB = 7;

// ---- the world around the runner ----------------------------------------------------------------

/** What each test scripts and then reads back. Reset before each test. */
const world = {
  /** Steps run through core's runStep, in order, including re-runs. */
  ran: [] as string[],
  /** What a step does when it runs: throw, wait, use the collector it was given, or nothing (the default). */
  step: {} as Partial<Record<PlanStep, (attempt: number, c: Collector) => Promise<void> | void>>,
  orders: 0,
  order: { ordered: true, sent: true, to_date: '2026-10-26', from_date: '2016-10-26' } as OrderResult,
  session: MEMBER as Session | null,
  /** The site shows a family member rather than the signed-in member. */
  otherMember: false as 'family' | 'managed' | 'other' | false,
  visible: true,
  /** Whether the tab is there and in front, when a test needs more than `visible` says. */
  tabLook: undefined as (() => boolean) | undefined,
  sessionLookups: 0,
  /** URLs passed to currentSession, in order (Start, returnToSonline, reconnects). */
  sessionUrls: [] as string[],
  /** The session the tab gives on a page, when a test needs it to differ by page (otherwise `session`). */
  sessionFor: undefined as ((url: string) => Session | null) | undefined,
  /** The tab's current URL, as chrome.tabs.get reports it. */
  tabUrl: 'https://online.maccabi4u.co.il/sonline/dashboard',
  navigations: [] as string[],
  /** The tab's page: where it was last sent, or /sonline/ once a session was taken from it. */
  path: '/sonline/',
  stagingCleared: 0,
  notices: [] as string[],
  downloads: 0,
  /** What chrome.downloads.search finds for the run's download: nothing, unless a test says. */
  downloadItem: undefined as Partial<chrome.downloads.DownloadItem> | undefined,
  revoked: [] as string[],
  local: {} as Record<string, unknown>,
  sessionStore: {} as Record<string, unknown>,
  /** The service worker was killed: from then on its writes never land, and never return. */
  dead: false,
  /** Kills the worker as it writes these items, before they land. */
  dieOn: undefined as ((items: Record<string, unknown>) => boolean) | undefined,
  /** Whether keepListedMedicalFile was asked, i.e. the run took no new medical file. */
  keptListed: false,
  /** What waitMedicalFile answers, and what it does before it does. */
  waited: { ready: true } as { ready: boolean; kept?: string },
  waiting: undefined as ((giveUp: () => boolean) => Promise<void>) | undefined,
  /** Steps whose problems were cleared before they ran. */
  problemsCleared: [] as string[],
  /** The `earlier` each placeOrder was given. */
  earlier: [] as (EarlierOrder | undefined)[],
  /**
   * What placeOrder answers given the last order, when a test says (core decides; medicalFile.test.ts): otherwise one
   * from today is taken, and one from an earlier day ordered over.
   */
  earlierDay: undefined as ((earlier: EarlierOrder) => OrderResult | undefined) | undefined,
  /** Alarms set, by name, with when they fire (periodic ones: 0). */
  alarms: {} as Record<string, number>,
  /** Problems the runner filed itself, through the staging sink. */
  filed: [] as { where: string; what: string }[],
};

/** Kills the service worker where it stands: what it has not written by now is lost, and it never goes on. */
function die(): Promise<never> {
  world.dead = true;
  return new Promise(() => {});
}

vi.mock('../src/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('../src/core')>();
  return {
    ...core,
    runStep: vi.fn(async (c: Collector, _ctx: unknown, step: PlanStep) => {
      world.ran.push(step);
      const attempt = world.ran.filter((s) => s === step).length;
      await world.step[step]?.(attempt, c);
    }),
    placeOrder: vi.fn(async (c: Collector, opts?: { beforeSend?: (o: { retry: boolean }) => Promise<void>; earlier?: EarlierOrder }) => {
      world.earlier.push(opts?.earlier);
      const e = opts?.earlier;
      const taken = e && world.earlierDay?.(e);
      if (taken) return taken;
      const today = israelToday(Date.now());
      const sameDay = !!e && (e.day ?? today) === today;
      // Core's rule, as medicalFile.test.ts holds it: a refusal today, not itself a retry, is retried once its hour is up.
      const retryAt = e && sameDay && e.code === '3' && !e.retried && e.at ? Date.parse(e.at) + REFUSAL_RETRY_MS : undefined;
      const retry = retryAt !== undefined && Date.now() >= retryAt;
      if (e && sameDay && !retry) {
        return { ordered: e.confirmed, earlier_order: true, success_code: e.code, to_date: today, ...(retryAt && { retry_at: new Date(retryAt).toISOString() }) } as OrderResult;
      }
      await opts?.beforeSend?.({ retry });
      world.ran.push('orderMedicalFile');
      world.orders++;
      await world.step.orderMedicalFile?.(world.orders, c);
      return { ...world.order, ...(retry && { retry: true, retry_at: undefined }) };
    }),
    waitMedicalFile: vi.fn(async (_c: Collector, opts?: { giveUp?: () => boolean }) => {
      world.ran.push('waitMedicalFile');
      await world.waiting?.(opts?.giveUp ?? (() => false));
      return world.waited;
    }),
    keepListedMedicalFile: vi.fn(async () => {
      world.ran.push('waitMedicalFile');
      world.keptListed = true;
      return '2026-10-18';
    }),
  };
});

vi.mock('../src/extension/background/tab', () => ({
  currentRoutes: async () => ({ sonline: 'extension', online: 'tab' }),
  currentSession: async (_tab: number, url: string) => {
    world.sessionLookups++;
    world.sessionUrls.push(url);
    world.path = '/sonline/';
    return world.sessionFor ? world.sessionFor(url) : world.session;
  },
  extensionFetch: async () => ({ status: 200, redirected: false, contentType: '', bytes: new Uint8Array() }),
  isVisible: async () => world.tabLook?.() ?? world.visible,
  keepSessionAlive: async () => {},
  navigate: async (_tab: number, url: string) => {
    world.navigations.push(url);
    world.path = new URL(url).pathname;
  },
  routedTransport: () => ({ fetch: async () => ({}), xhr: async () => ({}), pagePath: async () => '/sonline/' }),
  showsOtherMember: async () => world.otherMember,
  snapshot: async () => ({ host: 'online.maccabi4u.co.il', path: world.path, cookieMid: null, jwt: 'jwt' }),
}));

vi.mock('../src/extension/shared/staging', () => ({
  clearProblemsOfStep: async (step: string) => {
    world.problemsCleared.push(step);
  },
  clearStaging: async () => {
    world.stagingCleared++;
  },
  listMeta: async () => [],
  listProblems: async () => [],
  putTextDirect: async () => {},
  setCurrentPart: () => {},
  setCurrentStep: () => {},
  stagedTotals: async () => ({ files: 0, bytes: 0, byKey: {} }),
  stagingKey: (step: string, part: string) => (part ? step + ':' + part : step),
  stagingSink: {
    problem: async (p: { where: string; what: string }) => {
      world.filed.push(p);
    },
  },
}));

vi.mock('../src/extension/background/offscreenClient', () => ({
  callOffscreen: async () => ({ url: 'blob:zip', bytes: 1000, files: 3 }),
  closeOffscreen: async () => {},
  offscreenHtml: {},
  revokeBlob: async (url: string) => {
    world.revoked.push(url);
  },
}));

vi.mock('../src/extension/background/rawDump', () => ({ capturingTransport: (t: unknown) => t, rawDumpOn: async () => false }));

vi.mock('../src/extension/background/ui', () => ({
  updateBadge: async () => {},
  notify: async (_kind: string, title: string) => {
    world.notices.push(title);
  },
}));

/** chrome.* as far as the runner reaches it: the two stores, alarms, downloads, tabs and the manifest. */
function fakeChrome() {
  const store = (data: Record<string, unknown>) => ({
    get: async (key: string) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: async (items: Record<string, unknown>) => {
      if (world.dead || world.dieOn?.(items)) return die();
      Object.assign(data, structuredClone(items));
    },
    remove: async (key: string) => void delete data[key],
  });
  return {
    storage: { local: store(world.local), session: store(world.sessionStore) },
    alarms: {
      create: async (name: string, info: { when?: number }) => void (world.alarms[name] = info.when ?? 0),
      clear: async (name: string) => delete world.alarms[name],
    },
    runtime: { getPlatformInfo: async () => ({}), getManifest: () => ({ version: '0.0.0' }) },
    downloads: {
      download: async () => ++world.downloads,
      search: async () => (world.downloadItem ? [world.downloadItem] : []),
      show: () => {},
    },
    tabs: { get: async () => ({ id: TAB, url: world.tabUrl }) },
  };
}

type Runner = typeof import('../src/extension/background/runner');

/** A fresh runner module, as a fresh service worker has: nothing in memory, only what storage holds. */
async function freshRunner(): Promise<Runner> {
  vi.resetModules();
  return import('../src/extension/background/runner');
}

const stored = () => world.local.run as RunState | undefined;

/** Waits for the loop to stop running (paused, failed, cancelled or handed to the download). */
async function settled(): Promise<RunState | undefined> {
  await vi.waitFor(() => expect(stored()?.status).not.toBe('running'), { timeout: 5000, interval: 5 });
  // The loop's own clean-up (and a discard) comes after the last save.
  await new Promise((r) => setTimeout(r, 20));
  return stored();
}

const steps = (from: PlanStep, to?: PlanStep) => PLAN.slice(PLAN.indexOf(from), to ? PLAN.indexOf(to) + 1 : undefined);
/** What runStep and the medical-file mocks see of a plan: every step but the ones the runner does itself. */
const collected = (list: readonly PlanStep[]) => list.filter((s) => !['openLegacyPage', 'returnToSonline', 'save'].includes(s));

beforeEach(() => {
  Object.assign(world, {
    ran: [], step: {}, orders: 0, order: { ordered: true, sent: true, to_date: '2026-10-26', from_date: '2016-10-26' }, session: MEMBER, otherMember: false,
    visible: true, tabLook: undefined, sessionLookups: 0, sessionUrls: [], sessionFor: undefined, tabUrl: 'https://online.maccabi4u.co.il/sonline/dashboard', navigations: [], path: '/sonline/', stagingCleared: 0, notices: [], downloads: 0, downloadItem: undefined, revoked: [],
    local: {}, sessionStore: {}, dead: false, dieOn: undefined, keptListed: false, alarms: {}, problemsCleared: [], earlier: [], earlierDay: undefined, waited: { ready: true }, waiting: undefined, filed: [],
  });
  vi.stubGlobal('chrome', fakeChrome());
  vi.stubGlobal('__DEV_BRIDGE__', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---- the tests ----------------------------------------------------------------------------------

describe('a run', () => {
  it('runs every step of PLAN once, in order, and finishes when the download does', async () => {
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(world.ran).toEqual(collected(PLAN));
    expect(world.orders).toBe(1);
    expect(world.downloads).toBe(1);

    await runner.onDownloadChanged({ id: run!.downloadId!, state: { current: 'complete' } } as chrome.downloads.DownloadDelta);
    expect(stored()).toMatchObject({ status: 'done', percent: 100, next: PLAN.length, zipBytes: 1000 });
    expect(world.notices).toEqual(['Export ready']);
    expect(world.sessionStore.session).toBeUndefined();
  });

  it('times each part a step reports, and counts its requests under that part', async () => {
    world.step.visits = async (_attempt, c) => {
      const get = { url: '/x', method: 'GET' };
      await c.deps.transport.fetch(get);
      c.deps.progress?.({ done: 1, total: 4, detail: 'summaries' });
      await c.deps.transport.fetch(get);
      await c.deps.transport.xhr(get);
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const timings = (await settled())?.timings;
    expect(timings?.visits).toMatchObject({ requests: 1 });
    expect(timings?.['visits:summaries']).toMatchObject({ requests: 2 });
    expect(timings?.referrals).toMatchObject({ requests: 0 });
  });

  it('is dismissed once it is done, and not while it is still going', async () => {
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    await runner.dismiss();
    expect(stored()?.status).toBe('saving');
    await runner.onDownloadChanged({ id: run!.downloadId!, state: { current: 'complete' } } as chrome.downloads.DownloadDelta);
    await runner.dismiss();
    expect(stored()).toBeUndefined();
  });

  it('refuses to start beside one that is still going', async () => {
    world.local.run = { status: 'paused_session', next: 3, nextStep: PLAN[3], layout: FILE_LAYOUT } as RunState;
    const runner = await freshRunner();
    await expect(runner.start(TAB)).rejects.toThrow(/already in progress/);
    expect(world.ran).toEqual([]);
  });

  it('refuses to start or resume while the site shows someone else, saying who, and stages nothing', async () => {
    world.otherMember = 'family';
    const runner = await freshRunner();
    await expect(runner.start(TAB)).rejects.toThrow(/showing a family member/);
    expect(world.ran).toEqual([]);
    expect(world.stagingCleared).toBe(0);
    expect(stored()).toBeUndefined();

    world.local.run = { status: 'paused_session', next: 3, nextStep: PLAN[3], layout: FILE_LAYOUT } as RunState;
    world.otherMember = 'managed';
    await expect((await freshRunner()).resume(TAB)).rejects.toThrow(/showing an account you manage\. The export saves only your own/);
    expect(world.ran).toEqual([]);
  });

  it('returns to the member’s /sonline/ subpage (without query or hash) on returnToSonline and reconnect', async () => {
    const startUrl = 'https://online.maccabi4u.co.il/sonline/homepage/NotificationAndUpdates/?foo=bar#top';
    const cleanUrl = 'https://online.maccabi4u.co.il/sonline/homepage/NotificationAndUpdates/';
    world.tabUrl = startUrl;
    world.step.visits = (attempt) => {
      if (attempt === 1) throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(run?.returnUrl).toBe(cleanUrl);
    // Start keeps the open tab URL; returnToSonline and reconnect use the sanitized returnUrl.
    expect(world.sessionUrls).toEqual([startUrl, cleanUrl, cleanUrl]);
  });

  it('keeps no id from the starting page, and goes to /sonline/ when its section gives no session', async () => {
    world.tabUrl = 'https://online.maccabi4u.co.il/sonline/visits/123456789/summary?x=1';
    const section = 'https://online.maccabi4u.co.il/sonline/visits/';
    const real = world.session;
    let lookups = 0;
    world.step.visits = (attempt) => {
      if (attempt === 1) throw new SessionEndedError('gone');
    };
    // The section answers no session once (the reconnect), and /sonline/ itself does.
    world.sessionFor = (url: string) => (url === section && lookups++ === 0 ? null : real);
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(run?.returnUrl).toBe(section);
    expect(world.sessionUrls).toEqual([world.tabUrl, section, SONLINE_PAGE, section]);
  });

  it('comes back to the section of the tab it resumed in, or to /sonline/ when there is none', async () => {
    world.tabUrl = 'https://online.maccabi4u.co.il/sonline/old/';
    world.step.visits = () => {
      throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.status).toBe('paused_session');
    expect(stored()?.returnUrl).toBe('https://online.maccabi4u.co.il/sonline/old/');
    world.step.visits = undefined;
    world.tabUrl = SONLINE_PAGE;
    world.sessionUrls = [];
    await runner.resume(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(run?.returnUrl).toBeUndefined();
    expect(world.sessionUrls.slice(1).every((u) => u === SONLINE_PAGE)).toBe(true);
  });

  it('leaves returnUrl unset and falls back to SONLINE_PAGE when started on a legacy /online/ page', async () => {
    world.tabUrl = 'https://online.maccabi4u.co.il/online/medicalfile/summary/';
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(run?.returnUrl).toBeUndefined();
    expect(world.sessionUrls).toEqual([SONLINE_PAGE, SONLINE_PAGE]);
  });
});

describe('a session that ends', () => {
  it('is reconnected twice, then the run pauses at the step that failed', async () => {
    world.step.visits = () => {
      throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'paused_session', next: PLAN.indexOf('visits') });
    expect(world.ran.filter((s) => s === 'visits')).toHaveLength(3);
    // One lookup to start, one for returnToSonline, and one for each reconnect.
    expect(world.sessionLookups).toBe(4);
    expect(world.notices).toEqual(['Export paused']);
    expect(world.stagingCleared).toBe(1); // only Start's: the files collected so far are kept
  });

  it('gets two more tries at a later step once the run is past the one that failed', async () => {
    world.step.visits = (attempt) => {
      if (attempt <= 2) throw new SessionEndedError('gone');
    };
    world.step.referrals = (attempt) => {
      if (attempt <= 2) throw new SessionEndedError('gone again');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.ran.filter((s) => s === 'referrals')).toHaveLength(3);
  });

  it('pauses without retrying when another member is logged in to the tab', async () => {
    world.step.visits = () => {
      world.session = { ...MEMBER, mid: '987654321' };
      throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    expect(await settled()).toMatchObject({ status: 'paused_session', next: PLAN.indexOf('visits') });
    expect(world.ran.filter((s) => s === 'visits')).toHaveLength(1);
  });

  it('on a legacy step, rewinds to the page that step needs, and never orders the medical file twice', async () => {
    world.step.hospitalStays = (attempt) => {
      if (attempt === 1) throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.status).toBe('saving');
    // The legacy page is opened again, and the order step passes through without ordering.
    expect(world.navigations.filter((u) => u.includes('/online/medicalfile/summary'))).toHaveLength(2);
    expect(world.orders).toBe(1);
    expect(world.ran).toEqual([
      ...collected(steps('orderMedicalFile', 'hospitalStays')),
      // The rewind to openLegacyPage: the order is settled and passes through, and the steps after it run again.
      ...collected(steps('profileAndDoctors')),
    ]);
  });
});

describe('a computer that goes offline', () => {
  it('pauses and says so, without reloading the tab onto an error page', async () => {
    world.step.visits = () => {
      vi.stubGlobal('navigator', { onLine: false });
      throw new SessionEndedError('request failed (Failed to fetch)');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'paused_session', next: PLAN.indexOf('visits') });
    expect(run?.message).toMatch(/offline/);
    expect(world.sessionLookups).toBe(2); // Start's and returnToSonline's: no reconnect
  });
});

describe('a run that cannot go on', () => {
  it('stops when the site asks it to slow down, and keeps what it has', async () => {
    world.step.referrals = () => {
      throw new RateLimitedError(600);
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'error', next: PLAN.indexOf('referrals') });
    expect(run?.message).toMatch(/slow down/);
    expect(world.ran.at(-1)).toBe('referrals');
    expect(world.stagingCleared).toBe(1);
  });

  it('stops when Maccabi refuses the network, without reconnecting, and keeps what it has', async () => {
    world.step.referrals = () => {
      throw new BlockedError(403);
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'error', next: PLAN.indexOf('referrals') });
    expect(run?.message).toMatch(/refusing this network/);
    // Run once: a reconnect would reload the page into the block and ask again.
    expect(world.ran.filter((s) => s === 'referrals')).toHaveLength(1);
    expect(world.stagingCleared).toBe(1);
  });

  it('stops when the files cannot be stored, and Try again goes on from that step', async () => {
    world.step.referrals = (attempt) => {
      if (attempt === 1) throw new StorageError('The quota has been exceeded.');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'error', next: PLAN.indexOf('referrals') });
    expect(run?.message).toMatch(/could not store/);
    expect(run?.errorDetail).toMatch(/quota/);
    expect(world.stagingCleared).toBe(1);

    await runner.resume(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.orders).toBe(1);
  });

  it('stops on an unexpected error with what it was', async () => {
    world.step.letters = () => {
      throw new Error('kaboom');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run).toMatchObject({ status: 'error', next: PLAN.indexOf('letters'), errorDetail: 'kaboom' });
    expect(world.notices).toEqual(['Export stopped']);
  });
});

describe('Cancel', () => {
  it('stops the run at its next request and discards everything', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let runner!: Runner;
    world.step.visits = async () => {
      await runner.cancel();
      release();
    };
    runner = await freshRunner();
    await runner.start(TAB);
    await held;
    await vi.waitFor(() => expect(stored()).toBeUndefined(), { timeout: 5000, interval: 5 });
    expect(world.ran.at(-1)).toBe('visits');
    expect(world.stagingCleared).toBe(2); // Start's, and the discard's
    expect(world.sessionStore.session).toBeUndefined();
  });
});

describe('the medical file that does not come', () => {
  it('is saved without on Save now, and the member is told what to do', async () => {
    let runner!: Runner;
    let gaveUp = false;
    world.waiting = async (giveUp) => {
      expect(giveUp()).toBe(false);
      await runner.saveNow();
      gaveUp = giveUp();
    };
    world.waited = { ready: false, kept: '2026-10-29' };
    runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(gaveUp).toBe(true);
    expect(run).toMatchObject({ status: 'saving', saveNow: true, medicalFileLate: { kept: '2026-10-29' } });

    await runner.onDownloadChanged({ id: run!.downloadId!, state: { current: 'complete' } } as chrome.downloads.DownloadDelta);
    expect(world.notices).toEqual(['Export saved, without the new medical file']);
  });

  it('refuses Save now when the run is not waiting for the file', async () => {
    world.local.run = { status: 'running', next: PLAN.indexOf('visits'), nextStep: 'visits', layout: FILE_LAYOUT } as RunState;
    const runner = await freshRunner();
    await expect(runner.saveNow()).rejects.toThrow(/not waiting/);
  });

  it('counts as late when the order went out unconfirmed, and not when none was asked for', async () => {
    world.order = { ordered: false, sent: true, success_code: '3', retry_at: '2026-10-18T10:14:00.000Z' };
    let runner = await freshRunner();
    await runner.start(TAB);
    const until = earlierFileUntil(israelToday(Date.now()));
    expect((await settled())?.medicalFileLate).toEqual({ kept: '2026-10-18', until, refused: true, retryAt: '2026-10-18T10:14:00.000Z' });

    world.order = { ordered: false, sent: true };
    world.local = {};
    world.sessionStore = {};
    vi.stubGlobal('chrome', fakeChrome());
    runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.medicalFileLate).toEqual({ kept: '2026-10-18', until });

    world.order = { ordered: false, skipped_ready_today: true };
    world.local = {};
    world.sessionStore = {};
    vi.stubGlobal('chrome', fakeChrome());
    runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.medicalFileLate).toBeUndefined();
  });
});

describe('Cancel in a long wait', () => {
  it('cuts the wait short', async () => {
    let runner!: Runner;
    let woke = false;
    world.step.visits = async (_attempt, c) => {
      void runner.cancel();
      await c.sleep(120_000);
      woke = true;
    };
    runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(stored()).toBeUndefined(), { timeout: 5000, interval: 5 });
    expect(woke).toBe(true);
  });

  it('is finished by the next worker when this one dies first', async () => {
    let runner!: Runner;
    world.step.visits = async () => {
      await runner.cancel();
      await die();
    };
    runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(world.dead).toBe(true), { timeout: 5000, interval: 5 });
    await vi.waitFor(() => expect(stored()?.cancelling).toBe(true), { timeout: 5000, interval: 5 });

    world.dead = false;
    delete world.step.visits;
    world.ran = [];
    runner = await freshRunner();
    await runner.recover('heartbeat');
    expect(stored()).toBeUndefined();
    expect(world.ran).toEqual([]);
  });
});

describe('a new run the same day', () => {
  /** A run that ordered, then was cancelled, as the member would. */
  async function orderedThenCancelled(): Promise<Runner> {
    let runner!: Runner;
    world.step.visits = async () => {
      await runner.cancel();
    };
    runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(stored()).toBeUndefined(), { timeout: 5000, interval: 5 });
    delete world.step.visits;
    expect(world.orders).toBe(1);
    return freshRunner();
  }

  it('waits for the order the last one sent, from when it was sent, and does not order again', async () => {
    const runner = await orderedThenCancelled();
    const sent = (world.local[LAST_ORDER] as LastOrder).at;
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    expect(world.orders).toBe(1);
    expect(world.earlier.at(-1)).toMatchObject({ confirmed: true });
    expect(run?.orderedAt).toBe(sent);
    expect(world.keptListed).toBe(false);
  });

  it('is told of an order that was never confirmed, and keeps the listed file', async () => {
    world.order = { ordered: false, sent: true };
    const runner = await orderedThenCancelled();
    const last = world.local[LAST_ORDER] as LastOrder;
    expect(last).toMatchObject({ confirmed: false });
    expect(last.code).toBeUndefined();
    // Hours later, an order with no answer is still not sent again: it most likely went through.
    last.at = new Date(Date.now() - 5 * REFUSAL_RETRY_MS).toISOString();
    await runner.start(TAB);
    const run = await settled();
    expect(world.orders).toBe(1);
    expect(world.keptListed).toBe(true);
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(israelToday(Date.now())) });
  });

  it('after a refusal, orders nothing within the hour, and says from when a new run will', async () => {
    world.order = { ordered: false, sent: true, success_code: '3' };
    const runner = await orderedThenCancelled();
    const last = world.local[LAST_ORDER] as LastOrder;
    expect(last).toMatchObject({ confirmed: false, code: '3' });
    expect(last.retried).toBeUndefined();
    await runner.start(TAB);
    const run = await settled();
    expect(world.orders).toBe(1);
    expect(world.earlier.at(-1)).toMatchObject({ confirmed: false, code: '3', at: last.at });
    expect(world.keptListed).toBe(true);
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(israelToday(Date.now())), refused: true, retryAt: new Date(Date.parse(last.at) + REFUSAL_RETRY_MS).toISOString() });
  });

  it('after a refusal and its hour, orders once more, and never a third time that day', async () => {
    world.order = { ordered: false, sent: true, success_code: '3' };
    let runner = await orderedThenCancelled();
    (world.local[LAST_ORDER] as LastOrder).at = new Date(Date.now() - REFUSAL_RETRY_MS).toISOString();
    // Refused again.
    await runner.start(TAB);
    let run = await settled();
    expect(world.orders).toBe(2);
    expect(run?.order).toMatchObject({ retry: true, sent: true, success_code: '3' });
    expect(world.local[LAST_ORDER]).toMatchObject({ confirmed: false, code: '3', retried: true });
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(israelToday(Date.now())), refused: true });

    // However long after, a new run that day orders no more.
    (world.local[LAST_ORDER] as LastOrder).at = new Date(Date.now() - 5 * REFUSAL_RETRY_MS).toISOString();
    delete world.local.run;
    runner = await freshRunner();
    await runner.start(TAB);
    run = await settled();
    expect(world.orders).toBe(2);
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(israelToday(Date.now())), refused: true });
  });

  it('keeps the retry on record from before it goes out, so a worker killed there does not retry again', async () => {
    world.order = { ordered: false, sent: true, success_code: '3' };
    const runner = await orderedThenCancelled();
    (world.local[LAST_ORDER] as LastOrder).at = new Date(Date.now() - REFUSAL_RETRY_MS).toISOString();
    world.step.orderMedicalFile = () => die();
    await runner.start(TAB);
    await vi.waitFor(() => expect(world.dead).toBe(true), { timeout: 5000, interval: 5 });
    expect(world.local[LAST_ORDER]).toMatchObject({ confirmed: false, retried: true });
    expect((world.local[LAST_ORDER] as LastOrder).code).toBeUndefined();
  });

  it('after a retry that was confirmed and collected, orders afresh the next day', async () => {
    const today = israelToday(Date.now());
    world.order = { ordered: false, sent: true, success_code: '3' };
    let runner = await orderedThenCancelled();
    (world.local[LAST_ORDER] as LastOrder).at = new Date(Date.now() - REFUSAL_RETRY_MS).toISOString();
    world.order = { ordered: true, sent: true, success_code: '1', to_date: today, from_date: '1900-01-01' };
    await runner.start(TAB);
    let run = await settled();
    expect(world.orders).toBe(2);
    expect(run?.order).toMatchObject({ retry: true, ordered: true });
    expect(run?.medicalFileLate).toBeUndefined();
    expect(world.local[LAST_ORDER]).toMatchObject({ day: today, confirmed: true, code: '1', retried: true, collected: true });

    // The next day: core is handed a collected order (medicalFile.test.ts orders afresh on it), and the run orders.
    const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    world.local[LAST_ORDER] = { ...(world.local[LAST_ORDER] as LastOrder), day: yesterday };
    delete world.local.run;
    runner = await freshRunner();
    await runner.start(TAB);
    run = await settled();
    expect(world.earlier.at(-1)).toMatchObject({ day: yesterday, retried: true, collected: true });
    expect(world.orders).toBe(3);
    expect(world.local[LAST_ORDER]).toMatchObject({ day: today, collected: true });
    expect((world.local[LAST_ORDER] as LastOrder).retried).toBeUndefined();
  });

  it('orders on another day, and for another member', async () => {
    const hash = (await orderedThenCancelled(), (world.local[LAST_ORDER] as LastOrder).memberHash);
    world.local[LAST_ORDER] = { day: '2020-01-01', memberHash: hash, at: 'x', confirmed: true };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    expect(world.orders).toBe(2);

    world.local[LAST_ORDER] = { day: israelToday(Date.now()), memberHash: 'someone else', at: 'x', confirmed: true };
    delete world.local.run;
    runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    expect(world.orders).toBe(3);
  });

  it('marks the order collected once its file is in, and not when the wait gave up on it', async () => {
    const today = israelToday(Date.now());
    world.order = { ...world.order, to_date: today };
    world.waited = { ready: false, kept: '2026-10-18' };
    let runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(today) });
    expect(world.local[LAST_ORDER]).toMatchObject({ day: today, confirmed: true });
    expect((world.local[LAST_ORDER] as LastOrder).collected).toBe(false);

    world.waited = { ready: true };
    delete world.local.run;
    runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    expect(world.orders).toBe(1);
    expect(world.local[LAST_ORDER]).toMatchObject({ day: today, collected: true });
  });

  it('marks today\'s order collected when a new run takes its ready file', async () => {
    const today = israelToday(Date.now());
    const runner = await orderedThenCancelled();
    world.earlierDay = () => ({ ordered: false, skipped_ready_today: true, from_date: '1900-01-01', to_date: today });
    world.local[LAST_ORDER] = { ...(world.local[LAST_ORDER] as LastOrder), day: today };
    expect((world.local[LAST_ORDER] as LastOrder).collected).toBe(false);
    await runner.start(TAB);
    await settled();
    expect(world.orders).toBe(1);
    expect(world.local[LAST_ORDER]).toMatchObject({ day: today, collected: true });
  });

  it('remembers an order before it goes out, so a worker killed there still counts it', async () => {
    world.step.orderMedicalFile = () => die();
    const runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(world.dead).toBe(true), { timeout: 5000, interval: 5 });
    expect(world.local[LAST_ORDER]).toMatchObject({ confirmed: false });
  });
});

describe('a new run on a later day', () => {
  const yesterday = new Date(Date.parse(israelToday(Date.now()) + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  /** The member's last order, sent yesterday by a run that gave up on its file. */
  async function orderedYesterday(extra: Partial<LastOrder> = {}): Promise<LastOrder> {
    // A first run tells the hash this member's runs remember; it is cleared away before the test's own.
    const runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    const last: LastOrder = { day: yesterday, memberHash: (world.local[LAST_ORDER] as LastOrder).memberHash, at: yesterday + 'T20:00:00.000Z', confirmed: true, collected: false, ...extra };
    world.local = { [LAST_ORDER]: last };
    world.sessionStore = {};
    vi.stubGlobal('chrome', fakeChrome());
    Object.assign(world, { orders: 0, earlier: [], keptListed: false });
    return last;
  }

  it('takes that order\'s file once Maccabi built it, without ordering, and marks it collected', async () => {
    await orderedYesterday();
    world.earlierDay = (e) => (e.collected ? undefined : { ordered: false, skipped_ready_earlier: true, from_date: '1900-01-01', to_date: e.day });
    let runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(world.earlier.at(-1)).toMatchObject({ day: yesterday, confirmed: true });
    expect(world.orders).toBe(0);
    expect(world.keptListed).toBe(true);
    expect(run?.medicalFileLate).toBeUndefined();
    expect(world.local[LAST_ORDER]).toMatchObject({ day: yesterday, collected: true });

    // Collected, so the next export orders a fresh file as usual.
    delete world.local.run;
    runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    expect(world.earlier.at(-1)).toMatchObject({ collected: true });
    expect(world.orders).toBe(1);
  });

  it('waits for a confirmed order still being built, from when it was sent, and says until when to export again', async () => {
    const last = await orderedYesterday();
    world.earlierDay = (e) => ({ ordered: true, earlier_order: true, from_date: '1900-01-01', to_date: e.day });
    world.waited = { ready: false, kept: '2026-10-18' };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(world.orders).toBe(0);
    expect(run?.orderedAt).toBe(last.at);
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil(yesterday) });
    expect((world.local[LAST_ORDER] as LastOrder).collected).toBe(false);
  });

  it('marks it collected when that wait gets the file', async () => {
    await orderedYesterday();
    world.earlierDay = (e) => ({ ordered: true, earlier_order: true, from_date: '1900-01-01', to_date: e.day });
    const runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    expect(world.orders).toBe(0);
    expect(world.local[LAST_ORDER]).toMatchObject({ day: yesterday, collected: true });
  });
});

describe('the medical file order', () => {
  it('records nothing as sent when the tab is hidden and then closes before it goes out', async () => {
    const closed = new SessionEndedError('the Maccabi Online tab was closed');
    let looks = 0;
    world.tabLook = () => {
      if (++looks > 1) throw closed;
      return false;
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(stored()?.status).toBe('paused_session'), { timeout: 5000, interval: 5 });
    const run = stored();
    expect(run?.order).toBeUndefined();
    expect(world.orders).toBe(0);
    expect(world.local[LAST_ORDER]).toBeUndefined();
  });

  it('keeps what a settled order filed when a rewind comes back through it', async () => {
    world.step.hospitalStays = (attempt) => {
      if (attempt === 1) throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.problemsCleared.filter((s) => s === 'orderMedicalFile')).toHaveLength(1); // the first time, not the rewind
    expect(world.problemsCleared.filter((s) => s === 'hospitalStays')).toHaveLength(2);
  });
});

describe('a service worker that restarts', () => {
  it('carries on a run it finds running, at the same step, when the heartbeat wakes it', async () => {
    world.step.visits = () => {
      throw new Error('stop here');
    };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.local.run = { ...stored()!, status: 'running', message: undefined, errorDetail: undefined };
    delete world.step.visits;
    world.ran = [];

    runner = await freshRunner();
    await runner.recover('heartbeat');
    expect((await settled())?.status).toBe('saving');
    expect(world.ran).toEqual(collected(steps('visits')));
    expect(world.notices.filter((n) => n === 'Export paused')).toEqual([]);
  });

  it('pauses a run it finds running when the session token is gone', async () => {
    world.step.visits = () => {
      throw new Error('stop here');
    };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.local.run = { ...stored()!, status: 'running' };
    world.sessionStore = {};
    vi.stubGlobal('chrome', fakeChrome());
    runner = await freshRunner();
    await runner.recover('heartbeat');
    expect(stored()?.status).toBe('paused_session');
  });

  // A browser start runs both: the worker's own recovery as it loads, then onStartup's.
  it('pauses once, and says so once, when the worker’s recovery and the start-up’s both find it running', async () => {
    world.step.visits = () => {
      throw new Error('stop here');
    };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.local.run = { ...stored()!, status: 'running', message: undefined, errorDetail: undefined };
    world.sessionStore = {}; // a browser restart empties chrome.storage.session
    world.notices = [];
    world.ran = [];
    vi.stubGlobal('chrome', fakeChrome());
    runner = await freshRunner();
    await Promise.all([runner.recover('heartbeat'), runner.recover('startup')]);
    expect(stored()?.status).toBe('paused_session');
    expect(world.notices).toEqual(['Export paused']);
    expect(world.ran).toEqual([]);
  });

  // A worker that restarts as its heartbeat alarm fires gets two recoveries at once, with the session still there.
  it('continues once when two recoveries find it running', async () => {
    world.step.visits = () => {
      throw new Error('stop here');
    };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.local.run = { ...stored()!, status: 'running', message: undefined, errorDetail: undefined };
    delete world.step.visits;
    world.ran = [];
    runner = await freshRunner();
    await Promise.all([runner.recover('heartbeat'), runner.recover('heartbeat')]);
    expect((await settled())?.status).toBe('saving');
    expect(world.ran).toEqual(collected(steps('visits')));
    expect(world.downloads).toBe(1);
  });

  it('pauses a run it finds running, and Resume continues it from where it was', async () => {
    world.step.visits = () => {
      throw new Error('stop here'); // leaves a run stored at visits, as a worker that died there would
    };
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.local.run = { ...stored()!, status: 'running', message: undefined, errorDetail: undefined };
    delete world.step.visits;
    world.ran = [];

    runner = await freshRunner();
    await runner.recover('startup');
    expect(stored()?.status).toBe('paused_session');
    expect(stored()?.message).toMatch(/Chrome was restarted/);
    expect(world.ran).toEqual([]);

    await runner.resume(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.ran).toEqual(collected(steps('visits')));
    expect(world.orders).toBe(1);
  });

  // Maccabi texts the member for every order, and builds the file again: what the worker knew of an order has to be
  // in storage before anything else can stop it, or the resume orders again.
  it('does not order the medical file again when it died after Maccabi answered the order', async () => {
    // Killed at the checkpoint after the order step, the first write past it.
    world.dieOn = (items) => (items.run as RunState | undefined)?.next === PLAN.indexOf('orderMedicalFile') + 1;
    let runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(world.dead).toBe(true), { timeout: 5000, interval: 5 });
    expect(world.orders).toBe(1);

    world.dead = false;
    world.dieOn = undefined;
    runner = await freshRunner();
    await runner.recover('startup');
    await runner.resume(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.orders).toBe(1);
    expect(world.keptListed).toBe(false); // the order's own file is waited for
  });

  it('does not order the medical file again when it died while the order was out', async () => {
    world.step.orderMedicalFile = () => die(); // the request went out, and its answer never came back
    let runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(world.dead).toBe(true), { timeout: 5000, interval: 5 });

    world.dead = false;
    delete world.step.orderMedicalFile;
    runner = await freshRunner();
    await runner.recover('startup');
    await runner.resume(TAB);
    expect((await settled())?.status).toBe('saving');
    // Maccabi may have taken it, as with any order whose answer was lost: the file it already lists is kept.
    expect(world.orders).toBe(1);
    expect(world.keptListed).toBe(true);
  });

  it('refuses to resume a run for another member', async () => {
    world.step.visits = () => {
      throw new SessionEndedError('gone');
    };
    world.session = MEMBER;
    let runner = await freshRunner();
    await runner.start(TAB);
    await settled();
    world.session = { ...MEMBER, mid: '987654321' };
    runner = await freshRunner();
    await expect(runner.resume(TAB)).rejects.toThrow(/different member/);
  });
});

describe('the download', () => {
  it('can fail, and Save again builds the ZIP afresh', async () => {
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    await runner.onDownloadChanged({ id: run!.downloadId!, state: { current: 'interrupted' }, error: { current: 'NETWORK_FAILED' } } as chrome.downloads.DownloadDelta);
    expect(stored()).toMatchObject({ status: 'error', next: PLAN.indexOf('save') });
    expect(stored()?.message).toMatch(/NETWORK_FAILED.*Save again/);

    const before = world.ran.length;
    await runner.retrySave();
    expect((await settled())?.status).toBe('saving');
    expect(world.downloads).toBe(2);
    expect(world.ran.length).toBe(before); // nothing is collected again
  });
});

describe('a download that settles while no worker watched it', () => {
  /** A run handed to the download, then a fresh worker, as after Chrome closed with the ZIP on its way. */
  async function savingThenRestart(item?: Partial<chrome.downloads.DownloadItem>): Promise<Runner> {
    const first = await freshRunner();
    await first.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('saving');
    world.downloadItem = item && { id: run!.downloadId!, ...item };
    world.notices = [];
    return freshRunner();
  }

  it('finishes the run when Chrome says the download completed', async () => {
    const runner = await savingThenRestart({ state: 'complete' as chrome.downloads.State });
    await runner.recover('startup');
    expect(stored()).toMatchObject({ status: 'done', percent: 100, next: PLAN.length });
    expect(stored()?.blobUrl).toBeUndefined();
    expect(world.revoked).toEqual(['blob:zip']);
    expect(world.notices).toEqual(['Export ready']);
    expect(world.stagingCleared).toBe(2); // Start's, and the finish's
  });

  it('offers Save again when the download stopped, keeping the files', async () => {
    const runner = await savingThenRestart({ state: 'interrupted' as chrome.downloads.State, error: 'FILE_NO_SPACE' as chrome.downloads.DownloadItem['error'] });
    await runner.recover('heartbeat');
    expect(stored()).toMatchObject({ status: 'error', next: PLAN.indexOf('save') });
    expect(stored()?.message).toMatch(/FILE_NO_SPACE.*Save again/);
    expect(world.notices).toEqual(['Export not saved']);
    expect(world.stagingCleared).toBe(1);
  });

  it('treats a download Chrome no longer knows as stopped', async () => {
    const runner = await savingThenRestart();
    await runner.recover('startup');
    expect(stored()?.status).toBe('error');
    expect(stored()?.message).toMatch(/perhaps when Chrome closed/);
  });

  it('keeps waiting while the download is still going', async () => {
    const runner = await savingThenRestart({ state: 'in_progress' as chrome.downloads.State });
    await runner.recover('heartbeat');
    expect(stored()?.status).toBe('saving');
    expect(world.notices).toEqual([]);
  });

  it('finishes once when the download event and the check both arrive', async () => {
    const runner = await savingThenRestart({ state: 'complete' as chrome.downloads.State });
    const id = stored()!.downloadId!;
    await Promise.all([
      runner.recover('heartbeat'),
      runner.onDownloadChanged({ id, state: { current: 'complete' } } as chrome.downloads.DownloadDelta),
    ]);
    expect(stored()?.status).toBe('done');
    expect(world.notices).toEqual(['Export ready']);
    expect(world.stagingCleared).toBe(2);
  });

  it('ignores another download’s events', async () => {
    const runner = await savingThenRestart();
    await runner.onDownloadChanged({ id: stored()!.downloadId! + 1, state: { current: 'complete' } } as chrome.downloads.DownloadDelta);
    await runner.onDownloadChanged({ id: stored()!.downloadId!, state: { current: 'in_progress' } } as chrome.downloads.DownloadDelta);
    expect(stored()?.status).toBe('saving');
    expect(world.notices).toEqual([]);
  });
});

describe('a hidden tab', () => {
  /** A session that ends at visits while the tab is in the background: the reconnect waits for the tab. */
  async function waitingForTab(): Promise<Runner> {
    world.step.visits = (attempt) => {
      if (attempt === 1) {
        world.visible = false;
        throw new SessionEndedError('gone');
      }
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    await vi.waitFor(() => expect(stored()?.status).toBe('paused_hidden'), { timeout: 5000, interval: 5 });
    expect(stored()?.message).toMatch(/Bring the Maccabi Online tab back/);
    expect(world.notices).toEqual(['Export paused']);
    return runner;
  }

  it('holds the run until the tab is back, then reconnects and goes on', async () => {
    const runner = await waitingForTab();
    // Resume while the loop is still waiting is a no-op: the loop goes on by itself.
    await runner.resume(TAB);
    expect(world.sessionLookups).toBe(2); // Start's and returnToSonline's: no reconnect yet
    world.visible = true;
    await vi.waitFor(() => expect(stored()?.status).toBe('saving'), { timeout: 5000, interval: 5 });
    expect(world.ran.filter((s) => s === 'visits')).toHaveLength(2);
    expect(world.orders).toBe(1);
  });

  it('is cancelled by Cancel, which discards the run without reconnecting', async () => {
    const runner = await waitingForTab();
    await runner.cancel();
    expect(stored()?.status).toBe('paused_hidden'); // the loop notices at its next look at the tab
    await vi.waitFor(() => expect(stored()).toBeUndefined(), { timeout: 5000, interval: 5 });
    expect(world.ran.at(-1)).toBe('visits');
    expect(world.ran.filter((s) => s === 'visits')).toHaveLength(1);
    expect(world.sessionLookups).toBe(2);
    expect(world.stagingCleared).toBe(2); // Start's, and the discard's
    expect(world.sessionStore.session).toBeUndefined();
    expect(world.notices).toEqual(['Export paused']);
  });
});

describe("the popup's ways to the export", () => {
  it('shows the saved ZIP in its folder, and nothing before there is one', async () => {
    const shown: number[] = [];
    vi.stubGlobal('chrome', { ...fakeChrome(), downloads: { ...fakeChrome().downloads, show: (id: number) => void shown.push(id) } });
    world.local.run = { status: 'paused_session', next: 3, nextStep: PLAN[3], layout: FILE_LAYOUT } as RunState;
    await (await freshRunner()).showFile();
    world.local.run = { ...stored()!, status: 'done', downloadId: 42 };
    await (await freshRunner()).showFile();
    expect(shown).toEqual([42]);
  });

  it("brings the run's tab to the front, unminimizing its window, or opens the site when the tab is gone", async () => {
    const calls: string[] = [];
    let tab: chrome.tabs.Tab | undefined = { id: TAB, windowId: 3 } as chrome.tabs.Tab;
    let state: string | Error = 'minimized';
    vi.stubGlobal('chrome', {
      ...fakeChrome(),
      tabs: {
        get: async () => tab ?? Promise.reject(new Error('No tab')),
        update: async (id: number, p: object) => void calls.push('tab ' + id + ' ' + JSON.stringify(p)),
        create: async (p: { url: string }) => void calls.push('open ' + p.url),
      },
      windows: {
        get: async () => {
          if (state instanceof Error) throw state;
          return { state };
        },
        update: async (id: number, p: object) => void calls.push('window ' + id + ' ' + JSON.stringify(p)),
      },
    });
    world.local.run = { status: 'paused_hidden', tabId: TAB, next: 3, nextStep: PLAN[3], layout: FILE_LAYOUT } as RunState;
    const runner = await freshRunner();
    await runner.focusRunTab();
    state = 'normal';
    await runner.focusRunTab();
    state = new Error('No window');
    await runner.focusRunTab();
    tab = undefined;
    await runner.focusRunTab();
    expect(calls).toEqual([
      'tab 7 {"active":true}', 'window 3 {"focused":true,"state":"normal"}',
      'tab 7 {"active":true}', 'window 3 {"focused":true}',
      'tab 7 {"active":true}', 'open https://online.maccabi4u.co.il/',
      'open https://online.maccabi4u.co.il/',
    ]);
  });
});

describe('a run nobody comes back to', () => {
  const DAY = 24 * 3600_000;
  const pausedAgo = (ms: number, status: RunState['status'] = 'paused_session') => {
    world.local.run = {
      id: 'r', status, tabId: TAB, startedAt: new Date(Date.now() - ms).toISOString(), next: PLAN.indexOf('visits'), nextStep: 'visits',
      layout: FILE_LAYOUT, ctx: {}, stepDone: 0, stepTotal: 0, percent: 40, heartbeatAt: Date.now() - ms,
    } as RunState;
  };

  it('is deleted with its files a week after it was last saved, and the member is told', async () => {
    pausedAgo(8 * DAY);
    const runner = await freshRunner();
    await runner.recover('startup');
    expect(stored()).toBeUndefined();
    expect(world.stagingCleared).toBe(1);
    expect(world.notices).toEqual(['Export deleted']);
    expect(await runner.loadRun()).toBeNull();
  });

  it('is kept, and can be resumed, inside the week', async () => {
    pausedAgo(6 * DAY);
    const runner = await freshRunner();
    expect((await runner.loadRun())?.status).toBe('paused_session');
    await runner.resume(TAB);
    expect((await settled())?.status).toBe('saving');
    expect(world.stagingCleared).toBe(0);
  });

  it('is deleted once when the start-up and the heartbeat recovery both find it', async () => {
    pausedAgo(30 * DAY, 'error');
    const runner = await freshRunner();
    await Promise.all([runner.recover('startup'), runner.recover('heartbeat'), runner.loadRun()]);
    expect(stored()).toBeUndefined();
    expect(world.stagingCleared).toBe(1);
    expect(world.notices).toEqual(['Export deleted']);
  });

  it('goes quietly when it had finished, its files gone with the download', async () => {
    pausedAgo(8 * DAY, 'done');
    const runner = await freshRunner();
    await runner.loadRun();
    expect(stored()).toBeUndefined();
    expect(world.notices).toEqual([]);
  });

  it('sets an alarm for the day it is due while paused, and clears it once the run goes on', async () => {
    world.step.visits = (attempt) => {
      if (attempt <= 3) throw new SessionEndedError('gone');
    };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(run?.status).toBe('paused_session');
    expect(world.alarms['hrem-expiry']).toBe(run!.heartbeatAt! + 7 * DAY + 60_000);

    await runner.resume(TAB);
    expect('hrem-expiry' in world.alarms).toBe(false);
    expect((await settled())?.status).toBe('saving');
  });
});

describe("the dev build's order switches", () => {
  beforeEach(() => {
    vi.stubGlobal('__DEV_BRIDGE__', true);
    world.local.devSkipOrder = true; // as npm run live always has it
  });

  it('dev:skipOrder alone skips the order step without asking placeOrder', async () => {
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(world.earlier).toEqual([]);
    expect(world.orders).toBe(0);
    expect(run?.order).toBeUndefined();
    expect(world.local[LAST_ORDER]).toBeUndefined();
  });

  it('dev:noSend lets the step decide, and stops the order in beforeSend before it is sent or recorded', async () => {
    world.local.devNoSend = true;
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(world.earlier).toHaveLength(1); // placeOrder decided
    expect(world.orders).toBe(0); // and never got past beforeSend
    expect(run?.order).toBeUndefined();
    expect(world.local[LAST_ORDER]).toBeUndefined();
    expect(world.local.devBlockedOrder).toMatchObject({ retry: false });
    expect(world.filed).toEqual([expect.objectContaining({ where: 'medical-file', what: 'dev:noSend stopped an order before it was sent' })]);
    expect(world.keptListed).toBe(true);
    expect(run?.status).toBe('saving');
  });

  it("dev:noSend stops the day's retry after a refusal, and leaves LAST_ORDER as it was", async () => {
    world.local.devNoSend = true;
    const runner = await freshRunner();
    const refused: LastOrder = {
      day: israelToday(Date.now()), memberHash: await runner.midHash(MEMBER.mid), confirmed: false, code: '3', collected: false,
      at: new Date(Date.now() - REFUSAL_RETRY_MS - 60000).toISOString(),
    };
    world.local[LAST_ORDER] = structuredClone(refused);
    await runner.start(TAB);
    const run = await settled();
    expect(world.earlier.at(-1)).toMatchObject({ code: '3', confirmed: false });
    expect(world.orders).toBe(0);
    expect(world.local.devBlockedOrder).toMatchObject({ retry: true });
    expect(world.filed[0].what).toMatch(/retry after a refusal/);
    expect(world.local[LAST_ORDER]).toEqual(refused);
    expect(run?.order).toBeUndefined();
  });

  it('dev:noSend passes an order step that decides not to send, as a real run would', async () => {
    world.local.devNoSend = true;
    const runner = await freshRunner();
    const refused: LastOrder = {
      day: israelToday(Date.now()), memberHash: await runner.midHash(MEMBER.mid), confirmed: false, code: '3', collected: false,
      at: new Date(Date.now() - 10 * 60000).toISOString(),
    };
    world.local[LAST_ORDER] = structuredClone(refused);
    await runner.start(TAB);
    const run = await settled();
    expect(world.orders).toBe(0);
    expect(world.local.devBlockedOrder).toBeUndefined();
    expect(run?.order).toMatchObject({ earlier_order: true, retry_at: new Date(Date.parse(refused.at) + REFUSAL_RETRY_MS).toISOString() });
    expect(run?.medicalFileLate).toMatchObject({ refused: true });
    expect(world.local[LAST_ORDER]).toEqual(refused);
  });

  it('dev:pretendOrder records a confirmed order without sending one or writing LAST_ORDER, and the late finish says so', async () => {
    world.local.devPretendOrder = '2026-11-03';
    world.waited = { ready: false, kept: '2026-10-18' };
    const runner = await freshRunner();
    await runner.start(TAB);
    const run = await settled();
    expect(world.earlier).toEqual([]);
    expect(world.orders).toBe(0);
    expect(run?.order).toEqual({ ordered: true, sent: true, to_date: '2026-11-03', from_date: '1900-01-01' });
    expect(world.local[LAST_ORDER]).toBeUndefined();
    expect(run?.medicalFileLate).toEqual({ kept: '2026-10-18', until: earlierFileUntil('2026-11-03') });
    await runner.onDownloadChanged({ id: run!.downloadId!, state: { current: 'complete' } } as chrome.downloads.DownloadDelta);
    expect(world.notices).toEqual(['Export saved, without the new medical file']);
    expect(world.local.devLastNotice).toMatchObject({
      title: 'Export saved, without the new medical file', message: expect.stringContaining('When Maccabi texts you, export again.'),
    });
  });
});
