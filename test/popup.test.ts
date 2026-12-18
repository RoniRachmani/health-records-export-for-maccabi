// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAN, type RunState, type StateReply } from '../src/extension/shared/state';

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

let reply: StateReply;
let sent: { type: string }[];
let listeners: Listener[];
let windows: chrome.windows.CreateData[];

function running(over: Partial<RunState> = {}): RunState {
  return {
    id: 'r1', status: 'running', tabId: 1, startedAt: new Date(Date.now() - 6 * 60_000).toISOString(), next: PLAN.indexOf('testResults'),
    ctx: {} as RunState['ctx'], stepDone: 1, stepTotal: 10, percent: 12, detail: 'Test results: lab histories', ...over,
  };
}

/** The notice counts as accepted unless the state says otherwise. */
async function openPopup(state: Omit<StateReply, 'noticeAccepted'> & { noticeAccepted?: boolean }): Promise<void> {
  reply = { noticeAccepted: true, ...state };
  document.body.innerHTML = '<main id="view"></main><p id="announce"></p><footer><a href="https://github.com/RoniRachmani/health-records-export-for-maccabi" target="_blank">GitHub</a><span id="version"></span></footer>';
  vi.resetModules();
  await import('../src/extension/popup/popup');
  await vi.waitFor(() => expect(sent.some((m) => m.type === 'getState')).toBe(true));
  await flush();
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function storageChange(run: RunState | null): void {
  reply = { ...reply, run };
  for (const l of listeners) l({ run: { newValue: run ?? undefined } }, 'local');
}

function buttonNamed(name: string): HTMLButtonElement {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === name);
  if (!b) throw new Error('no button "' + name + '" in: ' + document.getElementById('view')?.textContent);
  return b as HTMLButtonElement;
}

beforeEach(() => {
  vi.stubGlobal('__DEV_BRIDGE__', false);
  sent = [];
  listeners = [];
  windows = [];
  vi.stubGlobal('chrome', {
    runtime: {
      getManifest: () => ({ version: '9.9.9' }),
      getURL: (path: string) => 'chrome-extension://id' + path,
      sendMessage: async (msg: { type: string }) => {
        sent.push(msg);
        return msg.type === 'getState' ? structuredClone(reply) : { ok: true };
      },
    },
    storage: { onChanged: { addListener: (l: Listener) => listeners.push(l) } },
    tabs: { query: async () => [{ id: 1 }] },
    windows: { create: async (data: chrome.windows.CreateData) => void windows.push(data) },
  });
});

