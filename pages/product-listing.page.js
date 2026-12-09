const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');
const { waitForVisibleState } = require('../utils/ui-state');

class ProductListingPage extends BasePage {
  async expectLoaded() {
    await expect(this.page.getByRole('heading', { name: /women's dresses/i })).toBeVisible();
  }

  async expectSearchResultsLoaded(term) {
    // The current staging search promotes the broad term "dress" to the
    // canonical dresses category URL; other terms use the search endpoint.
    const isCanonicalCategory = /\/women\/dresses(?:\/|$)/i.test(this.page.url()) && /^dress(?:es)?$/i.test(term.trim());
    await expect(this.page).toHaveURL(isCanonicalCategory ? /\/women\/dresses(?:\/|$)/i : /search|Search-Show|q=/i);
    const heading = isCanonicalCategory
      ? this.page.getByRole('heading', { name: /women's dresses/i })
      : this.page.getByRole('heading', { name: new RegExp(`search results for\\s+${term.trim()}`, 'i') });
    await expect(heading).toBeVisible({ timeout: 15000 });
    // Staging search results do not consistently render an h2. The stable
    // happy-path signal is the populated product grid.
    await expect(this.page.locator('main .b-product_tile').first()).toBeVisible({ timeout: 30000 });
  }

  async selectProductView(mode) {
    if (!['regular', 'fluid', 'mini'].includes(mode)) throw new Error('Unknown product view mode.');
    const listing = this.page.locator('[data-widget="productListingMgr"]');
    await expect(listing).toHaveAttribute('data-initialized', '1');
    const control = this.page.getByRole('radio', { name: new RegExp(`^${mode} view$`, 'i') });
    await control.click();
    await expect(control, `Selecting ${mode} must change the selected radio`).toBeChecked();
    for (const other of ['regular', 'fluid', 'mini'].filter(value => value !== mode)) {
      await expect(this.page.getByRole('radio', { name: new RegExp(`^${other} view$`, 'i') })).not.toBeChecked();
    }
    await expect(listing, `Selecting ${mode} must change the product layout`).toHaveClass(new RegExp(`\\bm-view_${mode}\\b`));
    // The grid animates between layouts and ignores another switch mid-transition.
    await expect.poll(() => listing.evaluate(element => element.getAnimations({ subtree: true })
      .filter(animation => animation instanceof CSSTransition && animation.playState !== 'finished').length), {
      message: 'The selected product layout must finish transitioning'
    }).toBe(0);
    const card = listing.locator('.b-product_tile').first();
    await expect(card).toBeVisible();
    return listing.locator('.b-product_tile').evaluateAll(elements => elements.slice(0, 16)
      .map(element => element.getBoundingClientRect().width));
  }

  async applyColourRefinement(colour) {
    const [response] = await Promise.all([this.page.waitForResponse(response => {
      const url = new URL(response.url());
      if (!/Search-(?:UpdateGrid|ShowAjax|Show)/i.test(url.pathname) || response.request().method() !== 'GET') return false;
      return colour ? url.searchParams.get('prefn1') === 'color' && url.searchParams.get('prefv1') === colour
        : !url.searchParams.get('prefv1');
    }), this.page.getByRole('menuitem', { name: /^view(?: \d+)? results$/i }).click()]);
    expect(response.ok(), 'Applying the colour refinement must load results successfully').toBe(true);
    const expectedIds = await this.page.evaluate(html => Array.from(
      new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.b-product_tile')
    ).map(card => card.getAttribute('data-pid')), await response.text());
    expect(expectedIds.length, 'The filtered response must contain product cards').toBeGreaterThan(0);
    expect(expectedIds.every(Boolean)).toBe(true);
    await expect.poll(() => this.page.locator('main .b-product_tile').evaluateAll(
      cards => cards.map(card => card.getAttribute('data-pid'))), {
      message: 'The displayed grid must match the applied colour-filter response'
    }).toEqual(expectedIds);
    await expect(this.page.locator('#refinement-button-Sort')).toBeHidden();
  }

  async expectNamedSearchResult(productName) {
    const cardName = this.page.locator('main .b-product_tile [data-tau="product_name"]')
      .filter({ hasText: productName }).first();
    const productHeading = this.page.getByRole('region', { name: /product details/i })
      .getByRole('heading', { level: 1 }).filter({ hasText: productName });
    const state = await waitForVisibleState({ resultCard: cardName, productPage: productHeading }, {
      message: 'Search must show the named product in its result grid or on its product page'
    });
    if (state === 'productPage') {
      await expect(this.page).toHaveURL(/\/(?:womenswear|women)\/.+\.html/i);
      await expect(productHeading).toHaveText(productName, { ignoreCase: true });
    } else {
      await expect(this.page).toHaveURL(/search|Search-Show|q=/i);
      await expect(cardName).toHaveText(productName, { ignoreCase: true });
      await expect(cardName).toHaveAttribute('href', /\.html(?:\?|$)/i);
    }
  }

  async expectProductVisible(productName) {
    await expect(this.page.locator('main .b-product_tile [data-tau="product_name"]').filter({ hasText: productName }).first())
      .toHaveText(productName, { ignoreCase: true });
  }

  async openProduct(productName) {
    const cards = this.page.locator('main .b-product_tile');
    await expect(cards.first()).toBeVisible();
    const productCard = cards.filter({ hasText: productName }).first();
    // Infinite-scroll batches are asynchronous. Wait for each actual append,
    // and stop with a useful failure if the requested product is not available.
    for (let batch = 0; batch < 12 && !(await productCard.count()); batch += 1) {
      const before = await cards.count();
      await cards.last().scrollIntoViewIfNeeded();
      await expect.poll(() => cards.count(), {
        message: `Another product batch must load while looking for ${productName}`
      }).toBeGreaterThan(before);
    }

    await expect(productCard).toBeVisible({ timeout: 15000 });
    const productLink = productCard.locator('a[href*="/womenswear/"], a[href*="/women/dresses/"]').first();
    await expect(productLink).toBeVisible({ timeout: 15000 });
    await productLink.click();
    await this.page.waitForURL(/\/womenswear\/.+\.html|\/women\/dresses\/.+\.html/, { waitUntil: 'domcontentloaded' });
  }
}

module.exports = {
  ProductListingPage
};
