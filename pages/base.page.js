const { expect } = require('@playwright/test');
const confirmedUkContexts = new WeakSet();
const countryPromptGuards = new WeakSet();

class BasePage {
  constructor(page) {
    this.page = page;
    this.page.addInitScript(() => {
      if (window.top !== window) return;
      if (window.__allsaintsPopupObserverInstalled) return;
      window.__allsaintsPopupObserverInstalled = true;
      const removeMarketingPopup = () => {
        [...document.querySelectorAll('[role="dialog"], .m-email_subscribe_popup')]
          .filter((dialog) => /10% off your first order/i.test(dialog.textContent || ''))
          .forEach((dialog) => dialog.remove());
      };
      const observe = () => {
        new MutationObserver(removeMarketingPopup).observe(document.documentElement, { childList: true, subtree: true });
        removeMarketingPopup();
      };
      if (document.documentElement) observe();
      else document.addEventListener('DOMContentLoaded', observe, { once: true });
    });
  }

  async expectStorefrontAccessible() {
    const challenge = this.page.getByText(/please help us confirm you.re not a robot/i);
    if (await challenge.isVisible()) {
      try {
        await expect(challenge).toBeHidden({ timeout: 15000 });
      } catch (error) {
        if (this.page.isClosed()) throw error;
        // A successful challenge can navigate while the assertion is polling.
        // Confirm it is still present before classifying this as a block.
        if (!(await challenge.isVisible())) {
          await expect(this.page.getByRole('banner').first()).toBeVisible({ timeout: 15000 });
          return;
        }
        throw new Error('Staging storefront is blocked by Cloudflare human verification. Ask the staging administrator to allow the automation runner through the test environment security policy. No storefront assertion can run until access is restored.', { cause: error });
      }
    }
  }

  async acceptCookiesIfVisible() {
    await this.expectStorefrontAccessible();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.page.waitForTimeout(400);
      const acceptAllButton = this.page.locator('#onetrust-accept-btn-handler:visible').first().or(
        this.page.locator('button:visible').filter({ hasText: /accept all/i }).first()
      ).first();

      if (await acceptAllButton.isVisible({ timeout: 1000 }).catch(() => false)) {
        await acceptAllButton.click({ force: true }).catch(() => undefined);
      } else {
        await this.page.evaluate(() => {
          const button = [...document.querySelectorAll('button')].find((candidate) => {
            const style = window.getComputedStyle(candidate);
            const rect = candidate.getBoundingClientRect();
            return /accept all/i.test(candidate.textContent || '') && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
          });
          button?.click();
        }).catch(() => undefined);
      }

      const cookieDialog = this.page.getByRole('dialog').filter({ hasText: /we use cookies to personalise/i }).first();
      if (!(await cookieDialog.isVisible({ timeout: 800 }).catch(() => false))) break;
    }

