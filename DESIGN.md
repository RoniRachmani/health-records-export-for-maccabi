---
name: Maccabi Health Records Takeout
description: Your whole Maccabi history, and a genius friend who's read all of it
colors:
  record-navy: "#083f92"
  action-blue: "#2365e6"
  action-blue-hover: "#0046b7"
  link-magenta: "#b83b7c"
  link-magenta-hover: "#a63370"
  ink: "#24283f"
  muted: "#535773"
  faint: "#9a9cad"
  state-ring: "#72758c"
  page-white: "#ffffff"
  card-surface: "#fafdff"
  wash: "#f1f9fe"
  hover-wash: "#e8f3fd"
  tint: "#e6f7ff"
  chip-grey: "#f3f3f4"
  line: "#e4eaf2"
  line-soft: "#c4e5f8"
  outline-blue: "#658cd9"
  ok: "#0e7c5a"
  ok-bg: "#e7f6f0"
  ok-dot: "#12a074"
  warn: "#8a5a0b"
  warn-rule: "#b47314"
  warn-bg: "#fdf4e4"
  err: "#c0243b"
  err-rule: "#d9455b"
  err-bg: "#fdeef0"
  danger-hover: "#a51e32"
  navy-ground: "#0e2e5e"
  accent-tint: "#fdf0f5"
typography:
  hero:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "clamp(38px, 4.2vw, 62px)"
    fontWeight: 500
    lineHeight: 1.03
    letterSpacing: "-0.03em"
  section:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "clamp(28px, 3.1vw, 40px)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.022em"
  lede:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.5
  page-title:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "32px"
    fontWeight: 500
    lineHeight: 1.2
  page-body:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  popup-heading:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.2
  popup-name:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "19px"
    fontWeight: 500
    lineHeight: "24px"
  popup-body:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  popup-small:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Roboto, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Hebrew', 'Helvetica Neue', Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.04em"
rounded:
  sm: "8px"
  panel: "16px"
  card: "24px"
  pill: "999px"
spacing:
  2xs: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  2xl: "24px"
  3xl: "32px"
  popup-gutter: "16px"
  popup-width: "360px"
  page-measure: "43rem"
  wide: "74rem"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.page-white}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.action-blue-hover}"
  button-secondary:
    backgroundColor: "{colors.page-white}"
    textColor: "{colors.record-navy}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.hover-wash}"
  button-danger:
    backgroundColor: "{colors.err}"
    textColor: "{colors.page-white}"
    rounded: "{rounded.pill}"
    height: "40px"
  button-danger-hover:
    backgroundColor: "{colors.danger-hover}"
  button-quiet:
    textColor: "{colors.muted}"
    typography: "{typography.popup-small}"
    padding: "0 6px"
    height: "24px"
  install-button:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.page-white}"
    rounded: "{rounded.pill}"
    padding: "12px 24px"
    height: "48px"
  chip-unofficial:
    backgroundColor: "{colors.chip-grey}"
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    padding: "4px 8px"
  status-pill:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.record-navy}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  card:
    backgroundColor: "{colors.card-surface}"
    rounded: "{rounded.card}"
    padding: "16px"
  panel:
    backgroundColor: "{colors.wash}"
    rounded: "{rounded.panel}"
    padding: "8px 12px"
  note:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.muted}"
    rounded: "{rounded.panel}"
    padding: "8px 12px"
  progress-bar:
    backgroundColor: "{colors.tint}"
    rounded: "{rounded.pill}"
    height: "8px"
---

# Design System: Maccabi Health Records Takeout

## Overview

**Creative North Star: "The Friendly Clinic Desk"**

The extension sits beside Maccabi Online in the member's browser, so it speaks a register that feels at home there: a
clean white page, deep navy headings, one bright blue for whatever acts, pale-blue cards and pill buttons. It's the
calm front desk of a well-run clinic: orderly, unhurried, quietly competent. Yet it is plainly its own, with no logo or
wordmark of Maccabi's anywhere, and an *Unofficial* chip in the popup's header on every screen.

The same system runs from a 360px popup capped at 600px tall, through the plain policy pages, to the landing page, which
widens the register and leads with pictures: HTML and inline SVG drawn from the same tokens, showing made-up records.
Depth comes from tone (white, a whisper of blue, a pale wash) and thin lines, not shadows. Light only; every text colour
meets WCAG AA on its surface.

**Key Characteristics:**
- Navy for headings, one blue for actions and progress, magenta for links and marks.
- Pale-blue surfaces and soft blue lines do the layering; shadows are barely there.
- Rounded throughout: pills for buttons and chips, 16px panels, 24px cards.
- One system face (Roboto, else the system UI font), looked up locally, never shipped or fetched.
- Motion is small and functional, and stops for `prefers-reduced-motion`.

