const { test, expect } = require('../../fixtures/shared-test');
const { LoginPage } = require('../../pages/login.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { CartPage } = require('../../pages/cart.page');
const { getRequiredEnv } = require('../../utils/env');

const content = page => page.locator('main#maincontent');
const cards = page => content(page).locator('section[data-widget="wishListItem"]');

async function openWishlist(page) {
  await page.goto('/wishlist/', { waitUntil: 'domcontentloaded' });
  await new LoginPage(page).handleEntryPopups();
  await expect(page.getByRole('heading', { name: /^saved for later$/i }).filter({ visible: true })).toBeVisible();
  await expect(content(page).locator('[data-widget="wishlistMgr"]'))
    .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
}

async function loadAllProducts(page) {
  const loadMore = page.getByRole('button', { name: /load \d+ more/i });
  for (let batch = 0; batch < 100; batch += 1) {
    if (!(await loadMore.isVisible().catch(() => false))) return;
    const before = await cards(page).count();
    await loadMore.click();
    await expect.poll(() => cards(page).count(), {
      timeout: 30000,
      message: 'Load More should append wishlist product cards'
    }).toBeGreaterThan(before);
  }
  throw new Error('Wishlist pagination exceeded 100 batches');
}

test.describe.serial('AllSaints Saved for Later page', () => {
  // Authentication is shared setup; it is not reported as a separate test.
  test.beforeEach(async ({ page }) => {
    await new LoginPage(page).ensureSignedIn(
      getRequiredEnv('ALLSAINTS_EMAIL'), getRequiredEnv('ALLSAINTS_PASSWORD')
    );
    await openWishlist(page);
  });

  test('1. Open Saved for Later and verify the item count is shown', async ({ page }) => {
    const itemCount = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
    await expect(itemCount).toBeVisible();
    const total = Number((await itemCount.innerText()).match(/\d+/)[0]);
    expect(total).toBeGreaterThan(0);
    await test.info().attach('Saved for Later item count', {
      body: String(total), contentType: 'text/plain'
    });
  });

  test('2. Load all wishlist products with Load More', async ({ page }) => {
    await loadAllProducts(page);
    const total = Number((await page.getByText(/^\d+ items?$/i).filter({ visible: true }).first().innerText()).match(/\d+/)[0]);
    await expect(cards(page)).toHaveCount(total);
    await expect(page.getByRole('button', { name: /load \d+ more/i })).toBeHidden();
  });

  test('3. Click the cross and verify Yes, remove and No, keep appear', async ({ page }) => {
    const totalLabel = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
    const before = Number((await totalLabel.innerText()).match(/\d+/)[0]);
    expect(before).toBeGreaterThan(1);

    await cards(page).first().getByRole('link', { name: 'remove', exact: true }).click();
    const confirmDialog = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: /^(?:yes,\s*)?remove$/i })
    }).last();
    const yesRemove = confirmDialog.getByRole('button', { name: /^(?:yes,\s*)?remove$/i });
    const noKeep = confirmDialog.getByRole('button', { name: /^(?:no,\s*)?keep(?:\s+it)?$/i });
    await expect(yesRemove).toBeVisible();
    await expect(noKeep).toBeVisible();
  });

  test('4. Confirm removal with Yes, remove', async ({ page }) => {
    const totalLabel = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
    const before = Number((await totalLabel.innerText()).match(/\d+/)[0]);
    await cards(page).first().getByRole('link', { name: 'remove', exact: true }).click();
    const confirmDialog = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: /^(?:yes,\s*)?remove$/i })
    }).last();
    const yesRemove = confirmDialog.getByRole('button', { name: /^(?:yes,\s*)?remove$/i });
    await expect(yesRemove).toBeVisible();
    const removalResponse = page.waitForResponse(response => /Wishlist-RemoveProduct/i.test(response.url()));
    await yesRemove.click();
    const response = await removalResponse;
    expect(response.ok(), 'Wishlist removal request should succeed').toBe(true);
    await expect.poll(async () => Number((await totalLabel.innerText()).match(/\d+/)[0]), {
      message: 'Wishlist count should decrease after confirming removal'
    }).toBe(before - 1);
  });

  test('5. Select an available size, add a saved product to the bag, and click View bag', async ({ page }) => {
    const availableCards = cards(page).filter({ has: page.getByRole('link', { name: 'Quick Add', exact: true }) });
    await expect.poll(() => availableCards.count(), {
      message: 'Wishlist must contain an available product with Quick Add'
    }).toBeGreaterThan(0);
    // Prefer garments with size options. Accessories such as caps may not
    // offer a size selector, so they are only a fallback if no clothing exists.
    const clothing = /\b(dress|jacket|coat|shirt|top|jeans|trouser|pants|jumper|sweater|knit|cardigan|hoodie|sweatshirt|t-?shirt|tee|skirt|shorts|leggings|bodysuit|blazer|gilet|waistcoat)\b/i;
    let card;
    for (const candidate of await availableCards.all()) {
      const name = (await candidate.getByRole('heading', { level: 3 }).innerText()).trim();
      if (clothing.test(name)) {
        card = candidate;
        break;
      }
    }
    card ||= availableCards.first();
    const addedProductName = (await card.getByRole('heading', { level: 3 }).innerText()).trim();
    await card.getByRole('link', { name: 'Quick Add', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: /^shopping bag$/i });
    await expect(dialog).toBeVisible({ timeout: 30000 });
    const colourButton = dialog.getByRole('button', {
      name: /^(?:colour|color):\s*select$|^select (?:colour|color)$/i
    }).first();
    if (await colourButton.isVisible({ timeout: 1500 }).catch(() => false)) {
      await colourButton.click();
      const colourPanel = page.getByRole('dialog').filter({ visible: true }).last();
      const colourOption = colourPanel.locator(
        'button:not([disabled]), [role="option"]:not([aria-disabled="true"])'
      ).first();
      await expect(colourOption).toBeVisible();
      await colourOption.click();
    }

    const selectSize = dialog.getByRole('button', { name: /^size:\s*select$|^select size$/i }).first();
    if (await selectSize.isVisible({ timeout: 2000 }).catch(() => false)) {
      await selectSize.click();
      const sizePanel = page.getByRole('dialog').filter({ visible: true }).filter({ hasText: /\bsize\b/i }).last();
      const radioSize = sizePanel.getByRole('radiogroup').getByRole('radio').first();
      const textSize = sizePanel.locator(
        'button:not([disabled]), [role="option"]:not([aria-disabled="true"])'
      ).filter({ hasText: /^(?:XS|S|M|L|XL|XXL|\d{1,2})$/ }).first();
      const availableSize = await radioSize.count() ? radioSize : textSize;
      await expect(availableSize).toBeVisible();
      await availableSize.click();
    }
    await dialog.getByRole('button', { name: /^add to bag$/i }).click();
    await expect(page.getByText(/added to bag/i).first()).toBeVisible();

    // The added-to-bag dialog auto-closes on staging. Use its View bag action
    // when it is still open, otherwise continue to the same cart destination.
    await new ProductDetailPage(page).viewBagFromAddedToBagModal();
    await expect(page).toHaveURL(/\/cart(?:\/|\?|$)/, { timeout: 30000 });
    await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
    await new CartPage(page).expectProductInBag(addedProductName);
  });
});
