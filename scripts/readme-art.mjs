/*
 * The README's pictures: docs/images/readme-<name>-<light|dark>.svg, one of each for GitHub's two themes, drawn from
 * DESIGN.md's colours and the shared mark. Run `node scripts/readme-art.mjs` after changing one. Everything shown is
 * made up. GitHub shows them as images, so the words in them are also in each picture's alt text in README.md, and
 * the fonts are whatever the reader has: leave room at the end of a line.
 */
import { writeFileSync } from 'node:fs';
import { DOC, FOLDER, MARK } from '../store/design/glyphs.mjs';

const FONT = "Roboto, system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const LIGHT = {
  ground: '#f1f9fe', edge: '#c4e5f8', head: '#083f92', accent: '#b83b7c', text: '#535773', chip: '#ffffff',
  paper: '#c4e5f8', rule: '#658cd9', card: '#ffffff', stage: '#e6f7ff', bubble: '#2365e6', pink: '#f1c1cd',
};
/** @type {typeof LIGHT} */
const DARK = {
  ground: '#0e2e5e', edge: '#2a4f8a', head: '#ffffff', accent: '#f1c1cd', text: '#c4e5f8', chip: '#1c4076',
  paper: '#2a4f8a', rule: '#658cd9', card: '#163a6e', stage: '#163a6e', bubble: '#2365e6', pink: '#f1c1cd',
};

/** @param {string} glyph @param {number} x @param {number} y @param {number} w */
const icon = (glyph, x, y, w) =>
  glyph.replace('width="24" height="20"', `x="${x}" y="${y}" width="${w}" height="${Math.round((w * 20) / 24)}"`);