describe('popup', () => {
  const tab = { onMaccabi: true, loggedIn: true, tabId: 1 };

  it('shows the first-use notice, linking the Terms and Privacy Policy, until it is accepted', async () => {
    await openPopup({ run: null, noticeAccepted: false, tab: { onMaccabi: false, loggedIn: false } });
    expect(document.querySelector('h2')?.textContent).toBe('How the export works');
    // What happens, led by the order; then the one consequence, as an info notice; then the cautions.
    const main = [...document.querySelectorAll('.note, .points')];
    expect(main.map((e) => e.className)).toEqual(['points', 'note info', 'points']);
    expect(main[0].firstElementChild?.textContent).toBe(
      'Each export orders a fresh copy of your full medical file, covering your whole history — wider than the site’s form.' +
      ' Maccabi texts you; a recent copy not yet exported is reused.');
    expect(main[1].textContent).toBe('The new download replaces your previous medical-file PDF on the site (your actual records aren’t changed).');
    expect(main[2].textContent).toContain('Use it only for records you may legally access.');
    const links = [...document.querySelectorAll('.consent a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('target')]);
    expect(links).toEqual([['Terms of Use', '/terms.html', '_blank'], ['Privacy Policy', '/privacy.html', '_blank']]);
    expect(document.querySelectorAll('button')).toHaveLength(1);

    reply = { ...reply, noticeAccepted: true, tab };
    buttonNamed('Agree and continue').click();
    await flush();
    expect(sent.map((m) => m.type)).toContain('acceptNotice');
    expect(buttonNamed('Start export')).toBeTruthy();
  });

  it('hides Open Maccabi Online when already on the Maccabi sign-in host', async () => {
    await openPopup({ run: null, tab: { onMaccabi: false, onLogin: true, loggedIn: false, tabId: 1 } });
    expect(document.querySelector('h2')?.textContent).toBe('Log in to Maccabi Online');
    expect(document.querySelector('.numbered li')?.textContent).toBe('Finish logging in to Maccabi Online in this tab.');
    expect(document.querySelectorAll('button')).toHaveLength(0);
  });

  it('has a one-line header with the Unofficial chip, and a footer grouped by purpose', () => {
    // Without its stylesheet, which happy-dom would try to fetch.
    const html = readFileSync('src/extension/popup/popup.html', 'utf8').replace(/<link [^>]*>/g, '');
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(page.querySelector('header h1')?.textContent).toBe('Health Records Takeout');
    const chip = page.querySelector('header .chip') as HTMLElement;
    expect(chip.firstChild?.textContent).toBe('Unofficial');
    expect(chip.title).toBe('Not affiliated with Maccabi Healthcare Services');
    // Screen readers hear the whole disclaimer, not only "Unofficial".
    expect(chip.textContent).toBe('Unofficial: not affiliated with Maccabi Healthcare Services');
    expect(chip.querySelector('.visually-hidden')).not.toBeNull();
    expect(page.querySelector('.tagline')).toBeNull();

    const footer = page.querySelector('footer') as HTMLElement;
    expect(footer.textContent).not.toContain('No servers');
    const groups = [...footer.querySelectorAll('nav')].map((nav) =>
      [...nav.querySelectorAll('a')].map((a) => [a.textContent?.trim() || a.getAttribute('aria-label'), a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]));
    const repo = 'https://github.com/RoniRachmani/health-records-export-for-maccabi';
    expect(groups).toEqual([
      [['Privacy', '/privacy.html', '_blank', null], ['Terms', '/terms.html', '_blank', null]],
      [['Report a problem', repo + '/issues/new/choose', '_blank', 'noreferrer'], ['Source code on GitHub', repo, '_blank', 'noreferrer']],
    ]);
    expect(footer.querySelector('nav:last-child #version')).not.toBeNull();
    expect([...footer.querySelectorAll('.sep')].every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('applies progress in place, keeping the Cancel button under the pointer', async () => {
    await openPopup({ run: running({ fileCount: 40, byteCount: 2_300_000, items: { done: 38, total: 61 } }), tab });
    const cancel = buttonNamed('Cancel export');
    // Cancel is a quiet line after the list, nobody's next step.
    expect(cancel.className).toBe('quiet');
    expect(cancel.parentElement?.previousElementSibling?.className).toBe('stages');
    // The panel, in reading order: head (status + member), what is happening and its count, the bar, the totals, what to do meanwhile.
    const panel = document.querySelector('.panel') as HTMLElement;
    expect([...panel.children].map((e) => e.className)).toEqual(['panel-head', 'activity', 'bar active', 'stats', 'reminder']);
    expect(document.querySelector('.status')?.textContent).toBe('Exporting · 12%');
    expect(panel.querySelector('.activity .what')?.textContent).toBe('Saving each lab value’s history');
    expect(panel.querySelector('.activity .count')?.textContent).toBe('38 of 61');
    expect(document.querySelector('.stats')?.textContent).toBe('40 files · 2.3 MB · 6 min elapsed');
    // The list names the sections: the current line by its name only.
    expect(document.querySelector('.stages [aria-current=step]')?.textContent).toBe('Lab histories');
    expect(document.querySelector('.stages .detail')).toBeNull();
    expect(panel.querySelector('.reminder')?.textContent).toBe('Keep the Maccabi Online tab open and in front.');
    expect(document.querySelector('.reminder svg')?.getAttribute('aria-hidden')).toBe('true');

    storageChange(running({
      next: PLAN.indexOf('approvals'), percent: 48, detail: 'Approvals: approvals', fileCount: 212, byteCount: 14_800_000,
      filesByKey: { profileAndDoctors: 6, 'testResults:test results': 96, 'testResults:lab histories': 61, visits: 1, 'visits:visits': 30 },
    }));
    expect(buttonNamed('Cancel export')).toBe(cancel);
    expect(document.querySelector('.status')?.textContent).toBe('Exporting · 48%');
    expect(panel.querySelector('.activity .what')?.textContent).toBe('Downloading certificates, sick notes & replies');
    // No count reported: no right side.
    expect(panel.querySelector('.activity .count')?.textContent).toBe('');
    expect(document.querySelector('.stats')?.textContent).toBe('212 files · 15 MB · 6 min elapsed');
    expect(document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('48');
    expect(document.querySelector('.stages [aria-current=step] .name')?.textContent).toBe('Approvals');
    expect(document.querySelectorAll('.stages li.done')).toHaveLength(10);
    // Every section stays listed. A finished line shows its files as a bare number under the column's one head, and
    // nothing when there were none; each count is heard as files.
    const head = document.querySelector('.files-head') as HTMLElement;
    expect([head.textContent, head.getAttribute('aria-hidden'), head.nextElementSibling?.className]).toEqual(['Files', 'true', 'stages']);
    const counts = Object.fromEntries([...document.querySelectorAll('.stages li')].map((li) => [li.querySelector('.name')?.textContent, li.querySelector('.count')?.textContent]));
    expect(counts).toMatchObject({
      'Ordering your medical file': '', 'Your details and doctor': '6 files', 'Test results': '96 files', 'Lab histories': '61 files',
      'Visit summaries': '31 files', Referrals: '', Approvals: '',
    });
    expect([...document.querySelectorAll('.stages .count > span')].every((s) => s.className === 'visually-hidden')).toBe(true);
    // The band covers the rest of the current section, from the fill's end.
    const band = document.querySelector('.bar .band') as HTMLElement;
    expect(band.style.left).toBe('48%');
    expect(parseFloat(band.style.width)).toBeGreaterThan(0);
  });

  it('keeps the reminder strip saying what to do', async () => {
    await openPopup({ run: running({ next: PLAN.indexOf('waitMedicalFile'), detail: 'Collecting your medical file: medical file status 2' }), tab });
    expect(document.querySelector('.reminder')?.textContent).toBe('While you wait: what to ask your AI assistant');
    expect(document.querySelector('.panel.waiting')).not.toBeNull();
    // In a window of its own, so the Maccabi Online tab stays in front of its own.
    (document.querySelector('.reminder a') as HTMLAnchorElement).click();
    expect(windows).toEqual([{ url: 'https://maccabi.ronirachmani.com/#ask', width: 1100, height: 860, focused: true }]);
    storageChange(running({ status: 'saving', next: PLAN.indexOf('save'), detail: 'Saving the ZIP' }));
    expect(document.querySelector('.reminder')?.textContent).toBe('It will be in your Downloads folder in a moment.');
    expect(document.querySelector('.panel.waiting')).toBeNull();
    expect(document.querySelector('.status')?.textContent).toBe('Saving');
    expect([...document.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Cancel export');
  });

  it('confirms Cancel inline, then shows Stopping until the run is gone', async () => {
    await openPopup({ run: running(), tab });
    buttonNamed('Cancel export').click();
    expect(document.querySelector('.confirm p')?.textContent).toBe('Cancel the export and delete the files collected so far?');
    expect(document.querySelector('.stages')).toBeNull();
    expect(document.querySelector('.files-head')).toBeNull();

    buttonNamed('Keep exporting').click();
    expect(document.querySelector('.confirm')).toBeNull();

    buttonNamed('Cancel export').click();
    buttonNamed('Delete and stop').click();
    await flush();
    expect(sent.map((m) => m.type)).toContain('cancel');
    expect(document.querySelector('h2')?.textContent).toBe('Stopping the export…');

    reply = { ...reply, run: null };
    storageChange(null);
    await flush();
    expect(buttonNamed('Start export')).toBeTruthy();
  });

  it('offers to switch tabs when a paused export is opened elsewhere', async () => {
    const paused = running({ status: 'paused_session', message: 'Your Maccabi Healthcare Services session ended.' });
    await openPopup({ run: paused, tab: { onMaccabi: false, loggedIn: false } });
    buttonNamed('Go to the Maccabi Online tab').click();
    await flush();
    expect(sent.map((m) => m.type)).toContain('focusTab');
  });

  it('names the logged-in member when the name is known', async () => {
    await openPopup({ run: null, tab: { ...tab, name: 'נועה' } });
    expect(document.querySelector('.account')?.textContent).toBe('Logged in as נועה');
    expect(document.querySelector('.account bdi')?.textContent).toBe('נועה');

    await openPopup({ run: null, tab });
    expect(document.querySelector('.account')?.textContent).toBe('Logged in to Maccabi Online');
  });

  it('offers Start export straight away, with what it orders as its caption', async () => {
    await openPopup({ run: null, tab });
    const caption = buttonNamed('Start export').parentElement?.nextElementSibling;
    expect(caption?.className).toBe('caption');
    expect(caption?.textContent).toBe('Orders a fresh copy of your medical file — Maccabi sends its normal “file ready” SMS.');
    expect(document.querySelector('.note')).toBeNull();
    // The account line's dot says it is ready: the heading follows it with no pill between.
    expect(document.querySelector('.status')).toBeNull();
    expect(document.querySelector('.account')?.nextElementSibling?.tagName).toBe('H2');
    expect(document.querySelector('details.more')?.hasAttribute('open')).toBe(false);

    buttonNamed('Start export').click();
    await flush();
    expect(sent.map((m) => m.type)).toContain('start');
  });

  it('offers no Start while the site shows a family member, and says how to come back', async () => {
    await openPopup({ run: null, tab: { ...tab, name: 'Noa', otherMember: 'family' } });
    // Not "Logged in as Noa" beside a green dot: that reads as ready, and as the family member's name.
    const account = document.querySelector('.account') as HTMLElement;
    expect(account.textContent).toBe('Viewing a family member, not Noa');
    expect(account.classList.contains('on')).toBe(false);
    expect(account.classList.contains('other')).toBe(true);
    expect(document.querySelector('h2')?.textContent).toBe('Switch back to yourself first');
    // Said once, as the screen's one callout, between the heading and the steps.
    const callout = document.querySelector('.note.warn') as HTMLElement;
    expect(callout.textContent).toBe('To keep accounts from mixing, this export saves only your own records. Exporting a family member’s records isn’t supported yet.');
    expect(callout.previousElementSibling?.tagName).toBe('H2');
    expect(callout.nextElementSibling?.tagName).toBe('OL');
    expect(document.querySelector('.lead')).toBeNull();
    expect([...document.querySelectorAll('.numbered li')].map((li) => li.textContent)).toEqual([
      'On Maccabi Online, open the account switcher (החלפת חשבון) and switch back to your own name.', 'Click this extension’s icon again.']);
    expect(document.querySelectorAll('button')).toHaveLength(0);
    expect(document.querySelector('details.more')).not.toBeNull();
  });

  it('names an account the member manages, or anyone else, as what it is', async () => {
    const said = async (otherMember: 'managed' | 'other', name?: string) => {
      await openPopup({ run: null, tab: { ...tab, ...(name ? { name } : {}), otherMember } });
      return [document.querySelector('.account')?.textContent, document.querySelector('.note.warn')?.textContent];
    };
    expect(await said('managed', 'Noa')).toEqual([
      'Viewing an account you manage, not Noa',
      'To keep accounts from mixing, this export saves only your own records. Exporting the records of an account you manage isn’t supported yet.']);
    expect(await said('other')).toEqual([
      'Viewing someone else',
      'To keep accounts from mixing, this export saves only your own records. Exporting someone else’s records isn’t supported yet.']);
  });

  it('offers Save now in the wait panel and keeps the section list available', async () => {
    await openPopup({ run: running(), tab });
    expect(document.body.textContent).not.toContain('Save now');
    const wait = running({ next: PLAN.indexOf('waitMedicalFile'), detail: 'Collecting your medical file', order: { ordered: true } });
    storageChange(wait);
    const details = document.querySelector<HTMLDetailsElement>('details.more');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('.stages')).not.toBeNull();
    expect(document.querySelector('.status')?.textContent).toBe('Waiting for medical file · 12%');
    expect(document.body.textContent).not.toContain('Save now');
    details!.open = true;
    storageChange({ ...wait, detail: 'Collecting your medical file: medical file status pending' });
    expect(document.querySelector<HTMLDetailsElement>('details.more')?.open).toBe(true);
    const save = buttonNamed('Save now, without the new file');
    expect(save.closest('.panel.waiting')).not.toBeNull();
    save.click();
    await flush();
    expect(sent.map((m) => m.type)).toContain('saveNow');
    expect(buttonNamed('Cancel export').closest('.dismiss')).not.toBeNull();

    storageChange({ ...wait, detail: 'Collecting your medical file: letters' });
    expect(document.querySelector('details.more')).toBeNull();
    expect(document.querySelector('.stages')).not.toBeNull();
  });

  it.each([
    ['waiting', 'Cancel export', 'Keep exporting'],
    ['paused_session', 'Cancel export', 'Keep exporting'],
    ['error', 'Delete collected files', 'Keep them'],
  ] as const)('returns focus to the confirmation trigger when %s', async (state, trigger, keep) => {
    const run = state === 'waiting'
      ? running({ next: PLAN.indexOf('waitMedicalFile'), detail: 'Collecting your medical file: medical file status pending', order: { ordered: true } })
      : running({ status: state });
    await openPopup({ run, tab });
    const opener = buttonNamed(trigger);
    opener.focus();
    opener.click();
    expect(document.activeElement).toBe(buttonNamed(keep));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(buttonNamed(trigger));
    buttonNamed(trigger).click();
    buttonNamed(keep).click();
    expect(document.activeElement).toBe(buttonNamed(trigger));
  });

  it('describes staged files as collected after the ZIP fails to save', async () => {
    await openPopup({ run: running({ status: 'error', next: PLAN.indexOf('save'), fileCount: 1 }), tab });
    expect(document.querySelector('h2')?.textContent).toBe('The ZIP was not saved');
    expect(document.querySelector('.detail')?.textContent).toBe('1 file collected · 12% done');
    expect(buttonNamed('Save again')).toBeTruthy();
  });

  it('heads the finish with the late medical file, says it once, and counts only the other items', async () => {
    const problems = [
      { where: 'medical-file', what: 'medical file to 2026-11-01 not listed after 30 min', at: '' },
      { where: 'visit-summaries/files/x.pdf', what: 'HTTP 500', at: '' },
    ];
    await openPopup({ run: running({ status: 'done', next: PLAN.length, percent: 100, medicalFileLate: { kept: '2026-10-29' }, problems, problemCount: 2 }), tab });
    expect(document.querySelector('h2')?.textContent).toBe('Saved, without the new medical file');
    expect(document.querySelector('.note.warn')?.textContent).toContain('your medical file from 29 October 2026');
    expect(document.querySelector('details.problems summary')?.textContent).toBe('1 item could not be exported');
    expect(document.body.textContent).not.toContain('not listed after');
    buttonNamed('Clear this to export again (the ZIP stays)');

    await openPopup({ run: running({ status: 'done', next: PLAN.length, percent: 100, medicalFileLate: {}, problems: [problems[0]], problemCount: 1 }), tab });
    expect(document.querySelector('details.problems')).toBeNull();

    // A refusal says so, and from when a new export orders once more.
    const refused = { kept: '2026-10-29', refused: true, retryAt: '2026-11-02T10:14:00.000Z' };
    await openPopup({ run: running({ status: 'done', next: PLAN.length, percent: 100, medicalFileLate: refused, problems: [problems[0]], problemCount: 1 }), tab });
    expect(document.querySelector('.note.warn')?.textContent).toContain('Maccabi Online asked to try again later.');
    expect(document.querySelector('.note.warn')?.textContent).toContain('an export from 12:14 orders once more.');
  });

  it('reports the full problem count when only the first problems are kept', async () => {
    const problems = Array.from({ length: 50 }, (_, i) => ({ where: 'test-results/files/' + i + '.pdf', what: 'HTTP 500', at: '' }));
    const done = running({ status: 'done', next: PLAN.length, percent: 100, fileCount: 1234, zipName: 'maccabi-export-2026-09-17.zip', finishedAt: new Date().toISOString(), problems, problemCount: 73 });
    await openPopup({ run: done, tab });
    expect(document.querySelector('details.problems summary')?.textContent).toBe('73 items could not be exported');
    expect(document.querySelector('details.problems')?.textContent).toContain('Showing the first 50.');
    expect(document.querySelector('.file-card')?.textContent).toContain('1,234 files · took 6 min · in your Downloads folder');

    await openPopup({ run: { ...done, zipBytes: 48_200_000 }, tab });
    expect(document.querySelector('.file-card')?.textContent).toContain('1,234 files · 48 MB · took 6 min');
  });

  it('says an unexpected error in words, with the code\'s own beside it for a report', async () => {
    const failed = running({ status: 'error', message: 'Something unexpected stopped the export during “Referrals”.', errorDetail: 'x is not iterable' });
    await openPopup({ run: failed, tab });
    const note = document.querySelector('.note.err') as HTMLElement;
    const body = note.querySelector('.note-body') as HTMLElement;
    // What happened, that nothing is lost, then the report with what it needs.
    expect(note.querySelector('.note-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect([...body.children].map((e) => e.textContent)).toEqual([
      'Something unexpected stopped the export during “Referrals”.',
      'Files collected so far are kept. Try again continues from where it stopped.',
      'Still stopping here? Report the problem with this detail: x is not iterable',
    ]);
    expect(note.querySelector('.err-detail a')?.textContent).toBe('Report the problem');
  });

  it('gives trying again the row and keeps deleting quiet, with the state said once', async () => {
    await openPopup({ run: running({ status: 'error', message: 'Something unexpected stopped the export.' }), tab });
    expect(document.querySelector('.status')).toBeNull();
    expect(document.querySelector('h2')?.textContent).toBe('Export stopped');
    expect(buttonNamed('Try again').className).toBe('primary block');
    expect(buttonNamed('Try again').parentElement?.querySelectorAll('button').length).toBe(1);
    buttonNamed('Delete collected files').click();
    await flush();
    expect(buttonNamed('Delete files')).toBeTruthy();
    expect(sent.map((m) => m.type)).not.toContain('dismiss');
  });

  it('pauses with Resume as the one full-width button and Cancel quiet, inside a paused panel', async () => {
    const paused = running({ status: 'paused_session', percent: 55, message: 'Your Maccabi Online session ended.' });
    await openPopup({ run: paused, tab });
    expect(document.querySelector('.panel.paused .status.warn')?.textContent).toBe('Paused · 55%');
    expect(document.querySelector('.panel.paused .stats')?.textContent).toBe('Lab histories');
    expect(document.querySelector('[role=progressbar]')?.getAttribute('aria-valuetext')).toBe('55%, Lab histories (paused)');
    expect(buttonNamed('Resume').className).toBe('primary block');
    expect(buttonNamed('Cancel export').className).toBe('quiet');
    buttonNamed('Cancel export').click();
    await flush();
    expect(buttonNamed('Delete and stop')).toBeTruthy();
  });

  it('shows active dev flags on ready and paused views only in dev builds, and refreshes on storage changes', async () => {
    // Store build: devFlags never renders.
    await openPopup({ run: null, tab, devFlags: ['skipOrder', 'stopBefore=save'] });
    expect(document.querySelector('.dev-flags')).toBeNull();

    // Dev build: renders on ready and paused views, and refreshes when a dev switch changes.
    vi.stubGlobal('__DEV_BRIDGE__', true);
    await openPopup({ run: null, tab, devFlags: ['skipOrder', 'stopBefore=save'] });
    expect(document.querySelector('.dev-flags')?.textContent).toBe('Dev flags active: skipOrder · stopBefore=save');

    reply = { ...reply, devFlags: ['skipOrder'] };
    for (const l of listeners) l({ devStopBefore: { newValue: undefined } }, 'local');
    await flush();
    expect(document.querySelector('.dev-flags')?.textContent).toBe('Dev flags active: skipOrder');

    const paused = running({ status: 'paused_session', percent: 99, next: PLAN.indexOf('save'), detail: 'Saving the ZIP' });
    await openPopup({ run: paused, tab, devFlags: ['stopBefore=save'] });
    expect(document.querySelector('.dev-flags')?.textContent).toBe('Dev flags active: stopBefore=save');
  });

  it('pairs the done buttons, and ends on the caution about what the ZIP holds', async () => {
    const done = running({ status: 'done', next: PLAN.length, percent: 100, fileCount: 12, zipName: 'maccabi-export-2026-09-17.zip', finishedAt: new Date().toISOString() });
    await openPopup({ run: done, tab });
    const row = buttonNamed('Show in folder').parentElement as HTMLElement;
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Show in folder', 'How to open in AI (opens in a new tab)']);
    // The AI button opens a page: a mark says so, and a screen reader hears it.
    expect(row.querySelector('button.opens svg')?.getAttribute('aria-hidden')).toBe('true');
    // The heading says it is ready; no pill says it again.
    expect(document.querySelector('.status')).toBeNull();
    // Unzip cue precedes the pair of next steps.
    expect(row.previousElementSibling?.className).toContain('unzip-cue');
    expect(buttonNamed('Clear this summary (the ZIP stays)').className).toBe('quiet');
    expect(row.classList.contains('actions')).toBe(true);
    const caution = document.querySelector('#view > :last-child') as HTMLElement;
    expect(caution.className).toBe('caution');
    expect(caution.textContent).toBe('The ZIP contains sensitive health information. Store and share it with care.');
    expect(caution.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('moves focus to the progress heading instead of Cancel export when starting', async () => {
    await openPopup({ run: null, tab });
    const start = buttonNamed('Start export');
    start.focus();
    reply = { ...reply, run: running() };
    start.click();
    await flush();
    expect(document.activeElement?.tagName).toBe('H2');
    expect(document.activeElement?.textContent).toBe('Export in progress');
    expect(document.activeElement).not.toBe(buttonNamed('Cancel export'));
  });

  it('opens footer links in a new window while an export is running, and normally when idle', async () => {
    await openPopup({ run: null, tab });
    const link = document.querySelector('footer a') as HTMLAnchorElement;
    link.click();
    expect(windows).toEqual([]);

    storageChange(running());
    link.click();
    expect(windows).toEqual([{ url: 'https://github.com/RoniRachmani/health-records-export-for-maccabi', width: 1100, height: 860, focused: true }]);
  });

  it('keeps focus on Cancel export when the running view re-renders for a new message', async () => {
    await openPopup({ run: running(), tab });
    buttonNamed('Cancel export').focus();
    storageChange(running({ message: 'Waiting for Maccabi Online…' }));
    expect(document.activeElement).toBe(buttonNamed('Cancel export'));
  });

  it('keeps the included-items disclosure open across the busy re-render on Start export', async () => {
    await openPopup({ run: null, tab });
    const more = document.querySelector<HTMLDetailsElement>('details.more') as HTMLDetailsElement;
    more.open = true;
    buttonNamed('Start export').click();
    expect(buttonNamed('Checking your login…')).toBeTruthy();
    expect(document.querySelector<HTMLDetailsElement>('details.more')?.open).toBe(true);
    await flush();
  });
});
