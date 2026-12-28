// Runs Google PageSpeed Insights API v5 (runPagespeed) on the landing page for mobile and desktop across all four
// categories (performance, accessibility, best-practices, seo).
//
// Reads PSI_API_KEY from the environment (injected in memory via `op run --env-file=.env.tpl` by `npm run psi`);
// never prints, logs or saves the key to disk.
//
// Usage:
//   npm run psi                                  # mobile + desktop on https://maccabi.ronirachmani.com/
//   npm run psi -- --url https://example.com/    # another URL
//   npm run psi -- --strategy mobile             # mobile | desktop | both
//   npm run psi -- --json                        # machine-readable JSON
//   npm run psi -- --min 95                      # exit 2 if any category score is below 95
import { pathToFileURL } from 'node:url';

export const DEFAULT_URL = 'https://maccabi.ronirachmani.com/';
export const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
export const CATEGORIES = /** @type {const} */ (['performance', 'accessibility', 'best-practices', 'seo']);
export const METRIC_IDS = /** @type {const} */ ([
  'first-contentful-paint',
  'largest-contentful-paint',
  'total-blocking-time',
  'cumulative-layout-shift',
  'speed-index',
  'interactive',
  'server-response-time',
]);

/**
 * @typedef {{
 *   url: string;
 *   strategies: ('mobile' | 'desktop')[];
 *   json: boolean;
 *   min: number | null;
 *   help: boolean;
 * }} CliOptions
 */

/**
 * Parses CLI arguments for `scripts/psi.mjs`.
 * @param {string[]} argv
 * @returns {CliOptions}
 */
export function parseArgs(argv) {
  /** @type {CliOptions} */
  const opts = {
    url: DEFAULT_URL,
    strategies: ['mobile', 'desktop'],
    json: false,
    min: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      opts.help = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--url') {
      const next = argv[++i];
      if (!next) throw new Error('--url requires a value');
      opts.url = next;
    } else if (a === '--strategy') {
      const next = argv[++i];
      if (next === 'mobile' || next === 'desktop') opts.strategies = [next];
      else if (next === 'both') opts.strategies = ['mobile', 'desktop'];
      else throw new Error(`--strategy must be mobile, desktop or both (got ${next ?? 'nothing'})`);
    } else if (a === '--min') {
      const next = argv[++i];
      const n = Number(next);
      if (!next || !Number.isFinite(n) || n < 0 || n > 100) {
        throw new Error(`--min must be a number between 0 and 100 (got ${next ?? 'nothing'})`);
      }
      opts.min = n;
    } else {
      throw new Error(`unknown option: ${a}`);
    }
  }
  return opts;
}

/**
 * Replaces any occurrence of the API key with [REDACTED].
 * @param {string} text
 * @param {string | undefined} apiKey
 * @returns {string}
 */
export function redactKey(text, apiKey) {
  return apiKey ? text.replaceAll(apiKey, '[REDACTED]') : text;
}

/**
 * @param {any} exp
 */
function extractCrux(exp) {
  if (!exp || !exp.metrics || Object.keys(exp.metrics).length === 0) return null;
  /** @type {Record<string, { percentile: number | null; category: string | null }>} */
  const metrics = {};
  for (const [k, v] of Object.entries(exp.metrics)) {
    const m = /** @type {any} */ (v);
    metrics[k] = {
      percentile: typeof m?.percentile === 'number' ? m.percentile : null,
      category: typeof m?.category === 'string' ? m.category : null,
    };
  }
  return {
    overallCategory: typeof exp.overall_category === 'string' ? exp.overall_category : null,
    originFallback: Boolean(exp.origin_fallback),
    metrics,
  };
}

/**
 * Extracts scores, Core Web Vitals, CrUX status, and non-passing audits from a PSI v5 response.
 * @param {any} data
 */
export function summarizePsi(data) {
  const lh = data?.lighthouseResult ?? {};
  const cats = lh.categories ?? {};
  const audits = lh.audits ?? {};

  /** @type {Record<string, number | null>} */
  const scores = {};
  for (const catId of CATEGORIES) {
    const raw = cats[catId]?.score;
    scores[catId] = typeof raw === 'number' ? Math.round(raw * 100) : null;
  }

  /** @type {Record<string, { title: string; displayValue: string | null; numericValue: number | null; score: number | null }>} */
  const metrics = {};
  for (const mid of METRIC_IDS) {
    const a = audits[mid];
    if (a) {
      metrics[mid] = {
        title: a.title ?? mid,
        displayValue: a.displayValue ?? null,
        numericValue: typeof a.numericValue === 'number' ? a.numericValue : null,
        score: typeof a.score === 'number' ? a.score : null,
      };
    }
  }

  /** @type {Record<string, string[]>} */
  const auditToCats = {};
  for (const [catId, cat] of Object.entries(cats)) {
    for (const ref of /** @type {any} */ (cat)?.auditRefs ?? []) {
      if (!ref?.id) continue;
      (auditToCats[ref.id] ??= []).push(catId);
    }
  }

  const metricSet = new Set(/** @type {readonly string[]} */ (METRIC_IDS));
  /** @type {Array<{ id: string; title: string; categories: string[]; score: number | null; displayValue: string | null; savingsMs: number | null; savingsBytes: number | null; metricSavings: Record<string, number> | null }>} */
  const nonPassing = [];

  for (const [aid, raw] of Object.entries(audits)) {
    if (metricSet.has(aid)) continue;
    const a = /** @type {any} */ (raw);
    const score = typeof a?.score === 'number' ? a.score : null;
    const details = a?.details ?? {};
    const savingsMs = typeof details.overallSavingsMs === 'number' ? details.overallSavingsMs : null;
    const savingsBytes = typeof details.overallSavingsBytes === 'number' ? details.overallSavingsBytes : null;
    const metricSavings = a?.metricSavings && typeof a.metricSavings === 'object' ? a.metricSavings : null;
    const hasSavings =
      (savingsMs !== null && savingsMs > 0) ||
      (savingsBytes !== null && savingsBytes > 0) ||
      (metricSavings !== null && Object.values(metricSavings).some((v) => typeof v === 'number' && v > 0));

    if ((score !== null && score < 1) || hasSavings) {
      nonPassing.push({
        id: aid,
        title: a.title ?? aid,
        categories: auditToCats[aid] ?? [],
        score,
        displayValue: a.displayValue ?? null,
        savingsMs,
        savingsBytes,
        metricSavings,
      });
    }
  }

  return {
    requestedUrl: lh.requestedUrl ?? null,
    finalDisplayedUrl: lh.finalDisplayedUrl ?? null,
    fetchTime: lh.fetchTime ?? null,
    lighthouseVersion: lh.lighthouseVersion ?? null,
    scores,
    metrics,
    crux: {
      url: extractCrux(data?.loadingExperience),
      origin: extractCrux(data?.originLoadingExperience),
    },
    nonPassing,
  };
}

