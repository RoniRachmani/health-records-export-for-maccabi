# Chrome Web Store artwork

How the listing images, the video poster, the link previews and the promo video are made, checked and uploaded. This
is the one guide to them: [CONTRIBUTING.md](../CONTRIBUTING.md) and [the listing guide](../docs/store-listing.md) link
here, and the listing guide says what goes in each store field. The video is in [The promo video](#the-promo-video).

[Review the production images](assets/review.html) · [Download eight PNGs](assets/store-artwork.zip) (after a local
render; not committed) · [Dimensions and SHA-256 hashes](assets/store-artwork.json) ·
[Historical comparison](redesign/mock-review.html)

## Generate and check

From the repository root, with Node.js 22 or newer and dependencies installed using `npm ci`:

```sh
npm run store-assets
node scripts/check-store-assets.mjs
```

The renderer builds the local Vite stage, serves it on localhost and captures HTML/CSS and SVG layouts in headless
Chrome. Chrome, Chromium or Edge must be installed; `CHROME_PATH` overrides discovery. A restricted environment may
require permission to listen on localhost and launch Chrome. No AI service, API key, login or real medical records
are needed to regenerate the artwork, and `npm run release` runs the same command.

**Render on a Mac without Roboto installed.** The Roboto-first stacks then fall back to the macOS system face (San
Francisco), which is the chosen look. Check in Font Book (macOS has no `fc-list`), and use another Mac if this one has
Roboto. Linux has no San Francisco, so the committed images can't come from CI. The font is only the machine's: the
extension never ships or fetches one.

Rerender when the artwork's copy, illustration, layout, shared mark or popup changes. An unrelated extension release
does not require new images. Updating the listing images alone needs neither a new package nor a version bump.

## Outputs and upload order

All paths below are relative to `store/assets/`.

| Field | PNG | Size |
|---|---|---|
| Store icon | `icon-128.png` | 128 × 128, transparent padding |
| Screenshot 1 | `screenshot-1-ask.png` | 1280 × 800 |
| Screenshot 2 | `screenshot-2-whole.png` | 1280 × 800 |
| Screenshot 3 | `screenshot-3-advice.png` | 1280 × 800 |
| Screenshot 4 | `screenshot-4-start.png` | 1280 × 800 |
| Screenshot 5 | `screenshot-5-open.png` | 1280 × 800 |
| Small promo tile | `promo-small-440x280.png` | 440 × 280 |
| Marquee promo tile | `promo-marquee-1400x560.png` | 1400 × 560 |

Every image is drawn at the size the store takes, and only that: the store icon at 128 × 128, the screenshots at
1280 × 800, the promo tiles at 440 × 280 and 1400 × 560 (the README shows `screenshot-2-whole.png` and
`screenshot-3-advice.png`; its hero is its own, `docs/images/readme-hero-light.svg` and `-dark.svg`).

Each render also writes `review.html` and `store-artwork.json` (both committed) and `store-artwork.zip` (gitignored).
The ZIP contains exactly the eight PNGs above; upload one rendered on a Mac, not the *Store images* workflow's
artifact. `store-artwork.json` records their dimensions, shot names and SHA-256 hashes. Screenshots and promo tiles
are opaque RGB; the icon is RGBA. Upload the images to their matching fields, with screenshots in the numbered order.
The artwork ZIP is not an extension package.

## Named renders and other images

```sh
npm run store-assets -- start open     # progress and completed popup screenshots
npm run store-assets -- promo marquee  # promo tiles
npm run store-assets -- icon           # approved padded store icon
npm run store-assets -- poster         # video poster, drawn by the video's own page
npm run store-assets -- og-site social # landing-page preview and approved marquee at GitHub size
npm run store-assets -- --list         # available shot names, filenames and dimensions; no browser needed
npm run icons                         # packaged toolbar icons only; the store icon is the `icon` shot
```

A default render includes the eight listing PNGs, the video poster and two link previews. A partial render updates
only its selected images; when one of them is a listing image it rewrites the bundle, and stops if any of the eight
is missing. Unknown shot names fail before launching Chrome, even if a valid name is also supplied. The ZIP's
timestamps change between renders; compare the PNGs or ZIP entries rather than the container's bytes.

The link previews (`og-site`, `social`) are gitignored: the Pages workflow renders them on each deploy, with Roboto
installed, and publishes the landing page's as `og-site.png`. A local render is for checking their layout.

The packaged icons in `public/icons/` retain their existing geometry and hand-tuned small sizes. `scripts/make-icons.mjs`
generates those only; the store icon is `npm run store-assets -- icon`, which needs Chrome. The store icon and packaged
icons share the same mark, with different canvas scale, padding and rasterization.

## The Store images workflow

An optional check, never the default: the images are rendered on a Mac, as above.
`gh workflow run store-assets.yml` (with `-f shots="start open"` for only some) renders on Linux in the runner's own
fonts (DejaVu Sans, which is wider), validates the bundle, keeps its ZIP and hash manifest as the run's artifact, and
lists in the run's summary which images came out different from the committed ones. It shows that a render works, and
commits nothing: its images are in the wrong font for the store.

## Source and design rules

- `store/design/listing.mjs` holds the eight layouts and vector illustration. `listing.css` holds the approved CSS,
  one rule per selector, including shared design tokens and the alignment grid. `store/src/listing.html` is the page
  they are drawn on.
- `scripts/store-assets.mjs` selects shots and writes canonical PNGs, the review page, manifest and ZIP.
  `scripts/store-listing.mjs` captures the approved layouts.
- `scripts/store-auxiliary.mjs` holds the video-poster, video-thumbnail and landing-page-preview recipes. The thumbnail
  (`npm run store-assets -- thumbnail`) is the linked film's closing card with no badge, uploaded in YouTube Studio as
  the video's custom thumbnail, which the listing shows as its first picture. The social preview uses the
  approved marquee at its own dimensions.
- `store/design/glyphs.mjs` supplies the canonical outlined folder mark and distinct document/folder glyphs, shared
  with the video through `store/src/parts.ts`.
- The actual extension popup supplies the UI, with synthetic Chrome API states from `store/src/mock-chrome.ts`.
  Screenshot 4 is exporting at 47%; screenshot 5 is complete. No real account is used.
- `scripts/stage.mjs` builds, serves and captures the local stage.

Use the established navy `#083f92`, blue `#2365e6`, magenta `#b83b7c`, pink `#f1c1cd`, white and pale blue. Screenshots
share an 8px grid: 64px outer margins, a 528px copy column, a 48px gutter and a 576px visual column. The marquee follows
the same margin and optical-alignment principles at its own size.

Keep the compact product title with an **Unofficial** chip instead of a full disclaimer footer. Label illustrative
assistant examples and synthetic export previews. Two understated document shapes sit behind the folder: directly
on white in screenshot 1 and the marquee, and on full pale blue in the small tile. There is no surrounding panel,
decorative circle or dots. Preserve the assistant card's soft shadow, screenshot 1's feature pills, screenshot 2's
pink-line callout, screenshot 3's plain prompt bubbles without link arrows, and screenshot 5's numbered Unzip/Open/Ask
steps. Extension popups appear over a synthetic browser page.

## Verification

1. Inspect all eight production PNGs at native and half size for readable text, clipping, alignment and source labels.
2. Run `node scripts/check-store-assets.mjs` to check dimensions, colour types, hashes and exact ZIP contents.
3. For reproducibility, record the eight hashes in `store-artwork.json`, rerun the same render command in the same
   browser/font/OS environment, and compare them. Cross-platform pixel identity is not guaranteed.
4. Check the poster and link previews when changing their recipes. They are not part of the eight-image upload ZIP.

All eight PNGs matched byte for byte across two consecutive renders on 25 October 2026, and again on 26 October. The video poster does not: drawn at 4K, its pixels differ by a level or two from run to run,
so leave it out of a commit that is not about it. Static captures use the popup's existing reduced-motion styles and
wait two animation frames, freezing the progress sheen and pulse without changing normal extension animations.

## The promo video

The image and video renderers build the local store stage with Vite and photograph it in headless Chrome
(`scripts/stage.mjs`): a local listening port, Node.js 22 or newer, installed dependencies, and Chrome, Chromium or
Edge (`CHROME_PATH` overrides discovery). Both show the real popup with made-up states. Both are rendered locally, on
the same Mac without Roboto, so the video's popup is drawn in the same San Francisco as the images, and its soundtrack
comes from your own narration cache in the same run. The *Store images* and *Store video* workflows are optional
checks that a render still works on Linux, not the source of anything uploaded: if you do take the video's picture
from one (`gh workflow run store-video.yml`; silent, and in Roboto), download it with
`gh run download <run id> -n promo-video -D store/assets`, then `npm run store-video -- --remux` puts the soundtrack
on it.

The video is drawn frame by frame in the same headless browser (`store/src/video.ts`), so nothing depends on the
speed of the machine rendering it: the export it plays is the real popup, driven through a whole run by states
built from the real plan and its weights. It comes out in 4K at 60 fps — the 1920×1080 stage drawn at twice its
size — and each frame is piped straight into the encoder: `ffmpeg` when that is on `PATH`, and otherwise, on
macOS, `scripts/encode-mp4.swift`, compiled on the spot. A full render takes about 20 minutes; give two times in
seconds to render one part of it while working on it, e.g. `npm run store-video -- 8 12`.

Its soundtrack is mixed from the same timeline by `scripts/soundtrack.mjs`: music from Eleven Music v2.5, effects from
ElevenLabs Sound Effects (`scripts/eleven-sound.mjs`), and narration spoken by ElevenLabs (`scripts/narration.mjs`). The voice comes from one
take of the whole script, made in ElevenLabs with the text `--script` prints and brought in with
`--import <take>`, which cuts it into lines at the pauses; or, with `ELEVENLABS_API_KEY` in the environment or a
gitignored `.env`, line by line over the API. With the key, `--import` cuts on the words instead: ElevenLabs' forced
alignment times each word of the script in the take, so a pause that came out short doesn't matter, and each clip
keeps its words' times, which `--captions` cues the subtitles by, a phrase at a time (without them, a line a cue). `ELEVENLABS_MODEL` picks the model (Eleven v4, `eleven_v4`, unless
set; set it for `--script` and `--import` too). Spoken lines are cached in `.cache/narration/` by voice, model and
words, so only a changed line costs anything. `--audio-only` writes the soundtrack alone, to listen to; `--remux` puts a changed soundtrack
on the last render's picture in seconds, without drawing it again; `--no-narration` leaves the voice out, and
`--silent` the sound. The music and each effect in `SOUNDS` are either brought in by hand as
`.cache/elevenlabs-sound/import/music.mp3` and `<kind>.mp3` (or `<kind>-1.mp3`… for several takes), made in ElevenLabs'
app or its connector, or, with the key, asked for over the API, the music then composed to a plan with a chunk per part of
the film. Each recorded effect starts on its second and is brought to the loudness of the one `soundtrack.mjs` synthesizes
for it; `--synth` plays those synthesized music and effects instead, with nothing to bring in or pay for. ElevenLabs'
paid plans license their output for commercial use, which a YouTube promo is; the free plan does not. `--clip` draws the popup over a white page instead of the film's ground, with no pointer, which is how the Pages
workflow renders the landing page's clip. The MP4 is not committed — the store's video
field takes a YouTube link, so upload it there and paste the link on the dashboard. The README's poster is one frame of the film
it links, drawn by that film's own page: `npm run store-assets -- poster` (the recipe in `scripts/store-auxiliary.mjs`
names which; it is Before Thursday while the README links that film).

