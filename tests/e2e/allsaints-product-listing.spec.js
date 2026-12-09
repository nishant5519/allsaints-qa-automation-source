const { CatalogueData } = require('../../utils/catalogue-data');
const { test, expect } = require('../../fixtures/shared-test');
const { ProductListingPage } = require('../../pages/product-listing.page');
const { ProductDetailPage } = require('../../pages/product-detail.page');
const { CartPage } = require('../../pages/cart.page');

const LISTING_PATH = '/women/leather/leather-jackets';

async function openListing(page) {
  await page.goto(LISTING_PATH, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/women\/leather\/leather-jackets(?:\?|$)/);
  await expect(page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 });
}

async function openRefinements(page) {
  const trigger = page.locator('.b-plp_actions-refinements_toggle');
  await expect(trigger).toBeVisible();
  await expect(trigger.locator('xpath=ancestor::*[@data-widget][1]'))
    .toHaveAttribute('data-initialized', '1');
  await trigger.click();
  await expect(page.locator('#refinement-button-Sort')).toBeVisible();
}

function productCards(page) {
  return page.locator('main .b-product_tile');
}

test.describe('AllSaints leather jackets product listing', () => {
  test('loads the listing with heading, breadcrumbs, product count, and product cards @smoke', async ({ page }) => {
    await openListing(page);

    await expect(page).toHaveURL(/\/women\/leather\/leather-jackets(?:\?|$)/);
    await expect(page.getByRole('heading', { name: /leather jackets/i }).last()).toBeVisible();
    await expect(page.getByRole('navigation', { name: /breadcrumb/i })).toContainText(/Leather Jackets/i);
    await expect(page.getByText(/\d+\s+items/i)).toBeVisible();
    await expect(productCards(page).first()).toBeVisible();
  });

  test('renders product cards with names, prices, images, and product links', async ({ page }) => {
    await openListing(page);

    const firstCard = productCards(page).first();
    await expect(firstCard.locator('a[href*=".html"]').first()).toHaveAttribute('href', /\.html(?:\?|$)/i);
    await expect(firstCard.locator('[data-tau="product_name"]')).toHaveText(/\S+/);
    await expect(firstCard.locator('[data-tau="product_price"]')).toContainText(/£\s*\d/);
    await expect(firstCard.getByRole('link').first()).toHaveAttribute('href', /\/womenswear\/.+\.html/);
    await expect(firstCard.locator('img').first()).toBeVisible();
    await expect.poll(() => firstCard.locator('img').first().evaluate(image => image.complete && image.naturalWidth > 0), {
      message: 'The product card must render a successfully loaded image'
    }).toBe(true);
  });

  test('adds a product to the bag from the product-card plus icon after choosing colour and size', async ({ page }) => {
    await openListing(page);

    const { tile: firstCard } = await CatalogueData.fromPage(page, { tiles: productCards(page) });
    const productName = firstCard.locator('.b-product_tile-name, .b-product_tile-title').first();
    const quickAdd = firstCard.getByRole('link', { name: /quick add/i }).or(
      firstCard.locator('[aria-label="Quick Add"], [title="Quick Add"]')
    ).first();
    const bag = page.locator('[data-tau="header_minicart"], [aria-label*="bag" i]').first();
    await expect(bag).toHaveAttribute('aria-label', /bag.*\d+/i);
    const initialCount = Number((await bag.getAttribute('aria-label')).match(/\d+/)[0]);
    const name = (await productName.innerText()).trim();

    await expect(quickAdd).toBeVisible();
    await expect(quickAdd).toHaveAttribute('data-initialized', '1');
    await quickAdd.click();

    const quickAddPanel = page.getByRole('dialog', { name: 'Shopping bag', exact: true });
    await expect(quickAddPanel).toBeVisible({ timeout: 15000 });

    await expect(quickAddPanel.getByRole('button', { name: /^colou?r:/i })).toBeVisible();
    await quickAddPanel.getByRole('button', { name: /^size:/i }).click();
    await new ProductDetailPage(page).chooseStockedSize(quickAddPanel);

    const addButton = quickAddPanel.getByRole('button', { name: /^add to bag$/i });
    await expect(addButton).toBeVisible();
    await expect(addButton).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(response =>
        response.url().includes('Cart-AddProduct') && response.request().method() === 'POST'
      ),
      addButton.click()
    ]);
    expect(response.ok()).toBe(true);
    expect((await response.json()).error).not.toBe(true);
    await expect(bag).toHaveAttribute('aria-label', new RegExp(`\\b${initialCount + 1} items?\\b`, 'i'));
    await new ProductDetailPage(page).viewBagFromAddedToBagModal();
    await new CartPage(page).expectProductInBag(name);
  });

  test('loads additional products when scrolling the listing', async ({ page }) => {
    await openListing(page);
    const cards = productCards(page);
    await expect(cards.first()).toBeVisible();
    const initialNames = await cards.locator('[data-tau="product_name"]').evaluateAll(links =>
      links.map(link => link.getAttribute('href')));
    expect(initialNames.length).toBeGreaterThan(0);
    await expect(page.locator('[data-widget="productListingMgr"]')).toHaveAttribute('data-initialized', '1');
    await cards.last().scrollIntoViewIfNeeded();
    await expect.poll(() => cards.count(), { message: 'Load more must append products' })
      .toBeGreaterThan(initialNames.length);
    const loadedNames = await cards.locator('[data-tau="product_name"]').evaluateAll(links =>
      links.map(link => link.getAttribute('href')));
    expect(loadedNames.slice(0, initialNames.length)).toEqual(initialNames);
    expect(loadedNames.slice(initialNames.length).some(href => !initialNames.includes(href)),
      'The appended batch must include a new product').toBe(true);
  });

  test('opens a product detail page from a listing card', async ({ page }) => {
    await openListing(page);

    const firstCard = productCards(page).first();
    const productLink = firstCard.locator('a[href*="/womenswear/"][href$=".html"]').first();
    await expect(productLink).toBeVisible();
    const target = new URL(await productLink.getAttribute('href'), page.url());
    const name = (await firstCard.locator('[data-tau="product_name"]').innerText()).trim();
    await Promise.all([
      page.waitForURL(/\/womenswear\/.+\.html/, { waitUntil: 'domcontentloaded' }),
      productLink.click()
    ]);
    await expect(page).toHaveURL(target.href);
    await expect(page.getByRole('region', { name: /product details/i }).getByRole('heading', { level: 1 }))
      .toHaveText(name, { ignoreCase: true });
  });

  test('exposes related leather category links', async ({ page }) => {
    await openListing(page);

    // These are the category-navigation links, above the product grid.
    // Colour words in the SEO description are not category controls.
    for (const [name, path] of [
      ['Biker Jackets', '/women/leather/biker-jackets'],
      ['Shearling Jackets', '/women/leather/shearling-jackets'],
      ['Funnel Neck Leather Jackets', '/women/leather/leather-jackets/funnel-neck'],
      ['Oversized Leather Jackets', '/women/leather/oversized'],
      ['Cropped Leather Jackets', '/women/leather/leather-jackets/cropped'],
      ['Bomber Jackets', '/women/coats-and-jackets/bombers']
    ]) {
      const link = page.getByRole('link', { name, exact: true }).filter({ visible: true });
      await expect(link).toBeVisible();
      expect(new URL(await link.getAttribute('href'), page.url()).pathname).toBe(path);
    }
  });

  test('opens and closes the filter and sort panel', async ({ page }) => {
    await openListing(page);
    await openRefinements(page);
    await expect(page.locator('#refinement-button-color, #refinement-button-Colour').first()).toBeVisible();
    await expect(page.locator('#refinement-button-size, #refinement-button-Size').first()).toBeVisible();
    await expect(page.locator('#refinement-button-price, #refinement-button-Price').first()).toBeVisible();

    const close = page.getByRole('button', { name: /close/i }).last();
    await expect(close).toBeVisible();
    await close.click();
    await expect(page.locator('#refinement-button-Sort')).toBeHidden();
  });

  test('filters the listing by colour and can clear the filter', async ({ page }) => {
    await openListing(page);
    const listing = new ProductListingPage(page);
    const originalIds = await productCards(page).evaluateAll(cards => cards.map(card => card.getAttribute('data-pid')));
    await openRefinements(page);
    await page.locator('#refinement-button-color, #refinement-button-Colour').first().click();
    const black = page.locator('[role="menuitemcheckbox"][aria-label="Black"]').last();
    await expect(black).toBeVisible();
    await black.click();
    await expect(black).toHaveAttribute('aria-checked', 'true');
    await listing.applyColourRefinement('Black');

    await openRefinements(page);
    await page.locator('#refinement-button-color, #refinement-button-Colour').first().click();
    await expect(black, 'Reopening the filter must retain the applied colour').toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitem', { name: /^clear all$/i }).click();
    await expect(black).toHaveAttribute('aria-checked', 'false');
    await listing.applyColourRefinement();
    await expect.poll(() => productCards(page).evaluateAll(cards => cards.map(card => card.getAttribute('data-pid'))), {
      message: 'Clearing the colour filter must restore the original product results'
    }).toEqual(originalIds);
  });

  test('sorts products from low price to high price', async ({ page }) => {
    await openListing(page);
    await openRefinements(page);
    await page.locator('#refinement-button-Sort').click();

    const lowToHigh = page.getByText(/price low to high/i).last();
    await expect(lowToHigh).toBeVisible();
    await lowToHigh.click();
    await expect(page.getByRole('menuitemradio', { name: /^price low to high$/i }))
      .toHaveAttribute('aria-checked', 'true');
    const updated = page.waitForResponse(response => /Search-(?:UpdateGrid|ShowAjax|Show)/i.test(response.url())
      && response.request().method() === 'GET');
    await page.getByRole('menuitem', { name: /^view(?: \d+)? results$/i }).click();
    const response = await updated;
    expect(response.ok(), 'Sorted product request must succeed').toBe(true);
    await response.finished();
    await expect.poll(async () => {
      const prices = await productCards(page).locator('[data-tau="product_price"]').evaluateAll(blocks =>
        blocks.map(block => {
          const current = block.querySelector('[data-tau-price="new"]')
            || block.querySelector('[data-tau-price="list"]');
          const value = current?.textContent.match(/£\s*([\d,]+(?:\.\d{2})?)/);
          return value ? Number(value[1].replaceAll(',', '')) : null;
        }));
      return prices.length >= 2 && prices.every((price, index) =>
        price !== null && Number.isFinite(price) && (index === 0 || price >= prices[index - 1]));
    }, { message: 'Every displayed current price must be in ascending order' }).toBe(true);
  });

  test('supports regular, fluid, and mini product views', async ({ page }) => {
    await openListing(page);

    const listing = new ProductListingPage(page);
    const products = () => productCards(page).locator('[data-tau="product_name"]').evaluateAll(
      links => links.map(link => link.getAttribute('href')));
    const originalProducts = await products();
    expect(originalProducts.length).toBeGreaterThan(0);
    const regularWidths = await listing.selectProductView('regular');
    const fluidWidths = await listing.selectProductView('fluid');
    const miniWidths = await listing.selectProductView('mini');
    for (const widths of [regularWidths, fluidWidths, miniWidths]) {
      expect(widths.length, 'Enough products must render to verify more than one row').toBeGreaterThan(8);
      expect(widths.every(width => Number.isFinite(width) && width > 0)).toBe(true);
    }
    expect(Math.max(...regularWidths) - Math.min(...regularWidths), 'Regular uses uniform card widths').toBeLessThan(1);
    expect(Math.max(...fluidWidths) - Math.min(...fluidWidths), 'Fluid uses a mix of card widths across rows').toBeGreaterThan(2);
    expect(Math.max(...miniWidths) - Math.min(...miniWidths), 'Mini restores uniform card widths').toBeLessThan(1);
    expect(Math.max(...miniWidths), 'Mini cards must be smaller than Regular').toBeLessThan(Math.min(...regularWidths));
    const restoredWidths = await listing.selectProductView('regular');
    expect(restoredWidths, 'Switching back must restore Regular card dimensions').toEqual(regularWidths);
    expect((await products()).slice(0, originalProducts.length), 'Changing view must preserve the displayed products and order').toEqual(originalProducts);
  });

  test('keeps listing controls usable on a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openListing(page);

    await expect(page.getByRole('heading', { name: /leather jackets/i }).last()).toBeVisible();
    await expect(page.locator('.b-plp_actions-refinements_toggle').first()).toBeVisible();
    await expect(page.getByRole('radio', { name: /regular view/i })).toBeVisible();
    await expect(productCards(page).first()).toBeVisible();
  });
});
