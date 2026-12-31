// The landing page's Markdown copy, for AI agents: `node scripts/site-markdown.mjs` writes site/index.md from
// site/index.html. repoRules.test.ts fails while the committed copy differs from what this makes, so edit the page and
// run this, never the copy. site/llms.txt, which points to it, is written by hand.
//
// It says what the page says, in the page's order. Left out: what a screen reader skips too (aria-hidden), the controls
// (the bar, the tabs' buttons), the chart legends, and the visit counter with the footer line about it, since the copy
// loads nothing. A picture becomes its label, and a column drawn only as bars is dropped.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://maccabi.ronirachmani.com/';

const SKIP =
  '[aria-hidden="true"], script, style, meta, link, img, input, nav, .skip, .tab-list, .hos-tabs, .browserwin, .legend, .ends-axis, .hos-select, .first-hint';
const BLOCKS = 'p, div, ul, ol, table, figure, section, article, aside, header, footer, main, details, h1, h2, h3, svg';
/** A small card, a label over its value: one line of a list. */
const TILE = '.tile3, .hos-tiles > .hos-card, .act > div';

/** @param {string} s */
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
/** @param {string} s */
const escape = (s) => s.replace(/[\\*[\]<`]/g, '\\$&');

/** A link as the copy needs it: whole, and without the page's own campaign tags. @param {string} href */
function link(href) {
  const url = new URL(href, SITE);
  for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key);
  return url.href;
}

/** An element's text on one line, with its links, bold and code. @param {any} el @returns {string} */
function inline(el) {
  let out = '';
  let afterElement = false;
  for (const node of el.childNodes) {
    if (node.nodeType === 3) {
      out += escape(node.data);
      afterElement = false;
      continue;
    }
    if (node.nodeType !== 1 || node.matches(SKIP)) continue;
    const text = inlineElement(node);
    if (!text.trim()) continue;
    // Two elements the page sets apart by layout alone need something between them; a path's parts do not.
    if (afterElement && !/\s$/.test(out) && !/^\s/.test(text) && !el.matches('.fw-path, .fw-stem')) out += ' · ';
    out += text;
    afterElement = true;
  }
  return out;
}

/** @param {any} el @returns {string} */
function inlineElement(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'svg') return escape(el.getAttribute('aria-label') ?? '');
  if (tag === 'code') return '`' + tidy(el.textContent) + '`';
  const text = inline(el);
  const words = tidy(text);
  if (!words) return '';
  if (tag === 'a') return `[${words}](${link(el.getAttribute('href'))})`;
  if (el.matches('.tag')) return `(${words})`;
  if (el.matches('.dr-k small')) return ': ' + words;
  if (el.matches('.watch small')) return ` (${words})`;
  if (/^(b|strong|h3)$/.test(tag)) {
    // A bold lead-in the page puts on a line of its own.
    const next = el.nextSibling?.nodeType === 3 ? el.nextSibling.data : '';
    return /^\p{Lu}/u.test(next) ? `**${words}.** ` : `**${words}**` + (/^[\p{L}\d]/u.test(next) ? ' ' : '');
  }
  return text;
}

/** @param {any} table @returns {string} */
function table(table) {
  /** @type {string[][]} */
  const rows = [...table.querySelectorAll('tr')].map((tr) =>
    [...tr.children].map((cell) => tidy(inline(cell)).replace(/\|/g, '\\|')));
  const [head, ...body] = rows;
  const kept = head.map((_, i) => body.some((row) => row[i]));
  const line = (/** @type {string[]} */ row) => `| ${row.filter((_, i) => kept[i]).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...body.map(line)].join('\n');
}

/** @param {any} list @returns {string} */
function list(list) {
  const ordered = list.tagName === 'OL';
  return [...list.children]
    .filter((li) => !li.matches(SKIP))
    .map((li, i) => (li.matches('.fw-in') ? '  ' : '') + (ordered ? `${i + 1}. ` : '- ') + item(li))
    .join('\n');
}

/** One list item: a heading in it leads its text. @param {any} li @returns {string} */
function item(li) {
  const heading = li.querySelector('h3');
  if (!heading) return tidy(inline(li));
  return `**${tidy(inline(heading))}:** ` + [...li.querySelectorAll('p')].map((p) => tidy(inline(p))).join(' ');
}

/** What the page's tab button for this panel says. @param {any} panel */
function tabName(panel) {
  const id = panel.id.replace(/^p-/, 'uc-').replace(/^hp-/, 'hos-');
  return tidy(panel.ownerDocument.querySelector(`label[for="${id}"]:not(.s-prev):not(.s-next)`).textContent);
}

/** An element as Markdown blocks. @param {any} el @returns {string[]} */
function blocks(el) {
  const tag = el.tagName.toLowerCase();
  if (el.matches(SKIP) || el.querySelector(':scope > img.count')) return [];
  const label = el.getAttribute('aria-label');
  if (tag === 'svg' || el.matches('[role="img"], .page-mini')) return label ? [escape(label) + (/[.!?]$/.test(label) ? '' : '.')] : [];
  if (/^h[1-3]$/.test(tag)) return ['#'.repeat(Number(tag[1])) + ' ' + tidy(inline(el))];
  if (el.matches('.hos-h')) return ['#### ' + tidy(inline(el))];
  if (el.matches('.asked, .msg.you')) return ['**You ask:** ' + tidy(inline(el))];
  if (el.matches('.label')) return [`**${tidy(inline(el))}**`];
  if (el.matches(TILE)) {
    const [name, ...rest] = [...el.querySelectorAll('p')].map((p) => tidy(inline(p)));
    return [`- **${name}:** ${rest.join('. ')}`];
  }
  if (tag === 'a') return [inlineElement(el)];
  if (tag === 'ul' || tag === 'ol') return [list(el)];
  if (tag === 'table') return [table(el)];
  if (tag === 'details') return ['### ' + tidy(inline(el.querySelector('summary'))), ...[...el.querySelectorAll('p')].flatMap(blocks)];

  /** @type {string[]} */
  const out = [];
  if (el.matches('.panel, .hos-panel')) out.push('### ' + tabName(el));
  if (tag === 'figure' && label) out.push(`*${escape(label)}:*`);
  if (![...el.children].some((child) => child.matches(BLOCKS) && !child.matches(SKIP))) {
    const text = tidy(inline(el));
    return text ? [...out, text] : out;
  }
  // The one section whose picture comes before its heading: the heading leads here.
  const children = el.matches('.feature.check') ? [...el.children].reverse() : [...el.children];
  for (const child of children) {
    for (const block of blocks(child)) {
      const last = out.length - 1;
      if (child.matches(TILE) && out[last]?.startsWith('- **')) out[last] += '\n' + block;
      else out.push(block);
    }
  }
  return out;
}

/** The Markdown copy of the landing page. @param {string} html */
export function renderSiteMarkdown(html) {
  const window = new Window();
  /** @type {any} */
  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  const [title, ...body] = [...doc.body.children].flatMap(blocks);
  if (!title?.startsWith('# ')) throw new Error('the landing page starts with its h1');
  return [
    title,
    '> ' + doc.querySelector('meta[name="description"]').getAttribute('content'),
    `This is the Markdown copy of <${SITE}>. Every health record in its examples is made up.`,
    ...body,
  ].join('\n\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(`${ROOT}site/index.md`, renderSiteMarkdown(readFileSync(`${ROOT}site/index.html`, 'utf8')));
  console.log('site/index.md');
}
