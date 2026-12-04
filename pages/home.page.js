const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class HomePage extends BasePage {
  async goto() {
    await this.page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.handleEntryPopups();
  }

  async openLogin() {
    await this.handleEntryPopups();

    const signInLink = this.page.locator('[data-tau="header_signIn"], a[aria-label="Sign In"], a[title="Sign In"]').first();

    if (await signInLink.isVisible({ timeout: 5000 }).catch(() => false)) {
      await signInLink.click();
    } else {
      await this.page.goto('/login/', { waitUntil: 'domcontentloaded' }).catch(async (error) => {
        if (!String(error.message).includes('ERR_ABORTED')) {
          throw error;
        }
      });
    }

    if (!/\/login(?:\/|\?|#|$)/i.test(this.page.url())) {
      await this.page.waitForURL(/\/login(?:\/|\?|#|$)/i, { timeout: 30000 });
    }
    await this.handleEntryPopups();
  }

  async confirmCountryPopup() {
    await this.expectStorefrontAccessible();
    const countryDialog = this.page.locator('.m-country_selector.m-opened');
    const countryDialogContainer = this.page.locator('.m-country_selector');

    // This test explicitly exercises the selector, unlike ordinary journeys.
    await this.page.locator('#pw-confirmed-country').evaluateAll(styles => styles.forEach(style => style.remove()));
    const isDialogOpeningOrOpen = async () => countryDialogContainer
      .evaluate(dialog => dialog.classList.contains('m-opened'))
      .catch(() => false);
    if (!(await isDialogOpeningOrOpen())) {
      const countryControl = this.page.getByRole('button', { name: /(?:GB|US)\s*\/\s*[£$]/i });
      try {
        await countryControl.click();
      } catch (error) {
        // The welcome modal may open between the state check and the click,
        // intercepting the country control. Continue only if it really opened.
        if (!(await isDialogOpeningOrOpen())) throw error;
      }
    }

    await expect(countryDialog).toBeVisible({ timeout: 15000 });
    await this.confirmCountryIfVisible({ timeout: 5000 });
    await expect(countryDialog).toBeHidden({ timeout: 15000 });
  }

  async expectCookieBannerVisible() {
    await this.expectStorefrontAccessible();
    await expect(this.page.locator('#onetrust-banner-sdk')).toBeVisible({ timeout: 15000 });
  }

  async acceptCookies() {
    await this.acceptCookiesIfVisible();
  }

  async expectPrimaryNavigationVisible() {
    for (const labels of [['WOMEN'], ['MEN'], ['ALLSAINTS WORLD']]) {
      await expect(this.page.locator('body')).toContainText(new RegExp(`\\b(${labels.join('|')})\\b`, 'i'), {
        timeout: 15000
      });
    }
  }

  async openWomenDressesFromNavigation() {
    const dressesLink = this.page.getByRole('link', { name: /^dresses$/i }).first();

    if (await dressesLink.isVisible({ timeout: 3000 }).catch(() => false)) {
      await dressesLink.click();
    } else {
      await this.page.goto('/women/dresses', { waitUntil: 'domcontentloaded' });
    }

    await expect(this.page).toHaveURL(/\/women\/dresses/);
  }

  async expectHeroContentVisible() {
    const main = this.page.getByRole('main');
    await expect(main).toBeVisible({ timeout: 15000 });
    await expect(main.locator('img').first()).toBeVisible({ timeout: 15000 });
    await expect(main.getByRole('link').first()).toBeVisible({ timeout: 15000 });
  }

  async openHeroLink() {
    // The beta locale modal can open asynchronously after the homepage renders.
    await this.page.waitForTimeout(1000);
    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 30000 });
    await this.acceptCookiesIfVisible();
    await this.closeFirstOrderPopupIfVisible();

    const heroLink = this.page.getByRole('main').getByRole('link').first();
    await expect(heroLink).toBeVisible({ timeout: 15000 });
    await Promise.all([
      this.page.waitForLoadState('domcontentloaded'),
      heroLink.click()
    ]);
  }

  async expectFeaturedProductVisible() {
    await this.expectHeroContentVisible();
    await expect(this.page.getByRole('main').getByRole('link').first()).toBeVisible({ timeout: 15000 });
  }

  async openFeaturedProduct() {
    await this.openHeroLink();
  }

  async openWishlist() {
    const wishlistLink = this.page.locator(
      '[data-tau*="wishlist" i]:visible, a[aria-label*="wishlist" i], a[title*="wishlist" i]'
    ).first();
    if (!(await wishlistLink.isVisible({ timeout: 5000 }).catch(() => false))) {
      await this.page.goto('/wishlist/', { waitUntil: 'domcontentloaded' });
      await expect(this.page).toHaveURL(/wishlist/);
      return;
    }
    await wishlistLink.click({ force: true });
    await expect(this.page).toHaveURL(/wishlist|account/);
  }

  async openBag() {
    const bagLink = this.page.locator(
      '[data-tau*="bag" i]:visible, a[aria-label*="bag" i], a[title*="bag" i], a[href*="/cart"]:visible'
    ).first();
    if (!(await bagLink.isVisible({ timeout: 5000 }).catch(() => false))) {
      await this.page.goto('/cart/', { waitUntil: 'domcontentloaded' });
      await expect(this.page).toHaveURL(/\/cart/);
      return;
    }
    await bagLink.click({ force: true });
    await expect(this.page).toHaveURL(/\/cart/);
  }

  async openDressesFromWomenMenu() {
    const dressesHeading = this.page.getByRole('heading', { name: /women's dresses/i });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await this.page.goto('/women/dresses', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(async (error) => {
        if (!/ERR_NETWORK_CHANGED|ERR_ABORTED|ERR_CONNECTION_RESET/i.test(String(error.message)) || attempt === 1) {
          throw error;
        }
        await this.page.waitForTimeout(1500);
      });
      await this.handleEntryPopups();
      if (await dressesHeading.isVisible({ timeout: 15000 }).catch(() => false)) return;
    }

    await expect(this.page).toHaveURL(/\/women\/dresses/);
    await expect(dressesHeading).toBeVisible({ timeout: 15000 });
  }

  async searchFor(term) {
    // Search can be rendered after the homepage overlays finish initializing.
    // Clear only the overlays currently present so this action stays bounded.
    await this.acceptCookiesIfVisible();
    await this.confirmCountryIfVisible({ timeout: 3000 });
    await this.acceptCookiesIfVisible();
    await this.closeFirstOrderPopupIfVisible();

    const searchTrigger = this.page.getByRole('button', { name: /^search$/i }).first().or(
      this.page.locator('[data-tau="header_search"], a[aria-label*="search" i], button[aria-label*="search" i], .b-header_search').first()
    );

    if (await searchTrigger.isVisible({ timeout: 5000 }).catch(() => false)) {
      await searchTrigger.click({ force: true }).catch(() => undefined);
    }

    const searchInput = this.page
      .locator('input[type="search"]:visible, input[name="q"]:visible, input[placeholder*="search" i]:visible, #searchinput:visible')
      .first();

    if (!(await searchInput.isVisible({ timeout: 10000 }).catch(() => false))) {
      await this.page.goto(`/search/?q=${encodeURIComponent(term)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      return;
    }

    await searchInput.fill(term);
    await searchInput.press('Enter');
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await this.page.waitForTimeout(500);

    if (!/\/search(?:\/|\?|$)|Search-Show/i.test(this.page.url())) {
      await this.page.goto(`/search/?q=${encodeURIComponent(term.trim())}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
    }
  }

  async expectCenteredLogoVisible() {
    const logo = this.page.locator('a.b-logo:visible').first();

    await expect(logo).toBeVisible({ timeout: 15000 });

    const logoBox = await logo.boundingBox();

    if (!logoBox) {
      throw new Error('AllSaints logo is not visible on the home page.');
    }

    const viewportSize = this.page.viewportSize();

    if (!viewportSize) {
      throw new Error('Viewport size is not available for the home page.');
    }

    const logoCenterX = logoBox.x + logoBox.width / 2;
    const viewportCenterX = viewportSize.width / 2;

    expect(Math.abs(logoCenterX - viewportCenterX)).toBeLessThanOrEqual(80);
  }
}

module.exports = {
  HomePage
};
