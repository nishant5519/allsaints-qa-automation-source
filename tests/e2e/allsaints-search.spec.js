const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');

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
    await expect(page.locator('.b-product_tile')).toHaveCount(0);
  });

  test('searches by exact product name', async ({ page, testProduct }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.searchFor(testProduct.name);
    await new ProductListingPage(page).expectNamedSearchResult(testProduct.name);
  });

  test('searches by partial product name', async ({ page, testProduct }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.searchFor(testProduct.name.split(/\s+/).slice(0, 2).join(' '));
    await new ProductListingPage(page).expectNamedSearchResult(testProduct.name);
  });

  test('searches by a valid product category', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.searchFor('shoes');
    await listingPage.expectSearchResultsLoaded('shoes');
  });

  test('prevents an empty search submission and keeps search usable', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    const searchInput = await homePage.openSearch();
    await expect(page.locator('[data-widget="searchBox"]')).toHaveAttribute('data-initialized', '1');
    const originalUrl = page.url();
    await searchInput.fill('');
    // Observe submission without intercepting or changing the storefront's handler.
    await page.evaluate(() => {
      window.__emptySearchSubmission = null;
      document.addEventListener('submit', event => {
        if (event.target.matches('form[name="simpleSearch"]')) {
          window.__emptySearchSubmission = { prevented: event.defaultPrevented };
        }
      }, { once: true });
    });
    await searchInput.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__emptySearchSubmission))
      .toEqual({ prevented: true });
    await expect(page).toHaveURL(originalUrl);
    await expect(searchInput).toBeEditable();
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
    const names = page.locator('main .b-product_tile [data-tau="product_name"]');
    await expect(names.filter({ hasText: /dress/i }).first(), 'The query must match a product name, not just the category heading').toBeVisible();
  });

  test('opens a product from search results', async ({ page, testProduct }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    const productPage = new ProductDetailPage(page);
    await homePage.goto();
    await homePage.searchFor('dress');
    await listingPage.expectSearchResultsLoaded('dress');
    await listingPage.openProduct(testProduct.name);
    await productPage.expectProductVisible(testProduct.name);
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
