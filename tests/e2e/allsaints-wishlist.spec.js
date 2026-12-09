const { test, expect } = require('../../fixtures/shared-test');

test.use({ accountRequired: true, cartSeed: 'empty' });
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { CartPage } = require('../../pages/cart.page');
const { waitForVisibleState } = require('../../utils/ui-state');

const content = page => page.locator('main#maincontent');
const cards = page => content(page).locator('section[data-widget="wishListItem"]');

async function openWishlist(page) {
  if (new URL(page.url()).pathname !== '/wishlist/') await page.goto('/wishlist/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /^saved for later$/i }).filter({ visible: true })).toBeVisible();
  await expect(content(page).locator('[data-widget="wishlistMgr"]'))
    .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
}

async function loadAllProducts(page) {
  const loadMore = page.getByRole('button', { name: /load \d+ more/i });
  const label = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
  await expect(label).toBeVisible();
  const total = Number((await label.innerText()).match(/\d+/)[0]);
  for (let batch = 0; batch < 100; batch += 1) {
    const rendered = await cards(page).count();
    expect(rendered, 'Wishlist must not render more cards than its reported total').toBeLessThanOrEqual(total);
    if (rendered === total) {
      await expect(loadMore).toBeHidden();
      return;
    }
    await expect(loadMore, 'More wishlist items remain; Load More must become usable').toBeVisible();
    const before = await cards(page).count();
    await loadMore.click();
    await expect.poll(() => cards(page).count(), {
      timeout: 30000,
      message: 'Load More should append wishlist product cards'
    }).toBeGreaterThan(before);
  }
  throw new Error('Wishlist pagination exceeded 100 batches');
}

test.describe('AllSaints Saved for Later page', () => {
  test.describe.configure({ timeout: 180000 });
  // Authentication is shared setup; it is not reported as a separate test.
  test.beforeEach(async ({ page, testWishlist }) => {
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

  test.describe('Pagination data', () => {
    test.use({ wishlistCount: 13 });
    test('2. Load all wishlist products with Load More', async ({ page }) => {
      await expect(page.getByRole('button', { name: /load \d+ more/i })).toBeVisible();
      await loadAllProducts(page);
      const total = Number((await page.getByText(/^\d+ items?$/i).filter({ visible: true }).first().innerText()).match(/\d+/)[0]);
      await expect(cards(page)).toHaveCount(total);
      await expect(page.getByRole('button', { name: /load \d+ more/i })).toBeHidden();
    });

  });

  test('3. Click the cross and verify Yes, remove and No, keep appear', async ({ page, testWishlist }) => {
    await loadAllProducts(page);
    const ownedCard = cards(page).filter({ has: page.locator(`[data-product-id="${testWishlist.items[0].pid}"]`) });
    const totalLabel = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
    const before = Number((await totalLabel.innerText()).match(/\d+/)[0]);
    expect(before).toBeGreaterThan(1);

    await ownedCard.getByRole('link', { name: 'remove', exact: true }).click();
    const confirmDialog = page.getByRole('dialog').filter({
      has: page.getByRole('button', { name: /^(?:yes,\s*)?remove$/i })
    }).last();
    const yesRemove = confirmDialog.getByRole('button', { name: /^(?:yes,\s*)?remove$/i });
    const noKeep = confirmDialog.getByRole('button', { name: /^(?:no,\s*)?keep(?:\s+it)?$/i });
    await expect(yesRemove).toBeVisible();
    await expect(noKeep).toBeVisible();
  });

  test('4. Confirm removal with Yes, remove', async ({ page, testWishlist }) => {
    await loadAllProducts(page);
    const ownedCard = cards(page).filter({ has: page.locator(`[data-product-id="${testWishlist.items[0].pid}"]`) });
    const totalLabel = page.getByText(/^\d+ items?$/i).filter({ visible: true }).first();
    const before = Number((await totalLabel.innerText()).match(/\d+/)[0]);
    await ownedCard.getByRole('link', { name: 'remove', exact: true }).click();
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

  test('5. Select an available size, add a saved product to the bag, and click View bag', async ({ page, testCart, testWishlist }) => {
    await loadAllProducts(page);
    const ownedIds = testWishlist.items.map(item => `[data-pid="${item.pid}"]`).join(',');
    const availableCards = cards(page).and(page.locator(ownedIds)).filter({ has: page.getByRole('link', { name: 'Quick Add', exact: true }) });
    await expect.poll(() => availableCards.count(), {
      message: 'Wishlist must contain an available product with Quick Add'
    }).toBeGreaterThan(0);
    // This journey exercises size selection, so accessories cannot substitute for garments.
    const clothing = /\b(dress|jacket|coat|shirt|top|jeans|trouser|pants|jumper|sweater|knit|cardigan|hoodie|sweatshirt|t-?shirt|tee|skirt|shorts|leggings|bodysuit|blazer|gilet|waistcoat)\b/i;
    const card = availableCards.filter({ has: page.getByRole('heading', { level: 3, name: clothing }) }).first();
    await expect(card, 'Owned wishlist data must include an available garment for size selection').toBeVisible();
    const addedProductName = (await card.getByRole('heading', { level: 3 }).innerText()).trim();
    await card.getByRole('link', { name: 'Quick Add', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: /^shopping bag$/i });
    await expect(dialog).toBeVisible({ timeout: 30000 });
    const colourButton = dialog.getByRole('button', {
      name: /^(?:colour|color):\s*select$|^select (?:colour|color)$/i
    }).first();
    const selectSize = dialog.getByRole('button', { name: /^size:\s*select$|^select size$/i }).first();
    const state = await waitForVisibleState({ colourSelection: colourButton, sizeSelection: selectSize }, {
      message: 'Quick Add must load its colour or size selection controls'
    });
    if (state === 'colourSelection') {
      await colourButton.click();
      const colourPanel = page.getByRole('dialog').filter({ visible: true }).last();
      const colourOption = colourPanel.locator(
        'button:not([disabled]), [role="option"]:not([aria-disabled="true"])'
      ).first();
      await expect(colourOption).toBeVisible();
      await colourOption.click();
    }

    await expect(selectSize, 'The chosen garment must provide size selection').toBeVisible();
    await selectSize.click();
    const sizePanel = page.getByRole('dialog').filter({ visible: true }).filter({ hasText: /\bsize\b/i }).last();
    await new ProductDetailPage(page).chooseStockedSize(sizePanel);
    await dialog.getByRole('button', { name: /^add to bag$/i }).click();
    await expect(page.getByText(/added to bag/i).first()).toBeVisible();

    // Exercise the real View bag action; a missing control must fail this journey.
    await new ProductDetailPage(page).viewBagFromAddedToBagModal();
    await expect(page).toHaveURL(/\/cart(?:\/|\?|$)/, { timeout: 30000 });
    await expect(page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
    await new CartPage(page).expectProductInBag(addedProductName);
  });
});
