const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class CheckoutPage extends BasePage {
  async expectCheckoutEntryLoaded() {
    await expect(this.page).toHaveURL(/\/checkout(?:-login)?\//);
    await expect(this.page.getByText(/delivery address|select your delivery option|billing address/i).first()).toBeVisible({
      timeout: 30000
    });
  }

  async chooseStandardDelivery() {
    const delivery = this.page.getByRole('region', { name: /^delivery$/i });
    const savedAddress = delivery.getByRole('button', { name: /^saved address$/i });
    if (await savedAddress.isVisible()) {
      await savedAddress.click();
    }
    const standardRadio = delivery.getByRole('radio', { name: /standard delivery/i });
    await expect(standardRadio.or(delivery.getByText(/standard delivery/i)).first()).toBeVisible({ timeout: 30000 });
    const standardDelivery = this.page
      .getByRole('radio', { name: /standard delivery/i })
      .or(this.page.getByText(/standard delivery/i).first())
      .first();
    if (await standardDelivery.isVisible({ timeout: 5000 }).catch(() => false)) {
      await standardDelivery.click({ force: true });
    }

    const proceedToPayment = this.page.getByRole('button', { name: /proceed to payment/i });
    await expect(proceedToPayment).toBeVisible({ timeout: 15000 });
    await expect(proceedToPayment.locator('xpath=ancestor::*[@data-widget][1]'))
      .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
    await expect(proceedToPayment).toBeEnabled();
    await proceedToPayment.click();
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await expect(this.page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?|$)/i, { timeout: 30000 });
    await expect(this.page.getByRole('region', { name: /^payment$/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByRole('group', { name: /^billing address$/i })).toBeVisible({ timeout: 30000 });
  }

  async expectSavedVisaVisible() {
    await expect(this.page.getByRole('region', { name: /payment/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByRole('group', { name: /billing address/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByText(/visa\s+\*+1111/i)).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByText(/security code/i)).toBeVisible({ timeout: 30000 });
  }

  async payWithSavedVisa(cvv, card, { preferNewCard = false } = {}) {
    await expect(this.page.getByRole('region', { name: /payment/i })).toBeVisible();
    await expect(this.page.getByRole('group', { name: /billing address/i })).toBeVisible();

    const savedVisaButton = this.page.getByRole('button', { name: /visa\s+\*+1111/i });
    const newCardRegion = this.page.getByRole('region', { name: /^credit\s*\/\s*debit card$/i });
    await expect(savedVisaButton.or(newCardRegion).first()).toBeVisible({ timeout: 30000 });
    const completeCardDetails = Boolean(card?.number && card?.expiry && card?.holder);
    const useConfiguredCard = preferNewCard && completeCardDetails;
    if (useConfiguredCard || (!(await savedVisaButton.isVisible()) && await newCardRegion.isVisible())) {
      if (!card?.number || !card?.expiry || !card?.holder) {
        throw new Error('No saved VISA is available. Set ALLSAINTS_CARD_NUMBER, ALLSAINTS_CARD_EXPIRY and ALLSAINTS_CARD_HOLDER.');
      }
      await expect(newCardRegion).toBeVisible({ timeout: 15000 });
      await this.fillNewCardField(newCardRegion, 'encryptedCardNumber', card.number);
      await this.fillNewCardField(newCardRegion, 'encryptedExpiryDate', card.expiry);
      await this.fillNewCardField(newCardRegion, 'encryptedSecurityCode', cvv);
      await newCardRegion.getByRole('textbox', { name: /name on card/i }).fill(card.holder);
      const placeOrder = newCardRegion.getByRole('button', { name: /place order/i });
      await expect(placeOrder).toBeEnabled({ timeout: 30000 });
      await placeOrder.click();
      return;
    }
    const savedVisaRegion = await this.selectSavedVisa();

    await this.fillSavedCardSecurityCode(savedVisaRegion, cvv);

    const placeOrderButton = savedVisaRegion.getByRole('button', { name: /place order/i });
    await expect(placeOrderButton).toBeEnabled({ timeout: 30000 });
    await placeOrderButton.click();
  }

  async selectSavedVisa() {
    const savedVisaButton = this.page.getByRole('button', { name: /visa\s+\*+1111/i });
    const savedVisaRegion = this.page.getByRole('region', { name: /visa\s+\*+1111/i });

    if (await savedVisaRegion.isVisible({ timeout: 2000 }).catch(() => false)) {
      return savedVisaRegion;
    }

    await expect(savedVisaButton).toBeVisible({ timeout: 15000 });
    await savedVisaButton.scrollIntoViewIfNeeded();
    await savedVisaButton.click({ force: true });

    if (await savedVisaRegion.isVisible({ timeout: 5000 }).catch(() => false)) {
      return savedVisaRegion;
    }

    const savedVisaRow = this.page
      .locator('div, section, article, fieldset, label')
      .filter({ hasText: /visa\s+\*+1111/i })
      .first();
    await savedVisaRow.click({ force: true });
    await expect(savedVisaRegion).toBeVisible({ timeout: 15000 });
    return savedVisaRegion;
  }

  async fillNewCardField(region, field, value) {
    const frame = region.locator(`[data-cse="${field}"] iframe`).contentFrame();
    const input = frame.locator(`input[data-fieldtype="${field}"]`);
    await expect(input).toBeEditable({ timeout: 15000 });
    await input.fill(value);
    await input.press('Tab');
  }

  async fillSavedCardSecurityCode(savedVisaRegion, cvv) {
    await expect(savedVisaRegion).toBeVisible({ timeout: 15000 });

    const normalInput = savedVisaRegion.locator(
      'input:not([type="hidden"]):not([disabled])[autocomplete="cc-csc"], input:not([type="hidden"]):not([disabled])[name*="security" i], input:not([type="hidden"]):not([disabled])[id*="security" i], input:not([type="hidden"]):not([disabled])[name*="cvv" i], input:not([type="hidden"]):not([disabled])[id*="cvv" i]'
    );

    if (await normalInput.first().isVisible({ timeout: 3000 }).catch(() => false)) {
      await this.typeSecurityCode(normalInput.first(), cvv);
      return;
    }

    const iframes = savedVisaRegion.locator('iframe');
    await expect(iframes.first()).toBeAttached({ timeout: 15000 });

    const securityInputSelector = [
      'input[data-fieldtype="encryptedSecurityCode"]',
      'input[autocomplete="cc-csc"]',
      'input[aria-label*="security" i]',
      'input.js-iframe-input.input-field'
    ]
      .map((selector) => `${selector}:not([type="hidden"]):not([disabled]):not([aria-hidden="true"]):not(#shiftTabField):not(.autocomplete-field)`)
      .join(', ');

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const iframeCount = await iframes.count();

      for (let index = 0; index < iframeCount; index += 1) {
        const frameInput = iframes
          .nth(index)
          .contentFrame()
          .locator(securityInputSelector)
          .first();

        if (await frameInput.isVisible({ timeout: 500 }).catch(() => false)) {
          await this.typeSecurityCode(frameInput, cvv);
          return;
        }
      }

      await this.page.waitForTimeout(500);
    }

    throw new Error('Could not find a visible saved Visa security code input in the payment iframe.');
  }

  async typeSecurityCode(input, cvv) {
    await input.scrollIntoViewIfNeeded();
    await input.click();
    await input.fill('');
    await input.pressSequentially(cvv, { delay: 75 });
    await expect(input).toHaveValue(cvv, { timeout: 5000 });
    await input.press('Tab').catch(() => {});
    await this.page.waitForTimeout(1000);
  }

  async expectOrderConfirmation(email) {
    await expect.poll(async () => {
      if (/\/orderconfirmation\//i.test(this.page.url())) return 'confirmed';
      const paymentError = this.page.getByRole('alert').filter({ hasText: /payment has been unsuccessful/i });
      if (await paymentError.isVisible().catch(() => false)) return 'declined';
      return '';
    }, { timeout: 60000, message: 'Checkout should confirm the order or show a payment result' })
      .not.toBe('');
    const paymentError = this.page.getByRole('alert').filter({ hasText: /payment has been unsuccessful/i });
    if (await paymentError.isVisible().catch(() => false)) {
      throw new Error(`Staging declined the configured card: ${(await paymentError.innerText()).trim()}`);
    }
    await expect(this.page).toHaveURL(/\/orderconfirmation\//i);
    await expect(this.page.getByRole('heading', { name: /thanks for shopping|thank you for shopping with allsaints/i })).toBeVisible();
    await expect(this.page.getByText(email, { exact: true }).first()).toBeVisible();
    await expect(this.page.getByText(/order number:/i)).toBeVisible();
  }
}

module.exports = {
  CheckoutPage
};
