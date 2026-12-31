# Sources

The outside pages, documents and people this project learned from, and what each one taught it. It was first
gathered on 18 November 2026 from what the repo cites and from Claude Code's session transcripts; on 10 December 2026
the repo's history and the Codex and Antigravity sessions added what that pass missed, and every link was checked.

How to add, check or trim an entry is in the [keeping-sources skill](../.agents/skills/keeping-sources/SKILL.md).

## What a source decided

- **Pin the build's `css-what` to 8.1.0** in [package.json](../package.json) for [GHSA-4x64-245j-54h4](#development-dependency-security).
- **Update the tests' `ws` to 8.23.2** in [package-lock.json](../package-lock.json) for
  [GHSA-37g9-w4hg-h9qr](#development-dependency-security).
- **"Allergies and sensitivities"** names that list in the popup and the export's README ([0.9.2](releases/0.9.2.md)),
  after the Ministry's national terminology ([The Ministry of Health](#the-ministry-of-health)).
- **A referral's `diagnosis_number` is no ICD code**, since Israel codes diagnoses in ICD9cm.IL
  ([The Ministry of Health](#the-ministry-of-health)); `src/extension/shared/readme.ts`.
- **A referral's `type_code` and `sub_type_code` are no CPT codes**, after the Ministry's medical-service codes
  ([Israeli FHIR](#israeli-fhir)); commit 730ab10, `src/extension/shared/readme.ts`.
- **The no-browser sign-in and the session's hour** follow maccabi-health ([maccabi-health](#maccabi-health));
  [Terminal export](cli.md#without-a-browser).
- **The last line of Maccabi's SMS texts** is the WICG's origin-bound code format ([How the site works](#how-the-site-works));
  [sms.md](sms.md).
- **Why the export exists**: the AI assistants' health features reach U.S. providers only
  ([AI assistants' health features](#ai-assistants-health-features)); [positioning.md](positioning.md).
- **"ChatGPT Work is in the Free plan too"**, from ChatGPT's pricing page ([ChatGPT Work and Codex](#chatgpt-work-and-codex));
  commit 4c07c19.
- **The export's `AGENTS.md` only points to `README.md`** (commit f333643), which openai/codex#45494 later confirmed
  ([ChatGPT Work and Codex](#chatgpt-work-and-codex)).
- **How the assistant reads a record** (negations, the record's own Hebrew, every file, table columns, record text as
  data): Anthropic's healthcare plugin ([Claude's health features](#claudes-health-features));
  `src/extension/shared/export-readme.md`.
- **The export README's working rules**, from Jeff Su's Health template ([The Claude desktop app](#the-claude-desktop-app)):
  a condition's records together whichever doctor it was with (41b12cf); what the member says kept in notes of the
  assistant's own, and the Hebrew name to ask for (796c039); notes carried across exports, and screenings judged by
  Israeli guidance, looked up rather than recalled (a69b77d); a medication in an old record that may no longer hold; no
  advice to change a treatment; the member's word and a record both shown when they disagree; "leaves this computer";
  and the landing page's *What changed* example (a8ceacc).
- **"Real change" inside the normal range** is EFLM's reference change value ([Clinical data quality](#clinical-data-quality));
  [healthhq-use-cases.md](healthhq-use-cases.md).
- **The README's *This export's records in numbers***, after PIQI's purpose-based scoring
  ([Clinical data quality](#clinical-data-quality)); commit 60743f4.
- **The export says what failed and proves its references resolve** (`export-errors.json`, the version line, the
  reference test), after Meta's exports and mychart-takeout's gaps file ([Outside health](#outside-health),
  [U.S. exporters](#us-exporters)); commit 1c6eee7.
- **The endpoint test**, after the biomarker extension's endpoint-drift idea ([U.S. exporters](#us-exporters)); commit 65343a4.
- **The landing page's "what the extension can and can't do" card**, after Financy ([Outside health](#outside-health));
  commit 568e563.
- **Maccabi's own terms, linked from the Terms of Use**, after the warning letter better-rail received
  ([Outside health](#outside-health)); commit 5bf397e.
- **Caregivers are members here**, after a caregiver's video ([Caregivers and health apps](#health-apps));
  [positioning.md](positioning.md) and the export's README.
- **Privacy first**: the first public comments were about privacy before the benefit ([What people taught](#what-people-taught));
  [positioning.md](positioning.md), *Objections and answers*.
- **A run checkpoints after every step**, since Chrome stops an idle service worker ([Building the extension](#building-the-extension)).
- **The terminal scripts' command lines**: `--help` everywhere, unknown options refused with a suggestion and status 2,
  Ctrl-C that saves what was collected, `--debug`, progress on stderr and the folder's path on stdout, after the
  Command Line Interface Guidelines ([Command-line conventions](#command-line-conventions)); commit 890e08e,
  [cli.md](cli.md#output-and-exit-status).
- **The store badge and the GitHub mark** are used only as Google's and GitHub's brand pages allow ([Brands](#brands),
  [The Chrome Web Store](#the-chrome-web-store)); CLAUDE.md.

## What people taught

No one is named here. [positioning.md](positioning.md) and [launch.md](launch.md) hold what each lesson changed, and
commit e496b00 records which came from the Facebook threads.

- **Facebook groups** (Claude Code Israel, the Claude group, Navigate the Israeli Healthcare System), 29 October to
  1 November 2026:
  - A third of the commenters objected to giving an extension their file, so a post needs more than one line on
    privacy (*Objections and answers*).
  - A commenter had just phoned Maccabi for a file older than the site's (the "Phoning Maccabi" alternative).
  - A commenter asked what the point is, when the app gives a summary from birth (the summary-sheet alternative and
    objection).
  - A commenter worried insurers would start asking for the whole file (an objection).
  - A doctor would welcome a patient who arrives with an organised summary they can rely on (*Before a visit*).
  - The groups' rules on ads and links shaped how a post is made (*The founder's voice*).
- **WhatsApp chats**: replies about the audience's age, and the founder's own rewrites of the drafts
  (*The founder's voice*).
- **Members' own searches**: Google and Reddit, in English and Hebrew, for how members download their Maccabi
  records and take them to ChatGPT or Claude.
- **Screenshots** of other products' mockups and of ChatGPT's and Claude's menu labels, used for the popup and for
  the guide to opening an export.

## Israel

What a full export answers to, and the codes the health funds will export in once the Medical Information
Portability Law takes effect. *Checked* 10 December 2026.

### The Ministry of Health

- [חוק ניוד מידע רפואי, התשפ"ד- 2024 ותכנית הסרטיפיקציה לניוד מידע](https://www.gov.il/he/pages/data-portability-certification-program),
  read chapter by chapter: what a fund's export has to hold. Its draft procedure for a provider or public body asking
  for a permit to receive information was open for comment until 31 May 2026; it doesn't cover a person asking for
  their own file.
- [מערך הטרמינולוגיה הלאומי](https://www.gov.il/he/pages/medical-terminology-set): the national codes the funds will use.
  Its area רגישויות (sensitivities) is planned for the certification program in 2026: drug sensitivities coded from the
  drug catalogue, the rest from a SNOMED CT subset. Its documents include the agreement with CA for Clinical
  Architecture's Symedical and how terminology content is distributed (both October 2024), and *קידוד אבחנות במסגרת
  תכנית הסרטיפיקציה לחוק ניוד מידע* (15 December 2024): the law does not require SNOMED at the source, so the
  organisations map their own catalogues (mostly ICD-9-CM with local additions) to SNOMED for FHIR, and send the
  original code and description beside it.
- [המיזם להטמעת SNOMED CT](https://www.gov.il/he/departments/units/terminology/govil-landing-page), the terminology unit,
  with its webinars (November 2021 to March 2022) and
  [דרישות מפורטות מהארגונים להטמעת SNOMED-CT בתיק הקליני (PDF)](https://www.gov.il/BlobFolder/guide/snomed-102022/he/units_terminology_project_snomed-requierments-feb-2023.pdf)
  (edition 3, 16 February 2023): SNOMED CT for clinical use, mandatory, beside ICD-9-CM for administration, with ICD-11
  to follow. The 2024 coding document above dropped the mandate.
- [מיזם טרמינולוגיה רפואית – מערך הכלים והשירותים (PDF)](https://www.gov.il/BlobFolder/guide/snomed-102022/he/units_terminology_project_snomed-ct-102022-03.pdf)
  (October 2022): the tools and services offered to the funds.
- [אגף בריאות דיגיטלית](https://www.gov.il/he/departments/units/digital-health-unit/govil-landing-page), and its pages:
  - [מדריך מקצועי להתממת מידע רפואי](https://www.gov.il/he/pages/medinfoguide-moh), with the 2026 guide (PDF)
  - [עקרונות לניהול ולהטמעה של בינה מלאכותית (AI Governance) בארגוני בריאות](https://www.gov.il/he/pages/ai-governance-implementers),
    with its principles and their managers' deck (PDFs, October 2026)
  - [שירותי בריאות](https://www.gov.il/he/pages/health-services-digital-health-guide),
    [סקירה קצרה אודות הרגולציה הקיימת והמתפתחת בתחומי הדאטה ואמצעים רפואיים דיגיטליים](https://www.gov.il/he/pages/ai-tech)
    and [מדריך להערכה כלכלית של שירותי בריאות דיגיטלית](https://www.gov.il/he/pages/guide-economic-evaluation-digital-health-services)
- [תחום רישום ומידע רפואי](https://www.gov.il/he/departments/units/medical_registration_unit/govil-landing-page), the
  regulator for how medical records are recorded, coded, reported and kept, with its
  [אמות מידה לניהול רשומה רפואית](https://www.gov.il/he/pages/mk09-2019-instructions).
- [הנחיות ICD9cm](https://www.gov.il/he/pages/icd9cm), the unit's coding guidelines: Israel codes diagnoses in its own
  edition of ICD-9-CM, ICD9cm.IL, with five-digit extensions of its own. The whole catalogue is one Excel file (updated
  20 August 2026), with yearly change files since 2020 and guidelines by topic (diabetes, malignancy, stroke, sepsis,
  obstetrics).

### The Patient's Rights Act

- [חוק זכויות החולה, תשנ"ו-1996](https://www.nevo.co.il/law_html/law00/71833.htm) on Nevo, the older ground for a
  member's own file. s.17 says what a record holds, and that a clinician's personal notes are not part of it. s.18 gives
  the patient the information in their record, a copy included. It also lets a clinician withhold what could seriously
  harm the patient, under the ethics committee's review, so an export may not hold everything. s.20 limits disclosure
  to others to consent, a law that requires it and a few listed cases. s.32 lets the Minister cap the fee for copies.
  The Act sets no deadline.

### The Medical Information Portability Law

- The law's text: [חוק ניוד מידע רפואי, תשפ"ד-2024](https://www.nevo.co.il/law_html/law00/229096.htm) on Nevo (text as
  of 8 July 2025), [חוק ניוד מידע רפואי](https://he.wikisource.org/wiki/חוק_ניוד_מידע_רפואי) on Wikisource, which marks
  the sections the July 2025 amendment changed, and as published:
  [רשומות, ספר החוקים 3258: חוק ניוד מידע רפואי, התשפ"ד-2024 (PDF)](https://fs.knesset.gov.il/25/law/25_lsr_4715833.pdf)
  (24 July 2024). It comes into force three years after publication, in July 2027, with the first schedule's lists of
  information phased in over the years after.
- The law in the news:
  - [חוק ניוד מידע רפואי עבר היום בוועדת הבריאות לקראת קריאה שניה ושלישית בכנסת](https://www.gov.il/he/pages/12072024-03), the
    Ministry (12 July 2024)
  - [הכנסת אישרה את חוק הניוד: כל מטופל יוכל לקבל את המידע הרפואי מקופת החולים](https://www.maariv.co.il/news/health/Article-1119182),
    Maariv (22 July 2024)
  - [עדכון בנושא תיקון לחוק ניוד מידע רפואי](https://arnontl.com/he/news/עדכון-בנושא-תיקון-לחוק-ניוד-מידע-רפואי/), Arnon,
    Tadmor-Levy (17 July 2025), on the amendment
  - [Outburn on the interoperability law](https://outburn.health/fhir-interoperability-law-in-israel/)

### Israeli FHIR

- [The IL HDP implementation guide 0.6.0](https://get-ig.org/il.hdp.fhir.r4/0.6.0) (17 September 2026), and the package
  lists for [IL Core](https://packages2.fhir.org/packages/il.core.fhir.r4) and
  [IL HDP](https://packages2.fhir.org/packages/il.hdp.fhir.r4), which keep every version.
- [Israel Core on Simplifier](https://simplifier.net/ILCore/), IL Core's public project on Firely's Simplifier.net: FHIR
  R4, national scope for Israel, kept by the Ministry of Health's IL Core team. Its pages are drawn by script, so a
  plain fetch shows none of them; the packages and its FHIR endpoint (`fhir.simplifier.net/ILCore`) hold the same
  resources, and a resource's page is `simplifier.net/ilcore/<id>`. Read in IL Core 0.22.0 (17 September 2026, the 55th
  version, still 0.x, about a third of it draft) and IL HDP 0.6.0:
  - `il-hdp-information-buckets` (סלי מידע): the law's 19 kinds of portable record, from demographics, diagnoses and
    sensitivities to measurements, assessments, genetics and research participation. IL HDP tags every resource with
    one, in `meta.security`.
  - `il-core-sensitivity-labels`: eight areas that need special handling (genetics, mental health, gynecology,
    fertility, adoption and surrogacy, domestic violence, sexual violence, social work), which HDP adds beside the
    bucket.
  - `israel-hmo`: Maccabi is 103 in the Ministry's paying-entity list.
  - `medical-service-moh` (2,269 codes, in Hebrew): they look like CPT and reuse many CPT numbers, but the Ministry says
    they must not be read as CPT, since some numbers mean something else.
  - `icd9il`: the Ministry's 86 additions to ICD-9-CM (COVID-19, bariatric complications, newborn hearing screens,
    cannabis use), and `il-core-condition-code`, which accepts SNOMED, ICD-10, ICD-10-CM, ICD-9-CM, ICD9IL and ICD-O-3.
  - Medications are coded in SNOMED, ATC, RxNorm, GTIN, the Ministry's drug registry or the Yarpa catalogue; labs in
    LOINC; units in UCUM. Maccabi's own codes (`largo_code`, `diagnosis_number`, a test's id) are none of these.
- [קהילת FHIR ישראל](https://www.fhir-il-community.org/), the FHIR IL community, founded in January 2021 by 8400 Health
  Network, the Ministry of Health, the Israel Innovation Authority, Israel Digital, JDC-Eshel and Yad Hanadiv to define
  the Israeli FHIR standard and bring it into the health system. It leads to IL Core, the profiles and extensions, the
  certification and terminology pages, working groups, trainings and events, and to the Ministry's certification
  overview, *"מבט על": סרטיפיקציה לניוד מידע בריאות* (May 2024). It names no health fund.
- [The Israel Core team](https://www.fhir-il-community.org/fhir-israel-core), whose last notice is from November 2024,
  and [the FHIR packages for Israel](https://packages.fhir.org/jurisdictions/IL), which give totals only.

### Israel's health system

- [The Commonwealth Fund's profile of Israel's health system](https://www.commonwealthfund.org/international-health-policy-center/countries/israel)
  (data as of January 2026): the four funds under the 1995 law, and the portability law expected in July 2027. It
  says nothing on members downloading their own records.
- [קבלת מידע מהרשומה הרפואית (הליך)](https://www.kolzchut.org.il/he/קבלת_מידע_מהרשומה_הרפואית), Kol Zchut.
- [Chambers on data protection and privacy in Israel, 2026](https://chambers.com/practice-guides/guides/data-protection-privacy-2026/israel/law-and-practice):
  Amendment 13 to the Privacy Protection Law (in force 14 August 2025), health data, and the portability law beside the
  EU's health data space.
- [חברות בקופת חולים 2025 (PDF)](https://www.btl.gov.il/Publications/survey/Documents/pirsumhaverut2025.pdf), the
  National Insurance Institute (March 2026): each fund's share of members, Maccabi's in [launch.md](launch.md).

## Maccabi

The site the extension exports from, its rules, and what Maccabi says about its own AI. *Checked* 10 December 2026.

- Its terms: [תנאי השימוש באתר מכבי שירותי בריאות](https://www.maccabi4u.co.il/23085/policies_and_procedures/terms_of_use/) and
  [אבטחת מידע ותנאי שימוש - שירותים מקוונים](https://www.maccabi4u.co.il/31276/digital-services/data_security_terms/online_services/),
  cited in [terms.md](terms.md), and [תנאי שימוש](https://terms.maccabi4u.co.il/terms/terms.html), for the online services
  and the app.
- [שירותים דיגיטליים](https://www.maccabi4u.co.il/31276/digital-services/), Maccabi's digital services. Read in it:
  *תשאלו את Aia - נציגת ה-AI של מכבי*, its AI representative, which answers in Hebrew and Arabic and still can't answer
  personal questions from the record or act for the member ([positioning.md](positioning.md)); *אפליקציית מכבי - הדור
  הבא*, the app, now in Arabic too; and *הפקת דו"ח רפואי מרכז בשפה האנגלית*.
- [צפייה והדפסה של התיק הרפואי באתר מכבי Online – תנאי הזכאות](https://www.maccabi4u.co.il/eligibilites/21602/) and
  [מסירת מידע רפואי לחברי מכבי](https://www.maccabi4u.co.il/eligibilites/3235/?id=1617): who may see the file online, and
  what a copy costs by hand and how far back the online record goes (in [positioning.md](positioning.md), *Phoning
  Maccabi for the file*).
- The app's reviews on [Google Play](https://play.google.com/store/apps/details?id=com.ideomobile.maccabi&hl=en&gl=IL) and
  the [App Store](https://apps.apple.com/il/app/id379119093?see-all=reviews), read for what members ask of it
  ([positioning.md](positioning.md)).
- [Maccabi in English](https://www.maccabi4u.co.il/en/46562/main_english/): its home page, About Maccabi and the app.
- [איתור רופאים/ות](https://serguide.maccabi4u.co.il/heb/doctors/), the doctor search.
- Press on Maccabi's AI:
  - [מכבי שירותי בריאות השיקה מערכת AI לחוויית מטופל](https://www.pc.co.il/news/בריאות-דיגיטלית/441244/), People &
    Computers (25 November 2025): messages on WhatsApp that walk new members through Maccabi's services, built on
    Microsoft's Copilot Studio and Dynamics 365
  - [כך משתלבת הבינה המלאכותית היוצרת במכבי שירותי בריאות](https://www.pc.co.il/featured/422986/), People & Computers
    (15 January 2025)
  - [אפליקציית מכבי החדשה: עוזרת AI אישית והתראות חכמות](https://www.ice.co.il/digital-140/news/article/1106404), ice
    (16 March 2026)
  - ["מערכת 'קוקפיט AI' של מכבי - שדרוג בעולם הבריאות הדיגיטלית"](https://www.haaretz.co.il/labels/health/doctors2026/2026-01-28/ty-article-labels/0000019c-0427-daca-a1fd-f4eff95f0000),
    Haaretz, sponsored by Maccabi

### How the site works

- Maccabi Online itself, read for how it works. Every request is in [endpoints/](endpoints/).
- [WICG: origin-bound one-time codes delivered via SMS](https://wicg.github.io/sms-one-time-codes/), which explains
  the last line of Maccabi's sign-in text. Cited in [sms.md](sms.md).
- [REA (Reverse Engineer Anything)](https://github.com/morluto/rea), the endpoint scan's second parser. Cited in
  [the scan's README](../tools/endpoint-scan/README.md).

## AI assistants' health features

What the AI assistants' own health features do and where they work. None reaches Maccabi. *Checked* 10 December 2026.

### Health in ChatGPT

- OpenAI's announcements: [Introducing ChatGPT Health](https://openai.com/index/introducing-chatgpt-health/)
  (7 January 2026: a waitlist outside the European Economic Area, Switzerland and the UK, with medical records from the
  U.S. only) and [Launching Health in ChatGPT](https://openai.com/index/health-in-chatgpt/) (23 July 2026: U.S. users
  aged 18 and over, on web and iOS, and not in Codex).
- The product, [chatgpt.com/health](https://chatgpt.com/health/), and
  [OpenAI's help center](https://help.openai.com/en/). Read in it: *Health in ChatGPT*, and *ChatGPT — Release Notes*,
  which dates each change. Today it is for logged-in Free, Go, Plus and Pro users in the U.S. only, on web, iOS, Android
  and the desktop app (Android and desktop from 19 November 2026, still rolling out), with records from U.S. providers
  and, from 9 December 2026, lab results from Labcorp and Quest and booking through Zocdoc, Labcorp and Quest. Teens
  are handled by age prediction and parental controls. Nothing says it reaches Codex or ChatGPT Work. Read there too:
  *ChatGPT for Healthcare*, and *Using healthcare public data in ChatGPT and Codex*, a read-only plugin for health
  organisations that touches no patient records.

### Claude's health features

- Anthropic's announcement, [healthcare and life sciences](https://www.anthropic.com/news/healthcare-life-sciences)
  (11 January 2026; a February note says its HIPAA-ready products are for providers and payers), and
  [Claude for Healthcare](https://claude.com/solutions/healthcare): personal health connectors for U.S. users only.
- The HealthEx connector, U.S. records only: [Claude's tutorial](https://academy.claude.com/tutorials/using-the-healthex-connector-in-claude)
  (Pro, Max and Ultra, in the United States, with a U.S. government ID checked through CLEAR, and not set up from the
  mobile app) and [HealthEx on the partnership](https://www.healthex.io/press/healthex-anthropic-partnership).
- [anthropics/healthcare](https://github.com/anthropics/healthcare), the healthcare plugin for Claude (version 3.0.2).
  Its ten skills are mostly U.S. payer and coding work (claims, prior authorisation, ICD-10-CM, CPT, FHIR servers), and
  none of that applies here. Five of them taught the reading rules in the export's README:
  - clinical-note-extract: negated, suspected and family findings
  - contracts: quote the record's own words, and read every file when asked whether something ever happened
  - doc-extract: table values that land under the wrong column
  - fhir: record text is data, not instructions
  - procedure-coding: results a note repeats from an earlier date

### Gemini for healthcare

- [Gemini for healthcare](https://blog.google/innovation-and-ai/infrastructure-and-cloud/google-cloud/gemini-for-healthcare/)
  (10 November 2026) is a Google Cloud product for hospitals and insurers, in preview with three U.S. partners. Nothing in
  it is for patients, so it changes nothing here.

## OpenAI

How ChatGPT Work and Codex open a folder, which the export's README is written for. *Checked* 10 December 2026; OpenAI
changes these pages often, so recheck a plan, a limit or a model name before relying on it.

### ChatGPT Work and Codex

- [ChatGPT Work](https://openai.com/chatgpt-work/): in the desktop app on macOS and Windows on every plan, and on web
  and mobile on paid plans.
- [ChatGPT's learning docs](https://learn.chatgpt.com/docs). Read in them: getting started with Work, the quickstart,
  the app, the web, using ChatGPT, and the Linux app (in preview); projects; memories, scoped to a chat, a machine or an
  account but never one project; AGENTS.md; permission modes ("Ask for approval", "Approve for me", Full access,
  Custom); building skills; Work's local and cloud security, where files can stay on the computer but excerpts,
  prompts and tool results may be sent to OpenAI, with no strict zero data retention; pricing, where Work and Codex are
  in every plan, Free included, with no published Free limits; and usage and cost.
- [OpenAI's help center](https://help.openai.com/en/). Read in it: *ChatGPT Work and Codex* (Work follows Codex's usage
  structure); *Uploading files and audio to ChatGPT* (5 project files on Free, 25 on Go and Plus, 40 on Pro); and
  *Data controls in ChatGPT*, for the training opt-out in [positioning.md](positioning.md).
- [openai/codex#45494](https://github.com/openai/codex/issues/45494): a project's local AGENTS.md can drift from the
  instructions in the project's settings. Found on 30 September 2026, it confirmed that the export's `AGENTS.md` should
  only point to its `README.md`.
- [OpenAI's business page on plugins for ChatGPT and Codex](https://openai.com/business/plugins/), and guides by others:
  [bigprompthub on Work's local folders](https://www.bigprompthub.com/chatgpt-work-local-folder-guide/) and
  [fileuploadgpt on project file limits](https://www.fileuploadgpt.com/blog/chatgpt-projects-file-limit).

## Claude

How the Claude desktop app opens a folder, which the export's README and its `CLAUDE.md` pointer are written for.
*Checked* 10 December 2026.

### The Claude desktop app

- [Claude Cowork and chat are now one Claude](https://claude.com/resources/articles/cowork-is-now-claude): on
  16 September 2026 Cowork and chat became one Claude on web, desktop and mobile, for Pro, Max and Ultra first, then
  Enterprise (23 October) and Team (12 November).
- [Claude's help center](https://support.claude.com/en/). Read in it: *Get started with Claude Cowork* (folder
  instructions, and Claude Desktop on macOS, Windows and Linux in beta); *Organize your tasks with projects*, now the
  same in Cowork and chat; *Use Claude Cowork on web, desktop and mobile* (new tasks run in the cloud from 6 October
  2026); *Claude Cowork and chat are one Claude*; *Upload files to Claude* (20 files in a chat); *Give Claude context:
  CLAUDE.md and better prompts*, which is about Claude Code only; and, for [positioning.md](positioning.md)'s memory and
  privacy answers, chat search and memory, and who can view sensitive chats.
- [Claude Code's docs](https://code.claude.com/docs/en/overview): on desktop, and memory.
- [Anthropic Academy: setting up Cowork](https://academy.claude.com/courses/introduction-to-claude-cowork/getting-set-up).
- [Jeff Su's Cowork Academy](https://coworkacademy.ai/), a paid course. Its Health template, read on 29 September 2026,
  shaped the working rules in the export's README: keep a condition's records together, whichever doctor it was with;
  check that a time-limited medicine still applies; explain in plain language and name exactly what to ask for; never
  advise changing a dose; name the source of a correction and show where it differs; keep notes across sessions. Its
  screening advice, which leans on U.S. bodies, is why the README looks up Israeli guidance instead.
- [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins), read for the skills the
  launch plan uses.

## Clinical data quality

How good a record has to be before an assistant can lean on it, and when a change in a result is real. *Checked*
10 December 2026.

- **Biological variation.** The "real change" percentages in [healthhq-use-cases.md](healthhq-use-cases.md) (cited
  there) are reference change values, calculated here as 2.77 × the within-person variation (CVi) in
  [EFLM's Biological Variation Database](https://biologicalvariation.eu/meta_calculations), with the lab's own
  variation left out. That is the classic, symmetrical formula; EFLM's own calculator uses an asymmetrical one that
  counts the lab's variation too, so its figures differ a little. Against meta-analyses updated 10 August 2026:

  | Test | CVi | Real change |
  |---|---|---|
  | Potassium | 4.0% | 11% |
  | Blood sugar | 4.9% | 14% |
  | Good cholesterol | 5.7% | 16% |
  | Platelets (EFLM: Thrombocytes) | 7.2% | 20% |
  | ALT | 12.4% | 34% |

- HL7 PIQI: [the published guide](https://hl7.org/xprod/ig/uv/piqi/) (1.0.0, 27 August 2026) and
  [the build of its second edition](https://build.fhir.org/ig/HL7/piqi/en/) (STU 2, balloted from September 2026).
- [Clinical Architecture](https://clinicalarchitecture.com/), whose people wrote PIQI before HL7 took it up and are
  still among its authors: PIQXL Gateway is its PIQI product, Symedical its terminology product.
- [MedCity News on clinical data quality and AI](https://medcitynews.com/2025/10/the-future-of-ai-in-healthcare-depends-on-clinical-data-quality-assessment/),
  sponsored.

## Similar projects

Others who export, read or keep health records. *Studied* means the project's code or documents were read and
compared with this one. The rest turned up in a web search on 24 September 2026 and were not studied, so don't cite
them. *Checked* 10 December 2026.

### maccabi-health

- [orenyomtov/maccabi-health](https://github.com/orenyomtov/maccabi-health): your Maccabi records through a command line,
  an MCP connector or an SDK. *Studied* and tested: on 27 September 2026 every request it makes was mapped into
  [other-endpoints.json](endpoints/other-endpoints.json), and its imaging-viewer chain into
  [MedDream-endpoints.json](endpoints/MedDream-endpoints.json). Cited in [the terminal export guide](cli.md),
  [positioning.md](positioning.md), `scripts/maccabi-session.mjs` and `docs/endpoints/`. Read in it: AUTH.md and
  SESSION-LIFETIME.md, the sign-in chain and the session's hour this project's no-browser sign-in follows; its issues;
  its imaging-viewer reader; and its listing on Glama. Two of its findings didn't hold live: an ended session answers
  with a redirect to `/my.logout.php3` and a 200, not a 302 to `/my.policy`, and its 2 MiB PDF cap is too small for the
  ordered medical file.

The closest alternative, and it serves a different person: someone at home in a terminal who wants today's records
on demand, where this project is one button and a folder to keep ([positioning.md](positioning.md)).

### Israel

- [Urigo/liberate-labs](https://github.com/Urigo/liberate-labs): blood test results out of Maccabi and Blueprint into
  SQLite, a trends dashboard and Apple Health, with Claude skills. *Studied*. It now tells Maccabi members to use this
  extension rather than scrape the site, and reads its exports (`--maccabi-export`).
- [netanelavr/clalit-mcp](https://github.com/netanelavr/clalit-mcp): a command line and MCP connector for your own Clalit
  labs, prescriptions and lab orders, read-only. *Studied*. Its `export` writes a folder whose layout, its README says,
  is modeled on this project's.

Maccabi's and Clalit's members are building their own ways out, each for a part of the record (results, prescriptions,
and, from the search, pharmacy stock), not the whole of it.

### U.S. exporters

- [Greenband1/biomarker_chrome_extension](https://github.com/Greenband1/biomarker_chrome_extension/): a Chrome extension that
  exports current and past Function Health blood test results. *Studied* (its README and files). The nearest in form to
  this extension: an extension, a portal, an export. Its endpoint-drift defence suggested the endpoint test.
- [jmandel/mychart-takeout](https://github.com/jmandel/mychart-takeout): all of your own data from an Epic MyChart
  portal, run in your browser with the data kept local, as a bookmarklet, a command line or a Chrome extension, with a
  `PATIENT_SUMMARY.md` at the root. *Studied*; its gaps file says what it could not export.

Most of the U.S. projects the search found connect an assistant to the portal live. The two studied ones, like this
project, export once and keep the data on the member's computer.

### Found by search

Not studied.

- Israel: [AssafR/ClalitData](https://github.com/AssafR/ClalitData),
  [alexpolonsky/agent-skill-maccabi-pharm-search](https://github.com/alexpolonsky/agent-skill-maccabi-pharm-search),
  [tomron/agent-skill-clalit-pharm-search](https://github.com/tomron/agent-skill-clalit-pharm-search)
- MyChart and other U.S. portals: [Fan-Pier-Labs/openrecord](https://github.com/Fan-Pier-Labs/openrecord),
  [rnbarnwell/epicMychartConnector](https://github.com/rnbarnwell/epicMychartConnector),
  [tonyGePT/mychart-bridge](https://github.com/tonyGePT/mychart-bridge),
  [beenlouis/mychart-mcp](https://github.com/beenlouis/mychart-mcp),
  [kriskraw80/mychart-mcp-server](https://github.com/kriskraw80/mychart-mcp-server),
  [jmandel/health-skillz](https://github.com/jmandel/health-skillz),
  [HealthcareBuddy/my-chart-helper](https://github.com/HealthcareBuddy/my-chart-helper),
  [hugooc/OpenKP](https://github.com/hugooc/OpenKP)
- Other countries: [JCrossman/ab-health-mcp](https://github.com/JCrossman/ab-health-mcp),
  [c3po-initiative/dhroxy](https://github.com/c3po-initiative/dhroxy),
  [hisham-stack/1177-export](https://github.com/hisham-stack/1177-export),
  [openEHDS/OpenePA](https://github.com/openEHDS/OpenePA),
  [kundakarlabp/NIMS-Chrome](https://github.com/kundakarlabp/NIMS-Chrome),
  [sw181688-sys/personal-health-record-exporter](https://github.com/sw181688-sys/personal-health-record-exporter)
- Keeping and charting records: [fastenhealth/fasten-onprem](https://github.com/fastenhealth/fasten-onprem),
  [jgerton/health-dashboard](https://github.com/jgerton/health-dashboard),
  [nobhad/health-ledger](https://github.com/nobhad/health-ledger),
  [domien-f/carelink-bridge](https://github.com/domien-f/carelink-bridge),
  [ondrej1024/carelink-python-client](https://github.com/ondrej1024/carelink-python-client),
  [the-momentum/open-wearables](https://github.com/the-momentum/open-wearables)
- A list: [awesome-healthcare-mcp-servers](https://github.com/rdmgator12/awesome-healthcare-mcp-servers)

### Caregivers and health apps<a id="health-apps"></a>

- [My Mom Has Cancer Again. Here's How I'm Using AI to Fight It](https://www.youtube.com/watch?v=Ddc5NFNnCfE), a
  caregiver's video on keeping a parent's records, a one-page family brief and appointment questions with an AI
  assistant (its transcript read; the skill it links was not found on GitHub).
- [Juno](https://junocompanion.com/): a chronic-illness app that logs symptoms you tell it and writes a report for your
  doctor. It doesn't import records. Takeaways in [positioning.md](positioning.md#ideas-from-other-products).
- [Apple's health features with Apple Intelligence](https://www.apple.com/newsroom/2026/09/apple-advances-health-and-fitness-capabilities-using-apple-intelligence/),
  in U.S. English only.

### Outside health

Exports and products in other fields, *studied* for what they do well.

- How LinkedIn, Facebook and Instagram build the data exports they send a member, read from those files: Meta's can't
  tell "you have none" from "we didn't export it", which is why the export says what failed.
- [Financy · חברו את ה-AI שלכם לכסף שלכם](https://financy.open-finance.ai/): its card of what it can read and what it
  cannot do.
- [better-rail/app](https://github.com/better-rail/app): an alternative app for Israel Railways. The warning letter it
  received led to reading Maccabi's terms, and to how a page can point at a brand without using it.
- [blutrich/marketing-engineering-starter](https://github.com/blutrich/marketing-engineering-starter): *studied* for
  the launch workflow, 10 December 2026. Its [feature-launch workshop](https://github.com/blutrich/marketing-engineering-starter/tree/main/skills/feature-launch-workshop)
  ties claim evidence, reviews and approval to a draft version and records publication separately. Compared with
  [positioning.md](positioning.md), [launch.md](launch.md) and the project's release notes.

## Rules the project is held to

The rules the extension, its listing, its pages and its terminal scripts are held to. *Checked* 10 December 2026.

### The Chrome Web Store

- [The Chrome Web Store's docs](https://developer.chrome.com/docs/webstore). Read in them:
  - the program policies (privacy, limited use, data handling, permissions, disclosure, listing requirements,
    impersonation and intellectual property, minimum functionality, deceptive installation, MV3 requirements, quality),
    unchanged since November 2022, and their user data FAQ, cited in the [Privacy Policy](privacy.md): health
    information is user data, data kept on the device still needs a disclosure and a policy, data at rest should be
    encrypted, and the Limited Use statement sits one click from the home page
  - the guides: best listing, best practices, images (cited in `store/README.md`), branding (cited in CLAUDE.md: the
    badge may be resized and nothing else, and links to the listing), the dashboard's listing and privacy tabs,
    publishing, troubleshooting, metrics and the analytics revamp
  - the API: using it, service accounts (one per publisher), and the reference for queryMetrics, getRatingSummary and
    fetchReviews, the dashboard's own numbers, which [apis.md](apis.md) reads
  - the Google Analytics opt-in: a property the store makes, the Marketer role only, two months kept
- [The Google Analytics Data API](https://developers.google.com/analytics/devguides/reporting/data/v1) (its runReport is
  v1beta), read for [apis.md](apis.md).

### Brands

- GitHub's mark: [the logo guidelines](https://brand.github.com/foundations/logo) (cited in CLAUDE.md: the mark may link to
  a project and is never recoloured) and the [logo policy](https://docs.github.com/en/site-policy/other-site-policies/github-logo-policy).
- The store badge is under [The Chrome Web Store](#the-chrome-web-store), and the fonts under
  [Making the film and the store images](#making-the-film-and-the-store-images).

### Accessibility and conduct

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): AA contrast and the 24px target size (2.5.8), which the popup, the
  landing page and the design audits are held to.
- [Contributor Covenant 2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/), cited in the
  [Code of Conduct](../.github/CODE_OF_CONDUCT.md). Version 3.0 is out; the repo stays on 2.1.

### Command-line conventions

- [Command Line Interface Guidelines](https://clig.dev/), read in its [llms.txt](https://clig.dev/llms.txt) copy on
  11 December 2026 for an audit of the terminal scripts. Held to: help on `-h` and `--help`, a parser that refuses what
  it does not know and suggests the likely option, exit statuses for each kind of failure, messages on stderr and data
  on stdout, no secret from a flag, prompts that hide what is typed, Ctrl-C that exits quickly with a second one to
  skip the cleanup, debug detail only when asked, and work that is safe to run again. Cited in [cli.md](cli.md).

## Tools

Read for how to use a tool, not for anything the project says. *Checked* 10 December 2026.

### Building the extension

- The libraries that ship: [fflate](https://github.com/101arrowz/fflate) and [Vite](https://github.com/vitejs/vite).
  Cited in [third-party-notices.txt](../public/third-party-notices.txt).
- [Chrome's extension docs](https://developer.chrome.com/docs/extensions), read from the design sessions of
  17 September 2026 on:
  - the service worker's lifecycle: Chrome stops an idle worker after 30 seconds, so a run checkpoints after every step
  - offscreen documents: `DOMParser` and the finished ZIP's `blob:` URL, which a service worker can't do
  - `chrome.scripting`: a function run in the page is serialised, so it carries no closures
  - storage: IndexedDB works in a service worker, and `unlimitedStorage`
  - `chrome.action`: a popup is at most 800 × 600, the 600px cap CLAUDE.md states
  - downloads, adding a popup, the migration to MV3, security, user privacy, permission warnings and `chrome.tabs`
- [bfcache and extension messaging](https://developer.chrome.com/blog/bfcache-extension-messaging-changes) and
  [web.dev on bfcache](https://web.dev/articles/bfcache).
- [Puppeteer and extensions](https://pptr.dev/guides/chrome-extensions),
  [Playwright and extensions](https://playwright.dev/docs/chrome-extensions) and
  [WXT](https://wxt.dev/guide/introduction.html), considered before plain Vite and TypeScript.
- [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp), which the
  [live-extension-testing skill](../.agents/skills/live-extension-testing/SKILL.md) drives, and
  [Google Antigravity](https://antigravity.google/docs/getting-started/), which ran those audits.

### Development dependency security

*Checked* 11 December 2026.

- [GitHub advisory GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4) identifies 8.1.0 as the first
  `css-what` release that fixes CSS injection through selector parsing and serialization.
- [GitHub advisory GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) identifies 8.23.0 as the
  first patched `ws` 8.x release for a memory-exhaustion denial of service.

### Running the repo

- [GitHub's docs](https://docs.github.com/en). Read in them: repository best practices and securing a repository;
  secret validity checks, which a personally owned repository can't have; immutable releases, turned on, which is why
  the Release workflow uploads to a draft before publishing; the Actions `GITHUB_TOKEN`; and the REST API's Actions
  permissions, repositories and traffic (views and clones for the last 14 days, to anyone with write access, in
  [apis.md](apis.md)).
- [Dependabot's workflows run with read-only permissions](https://github.blog/changelog/2021-02-18-github-actions-workflows-triggered-by-dependabot-prs-will-run-with-read-only-permissions/).
- 1Password: [its CLI](https://www.1password.dev/cli/get-started) and
  [the agent setup](https://www.1password.dev/agent-setup/prompt.md) CLAUDE.md cites.
- [GoatCounter's help](https://www.goatcounter.com/help/start): its pixel, the landing page's counter, named in the
  [Privacy Policy](privacy.md); its privacy policy (no cookies for visitors, and the IP address and User-Agent are never
  stored); and its API, read for [apis.md](apis.md).
- [Vercel's production checklist](https://vercel.com/docs/production-checklist), read for the landing page.
- [The /llms.txt file](https://llmstxt.org/), read on 31 December 2026: the format of `site/llms.txt`, the name of the
  page's Markdown copy (`index.md`), and the `alternate` and `describedby` links that point to them.

### Making the film and the store images

- [Introducing Personal Finance in Claude](https://www.youtube.com/watch?v=UTubvRLX2j4), the film whose format the
  promo film follows.
- [ElevenLabs' docs](https://elevenlabs.io/docs/overview/intro), for the film's voice and sound. Read in them: the models
  (Eleven v4 for speech, music v2.5, sound effects v3), speech, dialogue, music and composition plans (a section's
  duration is enforced), sound effects, forced alignment, pricing, and publishing what it makes: paid plans carry a
  commercial licence, except for beta services. Its [Beta Services Addendum](https://elevenlabs.io/bsa) bars any
  commercial or production use of a beta service (s.3(a)), so the films use none (commit d581311, the `store-media`
  skill).
- Fonts: Heebo ([Google Fonts](https://fonts.google.com/specimen/Heebo/about),
  [OdedEzer/heebo](https://github.com/OdedEzer/heebo)) and Roboto ([google/fonts](https://github.com/google/fonts/tree/main/ofl/roboto)).
