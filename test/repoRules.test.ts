// The repo's "keep these two in step" rules (CLAUDE.md), checked instead of remembered. Each pair is a copy a
// reader sees in two places: the policies as Markdown and as the shipped page (which a script writes from it), the popup's lines and their map in
// docs/sections.md, the film's folders and the landing page's, the notices and the shipped dependencies, and the
// one origin the terminal scripts spell for themselves, and the product's name wherever it is written out. The popup's 600px is checked in Chrome instead
// (npm run site-check -- popup), since it takes a layout.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/extension/popup/model';
import { PRODUCT_NAME, SHORT_NAME, STORE_NAME } from '../src/extension/shared/name';
import { STEP_FOLDERS } from '../src/extension/shared/readme';
import { MACCABI_ORIGIN } from '../src/extension/shared/state';
import { FOLDERS } from '../store/src/parts';
import pkg from '../package.json';
import { renderPolicy } from '../scripts/policy-pages.mjs';
import { renderSiteMarkdown } from '../scripts/site-markdown.mjs';

const read = (path: string) => readFileSync(path, 'utf8');

// ---- the policies -------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The words of a Markdown page as a reader sees them: no markup, links as their text. */
function markdownWords(md: string): string[] {
  return words(
    md
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<(?:https?:\/\/)?([^\s<>]+[.@][^\s<>]+)>/g, '$1') // <https://…> and <name@host> autolinks
      .replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, ' ')
      .replace(/[*_`]/g, '')
      .replace(/\\(.)/g, '$1'),
  );
}

/** The words of an HTML page's body as a reader sees them. */
function htmlWords(html: string): string[] {
  return words(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<head>[\s\S]*?<\/head>/, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
        e[0] !== '#' ? (ENTITIES[e] ?? m) : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))),
  );
}

/** Splits on white space, after closing up the space a removed tag leaves beside punctuation. */
function words(text: string): string[] {
  return text.replace(/\s+([.,;:)!?’”])/g, '$1').replace(/([(‘“])\s+/g, '$1').split(/\s+/).filter(Boolean);
}

describe('the policies', () => {
  for (const name of ['privacy', 'terms']) {
    it(`docs/${name}.md and public/${name}.html say the same thing`, () => {
      const md = markdownWords(read(`docs/${name}.md`));
      const html = htmlWords(read(`public/${name}.html`));
      // The first word that differs, with what follows it on each side, rather than two walls of text.
      const at = md.findIndex((w, i) => w !== html[i]);
      const where = (list: string[]) => list.slice(Math.max(0, at - 5), at + 10).join(' ');
      expect(at < 0 && md.length === html.length ? '' : `md: …${where(md)}…\nhtml: …${where(html)}…`).toBe('');
    });

    it(`public/${name}.html is what scripts/policy-pages.mjs writes from docs/${name}.md`, () => {
      // Edit the Markdown, then run `node scripts/policy-pages.mjs`: the page is never edited by hand.
      expect(read(`public/${name}.html`)).toBe(renderPolicy(name, read(`docs/${name}.md`)));
    });
  }
});

// ---- the popup's lines and docs/sections.md -------------------------------------------------------

describe('docs/sections.md', () => {
  // The first table, the lines'; the later ones measure them.
  const lines = read('docs/sections.md').split('\n');
  const head = lines.indexOf('| # | Line | Step | Parts | Writes |');
  const end = lines.findIndex((l, i) => i > head && !l.startsWith('|'));
  const rows = lines.slice(head + 2, end).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const names = (cell: string) => [...cell.matchAll(/`([^`]*)`/g)].map((m) => m[1]).map((p) => (p === "''" ? '' : p));

  it('has one row per line of STAGES, in order, with its label and steps', () => {
    expect(rows.map(([n, label, steps]) => [Number(n), label, names(steps)])).toEqual(STAGES.map((s, i) => [i + 1, s.label, s.steps]));
  });

  it('names the parts of every line that has them', () => {
    for (const [i, s] of STAGES.entries()) if (s.parts) expect(names(rows[i][3])).toEqual(s.parts);
  });
});

// ---- the opened export on the landing page and in the film --------------------------------------

describe("the landing page's opened export", () => {
  it("lists the film's FOLDERS, in order, with the same words", () => {
    const html = read('site/index.html');
    const list = html.slice(html.indexOf('<ul class="fw-list"'), html.indexOf('</ul>', html.indexOf('<ul class="fw-list"')));
    const folders = [...list.matchAll(/#fw-folder"[^]*?fw-name">([^<]*)<[^]*?fw-what">([^<]*)<[^]*?fw-kinds">([^<]*)</g)].map((m) => m.slice(1));
    expect(folders).toEqual(FOLDERS);
  });

  it('shows only folders an export writes', () => {
    const written = new Set(Object.values(STEP_FOLDERS).flat());
    expect(FOLDERS.map(([name]) => name).filter((name) => !written.has(name))).toEqual([]);
  });
});

// ---- public/third-party-notices.txt ---------------------------------------------------------------

describe("the landing page's copies for AI agents", () => {
  it('site/index.md is what scripts/site-markdown.mjs writes from site/index.html', () => {
    // Edit the page, then run `node scripts/site-markdown.mjs`: the copy is never edited by hand.
    expect(read('site/index.md')).toBe(renderSiteMarkdown(read('site/index.html')));
  });

  it('site/llms.txt links only to pages the site has, the Markdown copy among them', () => {
    const paths = [...read('site/llms.txt').matchAll(/\]\(https:\/\/maccabi\.ronirachmani\.com\/([^)]*)\)/g)].map((m) => m[1]);
    expect(paths).toContain('index.md');
    // The Pages workflow lays site/ over public/.
    expect(paths.filter((p) => !existsSync('site/' + p) && !existsSync('public/' + p))).toEqual([]);
  });
});