## Colors

A deep, low-chroma, cool palette: navy and blue carry almost everything, magenta is the single warm note.

### Primary
- **Record Navy** (#083f92): every heading, secondary button text, the status pill's text on tint. The voice of the page.
- **Action Blue** (#2365e6): primary buttons, progress fills, the focus ring, spinners. Hover deepens to #0046b7.

### Secondary
- **Link Magenta** (#b83b7c): links and accent marks, such as the hero's emphasised words. Hover #a63370; on the landing
  page a pale accent tint (#fdf0f5) backs magenta marks.

### Neutral
- **Ink** (#24283f): body text. **Muted** (#535773): secondary text, the chip, footers. **Faint** (#9a9cad): decoration
  only, never text that must be read. **State Ring** (#72758c): a pending section's ring, 3.1:1 on white.
- **Surfaces:** page white (#ffffff), card surface (#fafdff), wash (#f1f9fe), hover wash (#e8f3fd), tint (#e6f7ff),
  chip grey (#f3f3f4). The landing page adds a navy ground (#0e2e5e) for dark bands.
- **Lines:** line (#e4eaf2) for plain rules, line-soft (#c4e5f8) for card and panel edges, outline blue (#658cd9, 3.3:1)
  for interactive outlines such as the secondary button's border.

### Semantic
- **OK** text #0e7c5a on #e7f6f0, dot #12a074. **Warn** text #8a5a0b on #fdf4e4, rule #b47314. **Error / danger**
  text #c0243b on #fdeef0, rule #d9455b; the danger button hovers to #a51e32.

### Named Rules
**The One Blue Rule.** Action Blue is the only colour that means "press this" or "this is progressing". Nothing
decorative is blue at that strength.

**The Magenta Is Not Danger Rule.** Magenta marks links and accents; danger and errors are always the red family.

**The AA Rule.** Every text colour meets 4.5:1 on the surface it sits on, and a graphic that shows state meets 3:1.

## Typography

**Font:** Roboto, falling back to system-ui, -apple-system, Segoe UI, Noto Sans Hebrew, Helvetica Neue, Arial. One
family for everything: legible at small sizes, and natural beside the Hebrew UI type of the site next to it. A local
lookup only.

### Hierarchy
- **Hero** (500, clamp(38px, 4.2vw, 62px), 1.03, -0.03em): the landing page's one headline.
- **Section** (500, clamp(28px, 3.1vw, 40px), 1.08, -0.022em, max 22ch): a landing-page section's heading.
- **Lede** (400, 20px, 1.5, max 32 to 40rem): the line under a hero or section heading.
- **Page title / body** (500 32px / 400 16px at 1.6, 43rem measure): the policy pages.
- **Popup name** (500, 19px, 24px line) in the header; **popup heading** (600, 21px, 1.2) for a view's title.
- **Popup body** (400, 14px, 1.5); **popup small** (12.5px) for notes, section lines and quiet actions.
- **Label** (500, 11px, uppercase, 0.04em): group labels in a list. The status reads as a pill, never an uppercase
  eyebrow.

### Named Rules
**The Even Break Rule.** Headings use `text-wrap: balance`; paragraphs and list items `text-wrap: pretty`, so no line
ends on one word by itself.

**The Tabular Numbers Rule.** Counts, versions and the status pill use `font-variant-numeric: tabular-nums`.

## Layout

- **Popup:** 360px wide, 16px side gutters, header and footer separated by 1px lines. Chrome caps it at 600px tall;
  every non-disclosure state stays under it (the running view is 593px at 360px wide). Targets are at least 24px.
- **Spacing scale:** 2, 4, 6, 8, 12, 16, 24 and 32px. Paddings, gaps and margins between boxes take a step; only
  optical nudges (a 1px baseline shift, the header's one-axis alignment) and 24px target heights sit off it.
- **Policy pages:** one 43rem column, 40px 24px 72px padding.
- **Landing page:** bands run edge to edge with their ground changing at the seam; content keeps a 74rem column with a
  24px minimum gutter. Breakpoints in use: 420, 640, 720, 760, 860, 980px (max-width, with min-width partners one pixel
  up). No sideways scroll at 375px; on a phone the Ask tabs become a stepper.

**The On-the-Step Rule.** A new padding, gap, margin or radius takes a value from the scale; an off-scale number has
to be an optical correction and carries a comment saying so.

## Elevation & Depth

Flat and tonal, with one whisper. Layers are white page, pale-blue surfaces and soft blue lines.

**Shadow Vocabulary:**
- `0 6px 11px rgb(8 63 146 / 0.04)`: cards (the confirm card, file cards). Barely visible, navy-tinted.
- `0 14px 32px rgb(8 63 146 / 0.1)`: the landing page's lift: the install button at rest, and buttons on hover.
- `0 24px 60px rgb(8 40 110 / 0.16)`: the landing page's stage, under the large drawn browser and popup.
- `0 0 0 3px` rings in a colour mixed to 20 to 25%: a status dot's halo.

**The Whisper Rule.** In the popup, a shadow never does the work of a line or a fill; if a card would vanish without its
shadow, it needs its line-soft border, not a darker shadow.

## Shapes

Rounded, soft and consistent, on four steps: 4px for tiny marks, 8px for small things (the header's icon tile), 16px
for panels, notes and chat bubbles, 24px for cards and large frames, and 999px pills for buttons, chips, status pills and progress bars. Drawings of other software (the browser, Finder, the assistant apps)
keep that software's own radii. Borders are 1px. Ticks and chevrons are drawn
inline as SVG masks so they take any colour.

## Components

### Buttons
Pills that answer the pointer. 40px tall (a block button 46px at 15px), 20px side padding, weight 500, 1px outline-blue
border, navy text on white. Hover: hover wash fill and an Action Blue border. Active: scales to 0.975 (motion allowed
only). Focus: 2px Action Blue outline, offset 2px.
- **Primary:** Action Blue fill, white text, weight 600; hover #0046b7.
- **Danger:** error red fill, white text; hover #a51e32.
- **Quiet:** a line of text that acts: muted, 12.5px, underlined, 24px target, no border or fill; hover turns it navy.
- **Install (landing page):** 48px, 12px 24px padding, 16px text, Action Blue with the lift shadow; on hover it steps
  up 2px.

### Chips and pills
- **Unofficial chip:** chip grey fill, muted 11px text at 500, pill. On every popup screen, with the full disclaimer as
  its tooltip and accessible description.
- **Status pill:** tint fill, navy 12px text at 500; `.ok` uses the OK pair, and so on per state.

### Cards, panels and notes
- **Card:** card surface fill, line-soft border, 24px radius, the whisper shadow, 16px padding.
- **Panel** (the running view): wash fill, line-soft border, 16px radius, 8px 12px padding. Waiting: border mixed 35%
  toward Action Blue, card surface fill.
- **Note:** wash fill, muted 12.5px text, 16px radius; `info`, `warn` and `err` variants add an icon and the semantic
  pair.

### Progress
An 8px pill track in tint (white with a line-soft inset ring inside a panel), an Action Blue fill, and a band at 30%
blue showing the rest of the current section. Widths transition over 0.3s; an active bar carries a soft moving sheen,
off under reduced motion.

### Section list
The popup's list of stages: 12.5px muted lines 1.5px apart, each with a 14px mark (a ring while pending, a filled tick
when done), keeping the view under Chrome's cap.

### Disclosures
`<details>` with a drawn chevron that rotates 90° on open (150ms), navy summary text, a 24px target. These may scroll
past 600px.

### Signature: drawn pictures (landing page)
The product itself, drawn in HTML and inline SVG from these tokens: the browser and popup, the export folder, an
assistant's answers. Made-up records only. Their motion is CSS: the first screen plays once on load; the rest follows
scroll timelines and ends exactly on the still page (`site/CLAUDE.md`).

## Do's and Don'ts

### Do:
- **Do** use Record Navy (#083f92) for headings and Action Blue (#2365e6) for every primary action and progress fill.
- **Do** use pills (999px) for buttons and chips, 16px for panels, 24px for cards.
- **Do** layer with tint, wash and line-soft (#c4e5f8) borders before reaching for a shadow.
- **Do** keep every text colour at WCAG AA, and every target at least 24px.
- **Do** keep `color-scheme: light` on every surface, and gate motion behind `prefers-reduced-motion: no-preference`.
- **Do** take tokens from `popup.css`; `public/pages.css` and `site/ai-assistant.css` repeat only those they need.

### Don't:
- **Don't** use Maccabi's logo, wordmark or any brand asset, and never drop the *Unofficial* chip from a popup screen.
- **Don't** use magenta for danger or errors, or a second action colour beside Action Blue.
- **Don't** ship or fetch a font, or add a dark theme.
- **Don't** use Faint (#9a9cad) for text a member must read.
- **Don't** add a popup state taller than 600px outside a disclosure or the notice.
- **Don't** put `overflow: hidden` or `auto` around a scroll-timeline picture on the landing page.
- **Don't** show real records in any picture.
