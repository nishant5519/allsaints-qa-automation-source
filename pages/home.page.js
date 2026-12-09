const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class HomePage extends BasePage {
  async goto() {
    await this.page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  }

  async openLogin() {
    const signInLink = this.page.getByRole('banner').getByRole('link', { name: /^sign in$/i });
    await expect(signInLink).toBeVisible();
    await signInLink.click();
    await expect(this.page).toHaveURL(/\/login(?:\/|\?|#|$)/i);
    await expect(this.page.locator('#dwfrm_login_email')).toBeVisible();
  }

  async confirmCountryPopup() {
    await this.withOverlayHandlerPaused('country', async () => {
      await this.expectStorefrontAccessible();
      const dialog = this.countryDialog();
      const control = this.page.getByRole('button', { name: /(?:GB|US)\s*\/\s*[£$]/i });
      await expect(dialog.or(control).first()).toBeVisible();
      if (!(await dialog.isVisible())) await control.click();
      await expect(dialog).toBeVisible({ timeout: 15000 });
      await this.dismissCountryDialog();
      await this.expectUKLocale();
      await expect(dialog).toBeHidden({ timeout: 15000 });
    });
  }

  async expectCookieBannerVisible() {
    await this.expectStorefrontAccessible();
    await expect(this.page.locator('#onetrust-banner-sdk')).toBeVisible({ timeout: 15000 });
  }

  async acceptCookies() {
    await this.withOverlayHandlerPaused('cookies', () => this.dismissCookies());
  }

  async expectPrimaryNavigationVisible() {
    const menu = this.page.getByRole('banner').getByRole('menubar');
    for (const name of [/^women$/i, /^men$/i, /^kids$/i]) {
      await expect(menu.getByRole('menuitem', { name, exact: true })).toBeVisible();
    }
  }

  async openWomenDressesFromNavigation() {
    await this.openCategoryFromNavigation('Women', '/women/dresses');
    await expect(this.page.getByRole('heading', { name: /women.s dresses/i }).first()).toBeVisible();
  }

  async openCategoryFromNavigation(name, path) {
    const header = this.page.getByRole('banner');
    await expect(header.getByRole('menubar')).toHaveAttribute('data-initialized', '1');
    await expect(header.locator(`.b-menu_bar-item[data-name="${name}"]`))
      .toHaveAttribute('data-initialized', '1');
    await header.getByRole('menuitem', { name, exact: true }).hover();
    const link = header.locator(`a[href="${path}"]`).filter({ visible: true }).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(this.page).toHaveURL(url => url.pathname === path);
  }

  async expectHeroContentVisible() {
    const main = this.page.getByRole('main');
    await expect(main).toBeVisible({ timeout: 15000 });
    await expect(main.locator('img').first()).toBeVisible({ timeout: 15000 });
    await expect(main.getByRole('link').first()).toBeVisible({ timeout: 15000 });
  }

  async openHeroLink() {
    await this.openContentLink(this.page.getByRole('main').locator('a.magneticBanner_cta').first());
  }

  async openContentLink(link) {
    await expect(link).toBeVisible();
    const target = new URL(await link.getAttribute('href'), this.page.url());
    expect(target.origin).toBe(new URL(this.page.url()).origin);
    expect(target.pathname).not.toBe('/');
    await Promise.all([
      this.page.waitForURL(url => url.pathname === target.pathname && url.search === target.search,
        { waitUntil: 'domcontentloaded' }),
      link.click()
    ]);
    await expect(this.page.getByRole('main').getByRole('heading').first()).toBeVisible();
  }

  async expectFeaturedProductVisible() {
    await expect(this.page.getByRole('main').locator('a.flexCards_cta').first()).toBeVisible();
  }

  async openFeaturedProduct() {
    await this.openContentLink(this.page.getByRole('main').locator('a.flexCards_cta').first());
  }

  async openWishlist() {
    const link = this.page.getByRole('banner').getByRole('link', { name: /^save for later$/i });
    await expect(link).toBeVisible();
    await link.click();
    await expect(this.page).toHaveURL(/\/wishlist(?:\/|\?|$)/i);
    await expect(this.page.getByRole('heading', { name: /^saved for later$/i }).filter({ visible: true })).toBeVisible();
  }

  async openBag() {
    const link = this.page.getByRole('banner').getByRole('link', { name: /view your bag/i });
    await expect(link).toBeVisible();
    await link.click();
    await expect(this.page).toHaveURL(/\/cart(?:\/|\?|$)/);
    await expect(this.page.getByRole('heading', { name: /shopping bag/i })).toBeVisible();
  }

  async openDressesFromWomenMenu() {
    await this.openWomenDressesFromNavigation();
  }

  searchTrigger() {
    return this.page.getByRole('banner').getByRole('search').locator('[data-tau="header_search"]');
  }

  searchInput() {
    return this.page.locator('[data-tau="search_dialog_input"]');
  }

  async restoreSearch() {
    const input = this.searchInput();
    if (!(await input.isVisible())) await this.searchTrigger().click();
    await expect(input, 'Search must reopen visibly after dismissing the country popup').toBeVisible();
    await expect(input, 'Search must remain editable after dismissing the country popup').toBeEditable();
    return input;
  }

  async openSearch() {
    const trigger = this.searchTrigger();
    // The icon can render before the Search widget subscribes to its bus event.
    await expect(this.page.locator('[data-widget="searchBox"]')).toHaveAttribute('data-initialized', '1');
    await expect(trigger).toHaveAttribute('data-initialized', '1');
    await expect(trigger).toBeVisible();
    await trigger.click();
    return this.withOverlayRecovery('country', () => this.restoreSearch(), async () => {
      const input = this.searchInput();
      await expect(input, 'The Search control must open its visible input').toBeVisible();
      await expect(input).toBeEditable();
      return input;
    });
  }

  async searchFor(term) {
    const input = await this.openSearch();
    await this.withOverlayRecovery('country', async () => {
      // Opening a locale modal closes mobile search. Resume through its actual
      // Search control and restore the intended query before Playwright retries.
      await this.restoreSearch();
      await input.fill(term);
    }, async () => {
      await input.fill(term);
      const sourceUrl = this.page.url();
      await Promise.all([
        this.page.waitForRequest(request => {
          const url = new URL(request.url());
          return request.isNavigationRequest() && /\/search\/?$|Search-Show/i.test(url.pathname)
            && url.searchParams.get('q')?.trim() === term.trim();
        }),
        input.press('Enter')
      ]);
      // Search can redirect to a canonical category or a matching product.
      await this.page.waitForURL(url => url.href !== sourceUrl, { waitUntil: 'domcontentloaded' });
    });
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
