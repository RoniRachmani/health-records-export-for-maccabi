import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { pdfPageCount } from '../src/extension/shared/pdfPages';

const bytes = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

describe('pdfPageCount', () => {
  it('reads the root page tree of a plain PDF, not a branch of it', () => {
    const pdf = bytes(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 7 >>\nendobj\n' +
      '3 0 obj\n<< /Count 4 /Type /Pages /Parent 2 0 R /Kids [] >>\nendobj\n%%EOF\n',
    );
    expect(pdfPageCount(pdf)).toBe(7);
  });

  it('reads a page tree kept in a compressed object stream, as the medical file keeps it', () => {
    const inner = bytes('2 0 3 40 << /Type /Pages /Kids [5 0 R] /Count 215 >> << /Type /Pages /Count 1 /Parent 2 0 R >>');
    // A stream whose deflated bytes end in a line feed, before the line end that precedes `endstream`.
    for (const eol of ['\n', '\r\n']) {
      const pdf = join(
        bytes('%PDF-1.5\n9 0 obj\n<< /Type /ObjStm /N 2 /First 8 /Filter /FlateDecode >>\nstream' + eol),
        zlibSync(inner), bytes(eol + 'endstream\nendobj\n%%EOF\n'),
      );
      expect(pdfPageCount(pdf)).toBe(215);
    }
  });

  it('gives null for what it cannot read, and does not throw', () => {
    expect(pdfPageCount(bytes('not a pdf'))).toBeNull();
    expect(pdfPageCount(bytes('%PDF-1.5\n<< /Type /ObjStm >>\nstream\n\x00\x01garbage\nendstream\n'))).toBeNull();
    expect(pdfPageCount(bytes('%PDF-1.5\n<< /Type /ObjStm >>\nstream\n'))).toBeNull();
  });
});
