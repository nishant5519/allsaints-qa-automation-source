const { test, expect } = require('../../fixtures/shared-test');
const { CartPage } = require('../../pages/cart.page');


async function openCart(page) {
  const cartPage = new CartPage(page);
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/cart(?:\/|\?|$)/i);
  await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible({ timeout: 30000 });

  await expect(page.getByText(/your shopping bag is empty/i)).toBeHidden();
  return cartPage;
}

test.describe('AllSaints shopping bag happy path', () => {
  test.beforeEach(async ({ testCart }) => {});
  test('displays the shopping bag and cart item', async ({ page }) => {
    await openCart(page);
    await expect(page.getByText(/item/i).first()).toBeVisible();
    await expect(page.locator('main img').first()).toBeVisible();
    const item = page.getByRole('row').filter({ has: page.getByRole('heading') }).first();
    await expect(item).toBeVisible();
    await expect(item.getByRole('spinbutton').first()).toBeVisible();
    await expect(item).toContainText(/color:/i);
    await expect(item).toContainText(/UK size:/i);
  });

  test('shows subtotal, delivery, total, and checkout controls', async ({ page }) => {
    await openCart(page);
    await expect(page.getByText(/subtotal/i).first()).toBeVisible();
    await expect(page.getByRole('complementary').getByText(/standard delivery/i).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole('complementary').first()).toContainText(/total\s*£[\d,.]+/i);
    await expect(page.getByRole('button', { name: /^checkout$/i }).first().or(
      page.getByRole('link', { name: /checkout|secure checkout/i }).first()
    )).toBeVisible();
  });

  test('increases the product quantity', async ({ page }) => {
    await openCart(page);
    const item = page.locator('[role="row"], [data-tau*="cart-item" i], .b-cart_product').filter({ has: page.locator('img') }).first();
    const quantity = item.getByRole('spinbutton').first().or(item.locator('input[type="number"]').first());
    await expect(quantity).toBeVisible();
    await updateQuantity(page, item, 2, async () => {
      await quantity.fill('2');
      await quantity.press('Tab');
    });
  });

  test('opens the promo code section', async ({ page }) => {
    const cartPage = await openCart(page);
    await cartPage.expandPromoCode();
    await cartPage.expectPromoCodeInputVisible();
    await expect(page.getByRole('button', { name: /^apply$/i })).toBeVisible();
  });

  test('opens the gift card section', async ({ page }) => {
    await openCart(page);
    const giftCard = page.getByText(/buy a gift card/i).first();
    await expect(giftCard).toBeVisible();
    await giftCard.click();
    await expect(page.getByText(/select amount|enter amount/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /add to bag/i }).last()).toBeVisible();
  });

  test('shows express payment options', async ({ page }) => {
    await openCart(page);
    await expect(page.getByRole('button', { name: /pay with gpay/i })).toBeVisible();
    await expect(page.getByRole('complementary').getByRole('img', { name: /payment methods google pay/i })).toBeVisible();
  });

  test('opens secure checkout from the shopping bag', async ({ page }) => {
    const cartPage = await openCart(page);
    await cartPage.secureCheckout();
    await expect(page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?)/i);
  });
});

const rowFor = (page, product) => page.getByRole('row').filter({
  has: page.getByRole('heading', { name: product.name, exact: true })
});
const quantityOf = row => row.getByRole('spinbutton').filter({ visible: true });
const stepperOf = row => row.locator('[data-widget="inputStepper"]:visible');

