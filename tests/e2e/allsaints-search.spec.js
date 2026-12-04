const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');

const PRODUCT_NAME = 'Beril Silk-Blend Maxi Dress';
const SEARCH_NO_MATCH = 'allsaints-playwright-no-match';

test.describe('AllSaints beta search', () => {
  test('search bar returns products for a valid category @smoke', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('dress');
    await listingPage.expectSearchResultsLoaded('dress');
  });

  test('shows an empty state for an invalid search term', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.searchFor(SEARCH_NO_MATCH);
    await expect(page.getByText(/no results|no products|nothing found|couldn't find/i)).toBeVisible({ timeout: 15000 });
  });

  test('searches by exact product name', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.searchFor(PRODUCT_NAME);
    await expect(page).toHaveURL(/search|Search-Show|q=|\.html/i);
    await expect(page.getByText(PRODUCT_NAME, { exact: true }).first()).toBeVisible({ timeout: 15000 });
  });

  test('searches by partial product name', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.searchFor('Beril Silk');
    await expect(page).toHaveURL(/search|Search-Show|q=|\.html/i);
    await expect(page.getByText(PRODUCT_NAME, { exact: true }).first()).toBeVisible({ timeout: 15000 });
  });

  test('searches by a valid product category', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('shoes');
    await listingPage.expectSearchResultsLoaded('shoes');
  });

  test('handles an empty search submission', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.confirmCountryIfVisible({ timeout: 3000 });
    await homePage.closeFirstOrderPopupIfVisible();
    const searchTrigger = page.locator('[data-tau="header_search"]:visible, button[aria-label*="search" i]:visible').first();
    await searchTrigger.scrollIntoViewIfNeeded();
    await searchTrigger.evaluate((element) => element.click());
    const searchInput = page.locator('input[type="search"]:visible, input[name="q"]:visible, #searchinput:visible').first();
    await expect(searchInput).toBeVisible({ timeout: 15000 });
    await searchInput.fill('');
    await expect(searchInput).toHaveValue('');
  });

  test('trims leading and trailing spaces from a search term', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('  dress  ');
    await listingPage.expectSearchResultsLoaded('dress');
  });

  test('search results contain the requested product text', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('dress');
    await listingPage.expectSearchResultsLoaded('dress');
    await expect(page.getByRole('main')).toContainText(/dress/i);
  });

  test('opens a product from search results', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    const productPage = new ProductDetailPage(page);
    await homePage.goto();
    await homePage.searchFor('dress');
    await listingPage.expectSearchResultsLoaded('dress');
    await listingPage.openProduct(PRODUCT_NAME);
    await productPage.expectProductVisible(PRODUCT_NAME);
  });

  test('search works on a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('dress');
    await listingPage.expectSearchResultsLoaded('dress');
  });
});
