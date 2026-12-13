import { describe, expect, it } from 'vitest';
import { canon, newCtx, runStep, sha256Hex, STEP_ORDER, type HttpResponse, type ProgressEvent } from '../src/core';
import { bytesResp, danglingRefs, DICOM_ID, fakeMaccabi, fakeTransport, jsonResp, makeCollector, MemorySink, MID, PDF, pdfOf, PURCHASE_TABLE, runAll, win1255, type Route } from './fakes';

describe('api()', () => {
  it('stops with SESSION ENDED on a redirect or 401', async () => {
    const redirect: HttpResponse = { status: 0, redirected: true, contentType: '', bytes: new Uint8Array() };
    const { c } = makeCollector(fakeTransport([() => redirect]));
    await expect(c.api('GET', 'MainAppAPI/v1/members/0/{mid}')).rejects.toMatchObject({ sessionEnded: true, message: /redirect to login/ });
    const { c: c2 } = makeCollector(fakeTransport([() => jsonResp({}, 401)]));
    await expect(c2.api('GET', 'X/v1')).rejects.toMatchObject({ sessionEnded: true, message: /HTTP 401/ });
  });

  it('waits as long as a 429 asks, then stops the run if it keeps asking', async () => {
    const tooMany = (retryAfter?: string): HttpResponse => ({ status: 429, redirected: false, contentType: 'text/plain', bytes: new Uint8Array(), retryAfter });
    // Honoured once: wait the 5 s it asks for, then the retry succeeds.
    let n = 0;
    const { c, clock } = makeCollector(fakeTransport([() => (++n === 1 ? tooMany('5') : jsonResp({ ok: true }))]));
    expect(await c.api('GET', 'X/v1')).toMatchObject({ status: 200, data: { ok: true } });
    expect(clock.sleeps[0]).toBe(5000);

    // Still 429 after the retries: the run stops instead of knocking again.
    const { c: c2, clock: clock2 } = makeCollector(fakeTransport([() => tooMany()]));
    await expect(c2.api('GET', 'X/v1')).rejects.toMatchObject({ rateLimited: true, message: /RATE LIMITED/ });
    expect(clock2.sleeps.filter((s) => s === 30_000)).toHaveLength(3); // the default wait, no Retry-After

    // A wait longer than the run sits through stops it at once, without sleeping.
    const { c: c3, clock: clock3 } = makeCollector(fakeTransport([() => tooMany('3600')]));
    await expect(c3.api('GET', 'X/v1')).rejects.toMatchObject({ rateLimited: true, message: /pause of 3600 s/ });
    expect(clock3.sleeps).toEqual([]);
  });

  it('stops with SESSION ENDED after a network error persists, or without a token', async () => {
    const t = fakeTransport([]);
    let n = 0;
    t.fetch = async () => { n++; throw new Error('Failed to fetch'); };
    const { c, clock } = makeCollector(t);
    await expect(c.api('GET', 'X/v1')).rejects.toMatchObject({ sessionEnded: true, message: /request failed \(Failed to fetch\)/ });
    expect(n).toBe(4);
    expect(clock.sleeps).toEqual([2500, 2500, 2500]);
    c.session.jwt = null;
    await expect(c.api('GET', 'X/v1')).rejects.toMatchObject({ sessionEnded: true });
  });

  it('retries a request that failed in passing', async () => {
    const t = fakeTransport([() => jsonResp({ ok: 1 })]);
    const send = t.fetch;
    let n = 0;
    t.fetch = async (req) => { if (++n === 1) throw new Error('Failed to fetch'); return send(req); };
    const { c } = makeCollector(t);
    expect(await c.api('GET', 'X/v1')).toEqual({ status: 200, data: { ok: 1 } });
  });

  it('retries 500/503 three times, 2.5 s apart, and paces 300 ms', async () => {
    let n = 0;
    const { c, clock } = makeCollector(fakeTransport([() => (++n < 3 ? jsonResp({}, 503) : jsonResp({ ok: 1 }))]));
    expect(await c.api('GET', 'X/v1')).toEqual({ status: 200, data: { ok: 1 } });
    expect(clock.sleeps).toEqual([2500, 2500, 300]);
    n = -10;
    expect((await c.api('GET', 'X/v1')).status).toBe(503);
  });

  it('retries the gateway 502 and 504 the same way, and not a 404', async () => {
    for (const status of [502, 504]) {
      let n = 0;
      const { c, clock } = makeCollector(fakeTransport([() => (++n < 2 ? jsonResp({}, status) : jsonResp({ ok: 1 }))]));
      expect(await c.api('GET', 'X/v1')).toEqual({ status: 200, data: { ok: 1 } });
      expect(clock.sleeps).toEqual([2500, 300]);
    }
    let timeouts = 0;
    const slow = makeCollector(fakeTransport([() => (++timeouts, jsonResp({}, 504))]));
    expect((await slow.c.api('GET', 'X/v1')).status).toBe(504);
    expect(timeouts).toBe(2);
    let n = 0;
    const { c } = makeCollector(fakeTransport([() => (++n, jsonResp({}, 404))]));
    expect((await c.api('GET', 'X/v1')).status).toBe(404);
    expect(n).toBe(1);
  });

  it('builds /sonline/ URLs and sends the Bearer token', async () => {
    const seen: string[] = [];
    const { c } = makeCollector(fakeTransport([(req) => { seen.push(req.url + ' ' + req.headers?.Authorization?.slice(0, 7) + ' ' + req.redirect); return jsonResp('x'); }]));
    await c.api('GET', 'MedicalFileAPI/v1/members/0/{mid}/sensitivity');
    expect(seen).toEqual(['/sonline/MedicalFileAPI/webapi/mac/v1/members/0/' + MID + '/sensitivity Bearer  manual']);
  });

  it('can be cancelled between requests', async () => {
    let stop = false;
    const { c } = makeCollector(fakeTransport([() => jsonResp({})]), undefined, undefined, { shouldStop: () => stop });
    await c.api('GET', 'X/v1');
    stop = true;
    await expect(c.api('GET', 'X/v1')).rejects.toMatchObject({ cancelled: true });
  });
});

