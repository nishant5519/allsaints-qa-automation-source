const { test, expect } = require('../../fixtures/shared-test');
const { LoginPage } = require('../../pages/login.page');
const { CheckoutPage } = require('../../pages/checkout.page');
const { CartPage } = require('../../pages/cart.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { getRequiredEnv } = require('../../utils/env');

async function retryTransientBotPage(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const challenge = page.getByText(/sorry about this|not a robot/i).first();
    if (!(await challenge.isVisible({ timeout: 1500 }).catch(() => false))) return;
    await page.waitForTimeout(3000);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => undefined);
  }
}

async function openBillingCheckout(page, { deliveryOnly = false, requireCollection = false } = {}) {
  const checkoutPage = new CheckoutPage(page);
  const cartPage = new CartPage(page);

  await new LoginPage(page).ensureSignedIn(
    getRequiredEnv('ALLSAINTS_EMAIL'), getRequiredEnv('ALLSAINTS_PASSWORD')
  );

  // Checkout cannot be opened reliably by URL when the cart is empty. Start
  // from the bag and use the real customer journey instead.
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await retryTransientBotPage(page);
  await cartPage.handleEntryPopups();
  await cartPage.acceptCookiesIfVisible();
  await cartPage.confirmCountryIfVisible({ timeout: 5000 });
  await cartPage.closeFirstOrderPopupIfVisible();

  await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible({ timeout: 30000 });
  await cartPage.prepareMerchandiseCheckout();

  // An over-stock quantity disables Checkout even though the bag is populated.
  // Repair only the lines the storefront explicitly flags, not healthy items.
  const stockWarnings = page.getByRole('row').filter({
    hasText: /please reduce quantity to reflect stock availability/i
  });
  while (await stockWarnings.count()) {
    const row = stockWarnings.first();
    const stepper = row.locator('[data-widget="inputStepper"]:visible');
    await expect(stepper).toHaveAttribute('data-initialized', '1');
    const uuid = await stepper.getAttribute('data-uuid');
    const quantity = row.getByRole('spinbutton').filter({ visible: true });
    expect(await quantity.inputValue(), 'Stock at quantity one is unavailable; update the test variant').not.toBe('1');
    const updated = page.waitForResponse(response => {
      if (!/Cart-UpdateQuantity/i.test(response.url())) return false;
      const fields = new URLSearchParams(response.request().postData() || '');
      for (const [key, value] of new URL(response.url()).searchParams) fields.set(key, value);
      return (fields.get('uuid') || fields.get('UUID') || fields.get('pliUUID')) === uuid
        && (fields.get('quantity') || fields.get('qty')) === '1';
    });
    await quantity.fill('1');
    await quantity.press('Tab');
    const response = await updated;
    expect(response.ok(), 'Server must accept the stock correction').toBe(true);
    await response.finished();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('row').filter({ has: page.locator(`[data-uuid="${uuid}"]`) })
      .getByRole('spinbutton').filter({ visible: true })).toHaveValue('1');
  }

  if (await page.getByText(/your shopping bag is empty/i).isVisible({ timeout: 3000 }).catch(() => false)) {
    const productPage = new ProductDetailPage(page);
    await page.goto('/women/dresses', { waitUntil: 'domcontentloaded' });
    await retryTransientBotPage(page);
    await productPage.handleEntryPopups();
    await productPage.acceptCookiesIfVisible();
    await productPage.confirmCountryIfVisible({ timeout: 5000 });
    await productPage.closeFirstOrderPopupIfVisible();

    await new ProductListingPage(page).openProduct('Beril Silk-Blend Maxi Dress');
    await productPage.handleEntryPopups();
    await productPage.selectSize('10');
    await productPage.addToBag();
    await productPage.viewBagFromAddedToBagModal();
    await retryTransientBotPage(page);
    await expect(page).toHaveURL(/\/cart(?:\/|\?|$)/i, { timeout: 30000 });
    await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden({ timeout: 30000 });
  }

  // Stock changes between runs. A populated shared cart can contain an old,
  // unavailable size even though the product still has other sizes in stock.
  const unavailableRows = page.getByRole('row').filter({
    hasText: /sorry, this is no longer available/i
  });
  while (await unavailableRows.count()) {
    const remaining = await unavailableRows.count();
    const row = unavailableRows.first();
    const size = row.getByRole('combobox');
    await expect(size, 'Unavailable cart item must offer a replacement size').toHaveCount(1);
    const available = await size.locator('option:not([disabled])').evaluateAll(options =>
      options.filter(option => option.value && !/select|notify me/i.test(option.textContent))
        .map(option => ({ value: option.value, label: option.textContent.trim() })));
    expect(available.length, 'Cart product has no available sizes; update the checkout test product').toBeGreaterThan(0);
    const preferred = available.find(option => !/low stock/i.test(option.label)) || available[0];
    await size.selectOption(preferred.value);
    await expect(unavailableRows).toHaveCount(remaining - 1, { timeout: 30000 });
  }
  // Collection is unavailable for the whole bag when any item ships from a
  // store. Remove those items before testing collection, retaining warehouse stock.
  if (requireCollection) {
    const storeRows = page.getByRole('row').filter({ hasText: /from a store|from in-store|arriving from in-store|arriving from:?\s*store/i });
    while (await storeRows.count()) {
      const name = await storeRows.first().getByRole('heading').innerText();
      await cartPage.removeProduct(name.trim());
    }
    await expect(page.getByText(/your shopping bag is empty/i),
      'Collection tests require a warehouse-stock item in the bag').toBeHidden();
  }
  await cartPage.secureCheckout();
  await checkoutPage.handleEntryPopups();
  await checkoutPage.acceptCookiesIfVisible();
  await checkoutPage.confirmCountryIfVisible({ timeout: 3000 });
  await checkoutPage.closeFirstOrderPopupIfVisible();
  if (deliveryOnly) {
    const edit = page.getByRole('button', { name: /edit delivery/i });
    if (await edit.isVisible()) await edit.click();
    await expect(page.getByRole('region', { name: /^delivery$/i })).toBeVisible();
    if (requireCollection && !(await page.getByRole('tab', { name: /^local collection point$/i }).isVisible())) {
      await expect(page.getByRole('region', { name: /^delivery$/i }).getByText(/(?:your order is )?arriving from in-store|from a store/i).filter({ visible: true }).first()).toBeVisible();
      await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
      const row = page.getByRole('row').filter({ hasText: /Beril Silk-Blend Maxi Dress/i }).first();
      const sizes = row.getByRole('combobox');
      await expect(row).toBeVisible({ timeout: 30000 });
      await expect(sizes).toHaveCount(1, { timeout: 30000 });
      await expect.poll(() => sizes.locator('option').count(), {
        timeout: 30000, message: 'Cart size options must load before checking collection eligibility'
      }).toBeGreaterThan(0);
      const candidates = await sizes.locator('option:not([disabled])').evaluateAll(options => options
        .filter(option => option.value && !option.selected && !/notify me|select/i.test(option.textContent))
        .map(option => option.value));
      let eligible = false;
      for (const value of candidates) {
        const stepper = row.locator('[data-widget="inputStepper"]:visible');
        const previousPid = await stepper.getAttribute('data-pid');
        await sizes.selectOption(value);
        await expect(stepper).not.toHaveAttribute('data-pid', previousPid);
        await expect(stepper).toHaveAttribute('data-initialized', '1');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(sizes).toHaveValue(value);
        await cartPage.secureCheckout();
        await checkoutPage.handleEntryPopups();
        const editDelivery = page.getByRole('button', { name: /edit delivery/i });
        if (await editDelivery.isVisible()) await editDelivery.click();
        await expect(page.getByRole('heading', { name: /^email$/i })).toBeVisible();
        const collection = page.getByRole('tab', { name: /^local collection point$/i });
        if (await collection.isVisible()) {
          await expect(collection).toHaveAttribute('data-initialized', '1');
          eligible = true;
          break;
        }
        await expect(page.getByRole('region', { name: /^delivery$/i }).getByText(/(?:your order is )?arriving from in-store|from a store/i).filter({ visible: true }).first()).toBeVisible();
        await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
        await expect(row).toBeVisible({ timeout: 30000 });
        await expect(sizes).toHaveCount(1, { timeout: 30000 });
      }
      expect(eligible, 'No available Beril size supports collection. Seed the test account with a warehouse-stock product.').toBe(true);
    }
    return checkoutPage;
  }
  const billing = page.getByRole('group', { name: /^billing address$/i });
  const proceed = page.getByRole('button', { name: /proceed to payment/i });
  await expect.poll(async () => await billing.isVisible() || await proceed.isVisible(),
    { timeout: 30000, message: 'Checkout must render shipping controls or the billing form' }).toBe(true);
  if (!(await billing.isVisible())) {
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

test.describe.serial('AllSaints checkout page validation', () => {
  let closeUnexpectedTab;

  test.beforeEach(async ({ page, context }) => {
    test.setTimeout(240000);
    // These tests inspect wallet availability but never initiate a wallet
    // payment. Prevent third-party wallet scripts from opening sandbox tabs.
    await page.addInitScript(() => {
      window.open = () => null;
    });
    closeUnexpectedTab = popup => {
      if (popup !== page && !popup.isClosed()) popup.close().catch(() => undefined);
    };
    // Checkout validation never submits an external wallet payment. Keep
    // sandbox wallet windows from opening as extra browser tabs during checks.
    context.on('page', closeUnexpectedTab);
    // Prepare checkout independently for every test context.
    await openBillingCheckout(page, { deliveryOnly: true, requireCollection: true });
  });

  test.afterEach(async ({ context }) => {
    if (closeUnexpectedTab) context.off('page', closeUnexpectedTab);
  });

  test('shows the signed-in customer email in checkout delivery', async ({ page }) => {
    await expect(page.getByRole('region', { name: /^delivery$/i }))
      .toContainText(getRequiredEnv('ALLSAINTS_EMAIL'), { ignoreCase: true });
  });

  test('offers home delivery and local collection point', async ({ page }) => {
    await expect(page.getByRole('tab', { name: /^home delivery$/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^local collection point$/i })).toBeVisible();
  });

  test('selects home delivery and fills delivery address details', async ({ page }) => {
    const home = page.getByRole('tab', { name: /^home delivery$/i });
    const hasHomeTab = await home.isVisible();
    if (hasHomeTab) {
      if (await home.getAttribute('aria-selected') !== 'true') await home.click();
      await expect(home).toHaveAttribute('aria-selected', 'true');
    } else {
      await expect(page.getByRole('region', { name: /^delivery$/i }).getByText(/(?:your order is )?arriving from in-store|from a store/i).filter({ visible: true }).first()).toBeVisible();
    }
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
    if (hasHomeTab) await expect(delivery.getByRole('tab', { name: /^local collection point$/i })).toHaveAttribute('aria-selected', 'false');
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

  test('loads the billing checkout page with delivery and payment sections', async ({ page }) => {
    await new CheckoutPage(page).chooseStandardDelivery();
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
    if (await checkbox.count()) {
      await expect(checkbox).toBeChecked();
    }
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
    const promo = page.getByRole('button', { name: /have a promo code/i }).first();
    await expect(promo).toBeVisible();
    await promo.click({ force: true });
    await expect(page.locator('input[name*="promo" i]:visible, input[id*="promo" i]:visible, input[name*="coupon" i]:visible, input[id*="coupon" i]:visible').first()).toBeVisible();
  });

  test('shows the gift card payment option', async ({ page }) => {
    const giftCard = page.getByRole('button', { name: /pay with gift card/i }).first();
    if (await giftCard.isVisible({ timeout: 3000 }).catch(() => false)) {
      await giftCard.click({ force: true });
      await expect(page.getByText(/gift card number|gift card/i).last()).toBeVisible();
      return;
    }

    await expect(giftCard, 'Gift-card payment option must be available').toBeVisible();
  });
});