/**
 * Returns any strategy/category pairs whose score falls below `min`.
 * @param {Record<string, ReturnType<typeof summarizePsi>>} results
 * @param {number} min
 * @returns {string[]}
 */
export function checkThresholds(results, min) {
  /** @type {string[]} */
  const failures = [];
  for (const [strategy, summary] of Object.entries(results)) {
    for (const [cat, score] of Object.entries(summary.scores)) {
      if (score === null || score < min) {
        failures.push(`${strategy} ${cat}: ${score ?? 'n/a'} < ${min}`);
      }
    }
  }
  return failures;
}

/**
 * Formats summarized PSI results as a human-readable terminal report.
 * @param {Record<string, ReturnType<typeof summarizePsi>>} results
 * @returns {string}
 */
export function formatReport(results) {
  const strategies = Object.keys(results);
  const first = results[strategies[0]];
  const lines = [
    `PageSpeed Insights: ${first?.finalDisplayedUrl ?? first?.requestedUrl ?? DEFAULT_URL}`,
    `Lighthouse ${first?.lighthouseVersion ?? 'unknown'} · ${first?.fetchTime ?? ''}`.trim(),
    '',
    'Scores (0-100):',
  ];
  for (const cat of CATEGORIES) {
    const vals = strategies.map((s) => `${s}=${results[s].scores[cat] ?? 'n/a'}`).join('  ');
    lines.push(`  ${cat.padEnd(15)} ${vals}`);
  }
  lines.push('', 'Core Web Vitals & lab metrics:');
  for (const mid of METRIC_IDS) {
    const vals = strategies.map((s) => `${s}=${results[s].metrics[mid]?.displayValue ?? 'n/a'}`).join('  ');
    lines.push(`  ${mid.padEnd(25)} ${vals}`);
  }
  lines.push('', 'CrUX field data:');
  for (const s of strategies) {
    const c = results[s].crux;
    const status = c.url?.overallCategory ?? c.origin?.overallCategory ?? 'no data';
    lines.push(`  ${s.padEnd(10)} ${status}`);
  }
  for (const s of strategies) {
    const items = results[s].nonPassing;
    lines.push('', `Non-passing audits & opportunities (${s}: ${items.length}):`);
    if (items.length === 0) {
      lines.push('  none');
    } else {
      for (const item of items) {
        const cats = item.categories.length ? `[${item.categories.join(',')}] ` : '';
        const val = item.displayValue ? ` — ${item.displayValue}` : '';
        lines.push(`  - ${cats}${item.title} (${item.id}, score=${item.score ?? 'n/a'})${val}`);
      }
    }
  }
  return lines.join('\n');
}

/**
 * Fetches one strategy from the PSI v5 API.
 * @param {string} targetUrl
 * @param {'mobile' | 'desktop'} strategy
 * @param {string} apiKey
 */
async function fetchPsi(targetUrl, strategy, apiKey) {
  const url = new URL(ENDPOINT);
  url.searchParams.set('url', targetUrl);
  url.searchParams.set('strategy', strategy);
  for (const cat of CATEGORIES) url.searchParams.append('category', cat);
  url.searchParams.set('key', apiKey);

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const body = redactKey(await res.text(), apiKey);
    throw new Error(`HTTP ${res.status} for ${strategy}: ${body}`);
  }
  return res.json();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: npm run psi -- [--url <url>] [--strategy mobile|desktop|both] [--json] [--min <0-100>]',
    );
    return;
  }
  const apiKey = process.env.PSI_API_KEY;
  if (!apiKey) {
    console.error('PSI_API_KEY is not set. Run through `npm run psi` (uses `op run --env-file=.env.tpl`).');
    process.exit(1);
  }
  const entries = await Promise.all(
    opts.strategies.map(async (s) => /** @type {const} */ ([s, summarizePsi(await fetchPsi(opts.url, s, apiKey))])),
  );
  /** @type {Record<string, ReturnType<typeof summarizePsi>>} */
  const results = Object.fromEntries(entries);

  if (opts.json) console.log(JSON.stringify(results, null, 2));
  else console.log(formatReport(results));

  if (opts.min !== null) {
    const failures = checkThresholds(results, opts.min);
    if (failures.length > 0) {
      console.error(`\nBelow --min ${opts.min}:\n  ${failures.join('\n  ')}`);
      process.exit(2);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(redactKey(err instanceof Error ? err.message : String(err), process.env.PSI_API_KEY));
    process.exit(1);
  });
}