describe('fetchBin()', () => {
  const pdf = (): HttpResponse => ({ status: 200, redirected: false, contentType: 'application/pdf', bytes: PDF });

  it('retries a download that failed in passing, and ends the session if it keeps failing', async () => {
    const t = fakeTransport([() => pdf()]);
    const send = t.fetch;
    let n = 0;
    t.fetch = async (req) => { if (++n === 1) throw new Error('Failed to fetch'); return send(req); };
    const { c, clock } = makeCollector(t);
    expect(await c.fetchBin('/sonline/x.pdf')).toMatchObject({ status: 200, bytes: PDF });
    expect(clock.sleeps).toEqual([2500, 300]);

    let m = 0;
    t.fetch = async () => { m++; throw new Error('Failed to fetch'); };
    await expect(c.fetchBin('/sonline/x.pdf')).rejects.toMatchObject({ sessionEnded: true, message: /request failed \(Failed to fetch\)/ });
    expect(m).toBe(4);
  });

  it('retries 500/503, and gives back what is left', async () => {
    let n = 0;
    const { c, clock } = makeCollector(fakeTransport([() => (++n < 3 ? jsonResp({}, 500) : pdf())]));
    expect((await c.fetchBin('/sonline/x.pdf')).status).toBe(200);
    expect(clock.sleeps).toEqual([2500, 2500, 300]);
    n = -10;
    expect((await c.fetchBin('/sonline/x.pdf')).status).toBe(500);
  });

  it('ends the session on a 401 to the token, not to a link signed on its own', async () => {
    const { c } = makeCollector(fakeTransport([() => jsonResp({}, 401)]));
    await expect(c.fetchBin('/sonline/x.pdf')).rejects.toMatchObject({ sessionEnded: true, message: /HTTP 401/ });
    expect((await c.fetchBin('/sonline/x.pdf', {})).status).toBe(401);
  });

  it('waits out one 429, and stops the run if it is asked again', async () => {
    const tooMany: HttpResponse = { status: 429, redirected: false, contentType: 'text/plain', bytes: new Uint8Array(), retryAfter: '5' };
    let n = 0;
    const { c, clock } = makeCollector(fakeTransport([() => (++n === 1 ? tooMany : pdf())]));
    expect((await c.fetchBin('/sonline/x.pdf')).status).toBe(200);
    expect(clock.sleeps[0]).toBe(5000);
    const { c: c2 } = makeCollector(fakeTransport([() => tooMany]));
    await expect(c2.fetchBin('/sonline/x.pdf')).rejects.toMatchObject({ rateLimited: true });
  });

  it('keeps going through a step after one PDF download drops', async () => {
    const site = fakeMaccabi();
    const t = fakeTransport(site.routes);
    const send = t.fetch;
    let dropped = false;
    t.fetch = async (req) => {
      if (!dropped && req.url.includes('getprescriptionpdf')) {
        dropped = true;
        throw new Error('Failed to fetch');
      }
      return send(req);
    };
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['medications']);
    expect(s.problems).toEqual([]);
    expect([...(sink as MemorySink).files.keys()].filter((k) => k.endsWith('.pdf'))).toHaveLength(3);
  });
});

describe('listIn()', () => {
  const at = (data: unknown, status = 200) => ({ status, data });

  it('reads the list under its key, and takes an answer that is plainly no list as an empty one', async () => {
    const { c, sink } = makeCollector(fakeTransport([]));
    expect(await c.listIn('referrals', at({ referrals: [1, 2] }), 'referrals')).toEqual([1, 2]);
    for (const data of [null, undefined, {}, { referrals: null }]) expect(await c.listIn('referrals', at(data), 'referrals')).toEqual([]);
    // A failed request filed its own problem already.
    expect(await c.listIn('referrals', at({ error: 'x' }, 500), 'referrals')).toEqual([]);
    expect((sink as MemorySink).problems).toEqual([]);
  });

  it('files a shape problem, naming the keys and never their values, when the list is not where it was', async () => {
    const { c, sink } = makeCollector(fakeTransport([]));
    expect(await c.listIn('referrals', at({ items: [{ secret: MID }], count: 1 }), 'referrals')).toEqual([]);
    expect(await c.listIn('approvals', at({ approval: 'none' }), 'approval')).toEqual([]);
    expect(await c.listIn('visit-summaries', at([1]), 'results')).toEqual([]);
    const problems = (sink as MemorySink).problems;
    expect(problems.map((p) => [p.where, p.kind])).toEqual([['referrals', 'shape'], ['approvals', 'shape'], ['visit-summaries', 'shape']]);
    expect(problems[0].what).toMatch(/site may have changed: expected a `referrals` list, found only items, count$/);
    expect(problems[1].what).toMatch(/found `approval` as string$/);
    expect(problems[2].what).toMatch(/found a list$/);
    expect(JSON.stringify(problems)).not.toContain(MID);
  });

  it('turns a renamed list key into a problem in the section, not an empty folder', async () => {
    const site = fakeMaccabi();
    const t = fakeTransport([
      (_req, url) => (url.pathname.endsWith('/referrals') ? jsonResp({ referral_list: [{ referral_id: 'R1' }] }) : undefined),
      ...site.routes,
    ]);
    const { c } = makeCollector(t);
    const run = await runAll(c, newCtx(), ['referrals']);
    expect(run.problems).toEqual([expect.stringMatching(/^referrals PROBLEM: Maccabi answered in a shape .* found only referral_list$/)]);
  });
});

describe('a long step run again', () => {
  /**
   * Runs the two long steps, cancelled once `stopAt` requests to `path` have gone out (so the record that sent the last
   * of them is cut off at its next request), then again to the end. `fail` answers the first pass's requests it matches 404.
   */
  async function interrupted(path: string, stopAt: number, fail?: string) {
    const site = fakeMaccabi();
    const sink = new MemorySink();
    const ctx = newCtx();
    const sent = () => site.calls.filter((x) => x.includes(path)).length;
    const failing: Route = (_req, url) => (fail && (url.pathname + url.search).includes(fail) ? jsonResp({}, 404) : undefined);
    const first = makeCollector(fakeTransport([failing, ...site.routes]), sink, undefined, { shouldStop: () => sent() >= stopAt });
    expect((await runAll(first.c, ctx, ['testResults', 'doctorCommunications'])).stoppedAt).toBeDefined();
    const before = sent();
    const again = makeCollector(fakeTransport(site.routes), sink);
    const run = await runAll(again.c, ctx, ['testResults', 'doctorCommunications']);
    return { sink, ctx, run, again: sent() - before };
  }

  async function whole(path: string) {
    const site = fakeMaccabi();
    const { c, sink } = makeCollector(fakeTransport(site.routes));
    await runAll(c, newCtx(), ['testResults', 'doctorCommunications']);
    return { sink: sink as MemorySink, sent: site.calls.filter((x) => x.includes(path)).length };
  }

  const same = (a: MemorySink, b: MemorySink) => {
    expect([...b.files.keys()].sort()).toEqual([...a.files.keys()].sort());
    for (const k of a.files.keys()) if (k.endsWith('.json')) expect(canon(b.json(k))).toBe(canon(a.json(k)));
  };

  it('does not ask again for the tests it collected whole, and writes what an uninterrupted run writes', async () => {
    const all = await whole('/getresultsbyid');
    // The first two tests (a lab result and its PDF, an imaging study with none) went through; the third was cut off.
    const r = await interrupted('/getresultsbyid', 2);
    expect(r.again).toBe(all.sent - 2);
    expect(r.run).toMatchObject({ stoppedAt: undefined, problems: [] });
    same(all.sink, r.sink);
    expect(r.ctx.marks).toEqual({}); // a finished step keeps no marks: the next pass asks for everything
  });

  it('asks again for a test that filed a problem, and the re-run collects it', async () => {
    const all = await whole('/getresultsbyid');
    // The first test's PDF failed, so only the second is marked.
    const r = await interrupted('/getresultsbyid', 2, 'data=D%2F1');
    expect(r.again).toBe(all.sent - 1);
    expect(r.run.problems).toEqual([]);
    same(all.sink, r.sink);
  });

  it('does not ask again for the doctor messages it collected whole', async () => {
    const all = await whole('/details');
    // The first inquiry, its form and linked visit went through; the second was cut off after its details.
    const r = await interrupted('/details', 2);
    expect(r.again).toBe(all.sent - 1);
    expect(r.run.problems).toEqual([]);
    same(all.sink, r.sink);
    expect(r.ctx.marks).toEqual({});
  });
});

