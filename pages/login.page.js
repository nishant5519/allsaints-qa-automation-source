const { expect } = require('@playwright/test');
const { withCustomerSignIn } = require('../utils/sign-in-lease');
const { BasePage } = require('./base.page');

class LoginPage extends BasePage {
  async expectSignInFormVisible() {
    await this.ensureLoginFormVisible();
    await expect(this.page.locator('#dwfrm_login_email')).toBeVisible();
    await expect(this.page.locator('#dwfrm_login_password')).toBeVisible();
    await expect(this.page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
  }

  async openCreateAccount() {
    await expect(this.page.locator('[data-widget="tabs"]')).toHaveAttribute('data-initialized', '1');
    const createAccount = this.page.getByRole('tab', { name: /create an account/i });
    await expect(createAccount).toBeVisible();
    await expect(createAccount).toHaveAttribute('data-initialized', '1');
    await createAccount.click();
    await expect(this.page.getByRole('tabpanel', { name: /create an account/i })).toBeVisible();
  }

  async ensureSignedIn(email, password, { readOnly = false } = {}) {
    await this.page.goto('/account/', { waitUntil: 'domcontentloaded' });
    await expect(this.page).toHaveURL(/\/(?:account|login)(?:\/|\?|#|$)/i);
    if (/\/login(?:\/|\?|#|$)/i.test(this.page.url())) {
      await this.signIn(email, password);
    } else {
      await this.expectAccountLanding();
      const actual = await this.customerEmail();
      if (actual.toLowerCase() !== email.toLowerCase()) {
        if (readOnly) throw new Error('Read-only setup found a different customer; refusing to sign out or replace that session.');
        await this.signOut();
        await this.signIn(email, password);
      }
    }
    await this.expectSignedInAs(email);
  }

  async signIn(email, password) {
    await withCustomerSignIn({ email, password }, this.page.url(), async () => {
      const response = await this.submitCredentials(email, password);
      if (!response.ok()) {
        const id = response.headers()['x-dw-request-base-id'];
        const correlation = id && /^[A-Za-z0-9_-]{1,100}$/.test(id) ? ` Request ID: ${id}.` : '';
        throw new Error(`The storefront sign-in endpoint returned HTTP ${response.status()}.${correlation} No login retry was attempted.`);
      }
      await this.expectAccountLanding();
      await this.expectSignedInAs(email);
    });
  }

  async customerEmail() {
    const details = this.page.getByRole('region', { name: /^my details$/i });
    await expect(details).toBeVisible();
    await expect(details, 'The account must finish rendering its customer email')
      .toContainText(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const text = await details.innerText();
    const email = text.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
    if (!email) throw new Error('The account overview must identify the signed-in customer email.');
    return email;
  }

  async expectSignedInAs(email) {
    await expect.poll(() => this.customerEmail(), {
      message: 'The signed-in customer must match the configured test account'
    }).toMatch(new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
  }

  async signOut() {
    const signOut = this.page.getByRole('link', { name: /sign out|log out/i }).first().or(
      this.page.getByRole('button', { name: /sign out|log out/i }).first()
    ).or(
      this.page.locator('a[href*="logout" i], [data-tau*="logout" i], [data-tau*="signout" i]').first()
    );

    await expect(signOut).toBeVisible({ timeout: 15000 });
    await signOut.click();
    await expect(this.page).toHaveURL(/\/login|\/account/i, { timeout: 30000 });
  }

  async signInExpectFailure(email, password) {
    await this.submitCredentials(email, password);
    await expect(this.page.getByText(/sorry, your details do not match/i)).toBeVisible({ timeout: 15000 });
  }

  async submitWithoutPassword(email) {
    await this.ensureLoginFormVisible();
    await this.page.locator('#dwfrm_login_email').fill(email);
    await this.page.locator('#dwfrm_login_password').fill('');
    await this.page.locator('form[name="login-form"]').getByRole('button', { name: /^sign in$/i }).click();
  }

  async expectMissingPasswordValidation() {
    const passwordInput = this.page.locator('#dwfrm_login_password');

    await expect(passwordInput).toBeVisible({ timeout: 15000 });
    await expect(passwordInput).toHaveClass(/m-invalid/, { timeout: 15000 });
    await expect(this.page).toHaveURL(/\/login/i);
  }

  async submitCredentials(email, password) {
    await this.ensureLoginFormVisible();
    const form = this.page.locator('form[name="login-form"]');
    const action = new URL(await form.getAttribute('action'), this.page.url());
    if (action.origin !== new URL(this.page.url()).origin) throw new Error('The sign-in form must submit to the current storefront.');
    await this.page.locator('#dwfrm_login_email').fill(email);
    await this.page.locator('#dwfrm_login_password').fill(password);
    const [response] = await Promise.all([
      this.page.waitForResponse(response => {
        const url = new URL(response.url());
        return response.request().method() === 'POST' && url.origin === action.origin && url.pathname === action.pathname;
      }),
      form.getByRole('button', { name: /^sign in$/i }).click()
    ]);
    return response;
  }

  async expectAccountLanding() {
    const rejected = this.page.getByRole('alert').filter({
      hasText: /email and password is not correct|not registered|details do not match/i
    });
    await expect.poll(async () => {
      if (await rejected.isVisible()) {
        throw new Error('Sign-in rejected by the storefront. Verify the configured test credentials belong to the current country storefront: ' + new URL(this.page.url()).pathname);
      }
      const technicalError = this.page.getByRole('alert').filter({
        hasText: /for technical reasons|request could not be handled|temporarily unavailable/i
      });
      if (await technicalError.isVisible()) {
        throw new Error('The storefront returned a technical error during sign-in; no account assertions have run.');
      }
      await this.expectStorefrontAccessible();
      return /\/account(?:\/|\?)/i.test(this.page.url());
    }, { timeout: 30000, message: 'Sign-in must reach the authenticated account page' }).toBe(true);
    await expect(this.page.getByRole('heading', { name: /account overview|account dashboard/i })).toBeVisible();
  }

  async ensureLoginFormVisible() {
    await expect(this.page.locator('form[name="login-form"][data-widget="loginForm"]'),
      'The login form must initialize before credentials are entered').toHaveAttribute('data-initialized', '1', { timeout: 15000 });
    await expect(this.page.locator('#dwfrm_login_email'),
      'The sign-in action must open the login form').toBeVisible({ timeout: 15000 });
  }
}

module.exports = { LoginPage };