    if (await this.page.locator('.onetrust-pc-dark-filter, #onetrust-banner-sdk, #onetrust-pc-sdk').count()) {
      await this.page.evaluate(() => {
        document
          .querySelectorAll('.onetrust-pc-dark-filter, #onetrust-banner-sdk, #onetrust-pc-sdk')
          .forEach((element) => element.remove());
      });
    }
  }

  async selectUnitedKingdom() {
    await this.acceptCookiesIfVisible();
    const context = this.page.context();
    const dialog = this.page.locator('.m-country_selector.m-opened');
    if (confirmedUkContexts.has(context) && !/\/us(?:\/|$)/i.test(this.page.url()) && !(await dialog.isVisible())) return;
    const cookies = await this.page.context().cookies(this.page.url());
    const ukConfirmed = cookies.some(cookie => {
      if (cookie.name !== 'GlobalE_Data') return false;
      try {
        const value = JSON.parse(decodeURIComponent(cookie.value));
        return value.countryISO === 'GB' && value.currencyCode === 'GBP';
      } catch { return false; }
    }) && cookies.some(cookie => cookie.name === 'welcomeMatCookie' && cookie.value === 'true');
    if (ukConfirmed && !/\/us(?:\/|$)/i.test(this.page.url()) && !(await dialog.isVisible())) {
      confirmedUkContexts.add(context);
      return;
    }
    if (!(await dialog.isVisible())) {
      const countryControl = this.page.getByRole('button', { name: /(?:GB|US)\s*\/|united kingdom|united states/i })
        .or(this.page.getByRole('link', { name: /(?:GB|US)\s*\//i })).first();
      await expect(countryControl).toBeVisible();
      await countryControl.click();
    }
    await this.confirmCountryIfVisible({ country: 'United Kingdom' });
    await expect(this.page).not.toHaveURL(/\/us(?:\/|$)/i);
    await this.page.context().addCookies([{
      name: 'welcomeMatCookie', value: 'true', url: new URL('/', this.page.url()).href
    }]);
    confirmedUkContexts.add(context);
  }

  async suppressRepeatCountryPrompt() {
    const context = this.page.context();
    if (!confirmedUkContexts.has(context)) throw new Error('Confirm UK/GBP before enabling the session country-prompt guard');
    if (countryPromptGuards.has(context)) return;
    // Account tests use a fixed UK market. After real UI confirmation, hide
    // only repeat welcome prompts; do not bypass initial market selection.
    // This is test-side UI suppression, not a storefront persistence fix.
    const install = () => {
      const apply = () => {
        if (/^\/us(?:\/|$)/i.test(location.pathname)) return;
        let style = document.getElementById('pw-confirmed-country');
        if (!style) {
          style = document.createElement('style');
          style.id = 'pw-confirmed-country';
          style.textContent = '.m-country_selector { display: none !important; pointer-events: none !important; }';
          document.documentElement.appendChild(style);
        }
      };
      if (document.documentElement) apply();
      else document.addEventListener('DOMContentLoaded', apply, { once: true });
    };
    await context.addInitScript(install);
    await this.page.evaluate(install);
    countryPromptGuards.add(context);
  }

  async confirmCountryIfVisible({ timeout = 8000, country = this.preferredCountry } = {}) {
    const countryDialog = this.page.locator('.m-country_selector.m-opened');
    const confirmButton = countryDialog
      .locator('form[name="country-selector"] button[type="submit"], button[type="submit"]')
      .filter({ hasText: /confirm/i })
      .first()
      .or(countryDialog.getByRole('button', { name: /^confirm$/i }).first())
      .first();

    const welcomeDialog = this.page.getByRole('dialog').filter({ hasText: /welcome to allsaints|shopping in (united kingdom|united states)/i }).first();
    const activeDialog = (await countryDialog.isVisible({ timeout }).catch(() => false))
      ? countryDialog
      : welcomeDialog;

    if (await activeDialog.isVisible({ timeout }).catch(() => false)) {
      const localeForm = activeDialog.locator('form[name="country-selector"]');
      await expect(localeForm).toHaveAttribute('data-initialized', '1', { timeout: 30000 });
      await this.acceptCookiesIfVisible();
      const activeConfirm = activeDialog.getByRole('button', { name: /^confirm$/i }).first().or(confirmButton).first();
      const waitForLocaleControls = async () => {
        // The form can initialize before its nested buttons/select widgets.
        // Clicking a not-yet-bound Confirm button silently does nothing.
        await expect.poll(async () => activeDialog.locator('[data-widget]').evaluateAll(elements =>
          elements.every(element => element.getAttribute('data-initialized') === '1')
        ), { timeout: 30000, message: 'Country dialog controls must initialize before confirmation' }).toBe(true);
        await expect(activeConfirm).toBeEnabled();
      };
      await waitForLocaleControls();
      if (country) {
        const countrySelect = activeDialog.getByRole('combobox', { name: /country/i });
        await countrySelect.selectOption({ label: country });
        await expect(countrySelect.locator('option:checked')).toHaveText(country);
        const currency = activeDialog.getByRole('combobox', { name: /currency/i });
        await currency.selectOption('GBP');
        await expect(currency.locator('option:checked')).toContainText(/pound|GBP|£/i);
      }
      if (await activeConfirm.isVisible({ timeout: 5000 }).catch(() => false)) {
        await activeConfirm.click();
      } else {
        await activeDialog.evaluate((dialog) => {
          const button = [...dialog.querySelectorAll('button')].find((candidate) => /confirm/i.test(candidate.textContent || ''));
          button?.click();
        });
      }
      // Allow the asynchronous locale change to finish before retrying. Native
      // form submission races the storefront handler and can reopen the modal.
      try {
        await expect(activeDialog).toBeHidden({ timeout: 10000 });
      } catch (error) {
        await this.expectStorefrontAccessible();
        if (await activeDialog.isVisible()) {
          // Reinitialize a stuck locale widget once. Keep the same URL and
          // verify the real dialog closes instead of deleting its DOM node.
          await this.page.reload({ waitUntil: 'domcontentloaded' });
          await this.acceptCookiesIfVisible();
        }
        if (await activeDialog.isVisible()) {
          await expect(activeDialog.locator('form[name="country-selector"]'))
            .toHaveAttribute('data-initialized', '1', { timeout: 30000 });
          await waitForLocaleControls();
          await activeDialog.getByRole('button', { name: /^confirm$/i }).click();
        }
      }
      if (await this.page.locator('body').innerText().then((text) => /^\s*\{[\s\S]*Page-SetLocale/.test(text)).catch(() => false)) {
        await this.page.goto('/', { waitUntil: 'domcontentloaded' });
      }
      await expect(activeDialog).toBeHidden({ timeout: 15000 });
    }
  }

  async waitForCountryOverlayToClear() {
    if (await this.page.locator('.m-country_selector.m-opened').isVisible()) {
      await this.confirmCountryIfVisible();
    }
    await expect(this.page.locator('.m-country_selector.m-opened')).toBeHidden({ timeout: 15000 });
  }

  async handleLoginEntryPopups() {
    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 20000 });
    await this.waitForCountryOverlayToClear();
    await this.page.waitForTimeout(1000);
    await this.confirmCountryIfVisible({ timeout: 3000 });
    await this.waitForCountryOverlayToClear();
    await this.acceptCookiesIfVisible();
    await this.closeFirstOrderPopupIfVisible();
  }

  async closeFirstOrderPopupIfVisible() {
    const popup = this.page.locator('.m-email_subscribe_popup').filter({ hasText: /10% off your first order/i }).first();
    const explicitCloseButton = this.page.locator('.m-email_subscribe_popup button.b-dialog-close').first();
    const genericPopup = this.page.getByRole('dialog').filter({ hasText: /10% off your first order/i }).last();
    const genericCloseButton = genericPopup.getByRole('button', { name: /close/i }).first();

    if (await genericPopup.isVisible({ timeout: 3000 }).catch(() => false)) {
      const popupButton = genericPopup.locator('button').first();
      if (await popupButton.isVisible({ timeout: 2000 }).catch(() => false)) {
        await popupButton.click({ force: true });
      } else if (await genericCloseButton.isVisible({ timeout: 1000 }).catch(() => false)) {
        await genericCloseButton.click({ force: true });
      } else {
        const box = await genericPopup.boundingBox();
        if (box) await this.page.mouse.click(box.x + box.width - 70, box.y + 75);
      }
      await expect(genericPopup).toBeHidden({ timeout: 3000 }).catch(async () => {
        await this.page.evaluate(() => {
          [...document.querySelectorAll('[role="dialog"]')]
            .filter((dialog) => /10% off your first order/i.test(dialog.textContent || ''))
            .forEach((dialog) => dialog.remove());
          document.querySelectorAll('.onetrust-pc-dark-filter').forEach((element) => element.remove());
        }).catch(() => undefined);
      });
      return;
    }

    if (await explicitCloseButton.isVisible({ timeout: 3000 }).catch(() => false)) {
      await explicitCloseButton.click({ force: true });
      await expect(explicitCloseButton).toBeHidden({ timeout: 10000 }).catch(() => undefined);
      return;
    }

    if (await popup.isVisible({ timeout: 5000 }).catch(() => false)) {
      const closeButton = this.page
        .locator(
          '[aria-label*="close" i], [title*="close" i], .b-dialog-close, .b-dialog_close, .b-modal_close, button, [role="button"]'
        )
        .filter({ hasText: /^(\u00d7|x)?$/i })
        .first();

      if (await closeButton.isVisible({ timeout: 2000 }).catch(() => false)) {
        await closeButton.click({ force: true });
        await expect(popup).toBeHidden({ timeout: 10000 }).catch(() => undefined);
        return;
      }

      const glyphClose = this.page.getByText(/^[x\u00d7]$/i).last();
      if (await glyphClose.isVisible({ timeout: 2000 }).catch(() => false)) {
        await glyphClose.click({ force: true });
        await expect(popup).toBeHidden({ timeout: 10000 }).catch(() => undefined);
        return;
      }

      const modalRect = await this.page.evaluate(() => {
        const candidates = [...document.querySelectorAll('body *')]
          .filter((element) => /10% off your first order/i.test(element.textContent || ''))
          .map((element) => ({ element, rect: element.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 500 && rect.height > 300)
          .sort((left, right) => left.rect.width * left.rect.height - right.rect.width * right.rect.height);

        const candidate = candidates[0]?.rect;
        return candidate
          ? { x: candidate.x, y: candidate.y, width: candidate.width, height: candidate.height }
          : null;
      });

      if (modalRect) {
        await this.page.mouse.click(modalRect.x + modalRect.width - 36, modalRect.y + 36);
        await expect(popup).toBeHidden({ timeout: 10000 }).catch(() => undefined);
        return;
      }

      const closedByDom = await this.page.evaluate(() => {
        const textElement = [...document.querySelectorAll('body *')].find((element) =>
          /10% off your first order/i.test(element.textContent || '') && element.children.length > 0
        );

        let container = textElement;
        for (let level = 0; container && level < 8; level += 1, container = container.parentElement) {
          const buttons = [...container.querySelectorAll('button, [role="button"], a')].filter((button) => {
            const style = window.getComputedStyle(button);
            const rect = button.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
          });

          if (buttons.length) {
            const containerRect = container.getBoundingClientRect();
            const closeButton = buttons.find((button) => {
              const label = `${button.getAttribute('aria-label') || ''} ${button.getAttribute('title') || ''} ${button.textContent || ''}`;
              return /close|dismiss|^\s*[x\u00d7]\s*$/i.test(label);
            }) || buttons.find((button) => {
              const rect = button.getBoundingClientRect();
              return rect.x > containerRect.x + containerRect.width * 0.7 && rect.y < containerRect.y + containerRect.height * 0.25;
            });

            if (!closeButton) {
              return false;
            }

            closeButton.click();
            return true;
          }
        }

        return false;
      });

      if (closedByDom) {
        await expect(popup).toBeHidden({ timeout: 10000 }).catch(() => undefined);
        return;
      }

      await this.page.keyboard.press('Escape');
      await expect(popup).toBeHidden({ timeout: 5000 }).catch(() => undefined);
    }
  }

  async handleEntryPopups() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (this.page.isClosed()) return;
      await this.acceptCookiesIfVisible();
      await this.confirmCountryIfVisible();
      await this.closeFirstOrderPopupIfVisible();
    }
  }
}

module.exports = {
  BasePage
};
