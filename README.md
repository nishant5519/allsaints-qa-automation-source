# AllSaints Playwright Automation

JavaScript Playwright tests for AllSaints storefront browsing, accounts, carts and checkout.

## Setup

1. Install dependencies:

   ```bash
   npm install
   npm run install:browsers
   ```

2. Create a local `.env` file from the example and fill in staging credentials.
   Do not overwrite an existing `.env`:

   ```bash
   cp -n .env.example .env
   ```

   The beta storefront also requires HTTP/basic auth before the site loads:

   ```bash
   BASIC_AUTH_USERNAME=your-stage-username
   BASIC_AUTH_PASSWORD=your-stage-password
   ```

3. For two customer workers, configure both accounts in `.env` and use the
   reference-only `accounts.local.json` described under [Optional account pool](#optional-account-pool).
   Set `ALLSAINTS_ACCOUNT_POOL_FILE=accounts.local.json` in `.env` after that file
   exists. Without a pool, customer tests use the original account on one worker.

4. Run the default storefront tests:

   ```bash
   npm test
   ```

5. To watch the flow in the browser:

   ```bash
   npm run test:headed
   ```

## Local requirements and credentials

A pipeline is not required for local runs. Install Node.js, npm and the Playwright
Chromium browser using the setup commands above. Run commands from this repository.

| File | What it contains | Git handling |
| --- | --- | --- |
| `.env` | Real storefront HTTP-auth and account credentials | Ignored; do not commit |
| `.env.example` | Variable names and empty placeholders | Safe to commit |
| `accounts.local.json` | Account labels and environment-variable references only | Available to commit; never add real passwords |

For two accounts, fill in these variables locally:

- `BASE_URL`, `BASIC_AUTH_USERNAME`, `BASIC_AUTH_PASSWORD` for staging access.
- `ALLSAINTS_EMAIL`, `ALLSAINTS_PASSWORD` for the primary account.
- `ALLSAINTS_SECONDARY_EMAIL`, `ALLSAINTS_SECONDARY_PASSWORD` for the second account.
- `ALLSAINTS_ACCOUNT_POOL_FILE=accounts.local.json` to enable the pool.

Each checkout account needs a saved default UK delivery and billing address. The
primary account also needs an existing order for the order-history test; the
second account does not. Empty carts and wishlists are supported and keep setup
faster. If a cart contains existing items, they must be ordinary merchandise with
enough stock to restore afterward. Tests restore each account's original items.
Payment-card variables are only needed for the separately enabled order journey.
Never place an order just to prepare an account during a normal test run.

## Common run commands and worker limits

| Purpose | Command |
| --- | --- |
| Default headless run | `npx playwright test` |
| Show browser windows | `npx playwright test --headed` |
| Six total workers, headless | `npx playwright test --workers=6` |
| Six total workers, visible browsers | `npx playwright test --headed --workers=6` |
| Sequential debugging | `npx playwright test --headed --workers=1` |
| Local safety checks | `npm run test:unit` |
| Open the latest HTML report | `npm run report` |

The default is **up to four total workers**, not six. With the two-account pool,
**up to two are customer workers**, each with its own reserved account. Passing
`--workers=6` raises only the total budget; the customer limit remains two.
`--workers=1` caps the entire run at one worker. Headed mode shows browser windows;
it may take longer, but a headed/headless comparison has not been measured here.

Default runs contain 91 storefront tests and exclude order submission and account
creation. The local safety checks run separately. Browser/customer project-name
prefixes have been removed from terminal output and new HTML reports. Select a
spec file or use the npm scripts instead of old `--project=...` flags. An existing
report retains its old labels until a new run generates a report.

### Recorded local headless benchmark

| Total workers | Customer workers | Full-suite time | Result |
| --- | --- | --- | --- |
| 4 | 2 | 6 min 42 sec | 90 passed, 1 failed |
| 6 | 2 | 6 min 15 sec | 90 passed, 1 failed |

The six-worker run saved about 27 seconds (7%). Both runs had the same known
colour-picker failure. Guest tests finished sooner with six workers; customer
work and primary-account reader coordination limited the remaining time. These
are single-run measurements, not guaranteed timings. The default remains four
workers, and no additional customer parallelism is enabled without more accounts.

## Running tests on Windows

Use PowerShell or Command Prompt. Open a terminal in the repository folder
(the folder containing `package.json`). These commands work in either shell.

### First-time setup

Install Node.js with npm, then run:

```powershell
npm install
npx playwright install chromium
copy .env.example .env
```

Create `.env` only if you do not already have one. Edit it to set the staging
URL (`BASE_URL=https://beta.staging-allsaints.com`), storefront basic-auth
credentials, and test account/payment details. Do not commit `.env`.

### Run all tests

Show browser windows with the normal worker limits:

```powershell
npx playwright test --headed
```

Run headless with the default four-worker total budget:

```powershell
npx playwright test
```

For six total workers, add `--workers=6`. For sequential debugging, add
`--workers=1`. The customer-worker limit still follows the configured account pool.

Default runs exclude tests tagged `@destructive`: account creation and the
full-payment journey that submits a staging order. Cart/wishlist checks still run.

### Run a specific test file

Keep `--headed` to watch the browser; remove it to run headless.

| Test file | Windows command |
| --- | --- |
| Home | `npx playwright test tests/e2e/allsaints-home.spec.js --workers=1 --headed` |
| Login | `npx playwright test tests/e2e/allsaints-login.spec.js --workers=1 --headed` |
| Login/registration form navigation (guest) | `npx playwright test tests/e2e/allsaints-login-navigation.spec.js --headed` |
| Read-only account checks | `npx playwright test tests/e2e/allsaints-account-readonly.spec.js --workers=4 --headed` |
| Create account | `npm run test:destructive -- tests/e2e/allsaints-create-account.spec.js --workers=1 --headed` |
| Account | `npx playwright test tests/e2e/allsaints-account.spec.js --workers=1 --headed` |
| Navigation | `npx playwright test tests/e2e/allsaints-navigation.spec.js --workers=1 --headed` |
| Search | `npx playwright test tests/e2e/allsaints-search.spec.js --workers=1 --headed` |
| Product listing, filtering, sorting, and view modes | `npx playwright test tests/e2e/allsaints-product-listing.spec.js --workers=1 --headed` |
| Product details | `npx playwright test tests/e2e/allsaints-product-detail.spec.js --workers=1 --headed` |
| Cart | `npx playwright test tests/e2e/allsaints-cart-page.spec.js --workers=1 --headed` |
| Wishlist / Saved for Later | `npx playwright test tests/e2e/allsaints-wishlist.spec.js --workers=1 --headed` |
| Checkout page validation | `npx playwright test tests/e2e/allsaints-checkout-page-validation.spec.js --workers=1 --headed` |
| Full payment journey and order confirmation | `npm run test:destructive -- tests/e2e/allsaints-payment-full-journey.spec.js --workers=1 --headed` |

Forward slashes in these file paths work on Windows too.

Run two files together in the same command:

```powershell
npx playwright test tests/e2e/allsaints-product-listing.spec.js tests/e2e/allsaints-product-detail.spec.js --workers=1 --headed
```

### Run one named test

Use `--grep` with the test name in double quotes:

```powershell
npx playwright test tests/e2e/allsaints-cart-page.spec.js --workers=1 --headed --grep "increases a product quantity by two using the plus icon"
```

### View the report and rerun failures

```powershell
npx playwright show-report
```

Stop the report server with `Ctrl+C` when finished. To rerun only the failed
tests from the last run:

```powershell
npx playwright test --last-failed --workers=1 --headed
```

To list matching tests without opening the browser or running setup:

```powershell
npx playwright test tests/e2e/allsaints-product-listing.spec.js --list --reporter=list
```

## Default coverage

- Open the storefront configured by `BASE_URL` and pass HTTP/basic authentication.
- Seed consent for normal tests; separately verify the real cookie and country controls.
- Browse navigation, search, listings, product details, images and product views.
- Choose products and sizes from current catalogue stock instead of fixed names or sizes.
- Add products, change quantities and verify cart, promo and gift-card controls.
- Verify account login/logout, profile navigation and existing order history.
- Add, remove and paginate saved wishlist products using controlled data.
- Verify delivery, collection points, billing and payment UI without submitting an order.

Order submission and new-account creation are separate `@destructive` tests.
The order journey additionally requires `ALLOW_PLACE_ORDER=true` and an approved
staging origin. It uses the explicitly requested payment method; it cannot
silently substitute another card or payment path.

## High-Value Coverage Added

- Home page country-confirm popup handling plus centered logo visibility
- Successful sign-in, password visibility, Remember me and the password-recovery dialog
- Logout and account-page protection
- Women > Dresses category navigation
- Product detail page opens a garment selected from live catalogue stock
- Add-to-bag and view-cart smoke flow

## Notes

Every test receives a fresh browser context and page. The saved state file holds
only consent and locale cookies. Ordinary customer tests can additionally reuse
verified first-party authentication cookies from worker memory; origin storage
and third-party cookies are excluded. Login/logout tests use fresh sign-in setup.
Personal-page navigations receive a unique `_pw_no_cache` query parameter because
staging has returned publicly cached cart HTML containing invalid CSRF tokens.
The bypass preserves existing query parameters and does not modify responses or
AJAX requests. The staging Cloudflare cache rules for personal pages still need
an infrastructure fix; this is a test-only bypass.

Global setup seeds OneTrust consent cookies before its first navigation, verifies
that OneTrust activates the consent categories without a banner click, and uses
the country UI to select UK/GBP. The explicit cookie-banner test clears the
seeded consent and still exercises the real Accept control. The pinned OneTrust
policy version is `202602.1.0`; update `ALLSAINTS_CONSENT_VERSION` when the site's
published policy changes. Missing or rejected consent fails setup.

Known analytics/advertising hosts (Google Analytics/Tag Manager, DoubleClick,
Facebook's tracker, TikTok analytics, Bing, Clarity and Hotjar) are blocked by
hostname. First-party storefront requests are always allowed; consent, product
images, Global-e and payment providers are not on the block list. Set
`ALLSAINTS_BLOCK_TRACKERS=0` to investigate analytics-dependent behavior.

Default limits are 90 seconds per test, 10 seconds per assertion, 15 seconds per
action and 30 seconds per navigation. Longer checkout/destructive journeys keep
their explicit limits. Failure screenshots remain enabled. Videos are off unless
`ALLSAINTS_VIDEO=1`; CI records a trace on the first retry. To collect a local
trace explicitly, use `npm test -- --trace=on` (and optionally a file or grep).

Cookie, country and first-order offer handlers are installed once per page,
before its first navigation or sign-in. They dismiss a visible popup through its
real controls when Playwright checks an action or assertion. Ordinary page
objects and journeys do not scan for popups before every step. Popup-specific
tests temporarily pause the relevant handlers so the test can inspect the popup
and click the controls itself. Shopping-bag, size, filter, and payment dialogs
remain under each journey's control. Missing or broken popup controls fail the
test instead of hiding or removing the popup.

Checkout validation uses the native browser `window.open` and leaves additional
pages under normal Playwright context lifecycle management. It does not install
window overrides or automatically close wallet/provider tabs. Current validation
checks inspect payment UI without initiating wallet authorization or submitting
an order; order placement remains separately gated.

Search waits for its widget and trigger to initialize, then verifies that its
input is visible and editable. It scopes a recovery action to country-popup handling. If the storefront
closes mobile search when its welcome dialog opens, the handler closes that
welcome through its control, reopens the actual Search control, and restores the
intended query before continuing. Recovery ends when the search action ends;
unrelated later popup dismissals do not reopen search.

HTTP authentication is scoped to the configured storefront origin. Main-page
requests authenticate before loading; redirects use the browser’s origin-scoped
credentials. Transport errors omit authorization headers.

Country confirmation verifies the saved UK/GBP locale. If a locale redirect
opens another welcome dialog, its Close control dismisses it after that check;
the test does not rewrite the welcome flag. The sticky Add to Bag test waits
for the sticky bar to enter the viewport and verifies the product in the bag.
The product wishlist button is covered separately.

Product assertions verify the result of each action. More details must open its
own panel with the selected product ID, description and fabric/care content,
then close through its control. View switching checks exclusive radio selection,
settled grid geometry (uniform Regular, mixed-width Fluid, uniform smaller Mini),
restoration to Regular, and preservation of the existing product order. Gallery
Next must display a different loaded image. Navigation checks the clicked
product's destination and name; Add to Bag checks that product in the cart.
Search matches product-card names or the named product page rather than category
headings. Colour refinements must be applied, render the returned product IDs,
and restore the original grid when cleared.

Required controls use retrying visibility/editability assertions. Where the UI
has legitimate alternative states (for example delivery versus billing), setup
waits for a named visible state before choosing a path. A missing Close control,
size selector, sticky control or alternative colour is a failure; tests do not
substitute Escape, ordinary page controls, or another destination. Explicit
keyboard-dismissal tests still exercise Escape directly.

The payment helper also honors the requested payment method. Requesting a new
card requires number, expiry and holder configuration; a saved Visa cannot be
silently substituted. Saved-card selection likewise cannot switch to a new card.

The default suite uses up to four workers, split into unnamed execution groups.
The internal groups retain their worker and account rules, but no browser or
customer project labels appear before tests in the terminal or HTML report:

| Internal group | Execution | Tests |
| --- | --- | --- |
| Guest browsing | Parallel, including tests within a file | Guest browsing, search, products and isolated guest carts |
| Account readers | Parallel | Six account/profile/order/navigation readers |
| Customer operations | One worker per configured pool account; one without a pool | Existing-account login/logout, wishlist changes, checkout and payment |
| Registration | One worker | Account creation, with a unique generated email by default |

`--workers` changes the total worker budget. The six account-reader tests
can share the current account through separate signed-in browser contexts.
The 23 customer-operation tests use one worker without an account pool.
Customer operations and account readers do not depend on each other passing. A read-only setup/assertion failure stays
a failure in the report and does not automatically skip customer tests.
The default total remains 91 (62 guest + 6 readers + 23 exclusive customer tests).
Account creation and order placement remain excluded from default runs.

Account fixtures use a fair queue. Readers may overlap other readers when no
earlier writer is waiting. A writer waits for active readers to release their
leases, then owns the account exclusively through sign-in, setup, assertions
and cart/wishlist restoration. Later readers wait behind that writer; a later
writer cannot jump past earlier waiting readers. Ordinary test failures release
their leases during fixture teardown. No browser assertion or sign-in is retried
by the account queue.

Waiting for account ownership is bounded to ten minutes, with a separate fixture
budget so it does not consume the browser test's assertion/action time. Set the
`accountWaitTimeout` fixture option to a shorter duration if needed. A timeout
fails the test without deleting another owner's lease. Failed cleanup marks the
account quarantined and retains recovery data; queued tests then fail safely
before sign-in or changing data. Interrupted active leases also require recovery.
Only orphaned pending queue requests, which never owned data, are discarded.

Read-only fixtures reject cart/wishlist seeding and fail on an unexpected
customer identity instead of signing that customer out. Use `npm run test:customer`
for customer operations and account readers, or `npm run test:guest` for guest
journeys. These scripts select spec files rather than named projects. Individual
spec paths work directly without a `--project` option. The explicit destructive
command still selects only its two destructive tests.
Queue/lease protection is shared by processes on the same machine; CI jobs on
separate machines must still be serialized when sharing this account.
Registration remains capped at one worker. The lockfile uses Playwright 1.61.1,
which supports project worker limits.

The customer-operation group is listed first so its workers start alongside guest
work rather than after the guest backlog. Account readers still queue safely
behind writers and cannot overlap their setup or cleanup. Adding guest workers
does not parallelize the shared customer's mutations.

Ordinary customer tests reuse verified first-party sign-in cookies in worker
memory, copied into a fresh browser context for each test. Local storage and
third-party cookies are excluded; snapshots are never written to disk. Every
context still checks the customer identity. Login/logout tests use fresh sign-in
setup and clear the worker snapshot. A worker restart requires a new sign-in.

Sign-ins for the same customer and storefront use a separate, process-shared
queue through credential submission, account landing and identity verification.
Parallel fresh sign-ins reproduced HTTP 500s on staging's `Account-Login` endpoint
even with initialized forms; sequential sign-ins succeeded. Read-only browsing
remains parallel after authentication. The queue waits up to one minute for
ownership and never resubmits a failed login. The form must initialize before
credentials are entered; failed HTTP responses include their status and, when
available, a safe storefront request ID for investigation.

Sign-in ownership uses hashed account/origin keys under the OS temporary directory
`allsaints-signin-leases`. Credentials and session cookies are not written there.
Interrupted active sign-in owners require inspection before their lease is
removed. As with cart leases, separate CI machines still need separate accounts
or job-level serialization when sharing an account.

Wishlist-only tests leave the cart untouched. The Add to Bag wishlist test alone
requests an empty cart with baseline restoration. Wishlist seeding navigates once
to the required wishlist or account page, and page hooks verify that page without
loading it a second time. Catalogue card lists can be reused for up to one minute
per worker; variant availability and quantity limits are always read live.

The current account's existing cart and wishlist remain protected and restored.
An empty dedicated automation account would reduce baseline restoration and
pagination costs further, but the suite never empties existing account data
permanently. Multiple customer workers use distinct accounts reserved for each worker.

### Optional account pool

Set `ALLSAINTS_ACCOUNT_POOL_FILE=accounts.local.json` in your ignored `.env` to
use multiple customer accounts. `accounts.local.json` is not ignored and is
available to commit because it contains references only. Both accounts' actual
emails and passwords belong in `.env`. Use this reference-only structure:

```json
[
  { "id": "primary", "emailEnv": "ALLSAINTS_EMAIL", "passwordEnv": "ALLSAINTS_PASSWORD" },
  { "id": "secondary", "emailEnv": "ALLSAINTS_SECONDARY_EMAIL", "passwordEnv": "ALLSAINTS_SECONDARY_PASSWORD" }
]
```

Keep real emails and passwords out of this file. The loader supports literal
credentials for legacy private configurations, but they must never be committed;
the repository's local setup uses environment references for both accounts.
Duplicate customers and missing credentials fail configuration. No account pool
means the original single-account, single-customer-worker behavior.

The customer-operation group enables parallel tests with one worker per pool account,
within the total `--workers` budget (four by default). Worker reservations are
separate from the per-test cart and sign-in leases: live customer workers cannot
claim the same pool account, even if global parallel indexes collide. A worker
keeps its reserved account through its tests, releasing the slot on normal exit.
Account labels, not credentials, are added as test annotations. Interrupted
worker reservations under `allsaints-account-worker-slots` require inspection
before removal. Do not overlap customer runs using the same reserved pool.

Each checkout account needs a default UK delivery and billing address. The
account-reader group uses the primary account, which must retain an
existing order for its order-history check. Email assertions use the selected
account fixture rather than a global primary email. Empty wishlists are valid
baselines only when the authenticated empty-state markup is present. Existing
cart and wishlist contents are still restored for each account after each test.
The default storefront count remains 91; pooling adds workers, not duplicate tests.

Run guest checks in parallel:

```bash
npm run test:guest
npm run test:guest -- --workers=2
```

Run the default storefront tests with the four-worker budget:

```bash
npm test
```

Default runs, including pipeline `npm test`, exclude order placement and account
creation. Run existing-customer checks separately with:

```bash
npm run test:customer
```

`test:customer` runs primary-account readers and customer workers as independent
projects, with account access queued safely between them.

To explicitly run only the two `@destructive` tests (creates an account and
submits a staging order; requires `ALLOW_PLACE_ORDER=true`):

```bash
npm run test:destructive
```

Order placement also requires `ALLOW_PLACE_ORDER=true` in your local environment
or secured pipeline variables. It defaults to disabled. Only these exact HTTPS
origins are approved: `https://beta.staging-allsaints.com` and
`https://beta.dev-allsaints.com`. Production hosts, lookalike domains, HTTP and
nonstandard ports are rejected even when the flag is enabled. The configured
`BASE_URL` and the actual checkout page must have the same approved origin.
The test checks permission before sign-in/cart setup and the payment helper
checks it again before payment details and immediately before clicking Place Order.
Account creation is still separately selected by `@destructive` and does not
require the order-placement flag. Listing tests never submits an order.

This command uses one worker and disables retries to avoid automatically repeating
account creation or order submission. Preview the selection without running it:

```bash
npm run test:destructive -- --list
```

Run the local account/cart isolation, authentication and order-safety checks separately:

```bash
npm run test:unit
```

These checks use their own configuration and do not connect to staging.
No pipeline configuration is currently included; the CI notes describe what a
future pipeline must supply. Local execution does not depend on having CI ready.
`npm test` runs only storefront tests and excludes these local checks, including
when invoked by a pipeline. Pipelines can run `npm run test:unit` as a separate step.

Product, search, cart and wishlist tests discover garments and size-specific variants
from the live catalogue instead of depending on a named product or fixed size.
Cart fixtures require stock for quantity changes (two units, or three for cart
actions). Delivery tests verify warehouse inventory in a separate anonymous API
basket before touching the customer basket. Selected products are attached to the
report. HTTP/API errors fail setup; only stock or explicit product-feature
mismatches move discovery to another candidate. If no qualifying data exists,
setup fails with a data-selection error rather than skipping or weakening the test.
Stock can still change between selection and purchase interaction. The old
`ALLSAINTS_*_VARIANT_ID` and `ALLSAINTS_PRODUCT_DETAIL_PATH` settings are no longer used.

Customer cart fixtures record and restore the original merchandise variant IDs and
quantities, including when a test assertion fails. Unsupported gift cards,
bundles, options, bonus items, line discounts or unavailable baseline stock stop
setup before the basket is cleared. Collection tests require warehouse stock.
Wishlist tests add their own products and remove only those entries, verifying
that every original wishlist entry remains unchanged. The primary-account
order-history check requires an existing order; checkout accounts need default UK
delivery and billing addresses.

### Customer parallelism audit

All 30 formerly sequential tests were reviewed with their fixtures. Checkout
checks seed and restore the shared cart even when their assertions only read it.
Wishlist checks and three overview checks seed and restore shared saved items.
Those setup/cleanup operations require the same protection as direct UI writes.
Login with Remember me and logout remain exclusive because they change session
state. Viewing profile/password/address pages without submitting forms is read-only.

| Test | Execution | Shared data reason |
| --- | --- | --- |
| navigates through account modules in sequence | Parallel reader | Views account data; no mutation fixture |
| shows the signed-in customer and account overview | Parallel reader | Views account data; no mutation fixture |
| opens profile details with the saved customer email | Parallel reader | Views account data; no mutation fixture |
| opens the recent order shown on the overview | Parallel reader | Views account data; no mutation fixture |
| preserves the account session after refreshing | Parallel reader | Views account data; no mutation fixture |
| returns to the overview from profile using the account menu | Parallel reader | Views account data; no mutation fixture |
| opens registration through the Create Account tab | Parallel guest | Opens form only; no account or submission |
| matches the overview saved-item count with the wishlist | Account worker | Seeds/restores shared wishlist |
| signs out and protects the account page | Account worker | Changes authentication/session state |
| opens saved items from a preview image | Account worker | Seeds/restores shared wishlist |
| continues shopping from the account overview | Account worker | Seeds/restores shared wishlist |
| shows the signed-in customer email in checkout delivery | Account worker | Seeds/restores the shared cart |
| offers home delivery and local collection point | Account worker | Seeds/restores the shared cart |
| selects home delivery and fills delivery address details | Account worker | Seeds/restores the shared cart |
| finds and selects a local collection point | Account worker | Seeds/restores the shared cart |
| switches from collection back to home delivery | Account worker | Seeds/restores the shared cart |
| loads the billing checkout page with delivery and payment sections | Account worker | Seeds/restores the shared cart |
| shows the order summary and total amount | Account worker | Seeds/restores the shared cart |
| uses the saved delivery and billing address by default | Account worker | Seeds/restores the shared cart |
| displays credit or debit card fields | Account worker | Seeds/restores the shared cart |
| keeps Place Order disabled until card details are complete | Account worker | Seeds/restores the shared cart |
| shows accepted-payment branding in the footer | Account worker | Seeds/restores the shared cart |
| opens the promo code section | Account worker | Seeds/restores the shared cart |
| shows the gift card payment option | Account worker | Seeds/restores the shared cart |
| signs in after checking password visibility, remember me, and password recovery | Account worker | Changes authentication/session state |
| 1. Open Saved for Later and verify the item count is shown | Account worker | Seeds/restores its account wishlist; cart untouched |
| 3. Click the cross and verify Yes, remove and No, keep appear | Account worker | Seeds/restores its account wishlist; cart untouched |
| 4. Confirm removal with Yes, remove | Account worker | Seeds/restores its account wishlist; cart untouched |
| 5. Select an available size, add a saved product to the bag, and click View bag | Account worker | Seeds/restores shared wishlist and cart |
| 2. Load all wishlist products with Load More | Account worker | Seeds/restores its account wishlist; cart untouched |

Customer recovery journals are kept inside the account lease directory, outside
Playwright output so a subsequent run cannot erase them. If cleanup fails, the
account remains locked and the error identifies the journal. Recover the recorded
cart/wishlist data, confirm that no customer run is active, and remove only the
lease directory identified by the error before rerunning. Interrupted runs also
require this check. Leases are in the OS temporary directory under
`allsaints-account-leases`. Read leases use sibling `.readers` directories;
stale reader markers must only be removed after confirming those processes
have stopped. Pending requests use sibling `.queue` directories. Empty reader
and queue directories are intentionally retained. A `recovery-required` marker
means cleanup failed; recover the journaled data before clearing the retained
lease. Guest journals use individual test output folders.

Order submission is limited to the explicit destructive journey and requires
`ALLOW_PLACE_ORDER=true` on an approved staging origin, as described above.
Keep real credentials and payment values out of source control.

Known staging accessibility issue: `#pdp-color-row` declares
`aria-disabled="true"` even though its colour link works with mouse and keyboard.
The functional colour-change test uses native Enter-key activation, clicks an
alternative colour radio button, and verifies navigation, the displayed colour,
the selected radio on reopening, and an available size with Add to Bag enabled.
It does not change the DOM or force clicks. The incorrect disabled accessibility
state still needs a storefront fix; this functional test does not validate it.
