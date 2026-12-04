const { test, expect } = require('../../fixtures/shared-test');
const { LoginPage } = require('../../pages/login.page');
const { getRequiredEnv } = require('../../utils/env');

async function openAccount(page) {
  await page.goto('/account/', { waitUntil: 'domcontentloaded' });
  const login = new LoginPage(page);
  login.preferredCountry = 'United Kingdom';
  await login.selectUnitedKingdom();
  await login.suppressRepeatCountryPrompt();
  if (!/\/(?:account|login)(?:\/|\?|#|$)/i.test(page.url())) {
    await page.goto('/account/', { waitUntil: 'domcontentloaded' });
  }
  await login.handleEntryPopups();
  if (/\/login(?:\/|\?|#|$)/i.test(page.url())) {
    await login.signIn(getRequiredEnv('ALLSAINTS_EMAIL'), getRequiredEnv('ALLSAINTS_PASSWORD'));
  }
  await expect(page).toHaveURL(/\/account(?:\/|\?|$)/i);
  await expect(page.getByRole('heading', { name: /^account overview$/i, level: 1 })).toBeVisible();
}

test.describe('AllSaints account happy path', () => {
  test.beforeEach(async ({ page }) => {
    await openAccount(page);
  });

  test('shows the signed-in customer and account overview', async ({ page }) => {
    await expect(page.locator('aside, [role="complementary"]').first()).toContainText(/hello,\s*\S+/i);
    await expect(page.getByRole('heading', { name: /^my details$/i })).toBeVisible();
    await expect(page.locator('main')).toContainText(getRequiredEnv('ALLSAINTS_EMAIL'), { ignoreCase: true });
    await expect(page.getByRole('link', { name: /^edit details$/i })).toBeVisible();
  });

  test('opens profile details with the saved customer email', async ({ page }) => {
    await page.getByRole('link', { name: /^edit details$/i }).click();
    await expect(page).toHaveURL(/\/profile(?:\/|\?|$)/i);
    const profile = page.locator('main#maincontent');
    await expect(profile.getByRole('heading', { name: /profile details/i })).toBeVisible();
    // The profile email is read-only; it may be a disabled text input rather
    // than type=email. Exclude the newsletter form by inspecting profile fields.
    await expect.poll(async () => profile.locator('input').evaluateAll(
      inputs => inputs.map(input => input.value.toLowerCase())
    )).toContain(getRequiredEnv('ALLSAINTS_EMAIL').toLowerCase());
  });

  test('opens the recent order shown on the overview', async ({ page }) => {
    const order = page.getByRole('region', { name: 'My orders', exact: true })
      .getByRole('button', { name: /^order number\s+/i });
    await expect(order).toBeVisible();
    const number = (await order.innerText()).trim();
    expect(number, 'The test account must contain an existing order').toBeTruthy();
    await page.getByRole('button', { name: /^view this order$/i })
      .or(page.getByRole('link', { name: /^view this order$/i })).click();
    await expect(page.locator('main')).toContainText(number);
  });

  test('matches the overview saved-item count with the wishlist', async ({ page }) => {
    const summary = page.getByText(/you have\s+\d+\s+items?/i);
    await expect(summary).toBeVisible();
    const count = Number((await summary.innerText()).match(/\d+/)[0]);
    await page.getByRole('link', { name: /^view save for later$/i }).click();
    await expect(page).toHaveURL(/\/wishlist(?:\/|\?|$)/i);
    await expect(page.getByText(new RegExp(`^${count} items?$`, 'i'))).toBeVisible();
  });

  test('signs out and protects the account page', async ({ page }) => {
    await new LoginPage(page).signOut();
    await page.goto('/account/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login(?:\/|\?|#|$)/i);
    await expect(page.locator('#dwfrm_login_email')).toBeVisible();
  });

  test('preserves the account session after refreshing', async ({ page }) => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Account overview', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'My details', exact: true }))
      .toContainText(getRequiredEnv('ALLSAINTS_EMAIL'), { ignoreCase: true });
  });

  test('opens saved items from a preview image', async ({ page }) => {
    const preview = page.getByRole('region', { name: 'Save for later', exact: true })
      .getByRole('link').filter({ has: page.getByRole('img') }).first();
    await expect(preview.getByRole('img')).toBeVisible();
    await preview.click();
    await expect(page).toHaveURL(/\/wishlist\//);
    await expect(page.getByRole('heading', { name: /saved for later/i })).toBeVisible();
  });

  test('continues shopping from the account overview', async ({ page }) => {
    await page.getByRole('region', { name: 'Save for later', exact: true })
      .getByRole('link', { name: /continue shopping/i }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(page.getByRole('link', { name: 'Home page', exact: true })).toBeVisible();
  });

  test('returns to the overview from profile using the account menu', async ({ page }) => {
    await page.getByRole('link', { name: 'Edit details', exact: true }).click();
    await expect(page).toHaveURL(/\/profile\//);
    await page.getByRole('navigation', { name: 'Account menu' })
      .getByRole('link', { name: 'Account overview', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Account overview', exact: true })).toBeVisible();
  });
});

async function scrollPageTopToBottom(page) {
  const footer = page.locator('#footercontent');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page.locator('main#maincontent')).toBeInViewport();
  // Let Playwright scroll the footer's actual scrollable ancestor. Some
  // account pages use nested storefront scroll containers, so window.scrollY
  // alone does not reliably indicate the visual scroll position.
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
}

async function openAccountSection(page, linkName, urlPattern, headingPattern) {
  await page.getByRole('navigation', { name: 'Account menu' })
    .getByRole('link', { name: linkName }).click();
  await expect(page).toHaveURL(urlPattern);
  await expect(page.locator('main#maincontent')).toBeVisible();
  await expect(page.getByRole('heading', { name: headingPattern }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /page not found|sorry about this/i })).toHaveCount(0);
  await scrollPageTopToBottom(page);
}

test('navigates through account modules in sequence', async ({ page }) => {
  test.setTimeout(240000);
  // Run the full module flow inside one test so per-test setup cannot send
  // the browser back to Account Overview between modules.
  await new LoginPage(page).ensureSignedIn(
    getRequiredEnv('ALLSAINTS_EMAIL'), getRequiredEnv('ALLSAINTS_PASSWORD')
  );
  await page.goto('/account/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /^account overview$/i, level: 1 })).toBeVisible();

  await test.step('1. Profile details', async () => {
    await openAccountSection(page, 'Profile details', /\/profile\//, /^profile details$/i);
    await expect(page.locator('main#maincontent [data-tau="profile_customer_save"]')).toBeVisible();
  });

  await test.step('2. Change password', async () => {
    await openAccountSection(page, 'Change password', /\/changepassword\//, /^change password$/i);
    await expect(page.locator('main#maincontent input[type="password"]:visible')).toHaveCount(3);
  });

  await test.step('3. Order history', async () => {
    await openAccountSection(page, /order (?:history|details)/i, /\/orders\//, /order history|my orders/i);
  });

  await test.step('4. Address book', async () => {
    await openAccountSection(page, 'Address book', /\/addressbook\//, /^address book$/i);
  });

  await test.step('5. Saved for later', async () => {
    await openAccountSection(page, 'Saved for later', /\/wishlist\//, /^saved for later$/i);
  });

  await test.step('6. Gift card', async () => {
    await openAccountSection(page, 'Gift card', /GiftCard|gift.?card/i, /^gift cards?$/i);
  });
});

