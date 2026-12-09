const { expect } = require('@playwright/test');

const overlayHandlers = new WeakMap();

class BasePage {
  constructor(page) {
    this.page = page;
  }

  async expectStorefrontAccessible() {
    const challenge = this.page.getByText(/please help us confirm you.re not a robot/i);
    await expect(challenge, 'Staging must allow the automation runner through its access policy')
      .toBeHidden({ timeout: 15000 });
  }

  async closeDialog(dialog, { control, name = 'Dialog', timeout = 15000 } = {}) {
    await expect(dialog, `${name} must be open before closing`).toBeVisible({ timeout });
    const close = (control || dialog.getByRole('button', { name: /close|cancel/i })
      .or(dialog.locator('[aria-label*="close" i], [title*="close" i], button.b-dialog-close')))
      .filter({ visible: true }).first();
    await expect(close, `${name} must provide its Close or Cancel control`).toBeVisible({ timeout });
    await close.click({ timeout });
    await expect(dialog, `${name} must close after using its control`).toBeHidden({ timeout });
  }

  cookieButton() {
    return this.page.locator('#onetrust-accept-btn-handler');
  }

  countryDialog() {
    return this.page.locator('.m-country_selector.m-opened');
  }

  marketingDialog() {
    return this.page.getByRole('dialog').filter({ hasText: /10% off your first order/i }).last();
  }

  async registerOverlayHandlers() {
    if (overlayHandlers.has(this.page)) return;
    const entries = new Map([
      ['cookies', { locator: this.cookieButton(), dismiss: () => this.dismissCookies() }],
      ['marketing', { locator: this.marketingDialog(), dismiss: () => this.dismissMarketingDialog() }],
      ['country', {
        // A welcome dialog can remain open beneath a size/bag dialog.
        // Closing that background dialog also closes the storefront's top dialog.
        locator: this.page.locator('body:not(:has(.b-dialog:not(.m-country_selector) [role="dialog"].m-top_dialog:visible)) .m-country_selector.m-opened'),
        dismiss: () => this.dismissUnexpectedCountryDialog()
      }]
    ]);
    overlayHandlers.set(this.page, entries);
    for (const entry of entries.values()) {
      entry.handler = async () => {
        entry.running = true;
        try {
          await entry.dismiss();
          if (entry.recover) await entry.recover();
        } finally {
          entry.running = false;
        }
      };
      await this.page.addLocatorHandler(entry.locator, entry.handler);
    }
  }

  // An explicit dismissal must not be intercepted by its own automatic handler.
  // Other overlay handlers remain available while this action runs.
  async withOverlayHandlerPaused(name, action) {
    const entry = overlayHandlers.get(this.page)?.get(name);
    if (!entry || entry.running || entry.paused) return action();
    entry.paused = true;
    await this.page.removeLocatorHandler(entry.locator);
    try {
      return await action();
    } finally {
      if (!this.page.isClosed()) await this.page.addLocatorHandler(entry.locator, entry.handler);
      entry.paused = false;
    }
  }

  async withOverlayRecovery(name, recover, action) {
    const entry = overlayHandlers.get(this.page)?.get(name);
    if (!entry) return action();
    const previous = entry.recover;
    entry.recover = recover;
    try {
      return await action();
    } finally {
      entry.recover = previous;
    }
  }

  async withOverlayHandlersPaused(names, action) {
    if (!names.length) return action();
    const [name, ...remaining] = names;
    return this.withOverlayHandlerPaused(name, () => this.withOverlayHandlersPaused(remaining, action));
  }

  async dismissCookies() {
    const accept = this.cookieButton();
    await expect(accept).toBeVisible();
    await accept.click();
    await expect(this.page.locator('#onetrust-banner-sdk')).toBeHidden();
    await expect(this.page.locator('.onetrust-pc-dark-filter')).toBeHidden();
  }

  async acceptCookiesIfVisible() {
    await this.withOverlayHandlerPaused('cookies', async () => {
      await this.expectStorefrontAccessible();
      if (await this.cookieButton().isVisible()) await this.dismissCookies();
    });
  }

  async hasUKLocale() {
    if (!/^https?:/.test(this.page.url())) return false;
    const cookies = await this.page.context().cookies(this.page.url());
    const localeCookie = cookies.find(cookie => cookie.name === 'GlobalE_Data');
    if (!localeCookie) return false;
    const locale = JSON.parse(decodeURIComponent(localeCookie.value));
    return locale.countryISO === 'GB' && locale.currencyCode === 'GBP';
  }

  async expectUKLocale({ timeout = 30000 } = {}) {
    await expect.poll(() => this.hasUKLocale(), {
      timeout, message: 'Country confirmation must persist UK/GBP locale'
    }).toBe(true);
    await expect(this.page).not.toHaveURL(/\/us(?:\/|$)/i);
  }

