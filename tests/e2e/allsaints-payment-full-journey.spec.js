const { test, expect } = require('../../fixtures/shared-test');

test.use({ accountRequired: true, orderPlacement: true });
const { CartPage } = require('../../pages/cart.page');
const { CheckoutPage } = require('../../pages/checkout.page');
const { getRequiredEnv } = require('../../utils/env');

async function openSeededCartCheckout(page, email) {
  const cartPage = new CartPage(page);
  const checkoutPage = new CheckoutPage(page);
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden();
  await cartPage.secureCheckout();
  const billing = page.getByRole('group', { name: /^billing address$/i });
  if (await checkoutPage.waitForDeliveryOrBilling() === 'delivery') await checkoutPage.chooseStandardDelivery();
  await expect(billing).toBeVisible();
  await expect(page.getByRole('region', { name: /^delivery$/i })).toContainText(email, { ignoreCase: true });
  return checkoutPage;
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
      .filter({ visible: true }).first();
    await expect(close, `${label} must expose its Close or Cancel control`).toBeVisible();
    await close.click();
    await expect(input).toBeHidden({ timeout: 10000 });
  });
}

test.describe('AllSaints signed-in card payment journey', () => {
  test('checks gift card and promo accordions, then places the card order', { tag: '@destructive' }, async ({ page, account, testCart }) => {
    test.setTimeout(240000);
    const email = account.email;
    const checkoutPage = await openSeededCartCheckout(page, email);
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
