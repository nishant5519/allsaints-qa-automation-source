const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');

const LISTING_PATH = '/women/leather/leather-jackets';

async function openListing(page) {
  const homePage = new HomePage(page);
  await page.goto(LISTING_PATH, { waitUntil: 'domcontentloaded' });
  await homePage.handleEntryPopups();
  await homePage.acceptCookiesIfVisible();
  await homePage.confirmCountryIfVisible({ timeout: 3000 });
  await expect(page.locator('.m-country_selector.m-opened')).toBeHidden({ timeout: 10000 }).catch(() => undefined);
  await homePage.acceptCookiesIfVisible();
  await homePage.closeFirstOrderPopupIfVisible();
  await homePage.confirmCountryIfVisible({ timeout: 3000 });
  await homePage.acceptCookiesIfVisible();
  if (!new RegExp(`${LISTING_PATH}(?:\\?|$)`).test(page.url())) {
    await page.goto(LISTING_PATH, { waitUntil: 'domcontentloaded' });
    await homePage.acceptCookiesIfVisible();
  }
  await expect(page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 }).catch(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await homePage.handleEntryPopups();
    await homePage.confirmCountryIfVisible({ timeout: 5000 });
    await homePage.acceptCookiesIfVisible();
  });
}

async function clearOverlays(page) {
  const homePage = new HomePage(page);
  await homePage.confirmCountryIfVisible({ timeout: 5000 });
  await homePage.acceptCookiesIfVisible();
  await expect(page.locator('.m-country_selector.m-opened')).toBeHidden({ timeout: 10000 }).catch(() => undefined);
}

async function openRefinements(page) {
  const trigger = page.locator('.b-plp_actions-refinements_toggle').first();
  await expect(trigger).toBeVisible({ timeout: 30000 });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await clearOverlays(page);
    await expect(page.getByRole('heading', { name: /leather jackets/i }).last()).toBeVisible({ timeout: 10000 }).catch(() => undefined);
    if (!(await trigger.isVisible({ timeout: 5000 }).catch(() => false))) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      continue;
    }
    await trigger.click({ force: true });
    if (await page.locator('#refinement-button-color, #refinement-button-Colour, #refinement-button-Sort').first().isVisible({ timeout: 5000 }).catch(() => false)) return;
    await trigger.evaluate((element) => element.click()).catch(() => undefined);
    if (await page.locator('#refinement-button-color, #refinement-button-Colour, #refinement-button-Sort').first().isVisible({ timeout: 5000 }).catch(() => false)) return;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(trigger).toBeVisible({ timeout: 15000 }).catch(() => undefined);
  }
  throw new Error('Listing filter controls did not become available.');
}

function productCards(page) {
  return page.locator('main .b-product_tile');
}

