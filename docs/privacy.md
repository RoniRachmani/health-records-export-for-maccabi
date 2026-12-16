# Privacy Policy

[Maccabi Health Records Takeout](https://maccabi.ronirachmani.com/)

Effective 16 December 2026

<!-- public/privacy.html, which ships in the extension at chrome-extension://<id>/privacy.html, is written from this: run `node scripts/policy-pages.mjs` after editing. -->

This policy explains how Maccabi Health Records Takeout ("the extension") handles your information. The
extension is developed by Roni Rachmani ("the developer"). It is unofficial and is not affiliated with, endorsed
by or sponsored by Maccabi Healthcare Services.

See also the [Terms of Use](terms.md).

## Information the extension handles

The extension works with the following information, on your computer only. The first time you open its popup, it
shows a notice and reads nothing until you accept it. After that, when you open its popup on a Maccabi Online tab, it
checks that tab's login session and reads your first name. It reads the rest when you start an export:

- Your medical records as Maccabi Online shows them: test results, visit summaries, prescriptions and
  purchases, referrals and approvals, vaccinations, letters, your full medical file, inquiries to doctors, documents
  you saved, hospital stays, and the PDF files attached to them.
- Your first name, which the popup shows so you can check which member is logged in.
- Your personal details as they appear in your Maccabi Online profile, and the doctors assigned to you.
- Your Maccabi Online session token, member ID number and the gender recorded in your login session, which let the
  extension make requests as the logged-in member (the site asks for the gender to return test result details). The
  extension never sees, stores or enters your password or one-time codes.
- Export progress: which steps are done, how many files and how much data are collected, the ZIP file's name, a list
  of items that could not be exported, your birth date (needed to request vaccination details), and a code computed
  from your member ID, which stops a paused export from being resumed by a different member.
- The day and time of your last medical file order, whether Maccabi confirmed it or asked to try again later, whether
  it was that one second try, and whether an export has collected its file.
- One setting: which version of the Terms of Use and this policy you accepted, by effective date, in the notice shown
  the first time you open the popup.

## How it is used

Only to show which member is logged in, and to create the export you asked for: to read your records from Maccabi
Online, save them as a ZIP file, show progress, and tell you when the export is ready or needs you. The information is
not used for any other purpose.

## Where it is kept, and for how long

- Collected records and files, which include your personal details such as your name and ID number, are kept in the
  extension's storage in your browser (IndexedDB), on your computer's disk. They are deleted as soon as the ZIP is
  saved, or when you cancel or discard the export. A paused or stopped export keeps them so it can continue, for 7 days
  after it last made progress: then the extension deletes them, with the export, and tells you in a notification.
- The first name the popup shows, with the member ID number it belongs to, is kept in Chrome's in-memory session
  storage and is not written to disk. It is deleted when Chrome closes.
- The session token, with the member ID number and gender that come with it, is kept in Chrome's in-memory session
  storage and is not written to disk. It is deleted when the ZIP is saved, when you cancel or discard the export, or
  when Chrome closes.
- Export progress, including the list of problems, your birth date, the code computed from your member ID and the
  section of Maccabi Online you started the export on (its address up to the first part that is not a plain word, so
  no number or ID in it), is kept in the extension's local storage, on your computer's disk. While a long section is being collected, it also
  holds short codes computed from the names of the records already collected, so a resumed export does not ask for them
  again. It is deleted when you press Clear this summary, or cancel or discard the export, and 7 days after the export
  last made progress.
- The day and time of your last medical file order, what Maccabi answered, whether it was a second try, whether an
  export has collected its file, and the code computed from your member ID, are kept in the extension's local storage,
  on your computer's disk, even after you cancel an export. They stop a new export that day from ordering again, which
  would make Maccabi text you again, and, until an export has that order's file, one in the next few days. The one
  exception is an order Maccabi asked to try again later: an export an hour or more after it, the same day, orders once
  more, and no export orders again that day. The next order replaces them, and they are deleted when you remove the
  extension.
- The notice setting is kept in the extension's local storage. It is deleted when you remove the extension.
- The ZIP file is saved to your Downloads folder and stays there until you delete it. Chrome also lists it in its
  download history.

Removing the extension from Chrome deletes everything it stores. It does not delete ZIP files you have saved.

## What is sent, and to whom

- The extension communicates only with `online.maccabi4u.co.il`, the site you log in to, and only to read
  your name and records, order your medical file, and keep your login session from timing out while an export waits for
  you. The requests carry your login session, so Maccabi Healthcare Services links them to
  your account, and handles them under its own privacy policy.
- Nothing is sent to the developer. The developer runs no server that could receive it.
- A few links in the extension open web pages in your browser, and only when you click them: the extension's
  website at `maccabi.ronirachmani.com`, which holds its guide to opening an export in an AI assistant, and its issue
  tracker on GitHub.
  The extension sends these pages nothing. Your browser loads them like any page you visit, so their host, GitHub for
  both, sees the visit, including your IP address, and handles it under its own privacy policy. The website's home page
  also loads one image from GoatCounter (`goatcounter.com`), which counts visits to that page without cookies or
  scripts. GoatCounter sees that visit too, including your IP address and browser, and handles it under its own
  privacy policy. The pages inside the extension load no such image.
- Your information is not sold, not shared with third parties, and not used for advertising, analytics,
  creditworthiness or lending.
- The extension contains no remote code. Everything it runs is in the package you installed.

The use of information received from Maccabi Online adheres to the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the Limited Use requirements.

## Actions on your Maccabi Healthcare Services account

Apart from reading, the extension takes one action: each export orders a fresh copy of your full medical file. It sends
the same request the site's own order button sends, but asks for your whole history, which is a wider date range than
the site's form offers. Maccabi Healthcare Services sends you an SMS about it, and the new file replaces the previous one in the site's
list. When a copy ordered earlier the same day over the same range is already waiting, no new order is placed, and
neither is one when a copy ordered in the last 3 days, which no export has collected yet, is ready, or, the day after
it was ordered, is still being prepared. The
extension does not change or delete anything else, mark items as read, or access payment details.

## Permissions

- Access to `online.maccabi4u.co.il`: to read your records from the site you are logged in to.
- `activeTab`: when you open the popup, to check whether the current tab is already on Maccabi Online's sign-in page (`mac.maccabi4u.co.il`) so it does not open a duplicate tab.
- `scripting`: to read the login session from the Maccabi Online tab (and clear the old token there so the site issues a
  fresh one), send the requests the site accepts only from its own pages, and, while an export is running, signal
  activity in that tab every few minutes so Maccabi Healthcare Services's idle logouts do not end the export partway.
- `downloads`: to save the ZIP file.
- `storage` and `unlimitedStorage`: to keep export progress and collected files until the ZIP is saved (PDF files can be large).
- `offscreen`: to build the ZIP file, and read two HTML tables from the site.
- `alarms`: to continue an export if Chrome suspends the extension's background worker, and to delete an unfinished export and its staged files after 7 days.
- `notifications`: to tell you when the export is ready or needs you, for example to log in again.

## Keeping your export safe

The ZIP file is not encrypted. Anyone who can open it can read your health information. Keep it somewhere safe, and
take care when you share it or upload it to other services.

An AI assistant you open the export in, such as Claude or ChatGPT, is one of those services. Its provider receives the
files you give it and handles them under its own privacy policy, and the extension has no part in that. Before you
open your records in one, check what it keeps and for how long, and turn off training on your chats where you can.

## Contact

For questions about this policy, open an issue at
<https://github.com/RoniRachmani/health-records-export-for-maccabi/issues>. Issues are public: never include health
information or your ID number in one. To write privately, email
<maccabi.a5s6c@addy.io>, and leave health information out of that too.

## Changes to this policy

Changes are published on this page, which comes with each version of the extension, and in the project's repository,
with a new effective date at the top. When a change is material, the extension shows its notice again and asks you to
accept the updated policy before you start another export.
