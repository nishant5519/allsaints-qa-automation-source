const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');
const { waitForVisibleState } = require('../utils/ui-state');
const { assertOrderPlacementAllowed } = require('../utils/order-safety');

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
    const standardRadio = delivery.getByRole('radio', { name: /standard delivery/i });
    const state = await waitForVisibleState({ savedAddress, standardDelivery: standardRadio }, {
      timeout: 30000, message: 'Delivery must show the saved-address control or standard delivery'
    });
    if (state === 'savedAddress') await savedAddress.click();
    await expect(standardRadio).toBeAttached({ timeout: 30000 });
    await standardRadio.check();
    await expect(standardRadio).toBeChecked();

    const proceedToPayment = this.page.getByRole('button', { name: /proceed to payment/i });
    await expect(proceedToPayment).toBeVisible({ timeout: 15000 });
    await expect(proceedToPayment.locator('xpath=ancestor::*[@data-widget][1]'))
      .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
    await expect(proceedToPayment).toBeEnabled();
    await proceedToPayment.click();
    await expect(this.page).toHaveURL(/\/checkout(?:-login)?(?:\/|\?|$)/i, { timeout: 30000 });
    await expect(this.page.getByRole('region', { name: /^payment$/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByRole('group', { name: /^billing address$/i })).toBeVisible({ timeout: 30000 });
  }

  async waitForDeliveryOrBilling() {
    return waitForVisibleState({
      billing: this.page.getByRole('group', { name: /^billing address$/i }),
      delivery: this.page.getByRole('button', { name: /proceed to payment/i })
    }, { timeout: 30000, message: 'Checkout must render the delivery controls or billing form' });
  }

  async expectSavedVisaVisible() {
    await expect(this.page.getByRole('region', { name: /payment/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByRole('group', { name: /billing address/i })).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByText(/visa\s+\*+1111/i)).toBeVisible({ timeout: 30000 });
    await expect(this.page.getByText(/security code/i)).toBeVisible({ timeout: 30000 });
  }

  async payWithSavedVisa(cvv, card, { preferNewCard = false } = {}) {
    assertOrderPlacementAllowed(this.page.url());
    if (preferNewCard && (!card?.number || !card?.expiry || !card?.holder)) {
      throw new Error('New-card payment was requested. Set ALLSAINTS_CARD_NUMBER, ALLSAINTS_CARD_EXPIRY and ALLSAINTS_CARD_HOLDER; saved-card payment will not be substituted.');
    }
    await expect(this.page.getByRole('region', { name: /payment/i })).toBeVisible();
    await expect(this.page.getByRole('group', { name: /billing address/i })).toBeVisible();

    const newCardRegion = this.page.getByRole('region', { name: /^credit\s*\/\s*debit card$/i });
    if (preferNewCard) {
      await expect(newCardRegion).toBeVisible({ timeout: 15000 });
      await this.fillNewCardField(newCardRegion, 'encryptedCardNumber', card.number);
      await this.fillNewCardField(newCardRegion, 'encryptedExpiryDate', card.expiry);
      await this.fillNewCardField(newCardRegion, 'encryptedSecurityCode', cvv);
      await newCardRegion.getByRole('textbox', { name: /name on card/i }).fill(card.holder);
      const placeOrder = newCardRegion.getByRole('button', { name: /place order/i });
      await expect(placeOrder).toBeEnabled({ timeout: 30000 });
      await this.submitOrder(placeOrder);
      return;
    }
    const savedVisaRegion = await this.selectSavedVisa();

    await this.fillSavedCardSecurityCode(savedVisaRegion, cvv);

    const placeOrderButton = savedVisaRegion.getByRole('button', { name: /place order/i });
    await expect(placeOrderButton).toBeEnabled({ timeout: 30000 });
    await this.submitOrder(placeOrderButton);
  }

  async submitOrder(button) {
    // Recheck the actual document after payment setup in case it redirected.
    assertOrderPlacementAllowed(this.page.url());
    await button.click();
  }

  async selectSavedVisa({ timeout = 30000 } = {}) {
    const savedVisaButton = this.page.getByRole('button', { name: /visa\s+\*+1111/i });
    const savedVisaRegion = this.page.getByRole('region', { name: /visa\s+\*+1111/i });

    const state = await waitForVisibleState({ expandedSavedVisa: savedVisaRegion, savedVisaButton }, {
      timeout, message: 'The requested saved Visa must be available; a new card will not be substituted'
    });
    if (state === 'savedVisaButton') await savedVisaButton.click();
    await expect(savedVisaRegion).toBeVisible();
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

    const normalInput = savedVisaRegion.locator('input[autocomplete="cc-csc"]:not([type="hidden"])')
      .filter({ visible: true }).first();
    let input;
    await expect.poll(async () => {
      if (await normalInput.isVisible()) {
        input = normalInput;
      } else {
        for (const iframe of await savedVisaRegion.locator('iframe').all()) {
          const field = iframe.contentFrame()
            .locator('input[data-fieldtype="encryptedSecurityCode"]:not([type="hidden"])');
          if (await field.isVisible()) {
            input = field;
            break;
          }
        }
      }
      return Boolean(input);
    }, { timeout: 15000, message: 'A visible saved-card security-code field must load' }).toBe(true);
    await this.typeSecurityCode(input, cvv);
  }

  async typeSecurityCode(input, cvv) {
    await input.scrollIntoViewIfNeeded();
    await input.click();
    await input.fill('');
    await input.pressSequentially(cvv, { delay: 75 });
    await expect(input).toHaveValue(cvv, { timeout: 5000 });
    await input.press('Tab');
  }

  async expectOrderConfirmation(email) {
    await expect.poll(async () => {
      if (/\/orderconfirmation\//i.test(this.page.url())) return 'confirmed';
      const paymentError = this.page.getByRole('alert').filter({ hasText: /payment has been unsuccessful/i });
      if (await paymentError.isVisible()) return 'declined';
      return '';
    }, { timeout: 60000, message: 'Checkout should confirm the order or show a payment result' })
      .not.toBe('');
    const paymentError = this.page.getByRole('alert').filter({ hasText: /payment has been unsuccessful/i });
    if (await paymentError.isVisible()) {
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
