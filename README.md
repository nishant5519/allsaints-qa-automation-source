# AllSaints Playwright Automation

JavaScript Playwright tests for the AllSaints beta end-to-end purchase flow.

## Setup

1. Install dependencies:

   ```bash
   npm install
   npm run install:browsers
   ```

2. Create a local `.env` file from the example and fill in beta test credentials:

   ```bash
   cp .env.example .env
   ```

   The beta storefront also requires HTTP/basic auth before the site loads:

   ```bash
   BASIC_AUTH_USERNAME=your-stage-username
   BASIC_AUTH_PASSWORD=your-stage-password
   ```

3. Run all tests:

   ```bash
   npm test
   ```

4. To watch the flow in the browser:

   ```bash
   npm run test:headed
   ```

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

Show the browser while running all tests sequentially:

```powershell
npx playwright test --project=chromium --workers=1 --headed
```

Run all tests without showing the browser:

```powershell
npx playwright test --project=chromium --workers=1
```

The full suite includes account creation, cart/wishlist changes, and the
full-payment journey, which submits a staging order.

### Run a specific test file

Keep `--headed` to watch the browser; remove it to run headless.

| Test file | Windows command |
| --- | --- |
| Home | `npx playwright test tests/e2e/allsaints-home.spec.js --project=chromium --workers=1 --headed` |
| Login | `npx playwright test tests/e2e/allsaints-login.spec.js --project=chromium --workers=1 --headed` |
| Create account | `npx playwright test tests/e2e/allsaints-create-account.spec.js --project=chromium --workers=1 --headed` |
| Account | `npx playwright test tests/e2e/allsaints-account.spec.js --project=chromium --workers=1 --headed` |
| Navigation | `npx playwright test tests/e2e/allsaints-navigation.spec.js --project=chromium --workers=1 --headed` |
| Search | `npx playwright test tests/e2e/allsaints-search.spec.js --project=chromium --workers=1 --headed` |
| Product listing, filtering, sorting, and view modes | `npx playwright test tests/e2e/allsaints-product-listing.spec.js --project=chromium --workers=1 --headed` |
| Product details | `npx playwright test tests/e2e/allsaints-product-detail.spec.js --project=chromium --workers=1 --headed` |
| Cart | `npx playwright test tests/e2e/allsaints-cart-page.spec.js --project=chromium --workers=1 --headed` |
| Wishlist / Saved for Later | `npx playwright test tests/e2e/allsaints-wishlist.spec.js --project=chromium --workers=1 --headed` |
| Checkout page validation | `npx playwright test tests/e2e/allsaints-checkout-page-validation.spec.js --project=chromium --workers=1 --headed` |
| Full payment journey and order confirmation | `npx playwright test tests/e2e/allsaints-payment-full-journey.spec.js --project=chromium --workers=1 --headed` |

Forward slashes in these file paths work on Windows too.

Run two files together in the same command:

```powershell
npx playwright test tests/e2e/allsaints-product-listing.spec.js tests/e2e/allsaints-product-detail.spec.js --project=chromium --workers=1 --headed
```

### Run one named test

Use `--grep` with the test name in double quotes:

```powershell
npx playwright test tests/e2e/allsaints-cart-page.spec.js --project=chromium --workers=1 --headed --grep "increases a product quantity by two using the plus icon"
```

### View the report and rerun failures

```powershell
npx playwright show-report
```

Stop the report server with `Ctrl+C` when finished. To rerun only the failed
tests from the last run:

```powershell
npx playwright test --last-failed --project=chromium --workers=1 --headed
```

To list matching tests without opening the browser or running setup:

```powershell
npx playwright test tests/e2e/allsaints-product-listing.spec.js --list --reporter=list
```

## Flow Covered

- Open `https://beta.dev-allsaints.com`
- Authenticate through beta storefront HTTP/basic auth
- Accept cookies
- Confirm United Kingdom country modal
- Close the first-order discount popup if shown
- Sign in
- Navigate to Women > Dresses
- Select `Lana Lace Trim Mini T-Shirt Dress`
- Select size `10`
- Add item to bag
- Secure checkout
- Use default delivery address
- Select standard delivery
- Continue to payment
- Use the saved Visa card
- Enter test CVV from `.env`
- Place the order
- Verify the order confirmation page

## High-Value Coverage Added

- Home page country-confirm popup handling plus centered logo visibility
- Successful shopper login
- Invalid login error handling
- Women > Dresses category navigation
- Product detail page open for `Lana Lace Trim Mini T-Shirt Dress`
- Add-to-bag and view-cart smoke flow

## Notes

Tests run sequentially using one browser context and one page per worker. The
same window stays open between passing tests. Playwright replaces the worker and
browser after an unexpected failure; remaining tests then continue in a fresh
session. Keep `workers: 1` and `fullyParallel: false` for this behavior.

Cookies, login, and basket state are shared until a failure. Each test must
navigate to its starting page and leave the shared page open. The configured
viewport is restored before each test. Failure screenshots and per-test traces
are attached to the report; videos cover the entire worker session and are saved
under `test-results/session-videos/` after that session closes.

Accepted cookie and locale preferences are restored before each ordinary test
within the shared session. Only the dedicated homepage consent tests clear the
specific consent cookies they verify; login and basket cookies are preserved.

The test intentionally clicks `Place Order` because this is confirmed as a beta/test environment. Keep real credentials and payment values out of source control by using `.env`.

## k6 load and soak tests

The Tribe report workload is configured at 1% concurrency with all five journey
definitions. Inspect it offline with `npm run perf:plan`; verify it with
`npm run perf:verify`. Stage request mappings and test data are required before
execution. See [performance/k6/README.md](performance/k6/README.md) for
report mapping, setup, load, stress, and soak profiles.

Both HTTP and Chromium browser performance tests are available. Start with
`npm run perf:browse:smoke` (HTTP), `npm run perf:browser:smoke` (headless browser),
or `npm run perf:browser:headed` (visible browser). Full journey setup and commands
are in [performance/k6/browser/README.md](performance/k6/browser/README.md).
