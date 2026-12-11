/* A made-up member with lists the size of a real account's (22 test results, 73 lab histories, 33 referrals),
   for showing the export: HREM_FAKE_SITE=1 npm run export runs against it (scripts/cli-core.mjs loadFakeSite).
   It answers the list requests with more records and leaves the rest to fakeMaccabi, whose shapes it copies, so
   every record is synthetic and the tests' own fake site is unchanged. Not a test: no test reads it but the
   export's end-to-end run. */
import { bytesResp, fakeMaccabi, jsonResp, MID, pdfOf, type Route } from './fakes';

export { fakeSession, fakeTransport } from './fakes';

const api = (path: string) => '/sonline/' + path.split('/')[0] + '/webapi/mac/' + path.split('/').slice(1).join('/').replace('{mid}', MID);

/** n dates, newest first, a few weeks apart from late 2026 back. */
function dates(n: number, stepDays: number): string[] {
  const start = Date.UTC(2026, 10, 20);
  return Array.from({ length: n }, (_, i) => new Date(start - i * stepDays * 86_400_000).toISOString().slice(0, 10));
}

const LABS = ['ספירת דם', 'כימיה בדם', 'שומנים בדם', 'תפקודי בלוטת התריס', 'שתן כללית', 'המוגלובין מסוכרר', 'ויטמינים', 'ברזל ופריטין',
  'תפקודי כבד', 'תפקודי כליה', 'קרישת דם', 'אלקטרוליטים', 'ספירת דם', 'כימיה בדם', 'שומנים בדם', 'שתן כללית', 'ויטמינים', 'ספירת דם'];
/** 73 made-up measurement codes; each lab test reports 14 of them, so together they cover all 73. */
const MEASURES = Array.from({ length: 73 }, (_, i) => ({ test_id: 'M' + String(i + 1).padStart(3, '0'), test_desc: 'מדד ' + (i + 1) }));
const SPECIALTIES = ['רפואת משפחה', 'קרדיולוגיה', 'עור', 'אורתופדיה', 'עיניים', 'אף אוזן גרון', 'גסטרו', 'נוירולוגיה', 'רפואת משפחה', 'אורולוגיה'];
const REFERRALS = ['הפניה לבדיקות מעבדה', 'הפניה לרופא עור', 'התייעצות מומחה', 'הפניה לאולטרסאונד', 'הפניה לצילום', 'הפניה לפיזיותרפיה'];

export function demoMaccabi(): { routes: Route[] } {
  const testDates = dates(22, 70);
  const tests = testDates.map((d, i) => i < 18
    ? { type: 'lab_result', member_id: MID, request_id: String(70100 + i), test_name: [LABS[i]], test_category: [], doc_id: 'DL' + i, time_stamp: 'T', hash: 'h', result_files: [{ result_file: 'r.pdf' }], execute_date: d + 'T00:00:00' }
    : i < 20
      ? { type: 'imaging_result', request_id: 'IM' + i, test_name: ['אולטרסאונד'], test_category: [], procedures: [{ test_name: 'אולטרסאונד בטן', test_id: '9' }], doc_id: 'DI' + i, time_stamp: 'T', hash: 'h', result_files: [{ result_file: 'r.pdf' }], execute_date: d + 'T00:00:00' }
      : { type: 'external_test_result', request_id: 'EX' + i, test_name: ['צילום חזה'], test_category: ['צילום'], doc_id: 'DE' + i, time_stamp: 'T', hash: 'h', result_files: [{ result_file: 'r.pdf' }], execute_date: d + 'T00:00:00' });
  const visitDates = dates(10, 45);
  const visits = visitDates.map((d, i) => ({ appointment_id: 'V' + (500 + i), appointment_date: d + 'T09:30:00', has_summery_file: true, service_name: SPECIALTIES[i], service_provider_name: 'ד"ר לדוגמה' }));
  const referrals = dates(33, 20).map((d, i) => ({ pdf_link: 'ref%2F' + i + '.pdf', referral_date: d, referral_id: 'RF' + i, title_name: REFERRALS[i % REFERRALS.length], timestamp: 't', hash: 'h' }));
  const approvals = dates(6, 120).map((d, i) => ({ pdf_link: 'apr' + i + '.pdf', approval_date: d, title_name: 'אישור טיפול ' + (i + 1), timestamp: 't', hash: 'h' }));
  const vaccineGroups = ['שפעת', 'קורונה', 'טטנוס', 'צהבת', 'חצבת', 'דלקת ריאות'].map((name, i) => ({ vaccine_group_code: 20 + i, vaccine_group_name: name }));
  const prescriptions = dates(12, 30).map((d, i) => ({ file_link: 'rxd/' + i + '.pdf', from_date: d + 'T00:00:00', prescription_number: String(800 + i), drug_name: ['אקמול 500', 'נורופן', 'אומפרזול 20', 'סימבסטטין 10'][i % 4], doc_id: 'rx' + i, timestamp: 't', hash: 'h' }));

  const table: [string, string | RegExp, Route][] = [
    ['POST', api('TestResultsAPI/v1/members/0/{mid}/tests'), () => jsonResp({ tests })],
    ['POST', api('TestResultsAPI/v1/members/0/{mid}/getresultsbyid'), (req) => {
      const i = Number(JSON.parse(String(req.body)).request_id) - 70100;
      const lab = i >= 0 && i < 18;
      const values = lab ? Array.from({ length: 14 }, (_, k) => ({ ...MEASURES[(i * 4 + k) % 73], lab_date: testDates[i] })) : [];
      return jsonResp({ results: [{ group_values: values }], hash: 'h' + i });
    }],
    ['POST', api('AppointmentOrderAPI/v1/members/0/{mid}/visits/history'), () => jsonResp({ results: visits })],
    ['GET', new RegExp('^' + api('AppointmentOrderAPI/v1/members/0/{mid}/visits/') + 'V\\d+$'), (_r, url) =>
      jsonResp({ visit_summary_pdf_link: 'vs/' + url.pathname.split('/').pop() + '.pdf', timestamp: 'TS', hash: 'HH' })],
    ['GET', api('MedicalFileAPI/v1/members/0/{mid}/referrals'), () => jsonResp({ referrals })],
    ['GET', api('MedicalFileAPI/v1/members/0/{mid}/approvals'), () => jsonResp({ approval: approvals })],
    ['GET', api('MedicalFileAPI/v1/members/0/{mid}/vaccinations_grouped'), () => jsonResp({ timeline: vaccineGroups })],
    ['POST', api('MedicalFileAPI/v1/members/0/{mid}/prescriptions'), () => jsonResp({ results: prescriptions })],
    ['GET', api('MedicalFileAPI/v1/members/0/{mid}/pdf'), (_r, url) => bytesResp(pdfOf('demo ' + url.searchParams.get('path')))],
  ];
  const demo: Route = (req, url) => {
    const hit = table.find(([m, p]) => m === req.method && (typeof p === 'string' ? p === url.pathname : p.test(url.pathname)));
    return hit ? hit[2](req, url) : undefined;
  };
  return { routes: [demo, ...fakeMaccabi().routes] };
}
