const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { CartPage } = require('../../pages/cart.page');


test.describe('AllSaints beta home page', () => {
  test('confirms the country and currency popup', async ({ page }) => {
    const popup = new HomePage(page);
    await popup.withOverlayHandlerPaused('country', async () => {
      await page.context().clearCookies({ name: 'welcomeMatCookie' });
      const homePage = new HomePage(page);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      // Clearing the welcome cookie requests the automatic dialog. Wait for it
      // instead of racing its appearance with a click on the country control.
      await homePage.expectCountryDialogReady();
      await homePage.confirmCountryPopup();
    });
  });

  test('accepts the cookie banner', async ({ page }) => {
    const popup = new HomePage(page);
    await popup.withOverlayHandlersPaused(['cookies', 'country', 'marketing'], async () => {
      await page.context().clearCookies({ name: /^Optanon(?:Consent|AlertBoxClosed)$/ });
      const homePage = new HomePage(page);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await homePage.expectCookieBannerVisible();
      await homePage.acceptCookies();
      await expect(page.locator('#onetrust-banner-sdk')).toBeHidden({ timeout: 15000 });
    });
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
  });

  test('opens the homepage feature destination', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectFeaturedProductVisible();
    await homePage.openFeaturedProduct();
  });

  test('opens account and wishlist from the header', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.openLogin();
    await homePage.goto();
    await homePage.openWishlist();
  });

  test('updates the bag count and opens the shopping bag', async ({ page, testProduct }) => {
    const homePage = new HomePage(page);
    const listingPage = new ProductListingPage(page);
    const productPage = new ProductDetailPage(page);
    const cartPage = new CartPage(page);
    await homePage.goto();
    await homePage.openDressesFromWomenMenu();
    await listingPage.openProduct(testProduct.name);
    await productPage.expectProductVisible(testProduct.name);
    await productPage.selectAvailableSize();
    await productPage.addToBag();
    await homePage.openBag();
    await cartPage.expectProductInBag(testProduct.name);
  });
});
