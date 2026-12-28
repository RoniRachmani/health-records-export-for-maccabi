import { describe, expect, it } from 'vitest';
import { checkThresholds, DEFAULT_URL, formatReport, parseArgs, redactKey, summarizePsi } from '../scripts/psi.mjs';

const sampleRaw = {
  loadingExperience: { metrics: {} },
  originLoadingExperience: {
    overall_category: 'FAST',
    origin_fallback: true,
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: { percentile: 1200, category: 'FAST' },
    },
  },
  lighthouseResult: {
    requestedUrl: DEFAULT_URL,
    finalDisplayedUrl: DEFAULT_URL,
    fetchTime: '2026-12-28T10:46:09.840Z',
    lighthouseVersion: '13.9.0',
    categories: {
      performance: { score: 0.994, auditRefs: [{ id: 'unminified-css' }, { id: 'first-contentful-paint' }] },
      accessibility: { score: 1, auditRefs: [] },
      'best-practices': { score: 1, auditRefs: [] },
      seo: { score: 1, auditRefs: [] },
    },
    audits: {
      'first-contentful-paint': { title: 'First Contentful Paint', displayValue: '1.2 s', numericValue: 1202, score: 0.99 },
      'largest-contentful-paint': { title: 'Largest Contentful Paint', displayValue: '1.2 s', numericValue: 1202, score: 1 },
      'total-blocking-time': { title: 'Total Blocking Time', displayValue: '0 ms', numericValue: 0, score: 1 },
      'cumulative-layout-shift': { title: 'Cumulative Layout Shift', displayValue: '0', numericValue: 0, score: 1 },
      'speed-index': { title: 'Speed Index', displayValue: '1.4 s', numericValue: 1366, score: 1 },
      'unminified-css': {
        title: 'Minify CSS',
        score: 0,
        displayValue: 'Est savings of 10 KiB',
        details: { overallSavingsMs: 150, overallSavingsBytes: 10265 },
        metricSavings: { LCP: 150, FCP: 150 },
      },
      'passing-audit': { title: 'Passing', score: 1 },
    },
  },
};

describe('scripts/psi.mjs', () => {
  it('parses CLI options and validates values', () => {
    expect(parseArgs([])).toEqual({
      url: DEFAULT_URL,
      strategies: ['mobile', 'desktop'],
      json: false,
      min: null,
      help: false,
    });
    expect(parseArgs(['--url', 'https://example.com/', '--strategy', 'mobile', '--json', '--min', '95'])).toEqual({
      url: 'https://example.com/',
      strategies: ['mobile'],
      json: true,
      min: 95,
      help: false,
    });
    expect(() => parseArgs(['--strategy', 'tablet'])).toThrow(/--strategy/);
    expect(() => parseArgs(['--min', '101'])).toThrow(/--min/);
    expect(() => parseArgs(['--unknown'])).toThrow(/unknown option/);
  });

  it('summarizes scores, metrics, CrUX and non-passing audits', () => {
    const summary = summarizePsi(sampleRaw);
    expect(summary.scores).toEqual({
      performance: 99,
      accessibility: 100,
      'best-practices': 100,
      seo: 100,
    });
    expect(summary.metrics['first-contentful-paint'].displayValue).toBe('1.2 s');
    expect(summary.crux.url).toBeNull();
    expect(summary.crux.origin?.overallCategory).toBe('FAST');
    expect(summary.nonPassing).toHaveLength(1);
    expect(summary.nonPassing[0]).toMatchObject({
      id: 'unminified-css',
      categories: ['performance'],
      savingsMs: 150,
      savingsBytes: 10265,
    });
  });

  it('checks score thresholds and formats a readable report', () => {
    const summary = summarizePsi(sampleRaw);
    expect(checkThresholds({ mobile: summary }, 99)).toEqual([]);
    expect(checkThresholds({ mobile: summary }, 100)).toEqual(['mobile performance: 99 < 100']);

    const report = formatReport({ mobile: summary });
    expect(report).toContain('performance     mobile=99');
    expect(report).toContain('Minify CSS (unminified-css, score=0)');
    expect(report).toContain('FAST');
  });

  it('redacts the API key from error strings', () => {
    expect(redactKey('failed url?key=secret-123&other=1', 'secret-123')).toBe('failed url?key=[REDACTED]&other=1');
    expect(redactKey('no key here', undefined)).toBe('no key here');
  });
});
