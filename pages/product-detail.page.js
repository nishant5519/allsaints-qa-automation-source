const { expect } = require('@playwright/test');
const { StorefrontData } = require('../utils/storefront-data');
const { orderable } = require('../utils/catalogue-data');
const { BasePage } = require('./base.page');

class ProductDetailPage extends BasePage {
  async expectProductVisible(productName) {
    await expect(this.page.getByRole('region', { name: /product details/i }).getByRole('heading', { level: 1 }))
      .toHaveText(productName, { ignoreCase: true });
    await this.expectReady();
  }

  async expectReady() {
    await expect(this.page.locator('[data-widget="productDetail"]'))
      .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
  }

  async openColourPanel() {
    await this.expectReady();
    const trigger = this.page.locator('a[data-pdp-swatch-id="colour"]');
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute('data-initialized', '1');
    // Use native keyboard activation: staging's wrapper incorrectly declares
    // aria-disabled even though the link supports both mouse and keyboard use.
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    const panel = this.page.getByRole('dialog').filter({
      has: this.page.getByRole('heading', { name: /^colour$/i })
    }).last();
    await expect(panel).toBeVisible();
    return panel;
  }

  async openMoreDetails() {
    await this.expectReady();
    const details = this.page.getByRole('region', { name: /product details/i }).first();
    await expect(details.locator('.b-product_details-price')).toContainText(/£\s*\d/);
    const trigger = details.locator('button').filter({ hasText: /more details/i }).first();
    await expect(trigger).toHaveAttribute('data-pid', /\S+/);
    const productId = await trigger.getAttribute('data-pid');
    const panel = this.page.locator('.b-details-pannel').getByRole('dialog');
    await expect(panel, 'Product details must start closed').toBeHidden();
    await trigger.click();
    await expect(panel, 'More details must open its own panel').toBeVisible();
    await expect(panel.locator('[data-ref="title"]')).toHaveText('Details');
    await expect(panel.locator('.b-product_details-skn span')).toHaveText(productId);
    await expect(panel.locator('[data-ref="disclosureContent"] p').first()).toHaveText(/\S+/);
    await expect(panel.locator('.b-header_fabric_care-title')).toHaveText(/fabric & care/i);
    await expect(panel.locator('.b-header_fabric_care-title + .b-pdp_user_content li').first()).toHaveText(/\S+/);
    return panel;
  }

  async displayedZoomImageSource() {
    return this.page.locator('.b-photoswipe[aria-hidden="false"] img.pswp__img').evaluateAll(images => {
      const image = images.find(element => {
        const rect = element.getBoundingClientRect();
        return element.complete && element.naturalWidth > 0 && rect.width > 0 &&
          rect.left <= innerWidth / 2 && rect.right >= innerWidth / 2 && rect.top < innerHeight && rect.bottom > 0;
      });
      return image?.currentSrc || null;
    });
  }

  async chooseStockedSize(panel) {
    const options = panel.locator('button[role="radio"][data-attr-value][data-attr-url*="_size="]');
    await expect(options.first()).toBeVisible();
    const descriptors = await options.evaluateAll(elements => elements.map(element => ({
      value: element.getAttribute('data-attr-value'), url: element.getAttribute('data-attr-url')
    })));
    const data = new StorefrontData(this.page);
    for (let index = 0; index < descriptors.length; index += 1) {
      const descriptor = descriptors[index];
      if (!descriptor.url) throw new Error('Size options must expose their variant lookup URL.');
      const url = new URL(descriptor.url, this.page.url());
      if (url.origin !== data.baseURL || !url.pathname.endsWith('/Product-Variation')) throw new Error('Unexpected size lookup endpoint.');
      const { product } = await data.json('Product-Variation', { params: Object.fromEntries(url.searchParams) });
      if (!product?.id) throw new Error('Size lookup must return a product.');
      if (!orderable(product, 1)) continue;
      const option = options.nth(index);
      await expect(option, 'An in-stock size must be enabled in the UI').toBeEnabled();
      await option.click();
      await expect(option).toBeChecked();
      return product;
    }
    throw new Error('No displayed size has an orderable live-stock variant.');
  }

  async selectAvailableSize() { return this.selectSize(); }

  async selectSize(size) {
    await this.expectReady();
    const details = this.page.getByRole('region', { name: /product details/i }).first();
    const sizeSelector = details.getByRole('region', { name: /^UK Size$/i }).getByRole('link', { name: /select size/i });
    await expect(sizeSelector).toBeVisible();
    await expect(sizeSelector).toHaveAttribute('data-initialized', '1');
    await sizeSelector.click();

    const sizePanel = this.page.getByRole('dialog').filter({ hasText: /\bSIZE\b/i }).last();
    await expect(sizePanel).toBeVisible({ timeout: 15000 });
    if (size === undefined) {
      await this.chooseStockedSize(sizePanel);
    } else {
      const sizeOption = sizePanel.getByRole('radio', { name: size, exact: true }).first();
      await expect(sizeOption).toBeVisible();
      await sizeOption.click();
      await expect(sizeOption, 'The requested size must be selected').toBeChecked();
    }
    await this.closeDialog(sizePanel, { name: 'Size selection' });
    await expect(details.getByRole('button', { name: /^add to bag$/i })).toBeVisible();
  }

  async addToBag() {
    await this.expectReady();
    await this.page.getByRole('region', { name: /product details/i }).first()
      .getByRole('button', { name: /^add to bag$/i }).click();
    await expect(this.page.getByText(/added to bag/i)).toBeVisible({ timeout: 15000 });
  }

  async viewBagFromAddedToBagModal() {
    const viewBagAction = this.page.getByRole('link', { name: /^view bag$/i })
      .or(this.page.getByRole('button', { name: /^view bag$/i })).filter({ visible: true }).first();
    await expect(viewBagAction, 'Added-to-bag confirmation must offer View bag').toBeVisible();
    await viewBagAction.click();
    await expect(this.page).toHaveURL(/\/cart(?:\/|\?|$)/);
    await expect(this.page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
  }
}

module.exports = { ProductDetailPage };