describe('public/third-party-notices.txt', () => {
  it('names every runtime dependency at the version that ships', () => {
    const notices = read('public/third-party-notices.txt');
    const missing = Object.entries(pkg.dependencies as Record<string, string>)
      .map(([name, version]) => name + ' ' + version.replace(/^[\^~]/, ''))
      .filter((line) => !notices.includes(line));
    expect(missing).toEqual([]);
  });

  it("names Vite, whose module preload polyfill the build adds, at the version that builds it", () => {
    const vite = (pkg.devDependencies as Record<string, string>).vite.replace(/^[\^~]/, '');
    expect(read('public/third-party-notices.txt')).toContain('Vite ' + vite + ' (module preload polyfill');
  });
});

// ---- the terminal scripts' origin -----------------------------------------------------------------

describe('scripts/', () => {
  // The scripts take the portal's origin from core (core.MACCABI_ORIGIN). The one place it is written out is the
  // browser driver, which runs before core is bundled; it has to agree with the extension's.
  // As a string literal opens it, in any of the three quotes.
  const spelled = (text: string) => ["'", '"', '`'].some((q) => text.includes(q + MACCABI_ORIGIN));

  it("spells the portal's origin only in maccabi-browser.mjs", () => {
    const files = readdirSync('scripts').filter((f) => f.endsWith('.mjs') && f !== 'maccabi-browser.mjs');
    expect(files.filter((f) => spelled(read(join('scripts', f))))).toEqual([]);
  });

  it("spells it in maccabi-browser.mjs as the extension's MACCABI_ORIGIN", () => {
    expect(read('scripts/maccabi-browser.mjs')).toContain(`export const ORIGIN = '${MACCABI_ORIGIN}';`);
  });
});

// ---- the manifest's permissions ---------------------------------------------------------------------

