const { CatalogueData } = require('../../utils/catalogue-data');
const { test, expect } = require('../../fixtures/shared-test');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { HomePage } = require('../../pages/home.page');
const { CartPage } = require('../../pages/cart.page');
const { waitForVisibleState } = require('../../utils/ui-state');

const productTest = test.extend({
  productRequirements: [{ category: '/men/leathers/leather-jackets', minImages: 2, sizeChart: true }, { option: true }],
  productDetailPage: async ({ page, testProduct }, use) => {
    await openProductDetail(page, testProduct.path);
    await use(page);
  }
});

const colourTest = productTest.extend({
  productRequirements: [{ category: '/men/leathers/leather-jackets', minColours: 2, minImages: 2 }, { option: true }]
});

const wornWithTest = productTest.extend({
  productRequirements: [{ category: '/men/leathers/leather-jackets', wornWith: true }, { option: true }]
});

const productImages = page => page.getByRole('region', { name: /product images/i }).first();
const productDetails = page => page.getByRole('region', { name: /product details/i }).first();

async function openListing(page) {
  await page.goto('/men/leathers/leather-jackets', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 });
}

async function expectPdp(page) {
  await expect(page).toHaveURL(/\/(?:menswear|men)\/.+\.html/i, { timeout: 30000 });
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 30000 });
}

async function openProductDetail(page, productPath) {
  const response = await page.goto(productPath, { waitUntil: 'domcontentloaded' });
  expect(response?.ok(), `Product page must load successfully; HTTP ${response?.status()}`).toBe(true);
  await expectPdp(page);
  await new ProductDetailPage(page).expectReady();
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
  const { tile } = await CatalogueData.fromPage(page, { tiles: section.locator('.b-product_tile') });
  await expect(tile, `${sectionHeading} should contain a product tile`).toBeVisible();
  const quickAdd = tile.getByRole('link', { name: /quick add/i }).or(
    tile.locator('[aria-label="Quick Add"], [title="Quick Add"], [data-tau*="quickadd" i]')
  ).first();
  await expect(quickAdd, `${sectionHeading} product should expose its plus/Quick Add control`).toBeVisible();
  const productName = (await tile.locator('[data-tau="product_name"]').innerText()).trim();
  await quickAdd.click();

  const quickAddPanel = page.getByRole('dialog', { name: /^shopping bag$/i });
  await expect(quickAddPanel).toBeVisible({ timeout: 20000 });
  const sizeSelector = quickAddPanel.getByRole('button', { name: /^size:/i }).first();
  await expect(sizeSelector, 'Related-product data must offer a size selector').toBeVisible();
  await sizeSelector.click();
  await new ProductDetailPage(page).chooseStockedSize(quickAddPanel);
  const add = quickAddPanel.getByRole('button', { name: /^add to bag$/i });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByText(/added to bag/i).first()).toBeVisible({ timeout: 15000 });
  await new ProductDetailPage(page).viewBagFromAddedToBagModal();
  await new CartPage(page).expectProductInBag(productName);
}