describe('progress', () => {
  it('reports a record count only where a step counts records', async () => {
    const events: (ProgressEvent & { step: string })[] = [];
    let step = '';
    const { c } = makeCollector(fakeTransport(fakeMaccabi().routes), new MemorySink(), undefined, { progress: (ev) => events.push({ ...ev, step }) });
    const ctx = newCtx();
    for (const name of STEP_ORDER) {
      step = name;
      await runAll(c, ctx, [name]);
    }
    const counted = new Set(events.filter((e) => e.items).map((e) => e.step + ': ' + e.detail));
    for (const e of events.filter((x) => x.items)) {
      expect(e.items!.done).toBeGreaterThanOrEqual(0);
      expect(e.items!.done).toBeLessThan(e.items!.total);
    }
    // Phases, not records: no count.
    for (const e of events.filter((x) => ['profileAndDoctors', 'purchases', 'emptySections'].includes(x.step))) expect(e.items).toBeUndefined();
    expect(counted).toContain('testResults: test results');
    expect(counted).toContain('testResults: lab histories');
    expect(counted).toContain('visits: visits');
    // The vaccination booklet is a step of its own, not a record: the count is the groups.
    const vac = events.filter((e) => e.step === 'vaccinations' && e.items);
    expect(vac.length).toBeGreaterThan(0);
    for (const e of vac) expect(e.items!.total).toBe(e.total - 1);
  });
});

