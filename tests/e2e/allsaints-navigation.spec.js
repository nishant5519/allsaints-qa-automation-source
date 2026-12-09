const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');

const MEN_LEATHER_URL = /\/men\/leathers\/leather-jackets/;

async function openHome(page) {
  const homePage = new HomePage(page);
  await homePage.goto();
  return homePage;
}

test.describe('AllSaints navigation happy path', () => {
  test('displays the primary navigation and header actions', async ({ page }) => {
    await openHome(page);

    await expect(page.getByRole('banner')).toBeVisible();
    await new HomePage(page).expectPrimaryNavigationVisible();
    await expect(page.locator('[data-tau="header_minicart"]:visible, [aria-label*="bag" i]:visible, a[href*="cart" i]:visible').first()).toBeVisible();
    await expect(page.locator('a[aria-label*="wishlist" i]:visible, a[title*="wishlist" i]:visible, [aria-label*="save for later" i]:visible, a[href*="wishlist" i]:visible').first()).toBeVisible();
  });

  test('opens the men leather jackets category from the navigation @smoke', async ({ page }) => {
    await openHome(page);

    await new HomePage(page).openCategoryFromNavigation('Men', '/men/leathers/leather-jackets');
    await expect(page).toHaveURL(MEN_LEATHER_URL);
    await expect(page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 });
  });

  test('returns to the homepage when the AllSaints logo is selected', async ({ page }) => {
    await openHome(page);
    await page.goto('/men/leathers/leather-jackets', { waitUntil: 'domcontentloaded' });
    await page.locator('a[href="/"]:visible').first().click();
    await expect(page).toHaveURL(/beta\.(?:dev|staging)-allsaints\.com\/$/);
  });

  test('opens search from the header', async ({ page }) => {
    await openHome(page);
    const search = page.getByRole('button', { name: /^search$/i }).first();
    await expect(search).toBeVisible();
    await search.click();
    await expect(page.locator('input[aria-label*="search" i], input[placeholder*="search" i], [role="combobox"]').first()).toBeVisible();
  });

  test('opens the sign-in page from the account icon', async ({ page }) => {
    await openHome(page);
    const account = page.getByRole('banner').locator('a[href*="/login" i]:visible, a[href*="/account" i]:visible, [data-tau="header_signIn"]:visible').first();
    await expect(account).toBeVisible();
    await account.click();
    await expect(page).toHaveURL(/\/(?:login|account)(?:\/|\?|#|$)/i);
  });

  test('opens the wishlist page from the wishlist icon', async ({ page }) => {
    await openHome(page);
    const wishlist = page.locator('a[href*="wishlist" i]:visible, a[href*="save-for-later" i]:visible').first();
    await expect(wishlist).toBeVisible();
    await wishlist.click();
    await expect(page).toHaveURL(/wishlist|save-for-later/i);
  });

  test('opens the bag page from the bag icon', async ({ page }) => {
    await openHome(page);
    const bag = page.locator('a[href*="/cart" i]:visible, [data-tau="header_minicart"]:visible').first();
    await expect(bag).toBeVisible();
    await bag.click();
    await expect(page).toHaveURL(/\/cart/);
  });
});
