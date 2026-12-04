const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');
const signedInCustomers = new WeakMap();

class LoginPage extends BasePage {
  async expectSignInFormVisible() {
    await this.handleLoginEntryPopups();
    await this.ensureLoginFormVisible();
    await expect(this.page.locator('#dwfrm_login_email')).toBeVisible();
    await expect(this.page.locator('#dwfrm_login_password')).toBeVisible();
    await expect(this.page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
  }

  async openCreateAccount() {
    await this.handleLoginEntryPopups();
    await this.waitForCountryOverlayToClear();
    const expectRegistrationReady = async () => {
      await expect(this.page.locator('[data-widget="tabs"]')).toHaveAttribute('data-initialized', '1', { timeout: 20000 });
      await expect(this.page.locator('#button-register')).toHaveAttribute('data-initialized', '1', { timeout: 10000 });
    };
    try {
      await expectRegistrationReady();
    } catch (error) {
      await this.expectStorefrontAccessible();
      await this.page.reload({ waitUntil: 'domcontentloaded' });
      await this.handleLoginEntryPopups();
      await expectRegistrationReady();
    }
    const createAccount = this.page.getByRole('tab', { name: /create an account/i }).first().or(
      this.page.getByRole('link', { name: /create an account/i }).first()
    ).or(
      this.page.locator('a[href*="register" i], a[href*="create" i]').first()
    );

    if (await createAccount.isVisible({ timeout: 5000 }).catch(() => false)) {
      await createAccount.click();
    } else {
      await this.page.goto('/login/#register', { waitUntil: 'domcontentloaded' });
    }
    await this.handleLoginEntryPopups();
    const panel = this.page.getByRole('tabpanel', { name: /create an account/i });
    try {
      await expect(panel).toBeVisible({ timeout: 5000 });
    } catch (error) {
      await this.expectStorefrontAccessible();
      if (!(await panel.isVisible())) {
        const tab = this.page.getByRole('tab', { name: /create an account/i });
        await expect(tab).toBeVisible();
        await tab.click();
      }
      await expect(panel).toBeVisible({ timeout: 15000 });
    }
  }

  async ensureSignedIn(email, password) {
    const context = this.page.context();
    // Reuse confirmed authentication unless the storefront redirects to login.
    if (signedInCustomers.get(context) === email.toLowerCase()
      && !/\/login(?:\/|\?|#|$)/i.test(this.page.url())) return;
    await this.page.goto('/account/', { waitUntil: 'domcontentloaded' });
    await this.handleEntryPopups();
    await expect(this.page).toHaveURL(/\/(?:account|login)(?:\/|\?|#|$)/i);
    if (/\/login(?:\/|\?|#|$)/i.test(this.page.url())) {
      await this.signIn(email, password);
    } else {
      await this.expectAccountLanding();
    }
    signedInCustomers.set(context, email.toLowerCase());
  }

  async signIn(email, password) {
    signedInCustomers.delete(this.page.context());
    await this.submitCredentials(email, password);
    await this.expectAccountLanding();
    signedInCustomers.set(this.page.context(), email.toLowerCase());
  }

  async signOut() {
    signedInCustomers.delete(this.page.context());
    const signOut = this.page.getByRole('link', { name: /sign out|log out/i }).first().or(
      this.page.getByRole('button', { name: /sign out|log out/i }).first()
    ).or(
      this.page.locator('a[href*="logout" i], [data-tau*="logout" i], [data-tau*="signout" i]').first()
    );

    await expect(signOut).toBeVisible({ timeout: 15000 });
    await signOut.click({ force: true });
    await expect(this.page).toHaveURL(/\/login|\/account/i, { timeout: 30000 });
  }

  async signInExpectFailure(email, password) {
    await this.submitCredentials(email, password);
    await expect(this.page.getByText(/sorry, your details do not match/i)).toBeVisible({ timeout: 15000 });
  }

  async submitWithoutPassword(email) {
    await this.handleLoginEntryPopups();
    await this.waitForCountryOverlayToClear();
    await this.ensureLoginFormVisible();
    await this.page.locator('#dwfrm_login_email').fill(email);
    await this.page.locator('#dwfrm_login_password').fill('');
    await this.waitForCountryOverlayToClear();
    await this.acceptCookiesIfVisible();
    await this.page.locator('form[name="login-form"]').getByRole('button', { name: /^sign in$/i }).click();
  }

  async expectMissingPasswordValidation() {
    const passwordInput = this.page.locator('#dwfrm_login_password');

    await expect(passwordInput).toBeVisible({ timeout: 15000 });
    await expect(passwordInput).toHaveClass(/m-invalid/, { timeout: 15000 });
    await expect(this.page).toHaveURL(/\/login/i);
  }

  async submitCredentials(email, password) {
    await this.handleLoginEntryPopups();
    await this.waitForCountryOverlayToClear();
    await this.ensureLoginFormVisible();
    if (this.preferredCountry === 'United Kingdom') {
      await this.selectUnitedKingdom();
      await this.ensureLoginFormVisible();
      await expect(this.page).not.toHaveURL(/\/us(?:\/|$)/i);
    }
    await this.page.locator('#dwfrm_login_email').fill(email);
    await this.page.locator('#dwfrm_login_password').fill(password);
    await this.waitForCountryOverlayToClear();
    await this.acceptCookiesIfVisible();
    await this.page.locator('form[name="login-form"]').getByRole('button', { name: /^sign in$/i }).click();
  }

  async expectAccountLanding() {
    const rejected = this.page.getByRole('alert').filter({
      hasText: /email and password is not correct|not registered|details do not match/i
    });
    await expect.poll(async () => {
      if (await rejected.isVisible()) {
        throw new Error('Sign-in rejected by the storefront. Verify the configured test credentials belong to the current country storefront: ' + new URL(this.page.url()).pathname);
      }
      await this.expectStorefrontAccessible();
      return /\/account(?:\/|\?)/i.test(this.page.url());
    }, { timeout: 30000, message: 'Sign-in must reach the authenticated account page' }).toBe(true);
    await expect(this.page.getByRole('heading', { name: /account overview|account dashboard/i })).toBeVisible();
  }

  async ensureLoginFormVisible() {
    const emailInput = this.page.locator('#dwfrm_login_email');

    if (await emailInput.isVisible({ timeout: 5000 }).catch(() => false)) {
      return;
    }

    await this.page.goto('/login/#login', { waitUntil: 'domcontentloaded' }).catch(async (error) => {
      if (!String(error.message).includes('ERR_ABORTED')) {
        throw error;
      }
    });
    await this.handleLoginEntryPopups();
    await expect(emailInput).toBeVisible({ timeout: 15000 });
  }
}

module.exports = {
  LoginPage
};
