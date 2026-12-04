const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class ProductDetailPage extends BasePage {
  async expectProductVisible(productName) {
    await expect(this.page.getByRole('heading', { name: new RegExp(productName, 'i') }).first()).toBeVisible();
  }

  async selectSize(size) {
    await this.page.evaluate(() => {
      const suppress = () => {
        [...document.querySelectorAll('[role="dialog"], .m-email_subscribe_popup')]
          .filter((dialog) => /10% off your first order/i.test(dialog.textContent || ''))
          .forEach((dialog) => {
            dialog.style.setProperty('display', 'none', 'important');
            dialog.style.setProperty('pointer-events', 'none', 'important');
          });
      };
      suppress();
      new MutationObserver(suppress).observe(document.documentElement, { childList: true, subtree: true });
    });
    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 3000 });
    await this.closeFirstOrderPopupIfVisible();
    const sizeRow = this.page
      .locator('.b-variations_item_swatch_container')
      .filter({ has: this.page.locator('[data-tau="selected_size_name"]') })
      .first();

    const selectSizeButton = this.page.getByRole('button', { name: /^select size$/i }).first();
    if (await selectSizeButton.isVisible({ timeout: 3000 }).catch(() => false)) {
      await selectSizeButton.click();
    } else {
      await expect(sizeRow).toBeVisible();
      await this.clickSizeChevron(sizeRow);
    }

    await this.closeFirstOrderPopupIfVisible();
    await this.page.evaluate(() => {
      [...document.querySelectorAll('[role="dialog"]')]
        .filter((dialog) => /10% off your first order/i.test(dialog.textContent || ''))
        .forEach((dialog) => dialog.remove());
    }).catch(() => undefined);

    const sizePattern = new RegExp(`^${size}$`);
    const sizePanel = this.page.getByRole('dialog').filter({ hasText: /\bSIZE\b/i }).last();
    try {
      await expect(sizePanel).toBeVisible({ timeout: 5000 });
    } catch (error) {
      await this.expectStorefrontAccessible();
      if (!(await sizePanel.isVisible())) {
        if (await selectSizeButton.isVisible()) await selectSizeButton.click();
        else await this.clickSizeChevron(sizeRow);
      }
      await expect(sizePanel).toBeVisible({ timeout: 15000 });
    }
    const requestedSize = sizePanel.getByRole('radio', { name: sizePattern }).first().or(
      sizePanel.getByRole('option', { name: sizePattern }).first()
    ).or(sizePanel.getByRole('button', { name: sizePattern }).first());

    const sizeOption = requestedSize;
    await expect(sizeOption).toBeVisible({ timeout: 15000 });
    await sizeOption.click();

    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 3000 });
    await expect(
      this.page.getByRole('button', { name: /^add to bag$/i }).or(this.page.getByText(/^add to bag$/i)).last()
    ).toBeVisible();
  }

  async clickSizeChevron(sizeRow) {
    const box = await sizeRow.boundingBox();

    if (!box) {
      throw new Error('Size row was not available for clicking.');
    }

    await sizeRow.click({
      force: true,
      position: {
        x: box.width - 16,
        y: box.height / 2
      }
    });
  }

  async addToBag() {
    await this.page.getByRole('button', { name: /^add to bag$/i }).last().click();
    await expect(this.page.getByText(/added to bag/i)).toBeVisible({ timeout: 15000 });
  }

  async viewBagFromAddedToBagModal() {
    const viewBagAction = this.page.getByText(/^view bag$/i).last();

    if (await viewBagAction.isVisible({ timeout: 5000 }).catch(() => false)) {
      await Promise.all([
        this.page.waitForURL(/\/cart(?:\/|\?|$)/, { timeout: 30000, waitUntil: 'domcontentloaded' }),
        viewBagAction.click()
      ]);
      await expect(this.page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
      return;
    }

    await this.page.goto('/cart/', { waitUntil: 'domcontentloaded' });
    await expect(this.page).toHaveURL(/\/cart(?:\/|\?|$)/);
    await expect(this.page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
  }
}

module.exports = {
  ProductDetailPage
};
