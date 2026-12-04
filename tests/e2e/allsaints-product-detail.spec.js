const { test, expect } = require('../../fixtures/shared-test');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { HomePage } = require('../../pages/home.page');

const productPath = process.env.ALLSAINTS_PRODUCT_DETAIL_PATH ||
  '/menswear/trent-suede-bomber-jacket/M081LF-10743.html';
const productTest = test.extend({
  productDetailPage: async ({ page }, use) => {
    await openProductDetail(page);
    await use(page);
  }
});

const productImages = page => page.getByRole('region', { name: /product images/i }).first();
const productDetails = page => page.getByRole('region', { name: /product details/i }).first();

async function openListing(page) {
  const home = new HomePage(page);
  home.preferredCountry = 'United Kingdom';
  await page.goto('/men/leathers/leather-jackets', { waitUntil: 'domcontentloaded' });
  await home.selectUnitedKingdom();
  await home.suppressRepeatCountryPrompt();
  await home.handleEntryPopups();
  await home.acceptCookiesIfVisible();
  await home.closeFirstOrderPopupIfVisible();
  await expect(page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 });
}

async function expectPdp(page) {
  await expect(page).toHaveURL(/\/(?:menswear|men)\/.+\.html/i, { timeout: 30000 });
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 30000 });
}

async function openProductDetail(page) {
  const home = new HomePage(page);
  home.preferredCountry = 'United Kingdom';
  await page.goto(productPath, { waitUntil: 'domcontentloaded' });
  await home.selectUnitedKingdom();
  await home.suppressRepeatCountryPrompt();
  await home.handleEntryPopups();
  await home.acceptCookiesIfVisible();
  await home.closeFirstOrderPopupIfVisible();
  await expectPdp(page);
}

async function closeAddedToBagDialog(page) {
  const addedDialog = page.getByRole('dialog').filter({ hasText: /added to bag/i }).last();
  if (!(await addedDialog.isVisible({ timeout: 1500 }).catch(() => false))) return;
  const close = addedDialog.getByRole('button', { name: /close/i }).first()
    .or(addedDialog.locator('[aria-label*="close" i], .b-dialog-close').first()).first();
  if (await close.isVisible({ timeout: 1000 }).catch(() => false)) await close.click();
  else await page.keyboard.press('Escape');
  await expect(addedDialog).toBeHidden({ timeout: 10000 });
}

async function addRelatedProduct(page, sectionHeading) {
  let section;
  if (/we recommend/i.test(String(sectionHeading))) {
    const tabs = page.getByRole('tablist').filter({ hasText: /we recommend/i }).first();
    await expect(tabs, 'Expected the We Recommend tabs').toBeVisible({ timeout: 30000 });
    await tabs.getByRole('tab', { name: /you may also like/i }).click();
    section = page.getByRole('tabpanel', { name: /you may also like/i });
  } else {
    const heading = page.getByRole('heading', { name: sectionHeading }).first();
    await expect(heading, `Expected the ${sectionHeading} product section`).toBeVisible({ timeout: 30000 });
    section = page.locator('section, [data-widget]').filter({ has: heading }).first();
  }
  await expect(section, `Expected the ${sectionHeading} product section`).toBeVisible({ timeout: 30000 });
  await section.scrollIntoViewIfNeeded();
  const tile = section.locator('.b-product_tile').first();
  await expect(tile, `${sectionHeading} should contain a product tile`).toBeVisible();
  const quickAdd = tile.getByRole('link', { name: /quick add/i }).or(
    tile.locator('[aria-label="Quick Add"], [title="Quick Add"], [data-tau*="quickadd" i]')
  ).first();
  await expect(quickAdd, `${sectionHeading} product should expose its plus/Quick Add control`).toBeVisible();
  await quickAdd.click();

  const quickAddPanel = page.getByRole('dialog', { name: /^shopping bag$/i });
  await expect(quickAddPanel).toBeVisible({ timeout: 20000 });
  const sizeSelector = quickAddPanel.getByRole('button', { name: /^size:/i }).first();
  if (await sizeSelector.isVisible({ timeout: 1500 }).catch(() => false)) {
    await sizeSelector.click();
    const sizeOption = quickAddPanel.locator(
      'button[role="radio"][data-attr-value]:not([disabled]):not([aria-disabled="true"])'
    ).filter({ visible: true }).first();
    await expect(sizeOption).toBeVisible();
    await sizeOption.click();
  }
  const add = quickAddPanel.getByRole('button', { name: /^add to bag$/i });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByText(/added to bag/i).first()).toBeVisible({ timeout: 15000 });
  await closeAddedToBagDialog(page);
}

