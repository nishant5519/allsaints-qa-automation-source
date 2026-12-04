const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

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

  async expectProductVisible(productName) {
    await expect(this.page.getByText(productName, { exact: true }).last()).toBeVisible();
  }

  async openProduct(productName) {
    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 3000 });
    await this.closeFirstOrderPopupIfVisible();
    await this.acceptCookiesIfVisible();
    const productCard = this.page.locator('main .b-product_tile').filter({ hasText: productName }).first();

    // Product cards are lazy-loaded on the staging listing page. Scroll in
    // bounded increments so cards below the first viewport are materialized.
    for (let attempt = 0; attempt < 12 && !(await productCard.isVisible().catch(() => false)); attempt += 1) {
      await this.page.mouse.wheel(0, 700);
      await this.page.waitForTimeout(300);
    }

    await expect(productCard).toBeVisible({ timeout: 15000 });
    const productLink = productCard.locator('a[href*="/womenswear/"], a[href*="/women/dresses/"]').first();
    await expect(productLink).toBeVisible({ timeout: 15000 });
    await productLink.click({ force: true });
    await this.page.waitForURL(/\/womenswear\/.+\.html|\/women\/dresses\/.+\.html/, { waitUntil: 'domcontentloaded' });
  }
}

module.exports = {
  ProductListingPage
};
