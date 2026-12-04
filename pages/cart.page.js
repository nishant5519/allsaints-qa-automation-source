const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class CartPage extends BasePage {
  async prepareMerchandiseCheckout() {
    // Gift-card purchases exclude gift-card tender and some alternative
    // providers. Payment-option tests require a merchandise-only basket.
    const gifts = this.page.getByRole('row').filter({
      has: this.page.getByRole('heading', { name: /^allsaints gift cards?$/i })
    });
    while (await gifts.count()) {
      const count = await gifts.count();
      await this.removeProduct((await gifts.first().getByRole('heading').innerText()).trim());
      await expect(gifts).toHaveCount(count - 1);
    }
  }

  getLineItem(productName) {
    return this.page
      .getByRole('row', { name: new RegExp(productName, 'i') })
      .first();
  }

  async expectProductInBag(productName) {
    await expect(this.page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
    await expect(this.getLineItem(productName)).toBeVisible();
  }

  async expectQuantity(productName, quantity) {
    const lineItem = this.getLineItem(productName);
    const quantityInput = lineItem.getByRole('spinbutton', { name: /quantity/i });

    await expect(lineItem).toBeVisible();
    await expect(quantityInput).toHaveValue(String(quantity), { timeout: 15000 });
  }

  async increaseQuantity(productName) {
    const lineItem = this.getLineItem(productName);
    const quantityInput = lineItem.getByRole('spinbutton', { name: /quantity/i });

    await expect(lineItem).toBeVisible();
    await expect(quantityInput).toBeVisible({ timeout: 15000 });
    await quantityInput.click();
    await quantityInput.fill('2');
    await quantityInput.press('Tab');
    await expect(quantityInput).toHaveValue('2', { timeout: 30000 });
  }

  async removeProduct(productName) {
    let lineItem = this.getLineItem(productName);
    await expect(lineItem).toBeVisible();
    const uuid = await lineItem.locator('[data-uuid]').first().getAttribute('data-uuid');
    expect(uuid, 'Removal must target a specific cart line').toBeTruthy();
    lineItem = this.page.getByRole('row').filter({ has: this.page.locator(`[data-uuid="${uuid}"]`) });
    // Desktop/mobile minus controls share the menu action's data-tau value.
    // Select a visible confirmation trigger, never the combined selector.
    const removeButton = lineItem.locator('[data-ref="buttonSingleItem"]:visible').first();
    if (!(await removeButton.isVisible())) {
      await lineItem.locator('[data-tau="cart_product_toggleopt"]:visible').first().click();
      const directRemove = lineItem.locator('button[data-event-click="removeCartItemBypassingModal"]:visible').first();
      await expect(directRemove).toBeVisible();
      await directRemove.click();
      await expect(lineItem).toBeHidden({ timeout: 30000 });
      return;
    }
    const removeModal = this.page
      .getByRole('dialog')
      .filter({ hasText: /remove item\?|are you sure.*remove this item/i })
      .or(this.page.locator('.b-dialog, .b-modal, .m-modal').filter({ hasText: /remove item\?|are you sure.*remove this item/i }))
      .first();
    const confirmRemoveButton = removeModal
      .getByRole('button', { name: /^remove$/i })
      .or(removeModal.getByText(/^remove$/i))
      .first();

    await expect(lineItem).toBeVisible();
    await removeButton.scrollIntoViewIfNeeded();
    await removeButton.click();
    await expect(removeModal).toBeVisible({ timeout: 15000 });
    await confirmRemoveButton.click();
    await expect(lineItem).toBeHidden({ timeout: 30000 });
  }

  async expandPromoCode() {
    const promoToggle = this.page.getByText(/add a promo code/i).first();
    await expect(promoToggle).toBeVisible({ timeout: 15000 });
    await promoToggle.click({ force: true });
  }

  async expectPromoCodeInputVisible() {
    const promoInput = this.page
      .locator('input[name*="promo" i], input[id*="promo" i], input[name*="coupon" i], input[id*="coupon" i]')
      .first();
    await expect(promoInput).toBeVisible({ timeout: 15000 });
  }

  async secureCheckout() {
    await this.handleEntryPopups();
    const secureCheckoutAction = this.page
      .getByRole('link', { name: /^secure checkout$/i })
      .or(this.page.getByRole('button', { name: /^secure checkout$/i }))
      .or(this.page.getByRole('link', { name: /^checkout$/i }))
      .or(this.page.getByText(/^secure checkout$/i))
      .first();

    await expect(secureCheckoutAction).toBeVisible({ timeout: 30000 });
    await secureCheckoutAction.scrollIntoViewIfNeeded();
    try {
      await secureCheckoutAction.click({ timeout: 30000, noWaitAfter: true });
    } catch (error) {
      const country = this.page.locator('.m-country_selector.m-opened');
      if (!(await country.isVisible())) throw error;
      await this.confirmCountryIfVisible();
      await this.waitForCountryOverlayToClear();
      await secureCheckoutAction.click();
    }
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await expect(this.page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?|$)/, { timeout: 30000 });
  }
}

module.exports = {
  CartPage
};