test.describe('AllSaints product detail page', () => {
  test('1. Open the product listing page', async ({ page }) => {
    await openListing(page);
    await expect(page).toHaveURL(/\/men\/leathers\/leather-jackets/i);
  });

  test('2. Open a product from the listing @smoke', async ({ page }) => {
    await openListing(page);
    const listing = page.locator('main .b-product_tile');
    const product = listing.first().locator('a[href*=".html"]').first();
    await expect(product).toBeVisible();
    const target = new URL(await product.getAttribute('href'), page.url());
    const name = (await listing.first().locator('[data-tau="product_name"]').innerText()).trim();
    await product.click();
    await expect(page).toHaveURL(target.href);
    await expect(productDetails(page).getByRole('heading', { level: 1 })).toHaveText(name, { ignoreCase: true });
    await expectPdp(page);
  });

  productTest('3. Open More details below the product name and price', async ({ productDetailPage: page }) => {
    const product = new ProductDetailPage(page);
    const productUrl = page.url();
    const panel = await product.openMoreDetails();
    await product.closeDialog(panel, { name: 'Product details' });
    await expect(page).toHaveURL(productUrl);
    await expect(productDetails(page).getByRole('heading', { level: 1 })).toBeVisible();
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
    await expect(zoom, 'The gallery opening animation must finish before its controls are used').toHaveClass(/pswp--animated-in/);
    const image = zoom.locator('img.pswp__img').filter({ visible: true }).first();
    await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0), { message: 'The zoom image must finish loading' }).toBe(true);
    const zoomIn = zoom.locator('.pswp__button--zoom--in');
    const zoomOut = zoom.locator('.pswp__button--zoom--out');
    const state = await waitForVisibleState({ zoomIn, zoomOut }, { message: 'Image zoom controls must load' });
    if (state === 'zoomIn') {
      await expect(zoomIn).toBeEnabled();
      await zoomIn.click();
    }
    await expect(zoomOut).toBeEnabled();
    await zoomOut.click();
    const nextImage = zoom.locator('.pswp__button--arrow--right');
    await expect(nextImage, 'The gallery must allow browsing to another image').toBeEnabled();
    const product = new ProductDetailPage(page);
    const previousImage = await product.displayedZoomImageSource();
    expect(previousImage, 'The initial zoomed image must be loaded').toBeTruthy();
    await nextImage.click();
    await expect.poll(async () => {
      const currentImage = await product.displayedZoomImageSource();
      return Boolean(currentImage && currentImage !== previousImage);
    }, { message: 'Next image must display a different, successfully loaded image' }).toBe(true);
    const closeZoom = zoom.locator('.b-photoswipe-close, .pswp__button--close, [aria-label*="close" i], [title*="close" i]');
    await new ProductDetailPage(page).closeDialog(zoom, { control: closeZoom, name: 'Product image zoom' });
    await expect(zoom).toBeHidden({ timeout: 10000 });
  });

  productTest('5. Save the product to the wishlist', async ({ productDetailPage: page }) => {
    const save = productDetails(page).getByRole('button', { name: /save for later/i }).first();
    await expect(save).toBeVisible();
    await expect(save).toHaveAttribute('data-initialized', '1');
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', 'true');
    const savedProductPath = new URL(page.url()).pathname;
    await new HomePage(page).openWishlist();
    await expect(page.locator('section[data-widget="wishListItem"]').filter({
      has: page.locator(`a[href="${savedProductPath}"]`)
    })).toBeVisible();
  });

  productTest('6. Scroll from the top to the bottom of the product page', async ({ productDetailPage: page }) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const footer = page.locator('#footercontent');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();
  });

  colourTest('7. Select a size and change colour when multiple colours are available', async ({ productDetailPage: page }) => {
    const product = new ProductDetailPage(page);
    await product.selectAvailableSize();
    const selectedColour = productDetails(page).locator('.m-selected [data-tau="selected_color_name"]');
    await expect(selectedColour).toBeVisible();
    const originalColour = (await selectedColour.innerText()).trim();
    const productWidget = page.locator('[data-widget="productDetail"]');
    const masterId = await productWidget.getAttribute('data-master-pid');
    expect(masterId, 'The product must identify its master style').toBeTruthy();
    const currentPath = new URL(page.url()).pathname;
    const colour = page.locator('a[data-pdp-swatch-id="colour"]');
    await expect(colour, 'The configured product must expose its colour selector').toBeVisible();
    const countMatch = (await colour.innerText()).match(/\d+/);
    expect(countMatch, 'Colour selector must state how many colours are available').not.toBeNull();
    const colourCount = Number(countMatch[0]);
    expect(colourCount, 'Live data must include multiple colours for this test').toBeGreaterThan(1);
    const overlay = await product.openColourPanel();
    const choices = overlay.getByRole('radio');
    await expect(choices).toHaveCount(colourCount);
    await expect(overlay.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await expect(overlay.getByRole('radio', { name: originalColour, exact: true })).toBeChecked();
    const alternative = overlay.locator('[role="radio"][aria-checked="false"]').first();
    await expect(alternative).toBeVisible();
    await expect(alternative).toBeEnabled();
    const targetColour = await alternative.getAttribute('aria-label');
    expect(targetColour, 'The alternative must identify its colour').toBeTruthy();
    expect(targetColour).not.toBe(originalColour);
    await alternative.click();
    await expect(overlay).toBeHidden();
    await expect.poll(() => new URL(page.url()).pathname, { message: 'Choosing another colour must navigate to it' }).not.toBe(currentPath);
    await expectPdp(page);
    await expect(selectedColour, 'The product must display the chosen colour').toHaveText(targetColour);
    await expect(productWidget, 'Changing colour must keep the same product style').toHaveAttribute('data-master-pid', masterId);
    const reopened = await product.openColourPanel();
    await expect(reopened.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await expect(reopened.getByRole('radio', { name: targetColour, exact: true })).toBeChecked();
    await expect(reopened.getByRole('radio', { name: originalColour, exact: true })).not.toBeChecked();
    await product.closeDialog(reopened, { name: 'Colour selection' });
    await product.selectAvailableSize();
    await expect(productDetails(page).getByRole('button', { name: /^add to bag$/i })).toBeEnabled();
  });

  productTest('8. Add the selected product to the bag', async ({ productDetailPage: page }) => {
    const product = new ProductDetailPage(page);
    const name = (await productDetails(page).getByRole('heading', { level: 1 }).innerText()).trim();
    await product.selectAvailableSize();
    await product.addToBag();
    await product.viewBagFromAddedToBagModal();
    await new CartPage(page).expectProductInBag(name);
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
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(/delivery|returns/i);
    await panel.getByRole('button', { name: /close/i }).first().click();
    await expect(panel).toBeHidden();
  });

  productTest('11. Scroll down and add the product using sticky Add to Bag', async ({ productDetailPage: page }) => {
    const product = new ProductDetailPage(page);
    const name = (await productDetails(page).getByRole('heading', { level: 1 }).innerText()).trim();
    await product.selectAvailableSize();
    const stickyOwner = page.locator('.l-pdp-sticky_add_to_cart_button');
    await expect(stickyOwner).toHaveAttribute('data-initialized', '1');
    // The storefront hides sticky purchase controls at the footer.
    // Scroll past the gallery so the main purchase controls leave the viewport.
    await productImages(page).evaluate(element => window.scrollTo({
      top: element.getBoundingClientRect().bottom + window.scrollY,
      behavior: 'instant'
    }));
    const stickyAdd = stickyOwner.locator('.b-product-sticky_wrapper').getByRole('button', { name: /^add to bag$/i });
    await expect(stickyAdd, 'The sticky Add to Bag button must finish moving into view').toBeInViewport({ ratio: 1 });
    await expect(stickyAdd).toBeEnabled();
    await stickyAdd.click();
    await expect(page.getByText(/added to bag/i).first()).toBeVisible();
    await product.viewBagFromAddedToBagModal();
    await new CartPage(page).expectProductInBag(name);
  });

  wornWithTest('12. Add a Worn With product after choosing its size', async ({ productDetailPage: page }) => {
    await addRelatedProduct(page, /worn with/i);
  });

  productTest('13. Add a We Recommend product after choosing its size', async ({ productDetailPage: page }) => {
    await addRelatedProduct(page, /we recommend|recommended for you/i);
  });
});
