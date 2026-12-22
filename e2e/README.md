# Browser tests

```bash
npm run test:e2e                      # builds the app, serves it, runs the tests
E2E_CHANNEL=msedge npm run test:e2e   # use the installed Edge/Chrome instead of downloading Chromium
```

The first time on a new machine (without `E2E_CHANNEL`): `npx playwright install chromium`.

## Smoke tests (`smoke.spec.js`)
Always run. They check that the built app loads without JavaScript errors, the
sign-in page works on desktop and phone sizes, protected pages ask to sign in,
and the app can be installed. They never sign in or change data.

## Settings, leave/overtime and Excel (`hr-settings-flow.spec.js`)

| Variable | Account |
|---|---|
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | an Admin user |
| `E2E_STAFF_EMAIL`, `E2E_STAFF_PASSWORD` | optional: a Staff user |

Needs `E2E_ADMIN_*` (and `E2E_STAFF_*` for the staff checks). It creates real records, so
**use a separate test Supabase project**, never the live one; build the app against it or set
`E2E_BASE_URL=https://…`; without the variables these tests are skipped. Checks the three settings tabs,
adds a bank (and that a duplicate is refused), downloads **Excel · month** and **Excel · year**
from the cash board and checks their sheets (master data and petty cash sheets included), records
leave and overtime as admin, sees the leave on the team schedule, removes the overtime with a
reason, opens the bonus tab, checks the short name field when creating an account, edits an
existing account's short name and generates a staff ID card from Staff management. With `E2E_STAFF_*` it also has the staff member register overtime and the
admin confirm it with a corrected time, and checks the staff views.
