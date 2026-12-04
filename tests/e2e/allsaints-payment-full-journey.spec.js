const { test, expect } = require('../../fixtures/shared-test');
const { CartPage } = require('../../pages/cart.page');
const { CheckoutPage } = require('../../pages/checkout.page');
const { LoginPage } = require('../../pages/login.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { getRequiredEnv } = require('../../utils/env');

async function openExistingCartCheckout(page) {
  const email = getRequiredEnv('ALLSAINTS_EMAIL');
  const password = getRequiredEnv('ALLSAINTS_PASSWORD');
  const cartPage = new CartPage(page);
  const checkoutPage = new CheckoutPage(page);
  const loginPage = new LoginPage(page);

  // Establish the configured staging account session, then keep that session
  // for cart setup and payment. This helper skips sign-in if already signed in.
  await loginPage.ensureSignedIn(email, password);
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await cartPage.handleEntryPopups();
  await cartPage.closeFirstOrderPopupIfVisible();
  await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible({ timeout: 30000 });

  const emptyBag = page.getByText(/your shopping bag is empty/i);
  if (await emptyBag.isVisible({ timeout: 3000 }).catch(() => false)) {
    // An authenticated session does not guarantee a persisted cart. Seed one
    // merchandise item only when the existing cart is empty.
    const productPage = new ProductDetailPage(page);
    await page.goto('/women/dresses', { waitUntil: 'domcontentloaded' });
    await productPage.handleEntryPopups();
    await new ProductListingPage(page).openProduct('Beril Silk-Blend Maxi Dress');
    await productPage.selectSize('10');
    await productPage.addToBag();
    await productPage.viewBagFromAddedToBagModal();
    await expect(page).toHaveURL(/\/cart(?:\/|\?|$)/i, { timeout: 30000 });
    await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden({ timeout: 30000 });
  }

  const rows = page.getByRole('row').filter({ has: page.locator('[data-uuid]') });
  await expect(rows, 'The cart must contain at least one product line').not.toHaveCount(0, { timeout: 30000 });
  await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await cartPage.secureCheckout();
    await checkoutPage.handleEntryPopups();
    const checkoutLogin = page.getByRole('heading', { name: /welcome to secure checkout/i });
    if (!(await checkoutLogin.isVisible({ timeout: 3000 }).catch(() => false))) break;
    // The checkout login page can appear for a guest cart. Use the same
    // configured credentials, then return through the cart to preserve it.
    await loginPage.ensureSignedIn(email, password);
    await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
    await cartPage.handleEntryPopups();
    await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible({ timeout: 30000 });
  }
  const billing = page.getByRole('group', { name: /^billing address$/i });
  if (!(await billing.isVisible({ timeout: 5000 }).catch(() => false))) {
    const delivery = page.getByRole('region', { name: /^delivery$/i });
    if (await delivery.isVisible({ timeout: 5000 }).catch(() => false)) {
      await checkoutPage.chooseStandardDelivery();
    }
  }
  await expect(billing, 'Signed-in checkout must render billing before payment').toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('region', { name: /^delivery$/i })).toContainText(email, { ignoreCase: true });
  return { email, checkoutPage };
}

async function inspectAndCloseAccordion(page, payment, label, toggle, inputSelector) {
  await test.step(`Opens and closes ${label}`, async () => {
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle).toBeVisible({ timeout: 15000 });
    await toggle.click();
    const input = page.locator(inputSelector).first();
    await expect(input, `${label} form should open`).toBeVisible({ timeout: 15000 });
    const close = payment.getByRole('button', { name: /^(?:close|cancel)$/i })
      .or(payment.locator('[aria-label*="close" i], [title*="close" i]'))
      .first();
    if (await close.isVisible({ timeout: 1000 }).catch(() => false)) {
      await close.click();
    } else {
      await toggle.click();
    }
    await expect(input).toBeHidden({ timeout: 10000 });
  });
}

test.describe('AllSaints signed-in card payment journey', () => {
  test('checks gift card and promo accordions, then places the card order', async ({ page }) => {
    test.setTimeout(240000);
    const { email, checkoutPage } = await openExistingCartCheckout(page);
    const payment = page.getByRole('region', { name: /^payment$/i });
    await expect(payment).toBeVisible({ timeout: 30000 });
    await payment.scrollIntoViewIfNeeded();

    await inspectAndCloseAccordion(
      page, payment, 'gift card', payment.getByRole('button', { name: /^pay with gift card$/i }).first(),
      'input[name*="gift" i]:visible, input[id*="gift" i]:visible'
    );
    await inspectAndCloseAccordion(
      page, payment, 'promo code', payment.getByRole('button', { name: /^have a promo code\??$/i }).first(),
      'input[name*="promo" i]:visible, input[id*="promo" i]:visible, input[name*="coupon" i]:visible, input[id*="coupon" i]:visible'
    );

    await checkoutPage.payWithSavedVisa(getRequiredEnv('ALLSAINTS_CARD_CVV'), {
      number: process.env.ALLSAINTS_CARD_NUMBER,
      expiry: process.env.ALLSAINTS_CARD_EXPIRY,
      holder: process.env.ALLSAINTS_CARD_HOLDER
    }, { preferNewCard: true });
    await checkoutPage.expectOrderConfirmation(email);
  });
});
