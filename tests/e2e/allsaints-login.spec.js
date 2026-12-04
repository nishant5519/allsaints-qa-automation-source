const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { LoginPage } = require('../../pages/login.page');
const { getRequiredEnv } = require('../../utils/env');

test.describe('AllSaints login', () => {
  test('signs in after checking password visibility, remember me, and password recovery', async ({ page }) => {
    test.setTimeout(120000);
    const homePage = new HomePage(page);
    const loginPage = new LoginPage(page);
    const email = getRequiredEnv('ALLSAINTS_EMAIL');
    const password = getRequiredEnv('ALLSAINTS_PASSWORD');

    // Visit Sign in once and keep all sign-in checks on this page.
    await homePage.goto();
    await homePage.openLogin();
    await loginPage.expectSignInFormVisible();

    const emailInput = page.locator('#dwfrm_login_email');
    const passwordInput = page.locator('#dwfrm_login_password');
    await emailInput.fill(email);
    await passwordInput.fill(password);

    const createAccount = page.getByRole('tab', { name: /create an account/i }).first().or(
      page.getByRole('link', { name: /create an account/i }).first()
    ).or(page.locator('a[href*="register" i], a[href*="create" i]').first());
    await expect(createAccount).toBeVisible();

    const showPassword = page.getByRole('button', { name: /^show$/i }).or(
      page.getByText(/^show$/i)
    ).first();
    await expect(showPassword).toBeVisible();
    await showPassword.click();
    await expect(passwordInput).toHaveAttribute('type', 'text');
    await expect(passwordInput).toHaveValue(password);

    const rememberMe = page.getByRole('checkbox', { name: /remember me/i });
    await rememberMe.check();
    await expect(rememberMe).toBeChecked();

    await page.getByRole('button', { name: /forgot your password/i }).click();
    const recovery = page.getByRole('dialog').filter({ hasText: /reset|recover|forgot/i }).last();
    await expect(recovery).toBeVisible();
    await expect(recovery.locator('input[type="email"]')).toBeVisible();
    const closeRecovery = recovery.getByRole('button', { name: /close|cancel/i }).first().or(
      recovery.locator('[aria-label*="close" i], .b-dialog-close, .b-dialog_close').first()
    ).first();
    if (await closeRecovery.isVisible({ timeout: 1500 }).catch(() => false)) {
      await closeRecovery.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await expect(recovery).toBeHidden();
    await expect(page.locator('#dwfrm_login_email')).toBeVisible();

    await page.locator('form[name="login-form"]')
      .getByRole('button', { name: /^sign in$/i }).click();
    await loginPage.expectAccountLanding();
    await expect(page.getByRole('heading', { name: /^account overview$/i, level: 1 })).toBeVisible();
    await expect(page.locator('main')).toContainText(email, { ignoreCase: true });
  });
});