### The main promo and the retained draft

The main promo is `store/assets/promo-video.mp4`, authored in `store/src/video.ts`, `video.css` and
`video.html`. `npm run store-video` renders it, and the site clip, captions and release workflow all come from it
(the poster too, whenever the README links the promo).

The only retained draft is **Before Thursday**, a 56-second continuous story about
preparing for a new doctor's appointment. Its sources are `store/src/film-story.ts`,
`film-story.css` and `film-story.html`. It uses synthetic records, an illustrative assistant,
and the actual extension popup at its native 360px width and content-driven height.
The draft is separate from the main promo; review the exported files directly.

- `npm run film:before-thursday`: render the 3840×2160 / 60 fps master, `before-thursday.mp4`.
- `npm run film:before-thursday -- --captions`: create word-aligned SubRip captions.
- `npm run film:before-thursday:all`: both above, in order.
- `npm run film:before-thursday -- --remux`: revise sound while preserving the picture.

Narration, music and effects use ElevenLabs with the existing ignored credentials and shared
caches. Draft music and effects are configured in `scripts/before-thursday-audio.mjs`.
`--synth` uses the shared local synthesizer instead. Like the main promo, it draws in the machine's
Roboto, or the system face without it; no font is shipped. Keep rendered MP4s and WAVs local. Like the main
promo it encodes with `ffmpeg` when it is on PATH and with macOS's AVFoundation otherwise, and the 4K master and
its SubRip captions are all it makes: YouTube serves the smaller sizes.

Open the exported MP4 directly to review it. The HTML stage files are rendering inputs, not a
review site. Static reading holds reuse a captured image while still encoding every
frame at 60 fps.

## Historical review artifacts

`redesign/mock-review.html` is the three-column **Original → First redesign → Latest revision** comparison, and
`redesign/` holds only what it shows: the images from before the redesign under `original/`, and the first redesign's
PNGs beside it. Its latest column links to the canonical `assets/` images. The proposal renderer and `--mock` flag
are retired; the approved artwork is entirely code-generated.

Platform specifications were checked against [Chrome's image guide](https://developer.chrome.com/docs/webstore/images)
on 22 October 2026. Rendering files locally does not upload a listing or publish an extension release.
