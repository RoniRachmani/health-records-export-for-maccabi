# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: the curious, tech-comfortable Maccabi member.** Israeli, reads English, installs Chrome extensions and
already uses ChatGPT or Claude. The first export is usually curiosity ("let's see what's in there"); stressful moments
(a result out of range, a new diagnosis, a specialist visit) bring them back, but rarely bring them in.

**Returning: people who love their data.** People with a chronic condition, people optimising their health, people who
like charts. They come back for trends, dashboards and plans, and keep adding to what they have.

**One account, one member.** The extension exports the signed-in account and never switches family members. A
caregiver signed in as the person they care for is a member here.

**A second reader: the doctor.** What the assistant makes from the export may be shown to a doctor, who needs to be able
to rely on it (one doctor's answer so far: a direction, not a quote).

## Product Purpose

Maccabi Health Records Takeout (store name: Maccabi Health Records Takeout - Ready for AI) is a Chrome MV3 extension
that saves a member's whole Maccabi Online history (the full medical file, plus every result, visit, prescription,
referral, vaccination and letter the site has) as one ZIP on their own computer, written to be opened in the Claude or
ChatGPT desktop app. The assistant then acts as a genius friend who's read the whole file.

Value, in order: **wholeness** (everything in one place, including what the site's own screens cut off); **a friend
who's read all of it** (answers, spots what stands out, names the record behind every answer; it advises, you and your
doctor decide); **yours to keep, and to grow** (add records over time, so it becomes a health record you keep).

Success now: 50 installs (the plan in `docs/launch.md`). Longer term: members who come back and keep adding to their
record.

## Positioning

Maccabi Online shows records one page at a time, within date limits (the medical-file form starts in July 2020; several
sections go back 3 years), and the AI health tools only reach U.S. providers. This export orders the medical file for
the widest range Maccabi allows (a real one began in infancy) and connects years and screens the site keeps apart: a
result to the referral it led to, a prescription to what was bought. The Maccabi app already covers simple admin (open
referrals, renewals); the edge is connecting, not listing what's open. Full messaging, pillars, use cases and claims:
`docs/positioning.md`, which every member-facing surface follows.

## Operating Context

- **The run:** the member signs in to Maccabi Online themselves, opens the popup, presses Start export, and keeps the
  Maccabi tab open while the run collects; the medical file is ordered first and downloaded last (it can take a while,
  and the popup says what is happening meanwhile). The ZIP lands in Downloads.
- **After:** the member opens the unzipped folder in the Claude desktop app (paid plan) or ChatGPT Work; the export's
  README is the assistant's instructions. The website's guide (`#where`, `#ask`) shows how, and the popup and the
  "Export ready" notification link there.
- **Surfaces this file covers:** the popup (`src/extension/popup/`), the shipped pages (`public/privacy.html`,
  `public/terms.html`), the landing page (`site/`, maccabi.ronirachmani.com), and the Chrome Web Store images, promo
  video, poster and link previews (`store/`). The internal research tools (terminal export, live run, drift check,
  endpoint scan) are never member-facing and are out of scope.

## Capabilities and Constraints

- **Read-only, except one call:** ordering the medical file is the only request that changes anything (it sends an
  SMS). Nothing marks items read, returns credentials or touches payments. Requests are paced 300 ms apart.
- **Local only:** records go from Maccabi Online to the member's computer and nowhere else; staging is cleared when the
  ZIP downloads, and an abandoned run is discarded after 7 days. The extension requests nothing but Maccabi Online.
- **Resumable:** a paused run, a restarted service worker or a Chrome restart continues where it stopped.
- **Chrome caps the popup at 600px tall:** every non-disclosure state stays under it (the running view is 593px).
- **The landing page:** no script, no fetched font, one cookieless visit counter in the footer, no sideways scroll at
  375px; motion is CSS only and ends exactly where the still page is.
- **Builds are not minified** so anyone can read what ships; the code is open source.
- **Not included in an export:** see the README's *Not included*; never imply otherwise.

## Brand Commitments

- **Name:** three forms only, from `src/extension/shared/name.ts` (Maccabi Health Records Takeout; Maccabi Health
  Records Takeout - Ready for AI; Health Records Takeout). `repoRules.test.ts` enforces the spelling.
- **Unofficial, everywhere:** not affiliated with, endorsed by or sponsored by Maccabi Healthcare Services. The popup
  header carries an *Unofficial* chip on every screen with the full disclaimer.
- **Never use Maccabi's logo, wordmark or any brand asset.** The register sits comfortably next to Maccabi Online while
  staying the extension's own. Store art stays on a placeholder page, never Maccabi's site.
- **Third-party marks as supplied:** Google's Chrome Web Store badge (bordered version, resize only, links to the
  listing) and GitHub's Invertocat (unrecoloured, the quietest thing in its row).
- **Voice** (`docs/positioning.md`, *Voice and tone*): lead with the member's outcome; show, don't tell; show the
  assistant connecting at least two records; relatable, not clinical ("cholesterol", not "LDL"); the picture is the
  answer, with a short takeaway only when needed. Too much about privacy reads as suspicious: one plain line where it
  belongs. Not a mascot's warmth.

## Evidence on Hand

- Made-up demo records only, ever, in every picture (the demo member and use-case data: `docs/positioning.md`,
  `docs/healthhq-use-cases.md`). Never real data.
- The one real screenshot is `docs/images/screenshot.png`, which identifies no one.
- Store images and video poster: `store/assets/`; the one-minute narrated film on YouTube.
- Confirmed claims and their evidence: `docs/positioning.md` *Claims* (e.g. "back before 2020", "names the record
  behind every answer", from a real export on 12 October 2026).
- No testimonials, user counts or reviews to quote yet; don't invent any.

## Product Principles

1. **The member's outcome first.** The extension is how they get it; every surface shows the product itself.
2. **Connect, don't list.** The value is joining years and screens the site keeps apart.
3. **Theirs, locally.** Nothing leaves the member's computer; say it once, plainly, where it belongs.
4. **Honest and checkable.** Unofficial, read-only, open source, and every answer names its record.
5. **Calm, not clinical.** It explains and suggests; the member and their doctor decide.

## Accessibility & Inclusion

WCAG AA for every text colour on every surface. Light scheme only (`color-scheme: light`, which also keeps Chrome's
auto-dark-mode off). `prefers-reduced-motion` gets a page where nothing moves. The popup's header disclaimer is also
its accessible description. Copy is in English for members who read English; it reads Hebrew records and answers in
plain English.
