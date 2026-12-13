import type { Json } from './types';

/* Two responses are "the same record" when they match after dropping
   per-session signature fields and ignoring list order. Nothing here reads a clock: a value
   counted from today is dropped, not recomputed, so it does not matter which zone Maccabi
   counts in (Israel time, as seen live: a letter turned "yesterday" at midnight in Israel). */

// Values that are re-signed or re-stamped on every fetch. Keys, at any depth.
// last_visit is the member's last visit to the site: the sign-in that fetched it.
// days_for_prescription_purchase counts down to a prescription's to_date from today.
const VOLATILE_KEYS = new Set([
  'fetched_at', 'hash', 'timestamp', 'time_stamp', 't', 'corona_hash', 'corona_t',
  'url', 'searchQueryId', 'token', 'link_pdf', 'file_name_title', 'last_visit',
  'days_for_prescription_purchase',
]);

// Every *link field seen so far (link, pdf_link, file_link, ...) is a per-session signed path.
// A provider_id string (visit history, the doctor list) is encrypted anew for every session;
// the appointments' numeric provider_id is a real id. So is a doc_id anywhere but the doctor
// list's order_visit_details, where it is the same kind of ciphertext. A letter's item_date is
// a label relative to today (היום, אתמול) whenever original_item_date beside it holds the date.
function isVolatile(key: string, obj: Record<string, Json>, parent: string): boolean {
  return VOLATILE_KEYS.has(key) || key.endsWith('link') ||
    (key === 'provider_id' && typeof obj[key] === 'string') ||
    (key === 'doc_id' && parent === 'order_visit_details') ||
    (key === 'item_date' && obj.original_item_date != null);
}

// The doctor-change date carries the fetch's time of day; only its date is content.
function contentOf(key: string, value: Json): Json {
  return key === 'next_possible_assign_date' && typeof value === 'string' ? value.slice(0, 10) : value;
}

function stripVolatile(o: Json, parent = ''): Json {
  if (Array.isArray(o)) return o.map((v) => stripVolatile(v, parent));
  if (o && typeof o === 'object') {
    const out: Record<string, Json> = {};
    for (const k of Object.keys(o)) if (!isVolatile(k, o, parent)) out[k] = stripVolatile(contentOf(k, o[k]), k);
    return out;
  }
  return o;
}

/** JSON with sorted keys. */
function stable(o: Json): string {
  if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
  if (o && typeof o === 'object') {
    return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
  }
  return JSON.stringify(o) ?? 'null';
}

// The portal does not return lists in a stable order; order is not content.
function sortedLists(o: Json): Json {
  if (Array.isArray(o)) {
    return o.map(sortedLists).map((v) => [stable(v), v] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map((p) => p[1]);
  }
  if (o && typeof o === 'object') {
    const out: Record<string, Json> = {};
    for (const k of Object.keys(o)) out[k] = sortedLists(o[k]);
    return out;
  }
  return o;
}

export function canon(o: Json): string {
  return stable(sortedLists(stripVolatile(o)));
}
