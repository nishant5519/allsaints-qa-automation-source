const { test, expect } = require('../../fixtures/shared-test');

test.use({ accountRequired: true });
const { CheckoutPage } = require('../../pages/checkout.page');
const { CartPage } = require('../../pages/cart.page');
const { waitForVisibleState } = require('../../utils/ui-state');

async function openBillingCheckout(page, { deliveryOnly = false, requireCollection = false } = {}) {
  const checkoutPage = new CheckoutPage(page);
  const cartPage = new CartPage(page);

  // testCart supplies one live-stock variant and restores the original basket.
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
  await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden();
  await cartPage.secureCheckout();
  if (deliveryOnly) {
    const edit = page.getByRole('button', { name: /edit delivery/i });
    const state = await waitForVisibleState({ editDelivery: edit, deliveryForm: page.getByRole('tab', { name: /^home delivery$/i }) }, {
      timeout: 30000, message: 'Checkout must show the delivery form or its Edit delivery control'
    });
    if (state === 'editDelivery') await edit.click();
    await expect(page.getByRole('region', { name: /^delivery$/i })).toBeVisible();
    if (requireCollection) {
      await expect(page.getByRole('tab', { name: /^local collection point$/i }),
        'The warehouse-stock product must support collection checkout').toBeVisible();
    }
    return checkoutPage;
  }
  const billing = page.getByRole('group', { name: /^billing address$/i });
  if (await checkoutPage.waitForDeliveryOrBilling() === 'delivery') {
    await checkoutPage.chooseStandardDelivery();
  }

  await expect(page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?|$)/i);
  await expect(billing).toBeVisible({ timeout: 30000 });
  return checkoutPage;
}

