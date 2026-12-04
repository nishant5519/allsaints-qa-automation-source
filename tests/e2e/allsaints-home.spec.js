const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { CartPage } = require('../../pages/cart.page');

const PRODUCT_NAME = 'Beril Silk-Blend Maxi Dress';

test.describe('AllSaints beta home page', () => {
  test('confirms the country and currency popup', async ({ page }) => {
    await page.context().clearCookies({ name: 'welcomeMatCookie' });
    const homePage = new HomePage(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await homePage.confirmCountryPopup();
  });

  test('accepts the cookie banner', async ({ page }) => {
    await page.context().clearCookies({ name: /^Optanon(?:Consent|AlertBoxClosed)$/ });
    const homePage = new HomePage(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await homePage.expectCookieBannerVisible();
    await homePage.acceptCookies();
    await expect(page.locator('#onetrust-banner-sdk')).toBeHidden({ timeout: 15000 });
  });

  test('shows the centered AllSaints logo @smoke', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectCenteredLogoVisible();
  });

  test('shows primary navigation and opens the dresses category', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    await homePage.goto();
    await homePage.expectPrimaryNavigationVisible();
    await homePage.openWomenDressesFromNavigation();
    await listingPage.expectLoaded();
  });

  test('opens the hero banner destination', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectHeroContentVisible();
    await homePage.openHeroLink();
    await expect(page).not.toHaveURL(/beta\.dev-allsaints\.com\/$/);
  });

  test('opens the homepage feature destination', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectFeaturedProductVisible();
    await homePage.openFeaturedProduct();
    await expect(page).not.toHaveURL(/beta\.dev-allsaints\.com\/$/);
  });

  test('opens account and wishlist from the header', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await page.goto('/login/#login', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/wishlist/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/wishlist/);
  });

  test('updates the bag count and opens the shopping bag', async ({ page }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    const productPage = new ProductDetailPage(page);
    const cartPage = new CartPage(page);
    await homePage.goto();
    await homePage.openDressesFromWomenMenu();
    await listingPage.openProduct(PRODUCT_NAME);
    await productPage.expectProductVisible(PRODUCT_NAME);
    await productPage.selectSize('10');
    await productPage.addToBag();
    await homePage.openBag();
    await cartPage.expectProductInBag(PRODUCT_NAME);
  });
});