  async dismissUnexpectedCountryDialog() {
    await this.expectCountryDialogReady();
    if (await this.hasUKLocale()) {
      await this.closeDialog(this.countryDialog(), { name: 'Confirmed-country welcome' });
      return;
    }
    await this.dismissCountryDialog('United Kingdom');
  }

  async selectUnitedKingdom() {
    await this.withOverlayHandlerPaused('country', async () => {
      await this.acceptCookiesIfVisible();
      const dialog = this.countryDialog();
      const welcomeConfirmed = (await this.page.context().cookies(this.page.url()))
        .some(cookie => cookie.name === 'welcomeMatCookie' && cookie.value === 'true');
      if (welcomeConfirmed && await this.hasUKLocale() && !/^\/us(?:\/|$)/i.test(new URL(this.page.url()).pathname)) {
        if (await dialog.isVisible()) await this.closeDialog(dialog, { name: 'Confirmed-country welcome' });
      } else {
        const control = this.page.getByRole('button', { name: /(?:GB|US)\s*\/\s*[£$]/i });
        await expect(dialog.or(control).filter({ visible: true }).first()).toBeVisible();
        if (!(await dialog.isVisible())) await control.click();
        await expect(dialog).toBeVisible();
        await this.dismissCountryDialog('United Kingdom');
      }
      await this.expectUKLocale();
    });
  }

  async expectCountryDialogReady() {
    const dialog = this.countryDialog();
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate(element => {
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.hasAttribute('data-widget') && ancestor.getAttribute('data-initialized') !== '1') return false;
      }
      return true;
    }), { timeout: 30000, message: 'The country dialog owner must initialize before confirmation' }).toBe(true);
    const form = dialog.locator('form[name="country-selector"]');
    await expect(form).toHaveAttribute('data-initialized', '1', { timeout: 30000 });
    await expect.poll(() => dialog.locator('[data-widget]').evaluateAll(elements =>
      elements.every(element => element.getAttribute('data-initialized') === '1')
    ), { timeout: 30000, message: 'Country controls must initialize before confirmation' }).toBe(true);
  }

  async dismissCountryDialog(country = 'United Kingdom', { timeout = 30000 } = {}) {
    const dialog = this.countryDialog();
    await this.expectCountryDialogReady();
    await this.acceptCookiesIfVisible();
    if (country) {
      const countrySelect = dialog.getByRole('combobox', { name: /country/i });
      if ((await countrySelect.locator('option:checked').innerText()).trim() !== country) {
        await countrySelect.selectOption({ label: country });
      }
      await expect(countrySelect.locator('option:checked')).toHaveText(country);
      const currency = dialog.getByRole('combobox', { name: /currency/i });
      if (await currency.inputValue() !== 'GBP') await currency.selectOption('GBP');
      await expect(currency).toHaveValue('GBP');
    }
    const confirm = dialog.getByRole('button', { name: /^confirm$/i });
    await expect(confirm).toBeEnabled();
    let navigated = false;
    const onNavigation = frame => { if (frame === this.page.mainFrame()) navigated = true; };
    this.page.on('framenavigated', onNavigation);
    try {
      await confirm.click();
      await expect.poll(async () => navigated || !(await dialog.isVisible()), {
        timeout, message: 'Confirm must close the country dialog or complete the locale navigation'
      }).toBe(true);
      if (navigated) await this.page.waitForLoadState('domcontentloaded');
      await this.expectUKLocale({ timeout });
      if (navigated) {
        // A locale redirect can render a new welcome dialog in the new document.
        // The chosen UK/GBP locale must be persisted before closing that new dialog.
        if (await dialog.isVisible()) await this.closeDialog(dialog, { name: 'Post-confirmation welcome' });
      }
      await expect(dialog, 'Country confirmation must leave the page usable').toBeHidden({ timeout: 15000 });
    } finally {
      this.page.off('framenavigated', onNavigation);
    }
  }

  async confirmCountryIfVisible({ country = this.preferredCountry } = {}) {
    await this.withOverlayHandlerPaused('country', async () => {
      if (await this.countryDialog().isVisible()) await this.dismissCountryDialog(country);
    });
  }

  async dismissMarketingDialog() {
    const dialog = this.marketingDialog();
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole('button', { name: /close|dismiss/i })
      .or(dialog.locator('button.b-dialog-close')).first();
    await expect(close, 'The first-order offer must provide a usable Close control').toBeVisible();
    await close.click();
    await expect(dialog).toBeHidden();
  }
}

module.exports = { BasePage };
