# Maccabi Online: members and hosts

What the site does beyond [endpoints/](endpoints/); read before changing how a run finds the member or which hosts it
uses. Checked 2026-11-22 on a live account.

## Who the site thinks you are

- Extension's member ID: the signed-in member's. From `cookie_sessionId_0_{id}`
  ([tab.ts](../src/extension/background/tab.ts)), else token `mem_id` (`sessionFrom`, [util.ts](../src/core/util.ts)).
- `sessionStorage.customerData`:
  - `logged_customer_info`: signed in.
  - `current_customer_info`: on screen.
- `cookie_currentCustomer`: who is on screen; always set.

## Support host

- `tm-online.maccabi4u.co.il`: the account-menu and doctor-messages links use it when `isSupport()` is on. Call-centre,
  internal. Never contact.
- On the site members use, `isSupport` is `'0'`.

## Viewing a family member ("Impersonation")

- Menu lists `family_data.family_members` and `authorization_to_account.accounts` (caregiver access). Hidden if you're
  the only member.
- The site compares the signed-in member's ID with the on-screen one to know you're viewing someone else.
- The extension does the same in the page (`snapshotInPage`'s `otherMember`, from `customerData`; only the yes or no
  leaves the page). While it is yes, the popup offers no Start and `start`/`resume` refuse: requests go out as the
  signed-in member, but the legacy pages run on the site's own session and may answer for whoever is on screen, so one
  export could mix two members. The no-browser sign-in stops on the same mismatch (`DEPENDENT_SELECTED`). Exporting a
  family member's records instead is issue #41.
- Screens: `ImpersonationAdultPage`, `ImpersonationMinorPage`, `ImpersonationToTakenCareAccount`.