async function selectDeliveryTab(page, name) {
  const delivery = page.getByRole('region', { name: /^delivery$/i });
  const tab = delivery.getByRole('tab', { name });
  await expect(delivery.locator('[data-widget="shippingForm"]')).toHaveAttribute('data-initialized', '1', { timeout: 30000 });
  await expect(delivery.locator('[data-widget="shippingTabs"]')).toHaveAttribute('data-initialized', '1', { timeout: 30000 });
  await expect(tab).toHaveAttribute('data-initialized', '1', { timeout: 30000 });
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

test.describe('AllSaints checkout page validation', () => {
  test.describe.configure({ timeout: 240000 });

  test.describe('Delivery', () => {
    test.use({ cartRequiresCollection: true });
    test.beforeEach(async ({ page, testCart }) => {
      await openBillingCheckout(page, { deliveryOnly: true, requireCollection: true });
    });

    test('shows the signed-in customer email in checkout delivery', async ({ page, account }) => {
      await expect(page.getByRole('region', { name: /^delivery$/i }))
        .toContainText(account.email, { ignoreCase: true });
    });

    test('offers home delivery and local collection point', async ({ page }) => {
      await expect(page.getByRole('tab', { name: /^home delivery$/i })).toBeVisible();
      await expect(page.getByRole('tab', { name: /^local collection point$/i })).toBeVisible();
    });

    test('selects home delivery and fills delivery address details', async ({ page }) => {
      await selectDeliveryTab(page, /^home delivery$/i);
      const delivery = page.getByRole('region', { name: /^delivery$/i });
      const addAddress = delivery.getByRole('button', { name: /add new address/i });
      await expect(addAddress).toBeVisible();
      // This is an event-delegated control, not a widget itself. Its closest
      // widget owns initialization; the button has no data-initialized attribute.
      await expect(addAddress.locator('xpath=ancestor::*[@data-widget][1]'))
        .toHaveAttribute('data-initialized', '1');
      await addAddress.click();
      const firstName = delivery.getByRole('textbox', { name: /^first name/i }).filter({ visible: true });
      await expect(firstName).toBeEditable();
      // Await the address widgets before typing: a late address refresh can
      // otherwise replace the form while the last field is being filled.
      await expect(firstName.locator('xpath=ancestor::*[@data-widget][1]'))
        .toHaveAttribute('data-initialized', '1');
      await delivery.getByRole('checkbox', { name: /^save address$/i }).uncheck();
      for (const [label, value] of [
        [/^postcode/i, 'WC2B 6UJ'],
        [/^first name/i, 'Automation'], [/^last name/i, 'Tester'],
        [/^phone/i, '07700900123'], [/^address line 1/i, '23 Kingsway'],
        [/^town/i, 'London']
      ]) {
        const field = delivery.getByRole('textbox', { name: label })
          .or(delivery.getByRole('combobox', { name: label })).filter({ visible: true });
        await expect(field).toBeVisible();
        await field.fill(value);
        await expect(field).toHaveValue(value);
      }
      // Exercise the form without saving a new address to the shared account.
      await expect(delivery.getByRole('tab', { name: /^local collection point$/i })).toHaveAttribute('aria-selected', 'false');
    });

    test('finds and selects a local collection point', async ({ page }) => {
      const collection = page.getByRole('tab', { name: /^local collection point$/i });
      await selectDeliveryTab(page, /^local collection point$/i);
      await expect(collection).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('heading', { name: /^find a collection point$/i })).toBeVisible();
      const search = page.getByRole('textbox', { name: /postcode,? town,? region/i })
        .or(page.getByRole('combobox', { name: /postcode,? town,? region/i })).first();
      await expect(search).toBeEditable();
      await expect(search.locator('xpath=ancestor::*[@data-widget][1]'))
        .toHaveAttribute('data-initialized', '1');
      await search.fill('');
      // Places listens to keyboard events as well as input; fill alone can leave
      // the postcode visible without triggering autocomplete predictions.
      await search.pressSequentially(process.env.ALLSAINTS_COLLECTION_POSTCODE || 'SW14 7HL', { delay: 100 });
      // Google Places renders its dropdown under body, outside Delivery, and
      // legacy pac-item suggestions do not necessarily have role=option.
      const suggestion = page.locator('.pac-container:visible .pac-item').first()
        .or(page.getByRole('option').filter({ visible: true }).first()).first();
      await expect(suggestion, 'Google Places must return a location suggestion')
        .toBeVisible({ timeout: 30000 });
      await suggestion.click();
      await expect(suggestion).toBeHidden();
      await expect(page.getByText(/\d+ results for:/i)).toBeVisible({ timeout: 30000 });
      const select = page.getByRole('tab', { name: /^select$/i }).first();
      await expect(select).toBeVisible({ timeout: 30000 });
      const pointId = await select.getAttribute('id');
      await select.click();
      const selectedPoint = pointId
        ? page.locator(`[id="${pointId}"]`)
        : page.getByRole('tab', { name: /^selected$/i });
      await expect(selectedPoint).toHaveAttribute('aria-selected', 'true');
      await expect(selectedPoint).toHaveAccessibleName(/^selected$/i);
      await expect(page.getByRole('tab', { name: /^home delivery$/i })).toHaveAttribute('aria-selected', 'false');
    });

    test('switches from collection back to home delivery', async ({ page }) => {
      const collection = page.getByRole('tab', { name: /^local collection point$/i });
      const home = page.getByRole('tab', { name: /^home delivery$/i });
      await selectDeliveryTab(page, /^local collection point$/i);
      await expect(page.getByRole('heading', { name: /^find a collection point$/i })).toBeVisible();
      await selectDeliveryTab(page, /^home delivery$/i);
      await expect(home).toHaveAttribute('aria-selected', 'true');
      await expect(collection).toHaveAttribute('aria-selected', 'false');
      await expect(page.getByRole('heading', { name: /^find a collection point$/i })).toBeHidden();
    });

  });

  test.describe('Billing and payment', () => {
    test.beforeEach(async ({ page, testCart }) => {
      await openBillingCheckout(page);
    });

    test('loads the billing checkout page with delivery and payment sections', async ({ page }) => {
      await expect(page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?|$)/i);
      await expect(page.getByText(/^delivery$/i).first()).toBeVisible();
      await expect(
        page.getByRole('region', { name: /^payment$/i })
          .getByRole('heading', { name: /payment/i })
          .first()
      ).toBeVisible();
      await expect(page.getByText(/billing address/i).first()).toBeVisible();
      await expect(page.getByText(/payment method/i).first()).toBeVisible();
    });

    test('shows the order summary and total amount', async ({ page }) => {
      const orderSummary = page.getByRole('region', { name: /order summary/i });
      await expect(orderSummary).toBeVisible();
      await expect(orderSummary.getByText(/subtotal/i).first()).toBeVisible();
      await expect(orderSummary.getByText(/total\s+(?:£|\$)\s*[\d,.]+/i).first()).toBeVisible();
    });

    test('uses the saved delivery and billing address by default', async ({ page }) => {
      const defaultAddress = page.getByText(/use my default billing address/i).first();
      await expect(defaultAddress).toBeVisible();
      const checkbox = page.getByRole('checkbox', { name: /default billing address/i }).first();
      await expect(checkbox, 'Default billing address must be selected').toBeChecked();
      await expect(
        page.getByRole('region', { name: /^delivery$/i })
          .getByRole('heading', { name: /delivery address/i })
          .first()
      ).toBeVisible();
    });

    test('displays credit or debit card fields', async ({ page }) => {
      const card = page.getByRole('region', { name: /^credit\s*\/\s*debit card$/i });
      await expect(card).toBeVisible();
      for (const field of ['encryptedCardNumber', 'encryptedExpiryDate', 'encryptedSecurityCode']) {
        const input = card.locator(`[data-cse="${field}"] iframe`).contentFrame()
          .locator(`input[data-fieldtype="${field}"]`);
        await expect(input).toBeVisible();
        await expect(input).toBeEditable();
      }
      await expect(card.getByRole('textbox', { name: /name on card/i })).toBeVisible();
    });

    test('keeps Place Order disabled until card details are complete', async ({ page }) => {
      const placeOrder = page.getByRole('button', { name: /place order/i }).first();
      await expect(placeOrder).toBeVisible();
      await expect(placeOrder).toBeDisabled();
    });

    test('shows accepted-payment branding in the footer', async ({ page }) => {
      const footer = page.getByRole('contentinfo');
      await expect(footer.getByRole('img', { name: /payment methods paypal/i })).toBeVisible();
      await expect(footer.getByRole('img', { name: /payment methods klarna/i })).toBeVisible();
      await expect(footer.getByRole('img', { name: /payment methods clearpay/i })).toBeVisible();
      await expect(footer.getByRole('img', { name: /payment methods google pay/i })).toBeVisible();
    });

    test('opens the promo code section', async ({ page }) => {
      const payment = page.getByRole('region', { name: /^payment$/i });
      const promo = payment.getByRole('button', { name: /^add a promo code$/i });
      await expect(promo).toBeVisible();
      await promo.click();
      const code = payment.locator('input[name*="promo" i], input[id*="promo" i], input[name*="coupon" i], input[id*="coupon" i]')
        .filter({ visible: true }).first();
      await expect(code, 'Opening promo codes must reveal an editable code field').toBeEditable();
    });

    test('shows the gift card payment option', async ({ page }) => {
      const giftCard = page.getByRole('region', { name: /^payment$/i })
        .getByRole('button', { name: /^pay with a gift card$/i });
      await expect(giftCard, 'Gift-card payment option must be available').toBeVisible();
      await giftCard.click();
      const number = page.getByRole('region', { name: /^payment$/i })
        .locator('input[name*="gift" i], input[id*="gift" i]').filter({ visible: true }).first();
      await expect(number, 'Opening gift-card payment must reveal an editable card field').toBeEditable();
    });
  });
});
