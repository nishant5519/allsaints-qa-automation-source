const { test, expect } = require('../../fixtures/shared-test');

test.use({ accountRequired: true, wishlistLanding: '/account/' });
const logoutTest = test.extend({ reuseAuthentication: [false, { option: true }] });
const { LoginPage } = require('../../pages/login.page');

async function openAccount(page) {
  if (new URL(page.url()).pathname !== '/account/') await page.goto('/account/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/account(?:\/|\?|$)/i);
  await expect(page.getByRole('heading', { name: /^account overview$/i, level: 1 })).toBeVisible();
}

test.describe('AllSaints account happy path', () => {
  test.beforeEach(async ({ page }) => {
    await openAccount(page);
  });

  test('matches the overview saved-item count with the wishlist', async ({ page, testWishlist }) => {
    const summary = page.getByText(/you have\s+\d+\s+items?/i);
    await expect(summary).toBeVisible();
    const count = Number((await summary.innerText()).match(/\d+/)[0]);
    await page.getByRole('link', { name: /^view save for later$/i }).click();
    await expect(page).toHaveURL(/\/wishlist(?:\/|\?|$)/i);
    await expect(page.getByText(new RegExp(`^${count} items?$`, 'i'))).toBeVisible();
  });

  logoutTest('signs out and protects the account page', async ({ page }) => {
    await new LoginPage(page).signOut();
    await page.goto('/account/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login(?:\/|\?|#|$)/i);
    await expect(page.locator('#dwfrm_login_email')).toBeVisible();
  });

  test('opens saved items from a preview image', async ({ page, testWishlist }) => {
    const preview = page.getByRole('region', { name: 'Save for later', exact: true })
      .getByRole('link').filter({ has: page.getByRole('img') }).first();
    await expect(preview.getByRole('img')).toBeVisible();
    await preview.click();
    await expect(page).toHaveURL(/\/wishlist\//);
    await expect(page.getByRole('heading', { name: /saved for later/i })).toBeVisible();
  });

  test('continues shopping from the account overview', async ({ page, testWishlist }) => {
    await page.getByRole('region', { name: 'Save for later', exact: true })
      .getByRole('link', { name: /continue shopping/i }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(page.getByRole('link', { name: 'Home page', exact: true })).toBeVisible();
  });
});