describe("the manifest's permissions", () => {
  // Each permission is explained in three places a reader sees: the README's table, the Privacy Policy, and the store
  // listing's justifications (which are pasted into the dashboard). docs/store-listing.md's table of what to update
  // says so; this holds them to the manifest, so a permission added in code can't ship unexplained.
  const config = read('manifest.config.ts');
  const list = (key: string) => {
    const m = config.match(new RegExp(`\\b${key}: \\[([^\\]]*)\\]`));
    if (!m) throw new Error(`manifest.config.ts has no ${key} list`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  const permissions = list('permissions');
  const hosts = list('host_permissions');
  const hostName = (pattern: string) => new URL(pattern.replace('/*', '/')).host;
  /** The text from a heading to the next heading of the same level or above. */
  const section = (text: string, heading: string) => {
    const level = heading.match(/^#+/)![0].length;
    const start = text.indexOf('\n' + heading + '\n');
    if (start < 0) throw new Error(`no "${heading}" section`);
    const rest = text.slice(start + heading.length + 2);
    const end = rest.search(new RegExp(`^#{1,${level}} `, 'm'));
    return end < 0 ? rest : rest.slice(0, end);
  };
  const readme = section(read('README.md'), '### Permissions');
  const privacy = section(read('docs/privacy.md'), '## Permissions');
  const store = section(read('docs/store-listing.md'), '### Permission justifications');

  it('reads a list of each from manifest.config.ts', () => {
    expect(permissions.length).toBeGreaterThan(0);
    expect(hosts.length).toBeGreaterThan(0);
  });

  it("are each named in the README's table and the Privacy Policy", () => {
    for (const [name, text] of [['README.md', readme], ['docs/privacy.md', privacy]]) {
      expect(permissions.filter((p) => !text.includes('`' + p + '`')), name).toEqual([]);
      expect(hosts.filter((h) => !text.includes(hostName(h))), name).toEqual([]);
    }
  });

  it('each have a justification in docs/store-listing.md, and nothing else does', () => {
    const justified = [...store.matchAll(/^\*\*([A-Za-z]+):\*\*$/gm)].map((m) => m[1]);
    expect([...justified].sort()).toEqual([...permissions].sort());
    expect([...store.matchAll(/^\*\*Host permission\*\* \(`([^`]+)`\):$/gm)].map((m) => m[1])).toEqual(hosts);
  });
});

// ---- the product's name ---------------------------------------------------------------------------

describe("the product's name", () => {
  // Any form it has had, the old "… Export for Maccabi" too, with or without the store's " - Ready for AI".
  const NAME = /(?:Maccabi )?Health Records (?:Export|Takeout)(?: for Maccabi)?(?: - Ready for AI)?/g;
  const TEXT = /\.(md|html|ts|mjs|js|json|css|txt|srt|yml|swift)$/;
  // The YouTube channel keeps the name it was opened with: an account's name, not a spelling of the product's.
  const channel = (line: string) => line.includes('youtube.com/@Health-Records-Export');

  it('is spelled, everywhere in the repo, as one of the forms in src/extension/shared/name.ts', () => {
    const allowed = new Set([PRODUCT_NAME, STORE_NAME, SHORT_NAME]);
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
      .split('\n')
      .filter((f) => TEXT.test(f) && f !== 'package-lock.json');
    const wrong: string[] = [];
    for (const f of files) {
      let text: string;
      try {
        text = read(f);
      } catch {
        continue; // listed, but deleted in the working tree
      }
      text.split('\n').forEach((line, i) => {
        if (channel(line)) return;
        for (const [m] of line.matchAll(NAME)) if (!allowed.has(m)) wrong.push(f + ':' + (i + 1) + ': ' + m);
      });
    }
    expect(wrong).toEqual([]);
  });
});

// ---- design-system tokens, WCAG AA contrast & brand-safety ------------------------------------------

describe('design-system tokens and brand safety', () => {
  const rootTokens = (css: string): Record<string, string> => {
    const m = css.match(/:root\s*\{([^}]*)\}/);
    if (!m) throw new Error('no :root block');
    const out: Record<string, string> = {};
    for (const [, name, value] of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out[name] = value.trim();
    return out;
  };
  const popupTokens = rootTokens(read('src/extension/popup/popup.css'));

  it('keeps overlapping :root tokens in public/pages.css and site/ai-assistant.css identical to popup.css', () => {
    const diffs: string[] = [];
    for (const file of ['public/pages.css', 'site/ai-assistant.css']) {
      for (const [name, value] of Object.entries(rootTokens(read(file)))) {
        if (name in popupTokens && popupTokens[name] !== value) {
          diffs.push(`${file} ${name}: ${value} !== popup.css ${popupTokens[name]}`);
        }
      }
    }
    expect(diffs).toEqual([]);
  });

  it('keeps toolbar badge colours in src/extension/background/ui.ts synced to popup.css tokens', () => {
    const ui = read('src/extension/background/ui.ts');
    const allowed = new Set(Object.values(popupTokens).map((v) => v.toLowerCase()));
    const hexes = [...ui.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0].toLowerCase());
    expect(hexes.length).toBeGreaterThan(0);
    expect(hexes.filter((h) => !allowed.has(h))).toEqual([]);
  });

  it('holds popup.css colour pairs to WCAG AA (4.5:1 text, 3:1 non-text UI)', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [l1, l2] = [lum(popupTokens[a]), lum(popupTokens[b])].sort((x, y) => y - x);
      return (l1 + 0.05) / (l2 + 0.05);
    };
    const textPairs: [string, string][] = [
      ['--fg', '--bg'], ['--fg', '--surface'], ['--fg', '--surface-2'],
      ['--heading', '--bg'], ['--heading', '--surface'], ['--heading', '--surface-2'], ['--heading', '--tint'],
      ['--muted', '--bg'], ['--muted', '--surface-2'], ['--muted', '--chip'], ['--muted', '--tint'], ['--muted', '--warn-bg'], ['--muted', '--err-bg'],
      ['--on-primary', '--primary'], ['--on-primary', '--primary-hover'], ['--on-primary', '--danger'],
      ['--accent', '--bg'], ['--accent', '--surface-2'], ['--accent', '--tint'], ['--accent', '--warn-bg'], ['--accent', '--err-bg'],
      ['--ok', '--bg'], ['--ok', '--ok-bg'],
      ['--warn', '--bg'], ['--warn', '--warn-bg'],
      ['--err', '--bg'], ['--err', '--err-bg'],
    ];
    const uiPairs: [string, string][] = [
      ['--ring', '--bg'], ['--btn-border', '--bg'], ['--ok-dot', '--bg'],
      ['--warn-rule', '--bg'], ['--warn-rule', '--warn-bg'],
      ['--err-rule', '--bg'], ['--err-rule', '--err-bg'],
    ];
    const failures = [
      ...textPairs.filter(([a, b]) => contrast(a, b) < 4.5).map(([a, b]) => `text ${a} on ${b}: ${contrast(a, b).toFixed(2)}:1`),
      ...uiPairs.filter(([a, b]) => contrast(a, b) < 3.0).map(([a, b]) => `ui ${a} on ${b}: ${contrast(a, b).toFixed(2)}:1`),
    ];
    expect(failures).toEqual([]);
  });

  it('tracks no APK extractions, gallery assets, or shipped font files', () => {
    const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const forbidden = tracked.filter((f) =>
      /\.apk$/i.test(f)
      || f.split('/').some((part) => /^(?:apk-maccabi-|design-system-gallery|flutter_assets)/i.test(part))
      || /^(?:src|public|site)\/.*\.(?:ttf|otf|woff|woff2)$/i.test(f),
    );
    expect(forbidden).toEqual([]);
  });
});