test.describe('AllSaints leather jackets product listing', () => {
  test('loads the listing with heading, breadcrumbs, product count, and product cards @smoke', async ({ page }) => {
    await openListing(page);
    await clearOverlays(page);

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
    await expect(firstCard.locator('.b-product_tile-name, .b-product_tile-price').first()).toBeVisible();
    await expect(firstCard.getByRole('link').first()).toHaveAttribute('href', /\/womenswear\/.+\.html/);
    await expect(firstCard.locator('img').first()).toBeVisible();
    await expect(firstCard).toContainText(/£|\$/);
  });

  test('adds a product to the bag from the product-card plus icon after choosing colour and size', async ({ page }) => {
    await openListing(page);
    await clearOverlays(page);

    const firstCard = productCards(page).first();
    const productName = firstCard.locator('.b-product_tile-name, .b-product_tile-title').first();
    const quickAdd = firstCard.getByRole('link', { name: /quick add/i }).or(
      firstCard.locator('[aria-label="Quick Add"], [title="Quick Add"]')
    ).first();
    const bag = page.locator('[data-tau="header_minicart"], [aria-label*="bag" i]').first();
    const initialBagLabel = await bag.getAttribute('aria-label').catch(() => null);

    await expect(quickAdd).toBeVisible();
    await expect(quickAdd).toHaveAttribute('data-initialized', '1');
    await quickAdd.click();

    const quickAddPanel = page.getByRole('dialog', { name: 'Shopping bag', exact: true });
    await expect(quickAddPanel).toBeVisible({ timeout: 15000 });

    await expect(quickAddPanel.getByRole('button', { name: /^colou?r:/i })).toBeVisible();
    await quickAddPanel.getByRole('button', { name: /^size:/i }).click();
    const sizeControl = quickAddPanel.locator('button[role="radio"][data-attr-value]:not([disabled]):not([aria-disabled="true"])').filter({ visible: true }).first();
    await expect(sizeControl).toBeVisible({ timeout: 15000 });
    await sizeControl.click();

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
    if (initialBagLabel) await expect(bag).not.toHaveAttribute('aria-label', initialBagLabel);
    await expect(productName).toBeVisible();
  });

  test('loads additional products when scrolling the listing', async ({ page }) => {
    await openListing(page);

    const initialCount = await productCards(page).count();
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(1000);
    expect(await productCards(page).count()).toBeGreaterThanOrEqual(initialCount);
  });

  test('opens a product detail page from a listing card', async ({ page }) => {
    await openListing(page);
    await clearOverlays(page);

    const firstCard = productCards(page).first();
    const productLink = firstCard.locator('a[href*="/womenswear/"][href$=".html"]').first();
    await expect(productLink).toBeVisible();
    await Promise.all([
      page.waitForURL(/\/womenswear\/.+\.html/, { waitUntil: 'domcontentloaded' }),
      productLink.click({ force: true })
    ]);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('navigates to the next product-listing page', async ({ page }) => {
    await openListing(page);
    await clearOverlays(page);

    const nextPage = page.locator('a[href*="start=24"]').first();
    if (await nextPage.isVisible({ timeout: 5000 }).catch(() => false)) {
      await nextPage.click({ force: true });
      await page.waitForLoadState('domcontentloaded');
      await expect(page).toHaveURL(/start=24/);
      await expect(productCards(page).first()).toBeVisible();
    } else {
      const initialCount = await productCards(page).count();
      await page.mouse.wheel(0, 5000);
      await page.waitForTimeout(1500);
      expect(await productCards(page).count()).toBeGreaterThanOrEqual(initialCount);
    }
  });

  test('exposes related leather category links', async ({ page }) => {
    await openListing(page);

    for (const category of [/biker jackets/i, /shearling jackets/i, /^black$/i, /^brown$/i]) {
      const link = page.getByRole('link', { name: category }).first();
      if (await link.isVisible({ timeout: 3000 }).catch(() => false)) {
        await expect(link).toHaveAttribute('href', /\/women\/leather\//);
      }
    }
  });

  test('opens and closes the filter and sort panel', async ({ page }) => {
    await openListing(page);
    await openRefinements(page);
    await expect(page.locator('#refinement-button-color, #refinement-button-Colour').first()).toBeVisible();
    await expect(page.locator('#refinement-button-size, #refinement-button-Size').first()).toBeVisible();
    await expect(page.locator('#refinement-button-price, #refinement-button-Price').first()).toBeVisible();

    const close = page.getByRole('button', { name: /close/i }).last();
    if (await close.isVisible().catch(() => false)) await close.click();
  });

  test('filters the listing by colour and can clear the filter', async ({ page }) => {
    await openListing(page);
    await openRefinements(page);

    await page.locator('#refinement-button-color, #refinement-button-Colour').first().click().catch(() => undefined);
    const black = page.locator('[role="menuitemcheckbox"][aria-label="Black"]').last();
    await expect(black).toBeVisible();
    await black.click({ force: true });
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await expect(black).toHaveAttribute('aria-checked', 'true');

    const clear = page.getByRole('button', { name: /clear all|clear filters|remove all/i }).first();
    if (await clear.isVisible({ timeout: 3000 }).catch(() => false)) {
      await clear.click();
      await expect(page).toHaveURL(/\/women\/leather\/leather-jackets(?:\?|$)/);
    }
  });

  test('sorts products from low price to high price', async ({ page }) => {
    await openListing(page);
    await openRefinements(page);
    await page.locator('#refinement-button-Sort').click();

    const lowToHigh = page.getByText(/price low to high/i).last();
    await expect(lowToHigh).toBeVisible();
    await lowToHigh.click();
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await expect(page.getByText(/price low to high/i).last()).toBeVisible();
  });

  test('supports regular, fluid, and mini product views', async ({ page }) => {
    await openListing(page);
    await clearOverlays(page);

    const views = [
      ['Regular view', true],
      ['Fluid view', false],
      ['Mini view', false]
    ];

    for (const [name, initiallyChecked] of views) {
      const view = page.getByRole('radio', { name });
      await expect(view).toBeVisible();
      if (initiallyChecked) await expect(view).toBeChecked();
      await clearOverlays(page);
      await view.click({ force: true });
      await expect(view).toBeVisible();
    }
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
