const { expect } = require('@playwright/test');
const { BasePage } = require('./base.page');

class CreateAccountPage extends BasePage {
  constructor(page) {
    super(page);
    this.accountPanel = page.getByRole('tabpanel', { name: /create an account/i });
    this.registrationForm = this.accountPanel.locator('form[name="registration-form"], form[id*="registration" i]').first();
    this.firstName = this.accountPanel.getByRole('textbox', { name: /first name/i }).first();
    this.lastName = this.accountPanel.getByRole('textbox', { name: /last name/i }).first();
    this.email = this.accountPanel.getByRole('textbox', { name: /^email\*?$/i }).first();
    this.confirmEmail = this.accountPanel.getByRole('textbox', { name: /confirm email/i }).first();
    this.password = this.accountPanel.locator('#dwfrm_profile_login_password');
    this.confirmPassword = this.accountPanel.locator('#dwfrm_profile_login_passwordconfirm');
    this.createButton = this.registrationForm.getByRole('button', { name: /create an account/i }).first().or(
      this.accountPanel.getByRole('button', { name: /create an account/i }).first()
    );
  }

  async expectFormVisible() {
    await this.handleLoginEntryPopups();
    await expect(this.accountPanel).toBeVisible();
    await expect(this.firstName).toBeVisible();
    await expect(this.lastName).toBeVisible();
    await expect(this.email).toBeVisible();
    await expect(this.confirmEmail).toBeVisible();
    await expect(this.password).toBeVisible();
    await expect(this.confirmPassword).toBeVisible();
    await expect(this.createButton).toBeVisible();
  }

  async fillForm({ firstName, lastName, email, password }) {
    await this.expectFormVisible();
    await this.firstName.fill(firstName);
    await this.lastName.fill(lastName);
    await this.email.fill(email);
    await this.confirmEmail.fill(email);
    await this.password.fill(password);
    await this.confirmPassword.fill(password);
  }

  async submitForm() {
    await expect(this.createButton).toBeEnabled();
    await this.createButton.click();
  }

  async expectAccountCreated() {
    await this.page.waitForURL(/\/account(?:\/|\?|$)/i, { timeout: 30000 }).catch(() => undefined);
    const accountHeading = this.page.getByRole('heading', { name: /account dashboard|my account|welcome/i }).first();
    const accountUrl = /\/account(?:\/|\?|$)/i.test(this.page.url());
    if (!accountUrl) await expect(accountHeading).toBeVisible({ timeout: 15000 });
  }
}

module.exports = { CreateAccountPage };