/** @param {number} x @param {number} y @param {number} size */
const mark = (x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${MARK}</svg>`;

/** A sheet of paper with three lines on it. @param {typeof LIGHT} c @param {number} x @param {number} y @param {number} turn @param {number} scale */
const sheet = (c, x, y, turn, scale) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})"><rect width="120" height="156" rx="12" fill="${c.paper}"/>` +
  `<path d="M22 36h62M22 58h76M22 80h50" stroke="${c.rule}" stroke-width="6" stroke-linecap="round"/></g>`;

/** @param {typeof LIGHT} c @param {number} w @param {number} h @param {string} title @param {string} body */
const frame = (c, w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t" font-family="${FONT}">
  <title id="t">${title}</title>
  <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${w < 400 ? 20 : 24}" fill="${c.ground}" stroke="${c.edge}" stroke-width="${w < 400 ? 1.25 : 2}"/>
${body}
</svg>
`;

/** @param {typeof LIGHT} c */
const hero = (c) => frame(c, 1280, 480, "Your whole Maccabi history, and a genius friend who's read all of it", `  <g font-weight="500">
    <rect x="64" y="56" width="128" height="36" rx="18" fill="${c.chip}"/>
    <text x="128" y="80" font-size="18" text-anchor="middle" fill="${c.text}">Unofficial</text>
    <g font-size="58" letter-spacing="-1.5">
      <text x="64" y="178" fill="${c.head}">Your whole</text>
      <text x="64" y="244" fill="${c.head}">Maccabi history,</text>
      <text x="64" y="310" fill="${c.accent}">and a genius friend</text>
      <text x="64" y="376" fill="${c.accent}">who's read all of it</text>
    </g>
  </g>
  ${sheet(c, 800, 88, -12, 1)}
  ${sheet(c, 1062, 62, 12, 1)}
  ${mark(868, 18, 248)}
  <rect x="784" y="274" width="432" height="166" rx="24" fill="#ffffff" stroke="${c.edge}" stroke-width="2"/>
  <text x="816" y="318" font-size="23" font-weight="600" fill="#083f92">“What stands out in my records?”</text>
  <text x="816" y="352" font-size="20" fill="#24283f">Your medical file records a</text>
  <text x="816" y="379" font-size="20" fill="#24283f">penicillin rash in March 2011.</text>
  ${icon(DOC, 816, 398, 20)}
  <text x="846" y="413" font-size="17" fill="#b83b7c">medical-file.pdf · page 14</text>`);

/**
 * One of the three reasons: a drawing over a title and three lines.
 * @param {typeof LIGHT} c @param {string} title @param {string[]} lines @param {string} drawing
 */
const reason = (c, title, lines, drawing) => frame(c, 256, 300, title, `  <rect x="10" y="10" width="236" height="158" rx="13" fill="${c.stage}"/>
  ${drawing}
  <text x="19" y="202" font-size="15.5" font-weight="600" fill="${c.head}">${title}</text>
  <g font-size="13.5" fill="${c.text}">
${lines.map((l, i) => `    <text x="19" y="${228 + i * 20}">${l}</text>`).join('\n')}
  </g>`);

/** @param {typeof LIGHT} c */
const everything = (c) => reason(c, 'Everything, in one place',
  ['Your full medical file, plus', 'every result, visit, letter and', 'prescription the site has.'],
  [sheet(c, 42, 52, -14, 0.6), sheet(c, 147, 36, 14, 0.6), sheet(c, 92, 22, 0, 0.6), mark(70, 42, 116)].join('\n  '));

/** @param {typeof LIGHT} c */
const friend = (c) => reason(c, "A friend who's read it all",
  ['Reads the Hebrew, answers in', 'plain English, and names the', 'record behind every answer.'],
  `<rect x="86" y="28" width="142" height="32" rx="16" fill="${c.bubble}"/>
  <text x="157" y="49" font-size="13" font-weight="500" text-anchor="middle" fill="#ffffff">What stands out?</text>
  <rect x="28" y="72" width="172" height="78" rx="14" fill="#ffffff" stroke="${c.edge}"/>
  <path d="M44 91h132M44 106h92" stroke="#c4e5f8" stroke-width="6" stroke-linecap="round"/>
  ${icon(DOC, 42, 123, 15)}
  <text x="63" y="134" font-size="11.5" font-weight="500" fill="#b83b7c">medical-file.pdf</text>`);

/** @param {typeof LIGHT} c */
const keep = (c) => {
  const years = [26, 38, 52, 70, 92];
  const bars = years.map((h, i) => {
    const last = i === years.length - 1;
    return `<rect x="${36 + i * 38}" y="${146 - h}" width="28" height="${h}" rx="7" fill="${last ? c.pink : c.paper}"/>` +
      `<path d="M${43 + i * 38} ${158 - h}h14" stroke="${last ? '#b83b7c' : c.rule}" stroke-width="3" stroke-linecap="round"/>`;
  }).join('\n  ');
  return reason(c, 'Yours to keep, and to grow',
    ['Take it to any doctor, keep it', 'through a switch of health fund,', 'and add to it as you go.'],
    `${bars}
  <circle cx="202" cy="34" r="13" fill="${c.bubble}"/>
  <path d="M202 28v12M196 34h12" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>`);
};

/** @type {[glyph: string, name: string, what: string][]} */
const FILES = [
  [DOC, '2026-09-17_medical-file.pdf', 'Your full medical file'],
  [DOC, 'README.md', 'Instructions for your assistant'],
  [FOLDER, 'test-results', 'Results and lab histories'],
  [FOLDER, 'visit-summaries', 'Visits and their PDFs'],
  [FOLDER, 'medications-and-prescriptions', 'Prescriptions and purchases'],
  [FOLDER, 'referrals', 'Referrals and their PDFs'],
  [FOLDER, 'vaccinations', 'Vaccinations and the booklet'],
  [FOLDER, 'letters', 'Letters and their PDFs'],
];

/** @param {typeof LIGHT} c */
const zip = (c) => frame(c, 880, 420, 'An export folder, opened', `  ${mark(30, 20, 44)}
  <text x="86" y="49" font-size="20" font-weight="600" fill="${c.head}">maccabi-export-2026-09-17</text>
  <text x="848" y="48" font-size="14" text-anchor="end" fill="${c.text}">and more, in one ZIP</text>
${FILES.map(([glyph, name, what], i) => {
    const x = 24 + (i % 2) * 420, y = 80 + Math.floor(i / 2) * 80;
    return `  <rect x="${x}" y="${y}" width="412" height="70" rx="16" fill="${c.card}" stroke="${c.edge}"/>
  ${icon(glyph, x + 20, y + 21, 34)}
  <text x="${x + 72}" y="${y + 31}" font-size="17" font-weight="600" fill="${c.head}">${name}</text>
  <text x="${x + 72}" y="${y + 53}" font-size="14.5" fill="${c.text}">${what}</text>`;
  }).join('\n')}`);

/** @param {typeof LIGHT} c */
const ask = (c) => {
  /** @type {[x: number, y: number, value: string, date: string][]} */
  const points = [[480, 272, '11', 'Nov 2023'], [630, 154, '24', 'May 2024'], [780, 218, '17', 'Jan 2026']];
  return frame(c, 880, 420, 'An assistant answering a question about vitamin D from three results', `  <rect x="40" y="48" width="306" height="52" rx="26" fill="${c.bubble}"/>
  <text x="193" y="81" font-size="20" font-weight="500" text-anchor="middle" fill="#ffffff">Did my vitamin D improve?</text>
  <text x="40" y="168" font-size="32" font-weight="600" letter-spacing="-0.6" fill="${c.head}">It rose,</text>
  <text x="40" y="208" font-size="32" font-weight="600" letter-spacing="-0.6" fill="${c.accent}">then fell again.</text>
  <g font-size="17" fill="${c.text}">
    <text x="40" y="250">Three results in your history.</text>
    <text x="40" y="275">Bring them to your doctor to</text>
    <text x="40" y="300">discuss what changed.</text>
  </g>
  ${icon(DOC, 40, 341, 22)}
  <text x="72" y="356" font-size="16" font-weight="500" fill="${c.accent}">test-results/history</text>
  <rect x="412" y="40" width="436" height="340" rx="24" fill="${c.card}" stroke="${c.edge}"/>
  <text x="440" y="78" font-size="16" font-weight="600" fill="${c.head}">Vitamin D</text>
  <text x="820" y="78" font-size="14" text-anchor="end" fill="${c.text}">Made-up results</text>
  <path d="M440 316h380" stroke="${c.edge}" stroke-width="2"/>
  <path d="M${points.map(([x, y]) => `${x} ${y}`).join('L')}" fill="none" stroke="${c.rule}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
${points.map(([x, y, value, date], i) => `  <circle cx="${x}" cy="${y}" r="9" fill="${i === 2 ? c.accent : c.rule}" stroke="${c.card}" stroke-width="3"/>
  <text x="${x}" y="${y - 22}" font-size="26" font-weight="600" text-anchor="middle" fill="${i === 2 ? c.accent : c.head}">${value}</text>
  <text x="${x}" y="346" font-size="14.5" text-anchor="middle" fill="${c.text}">${date}</text>`).join('\n')}`);
};

for (const [name, draw] of Object.entries({ hero, everything, friend, keep, zip, ask })) {
  for (const [theme, c] of Object.entries({ light: LIGHT, dark: DARK })) {
    writeFileSync(new URL(`../docs/images/readme-${name}-${theme}.svg`, import.meta.url), draw(c));
  }
}
