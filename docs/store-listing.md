# Chrome Web Store listing

What to enter on the Chrome Web Store developer dashboard for each tab. The text below matches version 1.0.0. When
the extension changes, update this file along with it (see [Keeping it true](#keeping-it-true)).

## Before each upload

A new package follows [CONTRIBUTING.md's *Releasing*](../CONTRIBUTING.md#releasing): the version bump, the notes, the
*Release* workflow, then the ZIP from the release uploaded on the **Package** tab. The store rejects a package whose
version isn't higher than the published one.

If the popup changed, re-render the images as [the artwork guide](../store/README.md) says, on a Mac without Roboto.
The promo video shows the popup too: re-render it with `npm run store-video`, refresh its poster with
`npm run store-assets -- poster`, and re-upload the video to YouTube (see [Promo video](#promo-video)).

For an image-only listing update, regenerate the selected images with `npm run store-assets`, review
`store/assets/review.html`, and upload the eight PNGs in `store/assets/store-artwork.zip` to their matching graphic
fields. Do not upload this artwork ZIP as an extension package. Image-only updates need neither a version bump nor a
new package.

## Store listing tab

### Product details

**Title** comes from the manifest's `name`: Maccabi Health Records Takeout - Ready for AI

**Summary** comes from the manifest's `description` in `manifest.config.ts`. It has 128 characters, and the limit is 132:

> Your whole Maccabi history, and a genius friend who's read all of it: save your records, then ask Claude or ChatGPT. Unofficial.

**Description** (plain text. The store shows line breaks but doesn't render Markdown). It follows
[positioning.md](positioning.md): the subline, then the three values in order (the whole history, a friend
who has read it, yours to keep), then how to get there, with privacy and price said once near the top and the details
near the end. It leaves out the headline: the store prints the summary, which opens with it, right above.

```
Save everything from Maccabi Online to your computer, then ask anything: what changed, what stands out, what to do next. Open the export in the Claude or ChatGPT desktop app, and the assistant reads every record, written in Hebrew, and answers in plain English.

Maccabi Online shows your records one page at a time, within date limits. This extension puts every record in one place, where an assistant can read all of it. It's free, and your records stay on your computer.

EVERYTHING, IN ONE PLACE
Your full medical file, ordered for the widest range Maccabi allows, plus every result, visit, prescription, referral, vaccination and letter the site has:

• Test results, lab histories and result PDFs
• Visit summaries from the last 12 months, with their PDFs
• Prescriptions, your full pharmacy purchase history and the purchase report
• Referrals, approvals and information pages
• Vaccinations and the vaccination booklet
• Letters, messages with your doctor, and documents you uploaded
• Hospital stays, with discharge letters when the site has them
• Your member details, entitlements and assigned doctors

A FRIEND WHO'S READ IT ALL
Ask about you, not the internet's average person:
• "What stands out in my records?" The big picture in a minute.
• "What's one thing I should do today to improve my health?" Small, doable, and tied to your own numbers.
• "What might I be due for?" Catch what's due before it's overdue.
• "What changed in my latest blood test?" A new number next to all your old ones.
• "What should I raise with my doctor on Thursday?" Walk in prepared.
• "Anything in my history a new doctor should know?" Your past, remembered.

Or ask it to make something:
• A chart of your cholesterol, blood sugar or blood pressure over the years
• A chart of what you've spent on medicines, and what insurance covered
• A one-page summary for a new doctor

Every answer names the record it came from, so you can check it. The assistant advises; you and your doctor decide. For urgent symptoms, call a doctor or emergency services, not an assistant.

YOURS TO KEEP, AND TO GROW
Take it to a private doctor or one abroad, and keep it through a move or a switch of health fund. Add a private clinic's letter or a new result as you go, and tell the assistant what the records can't know, like what you take now. It keeps notes in a folder of its own, so the export grows with you.

HOW IT WORKS
1. Log in to Maccabi Online as usual.
2. On that tab, click the extension's icon and press Start export.
3. Keep the tab open and in front. Usually after a few minutes (up to 35 if the medical file is slow to arrive), the ZIP is in your Downloads folder and Chrome lets you know.
4. Unzip it and open the folder in an assistant's desktop app: in Claude, Project or folder under the message box; in ChatGPT, Work, then Choose project. Claude Code and Codex work too.
5. Start with "Read README.md first. Then summarize my health history from my full medical file."

The desktop app is what reads the whole folder: a chat takes a few dozen files, and an export has hundreds. Claude's desktop app needs a paid plan for now. ChatGPT Work is in the free plan too, where it has rolled out, with limited usage.

While it runs, the tab moves to the medical-file page and back, and the extension keeps your Maccabi session alive. If the session ends anyway, the export pauses: log in again and press Resume, and nothing collected is lost.

BEFORE YOU START
Each export orders a fresh copy of your full medical file, which replaces the previous one on the site, and Maccabi Healthcare Services texts you about the order. A second export the same day uses that copy. Ordering this file is the only change the extension makes to your account.

WHAT THE ASSISTANT IS ASKED TO DO
The ZIP's README is the assistant's instructions. Besides naming its sources, it asks the assistant to say plainly when something needs a doctor soon, not to diagnose or advise a change of treatment, not to take a gap in the export for something that never happened, and to keep your name, ID number and contact details out of web searches and other tools.

WHAT YOU GET
One folder for each part of the site, each record as the site's own data (JSON) with its PDF beside it. The full medical file is at the top of the ZIP, and a README explains the rest.

Not included: imaging studies (DICOM), which the site only opens in its own viewer, visits older than 12 months, and referrals, approvals and info pages older than 3 years, which the site doesn't show. If an item fails to download, the export carries on, and the popup lists it at the end.

PRIVACY
The extension connects only to online.maccabi4u.co.il, uses the session you're already logged in with, and has no servers, analytics or tracking. It deletes its own copy of your files once the ZIP is saved, and you choose which AI assistant, if any, reads them. It's open source and not minified: https://github.com/RoniRachmani/health-records-export-for-maccabi

The ZIP isn't encrypted, so keep it somewhere safe. An AI service you open it in can read it: check what it keeps, turn off training on your chats where you can, and keep your records in a project of their own.

Use the extension only with your own account, or with an account whose records you're legally entitled to access. It copies what Maccabi Online provides. It isn't medical advice, and the export isn't an official copy of your records.

Unofficial. Not affiliated with, endorsed by or sponsored by Maccabi Healthcare Services.
```

**Category:** Well-being, the store's category for self-help and personal development and the nearest it has to health.
Under Tools, the listing was shown beside AI chat exporters.

**Language:** English, the language of the extension's interface.

### Graphic assets

The approved design, selected on 25 October 2026, lives in `store/assets/`. How to render, check and upload it is
in [the artwork guide](../store/README.md); this section says what goes in each field.

| Field | Selected file | Shows |
|---|---|---|
| Store icon (128×128) | `store/assets/icon-128.png` | The established navy folder and download arrow with the pink offset, on transparent padding |
| Screenshot 1 | `store/assets/screenshot-1-ask.png` | "Your whole Maccabi history. Ready to ask." Simplified folder illustration on white, feature pills, and a synthetic assistant finding with a source |
| Screenshot 2 | `store/assets/screenshot-2-whole.png` | "Years of records. One place." An illustrative export directory with distinct document and folder icons, plus the pink-line "Original files. Organised folders." callout |
| Screenshot 3 | `store/assets/screenshot-3-advice.png` | "Better questions. A fuller picture." Prompt ideas in pale-blue chat bubbles, and a synthetic vitamin D history with three dated results and a source |
| Screenshot 4 | `store/assets/screenshot-4-start.png` | "Log in. Click Start. Keep the ZIP." The real popup exporting at 47%, over a synthetic browser page, with completed and current sections |
| Screenshot 5 | `store/assets/screenshot-5-open.png` | "Your history. Yours to explore." The completed popup over a browser page, beside numbered Unzip, Open and Ask steps |
| Small promo tile (440×280) | `store/assets/promo-small-440x280.png` | Two understated document shapes behind the folder mark, on a full pale-blue background, with no text |
| Marquee promo tile (1400×560) | `store/assets/promo-marquee-1400x560.png` | "Your whole history. Now in your hands." Navy and magenta text on white, beside the same simplified illustration without a background panel |
| Global promo video | https://youtu.be/ypmsdEyAXS8 | Existing optional video; its separate renderer is described below |

Upload screenshots in the numbered order above. They are opaque, full-bleed 1280×800 PNGs; the icon retains alpha.
They are drawn at exactly those sizes, and at no other.
The images follow the existing design system and [positioning](positioning.md), with a small **Unofficial** chip
beside the product title instead of a full disclaimer footer. Screenshots 1 and 3 label illustrative assistant output;
screenshot 2 labels its export folder; screenshots 4 and 5 use the actual popup with synthetic states from
`store/src/mock-chrome.ts`. They never access a real account. Their background is a browser with a placeholder page,
not a capture of a member's records. The packaged extension icon and popup are unchanged by this artwork renderer.

All current illustrations, copy and layout are composed in code; no AI image generation is needed to rebuild them.

### Promo video

The store's video field takes a **YouTube link**, not a file. The one to paste is
**https://youtu.be/ypmsdEyAXS8**, on the [Health Records Export for Maccabi](https://www.youtube.com/@Health-Records-Export) channel, with the title
and description [below](#on-youtube). `npm run store-video` renders the video to `store/assets/promo-video.mp4`
(3840×2160, 60 fps, 64 seconds, with narration). YouTube can't swap the file under a link, so a re-render is a
new upload with a new link: paste it on the dashboard and put it in the README, in place of the one above.
Upload `store/assets/promo-captions.srt` with it as the video's English subtitles (YouTube Studio → Subtitles →
Upload file → With timing): it is the narration at the seconds it is spoken, written by
`npm run store-video -- --captions`: a phrase per cue, timed by word with ElevenLabs' forced alignment when
`ELEVENLABS_API_KEY` is in `.env`, else a whole line per cue. Write it again whenever the narration or its timing changes.

It is not committed — it is rebuilt from `store/src/video.ts`, which draws it a frame at a time in headless
Chrome. Like the screenshots, it shows the real popup fed made-up states (`store/src/mock-chrome.ts`), driven
through a whole export by run states built from the real `PLAN` and `WEIGHTS`, so the bar, the step names and the
section list move as they do in an export. Nothing in it comes from a real account: the record cards, and the
file names that stream past while the export runs, are made up, in the collector's own `<date>_<id>_<title>` form.

What it shows, in order, tells [positioning.md](positioning.md)'s story about its demo member: what it is for, first: a
generic assistant opened on the export, saying what stands out in it and naming the file it came from (`chatWindow`
with `STANDS_OUT`) · record cards from all over the site, under "Maccabi Online shows your records one page at a time", pulled into the extension's folder ·
the name and the headline · the clicks that start an export, on a placeholder page, then the camera closing in on the
popup · the export running, sped up, beside the files it writes and the progress badge on the toolbar icon · the
finished ZIP, which opens into its folders ("your whole history, in one place"), then a file of the member's own
dropped into it ("yours to keep, and to grow") · "Ask anything": the use cases as pill tabs over a pink panel, two of
them opened in turn, each up long enough to read · the assistant again, with advice tied to the member's own numbers and its source (`ONE_THING`) ·
the closing card, with the one line on privacy ("Stays on your computer") beside "Free on the Chrome Web Store", and
the website's address. The disclaimer is on the title and closing cards, and the popup's own *Unofficial* chip (the
whole disclaimer is its tooltip) is on screen whenever the popup is.

The README shows the video as a poster that links to it: `store/assets/video-poster.png`, one frame of the linked film
with a play badge over it, drawn by `npm run store-assets -- poster`. Re-render it whenever the video changes. For now
the README, the landing page and the link above point at an upload of the Before Thursday draft, so the poster recipe
in `scripts/store-auxiliary.mjs` takes its frame from `film-story.html?poster`; the promo's is `video.html?poster`.

The soundtrack is mixed from the same timeline (`scripts/soundtrack.mjs`). The music is Eleven Music v2.5 and the
effects ElevenLabs Sound Effects (`scripts/eleven-sound.mjs`), used under ElevenLabs' commercial licence, which its paid
plans carry. `--synth` plays the score and effects that script synthesises from oscillators and noise instead, which
need no licence and which the film was first timed to: that score is twenty bars
from the start to the closing card (`BARS`): two under the opening answer (`INTRO`, which is `OPEN` in
`store/src/video.ts`), and two under the assistant's part at the end. Lengthen or shorten a part and the tempo follows,
unless the bar count changes with it. The narration is
`NARRATION` in `store/src/video.ts`, spoken by ElevenLabs in "Emma – Professional Commercial Voice", a Voice Library
voice, which needs ElevenLabs' Creator plan or above to speak again. To re-record it, make one take of the text
`npm run store-video -- --script` prints (ElevenLabs' web app, or its connector for Claude; model `eleven_v4`),
then `npm run store-video -- --import <take.mp3>`: the take is cut into lines at the `[long pause]` the script leaves
between them, or, with `ELEVENLABS_API_KEY` in `.env`, on its words, aligned to the script by ElevenLabs. v4 reads a line more slowly on its own than inside the whole script, so re-record a single line with the
line before it and keep only the second half. For another model, set `ELEVENLABS_MODEL` for all three commands (for
`eleven_multilingual_v2` the pauses become SSML breaks); clips are cached under the model that spoke them. With `ELEVENLABS_API_KEY` in
`.env` the lines are asked for one by one instead. Either way they are cached in `.cache/narration/`. The render
stops before the first frame if a line would run into the next one. ElevenLabs' free plan is for non-commercial
use only and asks to be credited; a paid plan is what allows commercial use of what it speaks.

#### On YouTube

Upload it as **Unlisted** or Public (the store cannot show a private video), and turn off ads and end screens so
nothing is suggested over the last frame.

**Title** (the version in brackets is the release the film shows; change it with a new upload):

```
Ask Claude or ChatGPT about your Maccabi Online medical records – free Chrome extension [v0.8.13]
```

**Description** (plain text with no links; the chapter times are the film's parts, `runFrom`, `saved` and `uses` in `T` in
`store/src/video.ts`, so retiming the film means changing them here and on YouTube; YouTube shows chapters only
when each is at least 10 seconds long. It is the store description cut down, in the same order and words, so change
them together. Unlike the store's, it opens with the headline, since the video's title isn't the summary):

```
Your whole Maccabi history, and a genius friend who's read all of it.

Save everything from Maccabi Online to your computer, then ask anything: what changed, what stands out, what to do next. This free Chrome extension saves every record the site has, and every PDF, as one ZIP, and you open the folder in the Claude or ChatGPT desktop app. The assistant reads every record, written in Hebrew, and answers in plain English.

Maccabi Online shows your records one page at a time, within date limits. This puts every record in one place, where an assistant can read all of it.

▶ Find it on the Chrome Web Store: Maccabi Health Records Takeout - Ready for AI

0:00 Your whole Maccabi history, and a genius friend who's read all of it
0:19 The export, start to finish (sped up)
0:30 Everything, in one place, and yours to keep
0:43 Ask anything

EVERYTHING, IN ONE PLACE
• Your full medical file, ordered for the widest range Maccabi allows
• Test results, lab histories and result PDFs
• Visit summaries from the last 12 months, with their PDFs
• Prescriptions, your full pharmacy purchase history and the purchase report
• Referrals, approvals and information pages
• Vaccinations and the vaccination booklet
• Letters, messages with your doctor, and documents you uploaded
• Hospital stays, with discharge letters when the site has them
• Your member details, entitlements and assigned doctors

THINGS TO ASK
• "What stands out in my records?"
• "What's one thing I should do today to improve my health?"
• "What might I be due for?"
• "What changed in my latest blood test?"
• "What should I raise with my doctor on Thursday?"
• "Anything in my history a new doctor should know?"

Every answer names the record it came from, so you can check it. The assistant advises; you and your doctor decide.

YOURS TO KEEP, AND TO GROW
Take it to a private doctor or one abroad, keep it through a move or a switch of health fund, and add to it as you go: a private clinic's letter, a new result, notes from abroad.

HOW IT WORKS
1. Log in to Maccabi Online as usual.
2. On that tab, click the extension's icon and press Start export.
3. Keep the tab open and in front. Usually after a few minutes (up to 35 if the medical file is slow to arrive), the ZIP is in your Downloads folder.
4. Unzip it and open the folder in an assistant's desktop app. In Claude, choose Project or folder under the message box. In ChatGPT, switch to Work, then choose the folder under Choose project.
5. Start with "Read README.md first. Then summarize my health history from my full medical file."

The desktop app is what reads the whole folder: a chat takes a few dozen files, and an export has hundreds. Claude's desktop app needs a paid plan for now. ChatGPT Work is in the free plan too, where it has rolled out. Its usage is limited, and a large export may need more.

Each export orders a fresh copy of your full medical file, so Maccabi Healthcare Services will text you about the order. That is the only change the extension makes to your account.

PRIVACY
Your records stay on your computer, and you choose which AI assistant, if any, reads them. The extension connects only to online.maccabi4u.co.il, has no servers, analytics or tracking, and is open source.

תוסף לא רשמי לכרום ששומר במחשב שלכם עותק של הרשומות הרפואיות ממכבי אונליין – בדיקות, ביקורים, מרשמים, מכתבים והתיק הרפואי המלא – בקובץ ZIP אחד. ממשק התוסף באנגלית.

The narration is an AI voice, and the music and sound effects were made with AI (ElevenLabs, including Eleven Music). The records shown are made up.

Unofficial. Not affiliated with, endorsed by or sponsored by Maccabi Healthcare Services.
```

### Additional fields

**Official URL:** `ronirachmani.com`, once chosen on the dashboard. The domain is verified in Google Search Console
(a Domain property, verified through the DNS provider on 5 October 2026), and the site's sitemap,
`https://maccabi.ronirachmani.com/sitemap.xml`, is submitted there. The dashboard offers the domain only to the Google
account that verified it, so it has to be the publisher's account.

**Homepage URL:** https://maccabi.ronirachmani.com/

The landing page, published from `site/` by `.github/workflows/pages.yml`: it shows what the export is for and how
to get one, and links to the source. The old `ronirachmani.github.io` addresses redirect to this domain.

**Support URL:** https://github.com/RoniRachmani/health-records-export-for-maccabi/issues

**Mature content:** No

## Privacy practices tab

### Single purpose

```
Saves the signed-in member's own medical records from Maccabi Online (online.maccabi4u.co.il) to a ZIP file on their computer.
```

### Permission justifications

**Host permission** (`https://online.maccabi4u.co.il/*`):

```
Reads the signed-in member's records and their PDFs from Maccabi Online, using the session the member is already logged in with. Each export also orders the member's full medical file, which the member is told about before starting. The extension accesses no other site. activeTab isn't enough: its access ends when the tab navigates, and an export moves the tab between the site's pages and can run for up to 35 minutes.
```

**activeTab:**

```
When the member opens the popup, reads the current tab's address to tell whether it is on Maccabi Online's sign-in page (mac.maccabi4u.co.il). If it is, the popup asks the member to finish logging in there instead of opening a second Maccabi Online tab. Nothing is run on that page and nothing is read from it but its address.
```

**scripting:**

```
Runs short functions in the Maccabi Online tab the member is logged in on, and only there. The functions do three things:
1. Read the site's session token so the extension can make requests as the logged-in member. When the token is stale, they clear it so that the site issues a new one. They also tell whether the site is showing someone else instead of the logged-in member (a family member, or an account the member manages), so that an export doesn't start then; only which of these it is leaves the page, never a member ID.
2. Send the few requests that the site accepts only from its own pages: the legacy medical-file services and the medical file order.
3. While an export runs, dispatch a mousedown event on the page every 4 minutes (and reset the page's own idle timer on legacy pages). Maccabi Healthcare Services logs members out after 6 minutes without a click or keypress, and an export can run for up to 35 minutes without user input. The member is told about this before the first export, and it stops as soon as the export ends.
```

**downloads:**

```
Saves the finished ZIP to the Downloads folder. When the member presses "Show in folder", it shows the ZIP there.
```

**storage:**

```
Keeps the export's progress so that the popup can show it and a paused export can resume. Keeps the session token in memory-only session storage while an export runs. Also records when the medical file was last ordered, so that a new export does not order it again and make Maccabi text the member again, and which version of the Terms of Use and Privacy Policy the member accepted.
```

**unlimitedStorage:**

```
Holds the collected records and PDFs in the extension's IndexedDB until the ZIP is built. A long medical history can exceed the default quota. The files are deleted as soon as the ZIP is saved.
```

**offscreen:**

```
Builds the ZIP as a blob URL for chrome.downloads, and parses two HTML tables that the site returns. The service worker can do neither, because it has no DOMParser and can't create blob URLs.
```

**alarms:**

```
Sets a 30-second heartbeat while an export runs, so that the export continues if Chrome stops the service worker (cleared when the export ends), and schedules a 7-day cleanup alarm for a paused, stopped or finished export so abandoned staged files and run state are deleted automatically.
```

**notifications:**

```
Tells the member when the export is ready, or when it needs them to log in again, bring the Maccabi Online tab back to the front or try again.
```

### Remote code

**No, I am not using remote code.** Everything runs from the package, which is built without minification so
reviewers can read it.

### Data usage

The store's user data FAQ says data must be declared even when it's only processed and stored on the user's own
device. Check these five:

| Type | What the extension handles |
|---|---|
| Personally identifiable information | Name, ID number, birth date and the other member details in the profile, which the export saves. The popup also shows the member's first name. |
| Health information | The medical records themselves |
| Authentication information | The site's session token and the member ID. The popup reads them from the Maccabi Online tab when it opens, and they're kept in `chrome.storage.session` while an export runs. |
| Personal communications | The member's inquiries to doctors, from the Communication with doctor section |
| Website content | The pages and files the extension reads from Maccabi Online |

Leave financial and payment information, location, web history and user activity unchecked.

### Certifications

Check all three:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Privacy policy

**URL:** https://maccabi.ronirachmani.com/privacy.html

The same policy ships in the extension as `privacy.html`.

## Distribution tab

**Payments:** Free of charge.

**Visibility:** Public.

**Regions:** All regions, because members also use Maccabi Online from abroad.

## Test instructions tab

**Username** and **Password:** Leave both empty. See the instructions below for why.

**Additional instructions:**

```
Works only for Maccabi Healthcare Services (Israel) members logged in to https://online.maccabi4u.co.il. Login needs an Israeli ID number and an SMS code or password, so we can't provide a test account.

Without a login, the popup shows "How the export works" and reads nothing until you press "Agree and continue". Then it shows "Log in to Maccabi Online".

Source: https://github.com/RoniRachmani/health-records-export-for-maccabi (docs/endpoints/ lists every request). The package isn't minified.
```

The store allows 500 characters here. This text has 499.

## Keeping it true

This page repeats facts that are defined elsewhere in the repo. When one of these changes, update the matching part
of this page:

| Change | Also update |
|---|---|
| Popup layout or wording | Run `npm run store-assets` for the selected images; inspect the latest revision. Re-render the video with `npm run store-video` and its poster with `npm run store-assets -- poster`. Check the description and test instructions. |
| A section is added, renamed or dropped | Description list, `FOLDERS` in `store/src/parts.ts`, README |
| A permission is added or removed | Permission justifications here, the manifest, `docs/privacy.md`, `public/privacy.html`, README |
| A new kind of data or request | Data usage here, the privacy policy, `docs/endpoints/endpoints.json` |
| A link the popup or a notification opens on the web | The privacy policy's line on the links the extension opens (`docs/privacy.md`, `public/privacy.html`) |
| The manifest's `description` | Summary here (132 characters at most) |
| What the export's README asks of the assistant (`shared/readme.ts`) | The description's "What the assistant is asked to do" and "Yours to keep, and to grow", the README's *Hand it to an AI assistant*, the assistant examples in `store/design/listing.mjs`, and `STANDS_OUT` and `ONE_THING` in `store/src/parts.ts` for the original images and video |
| The questions to start with, or the Ask and Build use cases in [positioning.md](positioning.md) | The description's "A friend who's read it all", YouTube's "Things to ask", the README's list, the prompt examples in `store/design/listing.mjs`, and `FOLLOW_UPS` in `store/src/parts.ts` for the original images and video |
| Health in ChatGPT, or another assistant's medical-record connection, reaches Maccabi or opens to Israel | *Alternatives the customer has* and the positioning statement in [positioning.md](positioning.md). Customer-facing copy doesn't mention those tools, so nothing else changes |
