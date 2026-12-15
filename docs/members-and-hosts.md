# Maccabi Online: members and hosts

What the site does beyond [endpoints/](endpoints/); read before changing how a run finds the member or which hosts it
uses. Checked 2026-11-22 on a live account.

## Who the site thinks you are

- Extension's member ID: the signed-in member's. From `cookie_sessionId_0_{id}`
  ([tab.ts](../src/extension/background/tab.ts)), else token `mem_id` (`sessionFrom`, [util.ts](../src/core/util.ts)).
- `sessionStorage.customerData`: the token bootstrap's whole answer (`getCustomerAndFamily`), and the switcher
  rewrites `current_customer_info` in it.
  - `logged_customer_info`: signed in.
  - `current_customer_info`: on screen.
  - `family_data.family_members[]` and `authorization_to_account.accounts[]`: the switcher's two lists, each entry
    keyed by `member_id`.
- `member_id_code`: `0` is an Israeli ID number. Maccabi also models non-standard account types (passport-insured
  members, parents who are not Maccabi members, and caregivers).
- `cookie_currentCustomer`: who is on screen; always set.

## Other Maccabi hosts

- `tm-online.maccabi4u.co.il`: the account-menu and doctor-messages links use it when `isSupport()` is on. Call-centre,
  internal. Never contact. On the site members use, `isSupport` is `'0'`.
- `mac.maccabi4u.co.il`: F5/SAML identity and SSO host (`/infosec/*`, `/f5/login`, `/imaging/login`, `/biometric/login`,
  `/red/login`, `/bikurofe/login`).
- `m.mhealth.co.il` (strong session) and `m.visit.maccabi4u.co.il` (weak ID + date-of-birth session): the Maccabi
  mobile app's API hosts, using F5 session cookies and a `MATHKEN` header (from `infosec/token`) rather than
  `/sonline/` Bearer tokens.
- `mc.maccabi4u.co.il/transfer/`: WebView and deep-link transfer router.
- `meddreamy.maccabi4u.co.il`: MedDream imaging viewer ([MedDream-endpoints.json](endpoints/MedDream-endpoints.json)).

## Viewing a family member ("Impersonation")

- Menu lists `family_data.family_members` and `authorization_to_account.accounts` (caregiver access). Hidden if you're
  the only member.
- The site compares the signed-in member's `member_id` and `member_id_code` with the on-screen one's to know you're
  viewing someone else (`isParentAsChild`), and tells a family member from an account you manage by finding the
  on-screen `member_id` in `family_members` first, then in `accounts` (read in the site's scripts, 2026-12-10).
- Its links into the legacy site then carry `?relative=<on-screen checksum_id>` instead of `?relative=-1`: the legacy
  pages answer for whoever is on screen.
- The extension does the same in the page (`snapshotInPage`'s `otherMember`: `'family'`, `'managed'`, `'other'` when
  neither list names them, or false; only that leaves the page, never an id). While someone else is on screen, the
  popup names who and offers no Start, and `start`/`resume` refuse: requests go out as the signed-in member while the
  legacy pages answer for the on-screen one, so one export would mix two members. The no-browser sign-in stops on the
  same mismatch (`DEPENDENT_SELECTED`). Exporting someone else's records instead is issue #41.
- Screens: `ImpersonationAdultPage`, `ImpersonationMinorPage`, `ImpersonationToTakenCareAccount`.
- Account-sharing rules: parents automatically have full visibility into minors under 18 until they turn 18. Caregiver
  access (`authorization_to_account.accounts[]`) grants full digital account access (no partial scope) to one
  authorized adult (18+) at a time for 3 months, 1 year, or 3 years (`patient_relations` with start and end dates).
  Unlike the web portal's global impersonation state (`current_customer_info` + `cookie_currentCustomer` +
  `?relative=`), the mobile app passes `{member_id_code}/{member_id}` explicitly on each API request.