describe('full run against the fake site', () => {
  it('writes today\'s layout with the right URL encodings', async () => {
    const site = fakeMaccabi();
    const { c, sink } = makeCollector(fakeTransport(site.routes));
    const s = await runAll(c, newCtx());
    const mem = sink as MemorySink;
    expect(mem.problems).toEqual([]);
    // <section>/list.json, then details/ and files/ sharing one <date>_<id>_<title> stem.
    expect([...mem.files.keys()].map((k) => k.replace(/_[0-9a-f]{8}(?=[_.-])/, '_<hash8>')).sort()).toEqual([
      // Kept though the fake has no sensitivities: an empty list is the site saying none are on record.
      'allergies-sensitivity/list.json',
      'approvals/files/2026-03-02_<hash8>_אישור-פיזותרפיה.pdf',
      'approvals/list.json',
      // Named by the kind of form it carries; that form is the referral's own file, saved there only.
      'communication-with-doctor/details/2026-04-02_Q1_הפניה.json',
      // Named by its question; its forms do not pair with the details' ones, so they keep the doctor's name.
      'communication-with-doctor/details/2026-04-05_Q2_שאלה-לרופא.json',
      'communication-with-doctor/files/2026-04-05_Q2-1_ד״ר-ישראלי.pdf',
      'communication-with-doctor/files/2026-04-05_Q2-2_ד״ר-ישראלי.pdf',
      'communication-with-doctor/list.json',
      'my-doctor/assigned-practitioners.json',
      'my-doctor/eligibilities.json',
      'hospital-stays/files/2025-05-10_<hash8>_מרכז-רפואי-לדוגמה.pdf',
      'hospital-stays/list.json',
      'letters/files/2026-04-01_L1_מכתב-שיחרור.pdf',
      'letters/list.json',
      'medications-and-prescriptions/files/2026-03-01_P-1_אקמול-500.pdf',
      'medications-and-prescriptions/files/2026-03-02_<hash8>_נורופן.pdf',
      // Three entries of one visit, one PDF: the visit's page, named by the visit and its drugs.
      'medications-and-prescriptions/files/2026-03-05_9001_XATRAL-SIMVASTATIN.pdf',
      'medications-and-prescriptions/files/purchased-report.pdf',
      'medications-and-prescriptions/list.json',
      'medications-and-prescriptions/purchased-history.html',
      'medications-and-prescriptions/purchased-report.json',
      'profile/entitlement.json',
      'profile/insurance-seniority.json',
      'profile/member.json',
      'profile/providers.json',
      'referrals/files/2026-03-01_R1_הפניה-לרופא-עור.pdf',
      'referrals/files/2026-03-03_R2_התייעצות-מומחה-אורולוגיה.pdf',
      'referrals/files/2026-03-04_R3_בדיקה-מיקולוגית.pdf',
      'referrals/list.json',
      'test-results/details/2026-01-05_555-lab-result.json',
      'test-results/details/2026-01-06_<hash8>-imaging-study.json',
      'test-results/details/2026-01-07_AS1-external-test-result_ממוגרפיה-סקר.json',
      'test-results/details/2026-01-08_IM1-imaging-result_MRI-ערמונית.json',
      'test-results/files/2026-01-05_555-lab-result.pdf',
      'test-results/files/2026-01-07_AS1-external-test-result_ממוגרפיה-סקר.pdf',
      'test-results/files/2026-01-08_IM1-imaging-result_MRI-ערמונית.pdf',
      'test-results/followed-counter.json',
      'test-results/history/HGB_המוגלובין.json',
      'test-results/latest-lab-results.json',
      'test-results/list.json',
      'uploads/details/2026-05-01_F1_סיכום-אשפוז.json',
      // The same document uploaded again, untitled: named by its file's name, and not saved twice.
      'uploads/details/2026-05-02_F2_סיכום.json',
      'uploads/files/2026-05-01_F1_סיכום-אשפוז.pdf',
      'vaccinations/details/7_שעלת-צפדת.json',
      'vaccinations/files/vaccination-booklet-report.pdf',
      'vaccinations/flu-eligibility.json',
      'vaccinations/list.json',
      'vaccinations/vaccination-booklet-report.json',
      // Older than the visit list reaches: found through the inquiry it answered.
      'visit-summaries/details/2024-06-01_7001_אורתופדיה.json',
      'visit-summaries/files/2024-06-01_7001_אורתופדיה.pdf',
      'visit-summaries/details/2026-02-01_A1_קרדיולוגיה.json',
      'visit-summaries/files/2026-02-01_A1_קרדיולוגיה.pdf',
      'visit-summaries/list.json',
    ].sort());

    // The member id is in no file name, even where the site builds it into a record's own fields.
    for (const rel of mem.files.keys()) expect(rel).not.toContain(MID);

    // The member id stays a placeholder in stored endpoints and request bodies (response data is kept as sent).
    for (const [rel] of mem.files) {
      if (!rel.endsWith('.json')) continue;
      const r = mem.json(rel);
      expect(JSON.stringify([r.endpoint, r.request_body ?? null])).not.toContain(MID);
    }
    expect(mem.json('visit-summaries/list.json').request_body.members[0].member_id).toBe('{mid}');

    // Encodings: test PDF doc_id encoded + hash verbatim; visit path encoded; referral pdf_link verbatim; history date encoded.
    expect(site.calls).toContain('GET /sonline/TestResultsAPI/webapi/mac/pdf/openfile?memberidcode=0&memberid=' + MID + '&data=D%2F1%20x&t=T1&hash=h%2B1&memberIdForHeader=' + MID + '&memberIdCodeForHeader=0');
    expect(site.calls).toContain('GET /sonline/AppointmentOrderAPI/webapi/mac/v1/members/0/' + MID + '/pdf?path=dir%2Fa%20b.pdf&timestamp=TS&hash=HH');
    expect(site.calls).toContain('GET /sonline/MedicalFileAPI/webapi/mac/v1/members/0/' + MID + '/pdf?path=r%2F1.pdf&timestamp=t&hash=h');
    expect(site.calls).toContain('GET /sonline/TestResultsAPI/webapi/mac/v1/compare/0/' + MID + '/compare?test_id=HGB&date_of_result=2026-01-05');
    expect(site.calls).toContain('GET /sonline/MedicalFileAPI/webapi/mac/v1/members/0/' + MID + '/vaccinations?vaccine_group_code=7&birth_date=1980-01-02T00:00:00');
    // No imaging-study PDF.
    expect(site.calls.some((u) => u.includes('data=D9'))).toBe(false);

    // Purchase table bytes are kept exactly (windows-1255, not re-encoded).
    expect(mem.files.get('medications-and-prescriptions/purchased-history.html')).toEqual(PURCHASE_TABLE);
    // Report JSON without base64 -- said by the record, not by its extension; PDF decoded.
    expect(mem.json('medications-and-prescriptions/purchased-report.json').data).toEqual({ type: 'pdf' });
    expect(mem.json('medications-and-prescriptions/purchased-report.json').omitted).toEqual(['data.base64']);
    expect(new TextDecoder().decode(mem.files.get('medications-and-prescriptions/files/purchased-report.pdf'))).toBe('%PDF-1.4 report');
    expect(mem.files.get('uploads/files/2026-05-01_F1_סיכום-אשפוז.pdf')).toEqual(pdfOf('upload'));
    // Hospital stays: every year asked for, not the page's three; saved exactly as sent, padding,
    // blank entries, the repeated stay and ResultMessage included.
    expect(site.calls).toContain('POST /online/webapi/MailingsFromHospitals/GetMailingsFromHospitals/');
    const stays = mem.json('hospital-stays/list.json');
    expect(stays.request_body).toEqual({ isDateSelected: true, fromDate: '01011900', toDate: '31122099' });
    expect(stays.data.ReportHospitalizations).toHaveLength(3);
    expect(stays.data.ReportHospitalizations[0]).toMatchObject({
      NameHospital: 'בית חולים לדוגמה   ',
      DescriptionTreatment: [{ Description: 'HOSPITALIZATION - PER DAY      ' }, { Description: '      ' }],
    });
    expect(stays.data.ResultMessage).toEqual({ Code: 0, Description: '' });
    expect(stays.cleaned).toBeUndefined();
    expect(stays.omitted).toBeUndefined();
    // The discharge letter is asked for as the page's Summary button opens it.
    expect(site.calls).toContain('GET /online/Pages/Popups/MailingsFromHospitals/MailingsFromHospitals.aspx?path=reports/L9.pdf&typeCommitment=2');
    expect(s.results).toEqual({ written: 53, same_as: 3 });
    // A visit's prescriptions are one PDF, asked for once: two lone entries and one visit.
    expect(site.calls.filter((x) => x.includes('getprescriptionpdf'))).toHaveLength(3);

    // No two files hold the same bytes; each record points to where its documents went.
    const digests = await Promise.all([...mem.files].filter(([k]) => !k.endsWith('.json')).map(([, v]) => sha256Hex(v)));
    expect(new Set(digests).size).toBe(digests.length);
    const q1 = mem.json('communication-with-doctor/details/2026-04-02_Q1_הפניה.json');
    expect(q1.files).toEqual([{ same_as: 'referrals/files/2026-03-01_R1_הפניה-לרופא-עור.pdf', description: 'הפניה' }]);
    expect(mem.aliases.get('communication-with-doctor/files/2026-04-02_Q1-1_הפניה.pdf')).toBe('referrals/files/2026-03-01_R1_הפניה-לרופא-עור.pdf');
    expect(mem.json('uploads/details/2026-05-02_F2_סיכום.json').files).toEqual([{ same_as: 'uploads/files/2026-05-01_F1_סיכום-אשפוז.pdf' }]);
    expect(mem.json('uploads/details/2026-05-01_F1_סיכום-אשפוז.json').files).toEqual([{ file: 'uploads/files/2026-05-01_F1_סיכום-אשפוז.pdf' }]);

    // A linked visit the list no longer has is saved and linked both ways; one it has is pointed to, not saved again.
    expect(q1.visit).toBe('visit-summaries/details/2024-06-01_7001_אורתופדיה.json');
    const old = mem.json('visit-summaries/details/2024-06-01_7001_אורתופדיה.json');
    expect(old).toMatchObject({ endpoint: 'GET AppointmentOrderAPI/v1/members/0/{mid}/visits/7001/', linked_from: 'communication-with-doctor/details/2026-04-02_Q1_הפניה.json' });
    expect(old.files).toEqual([{ file: 'visit-summaries/files/2024-06-01_7001_אורתופדיה.pdf' }]);
    expect(site.calls).toContain('GET /sonline/AppointmentOrderAPI/webapi/mac/v1/members/0/' + MID + '/visits/7001/?isOpenMedicalRecordNumber=true');
    expect(mem.json('communication-with-doctor/details/2026-04-05_Q2_שאלה-לרופא.json').visit).toBe('visit-summaries/details/2026-02-01_A1_קרדיולוגיה.json');

    // An imaging study is named by a hash of its DICOM id, which its record keeps.
    const study = [...mem.files.keys()].find((k) => k.endsWith('-imaging-study.json'))!;
    expect(study.split('/').pop()).toHaveLength(38);
    expect(mem.json(study).request_id).toBe(DICOM_ID);
  });

  it('a second run into the same files changes nothing and skips unchanged work', async () => {
    const sink = new MemorySink();
    const site1 = fakeMaccabi();
    await runAll(makeCollector(fakeTransport(site1.routes), sink).c, newCtx());
    const before = new Map([...sink.files].map(([k, v]) => [k, canon(k.endsWith('.json') ? JSON.parse(new TextDecoder().decode(v)) : Array.from(v))]));

    const site2 = fakeMaccabi();
    const s = await runAll(makeCollector(fakeTransport(site2.routes), sink).c, newCtx());
    // Existing PDFs are skipped before any request, so only 'unchanged' is logged (as in the original collector).
    expect(Object.keys(s.results)).toEqual(['unchanged']);
    for (const [k, v] of sink.files) expect(canon(k.endsWith('.json') ? JSON.parse(new TextDecoder().decode(v)) : Array.from(v))).toBe(before.get(k));
    // Existing PDFs and unchanged histories/reports are not fetched again.
    expect(site2.calls.filter((u) => /pdf|compare\?|report/.test(u))).toEqual([]);
  });

  it('asks again for no document it found elsewhere in the export', async () => {
    const sink = new MemorySink();
    await runAll(makeCollector(fakeTransport(fakeMaccabi().routes), sink).c, newCtx());
    const site = fakeMaccabi();
    await runAll(makeCollector(fakeTransport(site.routes), sink).c, newCtx(), ['doctorCommunications', 'savedDocuments']);
    // The form that is the referral, and the linked visit that is a listed one, are not downloaded again.
    expect(site.calls.filter((u) => /\/pdf\?|PHRDownload/.test(u))).toEqual([]);
    expect(site.calls.filter((u) => u.includes('isOpenMedicalRecordNumber'))).toHaveLength(2);
  });

  it('keeps an inquiry whose linked visit Maccabi does not have, without a problem', async () => {
    const site = fakeMaccabi();
    const t = fakeTransport([(_req, url) => (url.pathname.endsWith('/visits/7001/') ? jsonResp(undefined, 204) : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['doctorCommunications']);
    expect(s.problems).toEqual([]);
    const mem = sink as MemorySink;
    expect(mem.json('communication-with-doctor/details/2026-04-02_Q1_הפניה.json').visit).toBeUndefined();
    expect([...mem.files.keys()].some((k) => k.includes('_7001_'))).toBe(false);
  });

  it('names an inquiry by what it is about, and its forms by their kind', async () => {
    const site = fakeMaccabi();
    // The subjects are on the list's entry; the site's details do not carry them.
    const details: Route = (_req, url) => {
      if (url.pathname.endsWith('/inquiries')) {
        return jsonResp({ inquiries: [{ request_id: 'Q2', creation_date: '2026-04-05T09:00:00', request_subjects: [{ id: 1, name: 'חידוש מרשם' }, { id: 2, name: 'שאלה' }],
          medical_forms_documents: [{ result_file: 'f/2.pdf', timestamp: 't', hash: 'h' }, { result_file: 'f/3.pdf', timestamp: 't', hash: 'h' }] }] });
      }
      return url.pathname.endsWith('/inquiries/Q2/details')
        ? jsonResp({ general_question_subject: 'לא זה', medical_forms_details: [{ document_description: 'הוראות לתרופות', link_pdf: 'l' }, { document_description: 'אישור', link_pdf: 'l' }] })
        : undefined;
    };
    const { c, sink } = makeCollector(fakeTransport([details, ...site.routes]));
    await runAll(c, newCtx(), ['doctorCommunications']);
    const mem = sink as MemorySink;
    expect([...mem.files.keys()].filter((k) => k.includes('_Q2')).sort()).toEqual([
      'communication-with-doctor/details/2026-04-05_Q2_חידוש-מרשם-שאלה.json',
      'communication-with-doctor/files/2026-04-05_Q2-1_הוראות-לתרופות.pdf',
      'communication-with-doctor/files/2026-04-05_Q2-2_אישור.pdf',
    ]);
    expect(mem.json('communication-with-doctor/details/2026-04-05_Q2_חידוש-מרשם-שאלה.json').files[1]).toEqual({
      file: 'communication-with-doctor/files/2026-04-05_Q2-2_אישור.pdf', description: 'אישור',
    });
  });

  it("pairs an inquiry's forms with its files in document_id order, not the details' own", async () => {
    const site = fakeMaccabi();
    // As seen live: the approval comes first in the details, but its file comes after the referral's.
    const details: Route = (_req, url) => {
      if (url.pathname.endsWith('/inquiries')) {
        return jsonResp({ inquiries: [{ request_id: 'Q3', creation_date: '2026-04-06T09:00:00', service_provider_name: 'ד"ר ישראלי',
          medical_forms_documents: ['a', 'b', 'c'].map((n) => ({ result_file: 'f/' + n + '.pdf', timestamp: 't', hash: 'h' })) }] });
      }
      return url.pathname.endsWith('/inquiries/Q3/details')
        ? jsonResp({ medical_forms_details: [
          { document_id: 568, document_description: 'אישור', link_pdf: 'l' },
          { document_id: 567, document_description: 'הפניה', link_pdf: 'l' },
          { document_id: 569, document_description: 'הוראות לתרופות', link_pdf: 'l' },
        ] })
        : undefined;
    };
    const { c, sink } = makeCollector(fakeTransport([details, ...site.routes]));
    await runAll(c, newCtx(), ['doctorCommunications']);
    const mem = sink as MemorySink;
    expect([...mem.files.keys()].filter((k) => k.includes('_Q3')).sort()).toEqual([
      // The record keeps its name: the kinds in the details' order.
      'communication-with-doctor/details/2026-04-06_Q3_אישור-הפניה-הוראות-לתרופות.json',
      'communication-with-doctor/files/2026-04-06_Q3-1_הפניה.pdf',
      'communication-with-doctor/files/2026-04-06_Q3-2_אישור.pdf',
      'communication-with-doctor/files/2026-04-06_Q3-3_הוראות-לתרופות.pdf',
    ]);
    expect(mem.json('communication-with-doctor/details/2026-04-06_Q3_אישור-הפניה-הוראות-לתרופות.json').files.map((f: { description: string }) => f.description))
      .toEqual(['הפניה', 'אישור', 'הוראות לתרופות']);
    expect(mem.problems).toEqual([]);
  });

  it("files a shape problem when an inquiry's several forms cannot be put in document_id order", async () => {
    const site = fakeMaccabi();
    const details: Route = (_req, url) => {
      if (url.pathname.endsWith('/inquiries')) {
        return jsonResp({ inquiries: [{ request_id: 'Q4', creation_date: '2026-04-07T09:00:00', service_provider_name: 'ד"ר ישראלי',
          medical_forms_documents: ['a', 'b'].map((n) => ({ result_file: 'f/' + n + '.pdf', timestamp: 't', hash: 'h' })) }] });
      }
      return url.pathname.endsWith('/inquiries/Q4/details')
        ? jsonResp({ medical_forms_details: [
          { document_id: 568, document_description: 'אישור', link_pdf: 'l' },
          { document_description: 'הפניה', link_pdf: 'l' },
        ] })
        : undefined;
    };
    const { c, sink } = makeCollector(fakeTransport([details, ...site.routes]));
    await runAll(c, newCtx(), ['doctorCommunications']);
    const problems = (sink as MemorySink).problems;
    expect(problems.map((p) => [p.where, p.kind])).toEqual([['communication-with-doctor/details/2026-04-07_Q4_אישור-הפניה.json', 'shape']]);
  });

  // The site gives some tests a negative request_id; the file name keeps the id as the list has it.
  it('names a test with a negative request_id by that id, sign and all', async () => {
    const site = fakeMaccabi();
    const tests: Route = (req, url) => (req.method === 'POST' && url.pathname.endsWith('/tests')
      ? jsonResp({ tests: [
        { type: 'lab_result', request_id: -68002810, test_name: 'שתן', doc_id: 'D2', execute_date: '2022-04-06T00:00:00' },
        { type: 'lab_result', request_id: 68002810, test_name: 'שתן', doc_id: 'D3', execute_date: '2022-04-06T00:00:00' },
      ] })
      : undefined);
    const { c, sink } = makeCollector(fakeTransport([tests, ...site.routes]));
    await runAll(c, newCtx(), ['testResults']);
    expect([...(sink as MemorySink).files.keys()].filter((k) => k.startsWith('test-results/details/')).sort()).toEqual([
      'test-results/details/2022-04-06_-68002810-lab-result_שתן.json',
      'test-results/details/2022-04-06_68002810-lab-result_שתן.json',
    ]);
  });

  // The site marks a test with no PDF by result_files null, as it does every lab result; an empty list would mean the same.
  it('asks for a test\'s PDF only when the list names one', async () => {
    const site = fakeMaccabi();
    const lab = { type: 'lab_result', test_name: ['מעבדה'], time_stamp: 'T', hash: 'h', execute_date: '2026-02-01T00:00:00' };
    const tests: Route = (req, url) => (req.method === 'POST' && url.pathname.endsWith('/tests')
      ? jsonResp({ tests: [
        { ...lab, request_id: '701', doc_id: 'N1', result_files: null },
        { ...lab, request_id: '702', doc_id: 'E1', result_files: [] },
        { ...lab, request_id: '703', doc_id: 'P1', result_files: [{ result_file: 'r.pdf' }] },
      ] })
      : undefined);
    const { c, sink } = makeCollector(fakeTransport([tests, ...site.routes]));
    await runAll(c, newCtx(), ['testResults']);
    expect(site.calls.filter((x) => x.includes('/pdf/openfile')).map((x) => /data=([^&]+)/.exec(x)?.[1])).toEqual(['P1']);
    expect([...(sink as MemorySink).files.keys()].filter((k) => k.startsWith('test-results/files/'))).toEqual(['test-results/files/2026-02-01_703-lab-result.pdf']);
    expect((sink as MemorySink).problems).toEqual([]);
  });

  it('keeps both of two approvals that differ only in their PDF', async () => {
    const site = fakeMaccabi();
    const same = { approval_date: '2026-03-22T00:00:00', title_name: 'תשובת יועץ', practitioner_full_name: 'ד"ר כהן', timestamp: 't' };
    const approvals: Route = (_r, url) => (url.pathname.endsWith('/approvals')
      ? jsonResp({ approval: [{ ...same, pdf_link: 'ap1.pdf', hash: 'h1' }, { ...same, pdf_link: 'ap2.pdf', hash: 'h2' }] })
      : undefined);
    const { c, sink } = makeCollector(fakeTransport([approvals, ...site.routes]));
    await runAll(c, newCtx(), ['approvals']);
    const files = [...(sink as MemorySink).files.keys()].filter((k) => k.startsWith('approvals/files/'));
    expect(files).toHaveLength(2);
    expect(files[1]).toBe(files[0].replace('_תשובת-יועץ.pdf', '-2_תשובת-יועץ.pdf'));
  });

  // general_question_subject can be the opening of the member's own message, so the forms say it better.
  it('names an inquiry by its forms before its question', async () => {
    const site = fakeMaccabi();
    const details: Route = (_req, url) => (url.pathname.endsWith('/inquiries/Q2/details')
      ? jsonResp({ general_question_subject: 'שלום, תוכלי בבקשה להוסיף', medical_forms_details: [{ document_description: 'הפניה', link_pdf: 'l' }] })
      : undefined);
    const { c, sink } = makeCollector(fakeTransport([details, ...site.routes]));
    await runAll(c, newCtx(), ['doctorCommunications']);
    expect((sink as MemorySink).files.has('communication-with-doctor/details/2026-04-05_Q2_הפניה.json')).toBe(true);
  });

  // Most members have no information pages: an empty list writes no folder, so the export's README
  // says there are none instead of describing pages that are not there.
  it('writes information pages only when there are some', async () => {
    const site = fakeMaccabi();
    const empty = makeCollector(fakeTransport(site.routes));
    expect((await runAll(empty.c, newCtx(), ['infoPages'])).problems).toEqual([]);
    expect([...(empty.sink as MemorySink).files.keys()]).toEqual([]);
    const page = { session_datetime: '2026-03-06T10:00:00', practitioner_name: 'ד"ר ישראלי', display_text: 'דף מידע', url: 'T1', timestamp: '1', hash: 'h' };
    const t = fakeTransport([
      (_req, url) => (url.pathname.endsWith('/tutorials') ? jsonResp({ tutorials: [page] }) : undefined),
      (_req, url) => (url.pathname.includes('/MedicalFileAPI/webapi/mac/v2/') && url.pathname.endsWith('/pdf') ? bytesResp(PDF) : undefined),
      ...site.routes,
    ]);
    const { c, sink } = makeCollector(t);
    expect((await runAll(c, newCtx(), ['infoPages'])).problems).toEqual([]);
    expect([...(sink as MemorySink).files.keys()].map((k) => k.replace(/_[0-9a-f]{8}_/, '_<hash8>_')).sort())
      .toEqual(['info-pages/files/2026-03-06_<hash8>_דף-מידע.pdf', 'info-pages/list.json']);
  });

  it('reports hospital stays answered with a web page as a problem, and writes nothing', async () => {
    const site = fakeMaccabi();
    const logout: HttpResponse = { status: 200, redirected: false, contentType: 'text/html; charset=utf-8', bytes: new TextEncoder().encode('<html>logged out</html>') };
    const t = fakeTransport([(_req, url) => (url.pathname.includes('MailingsFromHospitals') ? logout : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['hospitalStays']);
    expect(s.problems).toEqual([expect.stringMatching(/^hospital-stays\/list\.json PROBLEM: HTTP 200 text\/html.*logged out\?/)]);
    expect([...(sink as MemorySink).files.keys()]).toEqual([]);
  });

  it('decodes the saved-documents service as the windows-1255 it declares, and records that', async () => {
    const { c, sink } = makeCollector(fakeTransport(fakeMaccabi().routes));
    const s = await runAll(c, newCtx(), ['savedDocuments']);
    expect(s.problems).toEqual([]);
    const details = (sink as MemorySink).json('uploads/details/2026-05-01_F1_סיכום-אשפוז.json');
    expect(details.decoded_from).toBe('windows-1255');
    expect(details.data.d[0].DocumentTitle).toBe('סיכום אשפוז');
  });

  it('reports an upload too large to bring back from the tab, without retrying it or ending the session', async () => {
    const site = fakeMaccabi();
    let downloads = 0;
    const big: Route = (_req, url) => {
      if (!url.pathname.includes('PHRDownloadDocument')) return undefined;
      downloads++;
      return { status: 200, redirected: false, contentType: 'application/pdf', bytes: new Uint8Array(), tooLarge: true };
    };
    const { c, sink } = makeCollector(fakeTransport([big, ...site.routes]));
    const s = await runAll(c, newCtx(), ['savedDocuments']);
    // One request per upload (the fake site has two): asking again would only fail the same way.
    expect(downloads).toBe(2);
    expect(s.problems).toEqual([
      expect.stringMatching(/^uploads\/files\/2026-05-01_F1_סיכום-אשפוז\.pdf PROBLEM: too large for the extension/),
      expect.stringMatching(/^uploads\/files\/2026-05-02_F2_סיכום\.pdf PROBLEM: too large for the extension/),
    ]);
    // The upload's details are kept, without a file to point to.
    expect((sink as MemorySink).json('uploads/details/2026-05-01_F1_סיכום-אשפוז.json').files).toBeUndefined();
  });

  it('falls back to windows-1255 for the saved-documents service when the header names no charset', async () => {
    const site = fakeMaccabi();
    const bare: Route = (req, url) => {
      if (!url.pathname.includes('WsPHRManager')) return undefined;
      const r = site.routes.map((route) => route(req, url)).find(Boolean)!;
      return { ...r, contentType: 'application/json' };
    };
    const { c, sink } = makeCollector(fakeTransport([bare, ...site.routes]));
    const s = await runAll(c, newCtx(), ['savedDocuments']);
    expect(s.problems).toEqual([]);
    expect((sink as MemorySink).json('uploads/details/2026-05-01_F1_סיכום-אשפוז.json').data.d[0].DocumentTitle).toBe('סיכום אשפוז');
  });

  it('reports hospital stays in a charset other than the one declared, instead of saving replacement characters', async () => {
    const site = fakeMaccabi();
    const mislabelled = bytesResp(win1255(JSON.stringify({ ReportHospitalizations: [{ NameHospital: 'בית חולים' }], ResultMessage: { Code: 0 } })), 'application/json; charset=utf-8');
    const t = fakeTransport([(_req, url) => (url.pathname.includes('GetMailingsFromHospitals') ? mislabelled : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['hospitalStays']);
    expect(s.problems).toEqual([expect.stringMatching(/^hospital-stays\/list\.json PROBLEM: response is not valid utf-8 \(application\/json; charset=utf-8\)/)]);
    expect([...(sink as MemorySink).files.keys()]).toEqual([]);
  });

  it('reports a discharge letter that is not a PDF, and keeps the stays', async () => {
    const site = fakeMaccabi();
    const page: HttpResponse = { status: 200, redirected: false, contentType: 'text/html; charset=utf-8', bytes: new TextEncoder().encode('<html>error</html>') };
    const t = fakeTransport([(_req, url) => (url.pathname.endsWith('MailingsFromHospitals.aspx') ? page : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['hospitalStays']);
    expect(s.problems).toEqual([expect.stringMatching(/^hospital-stays\/files\/2025-05-10_[0-9a-f]{8}_מרכז-רפואי-לדוגמה\.pdf PROBLEM: PDF download: HTTP 200 text\/html/)]);
    expect([...(sink as MemorySink).files.keys()]).toEqual(['hospital-stays/list.json']);
  });

  it('runs only the named steps and stops at SESSION ENDED', async () => {
    const site = fakeMaccabi();
    let n = 0;
    const redirect: HttpResponse = { status: 0, redirected: true, contentType: '', bytes: new Uint8Array() };
    const t = fakeTransport([(_req, url) => (url.pathname.includes('/visits/') && ++n > 0 ? redirect : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['visits', 'letters']);
    expect(s.stoppedAt).toBe('visits');
    expect(s.problems[0]).toMatch(/^visits PROBLEM: SESSION ENDED/);
    expect([...(sink as MemorySink).files.keys()]).toEqual([]);
  });

  // An ended session answers a legacy request with a followed redirect to the gateway's logout page:
  // a 200 web page, which the step would otherwise file as a bad response and carry on past.
  for (const step of ['hospitalStays', 'savedDocuments', 'purchases'] as const) {
    it(`stops ${step} at SESSION ENDED when a legacy request lands on the logout page`, async () => {
      const site = fakeMaccabi();
      const logout: HttpResponse = {
        status: 200, redirected: false, contentType: 'text/html; charset=utf-8', url: 'https://online.maccabi4u.co.il/my.logout.php3',
        bytes: new TextEncoder().encode('<html>logged out</html>'),
      };
      const t = fakeTransport([(_req, url) => (url.pathname.startsWith('/online/') ? logout : undefined), ...site.routes]);
      const { c, sink } = makeCollector(t);
      const s = await runAll(c, newCtx(), [step]);
      expect(s.stoppedAt).toBe(step);
      expect(s.problems).toEqual([expect.stringMatching(new RegExp('^' + step + ' PROBLEM: SESSION ENDED: redirected to online\\.maccabi4u\\.co\\.il/my\\.logout\\.php3'))]);
      expect([...(sink as MemorySink).files.keys()]).toEqual([]);
    });
  }
});

describe('a file the sink refuses', () => {
  it('is filed as a problem, so the export says it is missing, and its record is not marked whole', async () => {
    const sink = new MemorySink();
    const { c } = makeCollector(fakeTransport(fakeMaccabi().routes), sink);
    expect(await c.save('a//b.json', {})).toBeUndefined();
    expect(await c.saveBin('../c.pdf', PDF)).toBeUndefined();
    expect(sink.problems.map((p) => p.where)).toEqual(['a//b.json', '../c.pdf']);
    expect(sink.problems[0].what).toMatch(/bad path/);
    expect(c.problemCount).toBe(2);
  });
});

describe('problems', () => {
  // A problem is shown in the popup and written into the export, and an error message can quote a request URL.
  it('writes the member id as {mid}', async () => {
    const { c, sink } = makeCollector(fakeTransport([]));
    await c.problem('uploads/' + MID, 'GET /sonline/X/v1/members/0/' + MID + '/pdf failed');
    expect((sink as MemorySink).problems).toEqual([{ where: 'uploads/{mid}', what: 'GET /sonline/X/v1/members/0/{mid}/pdf failed', at: expect.any(String) }]);
    expect(JSON.stringify(c.log)).not.toContain(MID);
  });

  // The export's README reads a missing folder with no problem against it as "nothing on record".
  it('files a failed allergies, appointments or requests request against its folder', async () => {
    const site = fakeMaccabi();
    const t = fakeTransport([(_req, url) => (/\/(sensitivity|future|requests_and_cases)$/.test(url.pathname) ? jsonResp({}, 403) : undefined), ...site.routes]);
    const { c, sink } = makeCollector(t);
    const s = await runAll(c, newCtx(), ['emptySections']);
    expect(s.problems).toEqual([
      'allergies-sensitivity/list.json PROBLEM: HTTP 403',
      'appointments/list.json PROBLEM: HTTP 403',
      'requests-approvals/list.json PROBLEM: HTTP 403',
    ]);
    expect([...(sink as MemorySink).files.keys()]).toEqual([]);
  });

  it('files an allergies answer without a list, and not empty appointments or requests', async () => {
    const site = fakeMaccabi();
    const t = fakeTransport([(_req, url) => (url.pathname.endsWith('/sensitivity') ? jsonResp(undefined, 204) : undefined), ...site.routes]);
    const s = await runAll(makeCollector(t).c, newCtx(), ['emptySections']);
    expect(s.problems).toEqual(['allergies-sensitivity/list.json PROBLEM: HTTP 204, no list']);
  });

  // The rule the whole run rests on: one bad record never ends an export.
  it('files a step that throws as a problem against it, and goes on to the next', async () => {
    // Anything a step does not expect: here, its first progress report throws. (A sink that fails is the one exception,
    // and ends the run: see 'a sink that cannot write'.)
    let thrown = false;
    const progress = () => {
      if (thrown) return;
      thrown = true;
      throw new TypeError('not what the step expected');
    };
    const { c } = makeCollector(fakeTransport(fakeMaccabi().routes), new MemorySink(), undefined, { progress });
    const s = await runAll(c, newCtx(), ['visits', 'letters']);
    expect(s.stoppedAt).toBeUndefined();
    expect(s.problems).toEqual(['visits PROBLEM: not what the step expected']);
    expect(c.log.some(([where]) => where.startsWith('letters/'))).toBe(true);
  });

  it('files a visits list that fails, and a visit whose details carry no summary link', async () => {
    const site = fakeMaccabi();
    const down = fakeTransport([(_req, url) => (url.pathname.endsWith('/visits/history') ? jsonResp({}, 403) : undefined), ...site.routes]);
    expect((await runAll(makeCollector(down).c, newCtx(), ['visits'])).problems).toEqual(['visit-summaries/list.json PROBLEM: HTTP 403']);
    const noLink = fakeTransport([(_req, url) => (url.pathname.endsWith('/visits/A1') ? jsonResp({ text: 'synthetic' }) : undefined), ...site.routes]);
    expect((await runAll(makeCollector(noLink).c, newCtx(), ['visits'])).problems).toEqual([
      expect.stringMatching(/^visit-summaries\/files\/2026-02-01_A1_.*\.pdf PROBLEM: visit details have no visit_summary_pdf_link$/),
    ]);
  });
});

describe('references between files', () => {
  const Q1 = 'communication-with-doctor/details/2026-04-02_Q1_הפניה.json';
  const OLD_VISIT = 'visit-summaries/details/2024-06-01_7001_אורתופדיה.json';

  it('every file a record names is in the export after a full run', async () => {
    const { c, sink } = makeCollector(fakeTransport(fakeMaccabi().routes));
    await runAll(c, newCtx());
    const mem = sink as MemorySink;
    expect(danglingRefs(mem)).toEqual([]);
    // The check sees each kind of reference: take away the file one names, and it says so.
    const cases: [string, string][] = [
      ['referrals/files/2026-03-01_R1_הפניה-לרופא-עור.pdf', Q1], // same_as, in the inquiry's files[]
      [OLD_VISIT, Q1], // visit
      ['visit-summaries/files/2024-06-01_7001_אורתופדיה.pdf', OLD_VISIT], // file, in the visit's files[]
      [Q1, OLD_VISIT], // linked_from
    ];
    for (const [gone, from] of cases) {
      const copy = new MemorySink();
      copy.files = new Map(mem.files);
      copy.files.delete(gone);
      expect(danglingRefs(copy)).toEqual([from + ' -> ' + gone]);
    }
  });

  // One form that answers 404, one inquiry whose details answer 500 (it links a visit), and one
  // linked visit that answers 500: each is filed, and no record points to what was not saved.
  const failing: Route = (_req, url) => {
    if (url.pathname.endsWith('/pdf') && url.searchParams.get('path') === 'f/2.pdf') return jsonResp({}, 404);
    if (url.pathname.endsWith('/inquiries/Q1/details') || url.pathname.endsWith('/visits/7002/')) return jsonResp({}, 500);
    return undefined;
  };

  it('every file a record names is in the export when some requests fail', async () => {
    const { c, sink } = makeCollector(fakeTransport([failing, ...fakeMaccabi().routes]));
    const s = await runAll(c, newCtx());
    const mem = sink as MemorySink;
    expect(danglingRefs(mem)).toEqual([]);
    expect(s.problems).toEqual([
      'communication-with-doctor/details/2026-04-02_Q1_ד״ר-ישראלי.json PROBLEM: HTTP 500',
      'communication-with-doctor/files/2026-04-05_Q2-1_ד״ר-ישראלי.pdf PROBLEM: Maccabi has no PDF for this, and the site cannot open it either (HTTP 404)',
      'communication-with-doctor/details/2026-04-05_Q2_שאלה-לרופא.json PROBLEM: linked visit: HTTP 500',
    ]);
    // The inquiry without details is not saved, and neither is the visit only it would have linked.
    expect([...mem.files.keys()].filter((k) => k.includes('_Q1') || k.includes('_7001_'))).toEqual([]);
    const q2 = mem.json('communication-with-doctor/details/2026-04-05_Q2_שאלה-לרופא.json');
    expect(q2.visit).toBeUndefined();
    expect(q2.files).toEqual([{ file: 'communication-with-doctor/files/2026-04-05_Q2-2_ד״ר-ישראלי.pdf' }]);
  });

  it('every file a record names is still in the export after a resume, and after one that fails', async () => {
    const sink = new MemorySink();
    await runAll(makeCollector(fakeTransport(fakeMaccabi().routes), sink).c, newCtx());
    await runAll(makeCollector(fakeTransport(fakeMaccabi().routes), sink).c, newCtx());
    expect(danglingRefs(sink)).toEqual([]);
    // Now every document and every linked visit fails: what is staged stays, and so do the references to it.
    const broken: Route = (_req, url) => (/\/pdf$|openfile$|\.aspx$|\/visits\/700\d\/$/.test(url.pathname) ? jsonResp({}, 404) : undefined);
    const before = [...sink.files.keys()].sort();
    await runAll(makeCollector(fakeTransport([broken, ...fakeMaccabi().routes]), sink).c, newCtx());
    expect([...sink.files.keys()].sort()).toEqual(before);
    expect(danglingRefs(sink)).toEqual([]);
  });
});

describe('a sink that cannot write', () => {
  /** Staging on a full disk: every file write fails, as IndexedDB's does, while a problem can still be filed. */
  class FullSink extends MemorySink {
    override async putJson(): Promise<never> {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    }
  }

  it('ends the step it is in, where a failed request would only be filed', async () => {
    const { c, sink } = makeCollector(fakeTransport(fakeMaccabi().routes), new FullSink());
    await expect(runStep(c, newCtx(), 'visits')).rejects.toMatchObject({ storageFailed: true, message: /STORAGE FAILED: The quota has been exceeded/ });
    // Not a problem of some record, with the step going on to the next: nothing after it could be kept either.
    expect((sink as MemorySink).problems).toEqual([]);
  });

  it('stops a run at its first step, so no later section is asked for', async () => {
    const site = fakeMaccabi();
    const { c } = makeCollector(fakeTransport(site.routes), new FullSink());
    const { stoppedAt } = await runAll(c, newCtx());
    expect(stoppedAt).toBe(STEP_ORDER[0]);
    expect(site.calls.length).toBe(1);
  });

  it('leaves a path the sink refuses as that file’s problem', async () => {
    const { c, sink } = makeCollector(fakeTransport([]));
    expect(await c.save('../outside.json', {})).toBeUndefined();
    expect((sink as MemorySink).problems).toMatchObject([{ where: '../outside.json', what: /bad path/ }]);
  });
});

describe('a network Maccabi refuses', () => {
  const page = (status = 403): HttpResponse => ({ status, redirected: false, contentType: 'text/html; charset=utf-8', bytes: new TextEncoder().encode('<html>Forbidden</html>') });

  it('stops the run at the second refusal in a row, with no third request', async () => {
    let calls = 0;
    const { c } = makeCollector(fakeTransport([() => (calls++, page())]));
    expect((await c.api('GET', 'X/v1')).status).toBe(403);
    await expect(c.fetchBin('/sonline/x.pdf')).rejects.toMatchObject({ blocked: true, message: /BLOCKED/ });
    expect(calls).toBe(2);
  });

  it('ends the run at the step that meets the second refusal, so the sections after it ask nothing', async () => {
    let calls = 0;
    const { c } = makeCollector(fakeTransport([() => (calls++, page())]));
    // Visits gives up on its refused list after one request; referrals' first request is the second refusal.
    const { stoppedAt } = await runAll(c, newCtx(), ['visits', 'referrals', 'approvals', 'letters']);
    expect(stoppedAt).toBe('referrals');
    expect(calls).toBe(2);
  });

  it('leaves one refused document, or a refusal the API answers itself, to that record', async () => {
    let n = 0;
    const { c } = makeCollector(fakeTransport([() => (++n % 2 ? page() : jsonResp({ ok: true }))]));
    for (let i = 0; i < 6; i++) await c.api('GET', 'X/v1'); // refused, answered, refused, ... never two in a row
    const json = makeCollector(fakeTransport([() => jsonResp({ message: 'no' }, 403)])).c;
    for (let i = 0; i < 4; i++) expect((await json.api('GET', 'X/v1')).status).toBe(403);
  });

  it('counts the legacy pages’ refusals too', async () => {
    const { c } = makeCollector(fakeTransport([() => page()]));
    await c.legacy('/online/a', 'POST', {});
    await expect(c.legacy('/online/b', 'POST', {})).rejects.toMatchObject({ blocked: true });
  });
});