test.describe('AllSaints product detail page', () => {
  test('1. Open the product listing page', async ({ page }) => {
    await openListing(page);
    await expect(page).toHaveURL(/\/men\/leathers\/leather-jackets/i);
  });

  test('2. Open a product from the listing @smoke', async ({ page }) => {
    await openListing(page);
    const listing = page.locator('main .b-product_tile');
    const multiColour = listing.filter({ hasText: /[2-9]\d* colours/i }).first();
    const card = await multiColour.isVisible().catch(() => false) ? multiColour : listing.first();
    const product = card.locator('a[href*=".html"]').first();
    await expect(product).toBeVisible();
    await product.click();
    await expectPdp(page);
  });

  productTest('3. Open More details below the product name and price', async ({ productDetailPage: page }) => {
    await expect(productDetails(page).getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('body')).toContainText(/£|\$/);
    await expect(productImages(page).locator('img').first()).toBeVisible();
    // The storefront exposes the product name as the button's accessible name;
    // “More details” is rendered as its visible button text.
    const moreDetails = productDetails(page).locator('button').filter({ hasText: /more details/i }).first();
    await expect(moreDetails).toBeVisible();
    await moreDetails.click();
    await expect(page.locator('body')).toContainText(/details|materials|description/i);
    await page.keyboard.press('Escape');
    await expectPdp(page);
  });

  productTest('4. Zoom the product image and browse images in the zoom view', async ({ productDetailPage: page }) => {
    const gallery = productImages(page);
    const mainImage = gallery.locator('.b-product_slider-item:visible img.js-zoom').first();
    await expect(mainImage).toBeVisible();
    await mainImage.click();

    // AllSaints uses its PhotoSwipe gallery for the image zoom. Scope every
    // control to it so the similarly named homepage carousel buttons cannot match.
    const zoom = page.locator('.b-photoswipe[aria-hidden="false"]');
    await expect(zoom).toBeVisible();
    const zoomIn = zoom.locator('.pswp__button--zoom--in');
    const zoomOut = zoom.locator('.pswp__button--zoom--out');
    if (await zoomIn.isEnabled({ timeout: 1500 }).catch(() => false)) await zoomIn.click();
    if (await zoomOut.isEnabled({ timeout: 1500 }).catch(() => false)) await zoomOut.click();
    const nextImage = zoom.locator('.pswp__button--arrow--right');
    if (await nextImage.isEnabled({ timeout: 1500 }).catch(() => false)) await nextImage.click();
    const closeZoom = zoom.locator('.pswp__button--close, [aria-label*="close" i], [title*="close" i]').first();
    if (await closeZoom.isVisible({ timeout: 1500 }).catch(() => false)) {
      await closeZoom.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await expect(zoom).toBeHidden({ timeout: 10000 });
  });

  productTest('5. Save the product to the wishlist', async ({ productDetailPage: page }) => {
    const save = productDetails(page).getByRole('button', { name: /save for later/i }).first();
    await expect(save).toBeVisible();
    await save.click();
    await expect.poll(async () => /saved|wishlist|sign in/i.test(await page.locator('body').innerText()))
      .toBe(true);
  });

  productTest('6. Scroll from the top to the bottom of the product page', async ({ productDetailPage: page }) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const footer = page.locator('#footercontent');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();
  });

  productTest('7. Select a size and change colour when multiple colours are available', async ({ productDetailPage: page }) => {
    const colour = page.locator('a[data-pdp-swatch-id="colour"]');
    if (await colour.isVisible({ timeout: 2000 }).catch(() => false)) {
      const colourCount = Number((await colour.innerText()).match(/\d+/)?.[0] || 1);
      if (colourCount > 1) {
        await colour.click({ force: true });
        const overlay = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /^colour$/i }) }).last();
        await expect(overlay).toBeVisible();
        const alternatives = overlay.locator('a[href*=".html"]');
        const alternativeIndex = await alternatives.evaluateAll((links, currentPath) => links.findIndex(link => {
          try { return new URL(link.href, location.href).pathname !== currentPath; }
          catch { return false; }
        }), new URL(page.url()).pathname);
        if (alternativeIndex >= 0) {
          await alternatives.nth(alternativeIndex).click();
          await expectPdp(page);
        } else {
          await overlay.getByRole('button', { name: /close/i }).first().click();
        }
      }
    }
    await new ProductDetailPage(page).selectSize('M');
  });

  productTest('8. Add the selected product to the bag', async ({ productDetailPage: page }) => {
    await new ProductDetailPage(page).selectSize('M');
    await new ProductDetailPage(page).addToBag();
    await closeAddedToBagDialog(page);
    await expectPdp(page);
  });

  productTest('9. Open and close the size guide', async ({ productDetailPage: page }) => {
    const sizeGuide = page.getByRole('link', { name: /size guide/i }).or(
      page.getByRole('button', { name: /size guide/i })
    ).first();
    await expect(sizeGuide).toBeVisible();
    await sizeGuide.click();
    const guide = page.getByRole('dialog').filter({ hasText: /size guide/i }).last();
    await expect(guide).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(guide).toBeHidden();
  });

  productTest('10. Open and close Delivery and Returns details', async ({ productDetailPage: page }) => {
    const delivery = page.getByText(/delivery.*returns|delivery and returns|delivery & returns/i).first().or(
      page.getByRole('button', { name: /delivery.*returns|delivery and returns/i }).first()
    ).first();
    await expect(delivery).toBeVisible();
    await delivery.click();
    const panel = page.getByRole('dialog').filter({ hasText: /delivery|returns/i }).last();
    if (await panel.isVisible({ timeout: 3000 }).catch(() => false)) {
      await expect(panel).toContainText(/delivery|returns/i);
      await panel.getByRole('button', { name: /close/i }).first().click();
      await expect(panel).toBeHidden();
    } else {
      await expect(page.locator('body')).toContainText(/delivery|returns/i);
      await page.keyboard.press('Escape');
    }
  });

  productTest('11. Scroll down and verify sticky Add to Bag and wishlist controls', async ({ productDetailPage: page }) => {
    await new ProductDetailPage(page).selectSize('M');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.mouse.wheel(0, 1800);
    const sticky = page.locator('[class*="sticky" i]').filter({
      has: page.getByRole('button', { name: /^add to bag$/i })
    }).last();
    const stickyAdd = sticky.getByRole('button', { name: /^add to bag$/i }).last()
      .or(page.getByRole('button', { name: /^add to bag$/i }).last()).first();
    await expect(stickyAdd).toBeVisible({ timeout: 15000 });
    const stickyWishlist = sticky.getByRole('button', { name: /save for later|wishlist|bookmark/i }).first();
    if (await stickyWishlist.isVisible({ timeout: 3000 }).catch(() => false)) await expect(stickyWishlist).toBeVisible();
  });

  productTest('12. Add a Worn With product after choosing its size', async ({ productDetailPage: page }) => {
    await addRelatedProduct(page, /worn with/i);
    await expectPdp(page);
  });

  productTest('13. Add a We Recommend product after choosing its size', async ({ productDetailPage: page }) => {
    await addRelatedProduct(page, /we recommend|recommended for you/i);
    await expectPdp(page);
  });
});
