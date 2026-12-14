import { inflateSync } from 'fflate';

/** One byte to one character, so a regular expression can read a PDF's dictionaries. */
function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

/** Each page-tree node's /Count in this text: the root's is the largest, the whole document's. */
function pageCounts(text: string): number[] {
  const counts: number[] = [];
  for (const m of text.matchAll(/\/Type\s*\/Pages\b/g)) {
    const at = m.index ?? 0;
    const dict = text.slice(text.lastIndexOf('<<', at), text.indexOf('>>', at));
    const count = /\/Count\s+(\d+)/.exec(dict);
    if (count) counts.push(Number(count[1]));
  }
  return counts;
}

/**
 * The number of pages in a PDF, or null when it cannot be read. The medical file keeps its page tree in
 * compressed object streams (PDF 1.5), so each `/ObjStm` is inflated and read as well as the file itself.
 * Only for the README to say how long the file is: nothing here is a PDF parser, and nothing fails on a
 * file it does not understand.
 */
export function pdfPageCount(bytes: Uint8Array): number | null {
  const raw = latin1(bytes);
  const counts = pageCounts(raw);
  for (const m of raw.matchAll(/\/Type\s*\/ObjStm\b/g)) {
    let start = raw.indexOf('stream', m.index ?? 0);
    if (start < 0) continue;
    start += 'stream'.length;
    if (raw.startsWith('\r\n', start)) start += 2;
    else if (raw[start] === '\n' || raw[start] === '\r') start += 1;
    const end = raw.indexOf('endstream', start);
    if (end < 0) continue;
    try {
      // Past zlib's two-byte header, the raw deflate stream ends itself: the checksum and the line end
      // before `endstream` are left unread.
      counts.push(...pageCounts(latin1(inflateSync(bytes.subarray(start + 2, end)))));
    } catch {
      // A stream that is not Flate, or is damaged: its pages are counted elsewhere or not at all.
    }
  }
  return counts.length ? Math.max(...counts) : null;
}