async function openActionCart(page) {
  await page.goto('/cart/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /^shopping bag$/i })).toBeVisible();
}

async function seededProduct(page, product) {
  const row = rowFor(page, product);
  await expect(row, 'The fixture must supply exactly one line for this product').toHaveCount(1);
  return row;
}

async function updateQuantity(page, row, expected, action) {
  const stepper = stepperOf(row);
  await expect(stepper).toHaveAttribute('data-initialized', '1');
  const uuid = await stepper.getAttribute('data-uuid');
  expect(uuid, 'Quantity request must identify its cart line').toBeTruthy();
  const [response] = await Promise.all([
    page.waitForResponse(response => {
      if (!/Cart-UpdateQuantity/i.test(response.url())) return false;
      const fields = new URLSearchParams(response.request().postData() || '');
      for (const [key, value] of new URL(response.url()).searchParams) fields.set(key, value);
      return (fields.get('uuid') || fields.get('UUID') || fields.get('pliUUID')) === uuid
        && (fields.get('quantity') || fields.get('qty')) === String(expected);
    }),
    action()
  ]);
  expect(response.ok(), `Quantity update returned HTTP ${response.status()}`).toBe(true);
  const cart = await response.json();
  expect(cart.error, 'Cart should accept the quantity update').toBeFalsy();
  const line = cart.items?.find(item => item.UUID === uuid || item.uuid === uuid);
  expect(line, 'Server response must include the changed cart line').toBeTruthy();
  expect(Number(line.quantity)).toBe(expected);
  await expect(quantityOf(row)).toHaveValue(String(expected));
  // Wait for each committed change before the next click; optimistic input
  // values alone allowed earlier renders to overwrite subsequent changes.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(quantityOf(row)).toHaveValue(String(expected));
}

async function setQuantity(page, row, value) {
  await expect(quantityOf(row)).toBeEditable();
  if (await quantityOf(row).inputValue() === String(value)) return;
  await updateQuantity(page, row, value, async () => {
    await quantityOf(row).fill(String(value));
    await quantityOf(row).press('Tab');
  });
}

async function clickQuantity(page, row, direction, expected) {
  const control = stepperOf(row).locator(`[data-ref="${direction === 'up' ? 'buttonIncrease' : 'buttonDecrease'}"]`);
  await expect(control, 'The selected size must have enough stock for this quantity').not.toHaveAttribute('disabled', /.*/);
  await updateQuantity(page, row, expected, () => control.click());
}

async function openMinusConfirmation(page, row) {
  await setQuantity(page, row, 1);
  await expect(stepperOf(row)).toHaveAttribute('data-initialized', '1');
  const name = (await row.getByRole('heading').innerText()).trim();
  // At one unit the storefront hides the decrement control and renders a
  // separate removal trigger. It is outside the inputStepper container.
  const minusAtOne = row.locator('[data-ref="buttonSingleItem"]:visible');
  await expect(minusAtOne).toHaveAttribute('data-quantity', '1');
  await expect(minusAtOne).toHaveAttribute('data-event-click', 'removeProduct');
  await minusAtOne.click();
  const dialog = page.getByRole('dialog').filter({ hasText: /are you sure.*remove this item/i });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(name, { ignoreCase: true });
  await expect(dialog.getByRole('button', { name: /^save for later$/i })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^remove$/i })).toBeVisible();
  return dialog;
}

test.describe('AllSaints cart quantity and item actions', () => {
  test.use({ cartSeed: 'actions' });
  test.beforeEach(async ({ page, testCart }) => {
    test.setTimeout(180000);
    await openActionCart(page);
  });

  test('increases a product quantity by two using the plus icon', async ({ page, testCart }) => {
    const row = await seededProduct(page, { name: testCart.products[0].productName || testCart.products[0].name });
    await setQuantity(page, row, 1);
    await clickQuantity(page, row, 'up', 2);
    await clickQuantity(page, row, 'up', 3);
  });

  test('decreases a product quantity by one using the minus icon', async ({ page, testCart }) => {
    const row = await seededProduct(page, { name: testCart.products[0].productName || testCart.products[0].name });
    await setQuantity(page, row, 3);
    await clickQuantity(page, row, 'down', 2);
  });

  test('saves a product for later from the minus-at-one confirmation', async ({ page, testCart }) => {
    const row = await seededProduct(page, { name: testCart.products[0].productName || testCart.products[0].name });
    const dialog = await openMinusConfirmation(page, row);
    await dialog.getByRole('button', { name: /^save for later$/i }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
    await openActionCart(page);
    await expect(row).toHaveCount(0);
  });

  test('removes a different product from the minus-at-one confirmation', async ({ page, testCart }) => {
    const row = await seededProduct(page, { name: testCart.products[1].productName || testCart.products[1].name });
    const dialog = await openMinusConfirmation(page, row);
    await dialog.getByRole('button', { name: /^remove$/i }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(row).toHaveCount(0);
  });

  test('adds a £20 gift card and shows its Remove item option without removing it', async ({ page }) => {
    const giftRows = page.getByRole('row').filter({
      has: page.getByRole('heading', { name: /allsaints gift cards/i })
    });
    const before = await giftRows.count();
    const gift = page.getByRole('region', { name: 'giftcard.buy', exact: true });
    await gift.getByRole('button', { name: /buy a gift card/i }).click();
    await gift.getByRole('radio', { name: '20', exact: true }).check();
    await gift.getByRole('button', { name: /^add to bag$/i }).click();
    const row = giftRows.filter({ hasText: /£\s*20(?:\.00)?/ }).last();
    await expect(row).toBeVisible();
    await expect.poll(() => giftRows.count()).toBeGreaterThanOrEqual(Math.max(1, before));
    const count = await giftRows.count();
    const menu = row.locator('[data-tau="cart_product_toggleopt"]');
    await menu.click();
    await expect(row.locator('[data-tau="cart_product_remove"]')).toBeVisible();
    await expect(row).toContainText(/remove item/i);
    // Inspect the option only; do not invoke Remove or test panel dismissal.
    await expect(giftRows).toHaveCount(count);
    await expect(row).toBeVisible();
  });
});
