---
name: live-extension-testing
description: >-
  Run and inspect the Maccabi Health Records Takeout Chrome MV3 extension live
  with `npm run live`, or with Chrome DevTools MCP and the dev bridge once the
  owner has signed in by hand. Use when testing the unpacked extension against
  Maccabi Online, verifying popup UI states, or inspecting a live export run.
---

# Live Chrome Extension Testing

Runbook for testing the development build (`dist-dev/`) against Maccabi Online
without exposing secrets or leaving staged health records behind.

## Running a Test: `npm run live`

Asked to run a test on the owner's account, start `npm run live` in a
Terminal-panel tab (CLAUDE.md). It builds `dist-dev/`, opens a browser with it
loaded, signs itself in through the 1Password references in `.env`, turns on
`dev:skipOrder` (so nothing is ordered and no SMS is sent), stops before `save`
and discards the run. Its flags (`--keep`, `--names`, `--shapes`,
`--screenshots`, …) are in CONTRIBUTING.md's *A live run from the terminal*;
`--export` is a real export that orders the medical file, so run it only when
explicitly asked.

## Inspecting by Hand (Chrome DevTools MCP)

For what `npm run live` does not cover (popup UI checks, poking at a run),
`npm run live -- --keep` leaves its browser and the paused run in place. Or
load the dev build yourself:

- Build/update `dist-dev/` before reloading: `npm run dev` (watch) or
  `npx vite build --mode development`.
- Locate the dev extension and open tabs with `list_extensions` and `list_pages`.
- Reload after code changes with `reload_extension` using the dev extension ID.

**Never sign in through a browser with 1Password autofill**: it fails on
Maccabi's ID-first page. Ask the owner to sign in by hand in that browser, and
never run `op read` or print credentials. Then verify the session on the
Maccabi tab via `evaluate_script` (never log the token):
`() => ({ origin: location.origin, path: location.pathname, hasToken: Boolean(sessionStorage.getItem('token')) })`

## Controlling Dev Flags (`__hremDev`)

Evaluate against the Maccabi tab (`pageId`) using the dev bridge helper:

```js
async () => {
  const dev = (msg) => new Promise((ok) => {
    const id = Math.random();
    const f = (e) => { if (e.data?.__hremDev === 'res' && e.data.id === id) { removeEventListener('message', f); ok(e.data.res); } };
    addEventListener('message', f);
    postMessage({ __hremDev: 'req', id, msg }, '*');
  });
  return await dev({ type: 'dev:state' });
}
```

- **Safe observation run (default — no medical-file order / SMS, no ZIP):**
  Confirm `Dev flags active: skipOrder · stopBefore=save` is shown in the popup
  (or set `dev:skipOrder { on: true }` and `dev:stopBefore { step: 'save' }`).
- **Full end-to-end UI & ZIP test (only when explicitly requested):**
  Clear flags with `dev:skipOrder { on: false }` and `dev:stopBefore {}` so the
  dev banner disappears and the run completes through `Your export is ready`.

## Inspecting the Popup & Service Worker

1. Bring the Maccabi tab to front (`select_page` with `bringToFront: true`),
   call `trigger_extension_action`, then `list_pages` to get the popup's `pageId`.
   (If focus moves away, the popup auto-closes; re-trigger to reopen.)
2. Check UI invariants with `take_snapshot`, `take_screenshot`, and `evaluate_script`:
   - Popup height stays under Chrome's 600 px cap (`npm run site-check -- popup`).
   - Expanding `What’s included and what isn’t` stays open on clicking `Start export`.
   - Transitioning to `Export in progress` focuses `h2 "Export in progress"`, not `Cancel export`.
   - Clicking footer links (`Privacy`, `Terms`, etc.) while `running` opens a
     separate window (`chrome.windows.getAll` via `serviceWorkerId`) without
     pausing the run (`status === 'running'`).
   - Zero console errors on the popup (`list_console_messages`).
3. Use `evaluate_script` with `serviceWorkerId` (`sw-N`) to inspect
   `chrome.storage.local.get('run')` and `chrome.windows.getAll({ populate: true })`.

## Cleanup & Privacy Rules

- If stopping a run before completion, always call `dev:cancel` so staged health
  records are deleted from IndexedDB.
- Never echo or commit real personal data (member name, ID number, birth date,
  record titles, or file contents) — report only aggregate counts, timings,
  statuses, and UI observations.
