const { test, expect } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { LoginPage } = require('../../pages/login.page');

test.describe('AllSaints login', () => {
  test.use({ accountRequired: true, autoSignIn: false });

  test('signs in after checking password visibility, remember me, and password recovery', async ({ page, account }) => {
    test.setTimeout(120000);
    const homePage = new HomePage(page);
    const loginPage = new LoginPage(page);
    const email = account.email;
    const password = account.password;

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
    await loginPage.closeDialog(recovery, { name: 'Password recovery' });
    await expect(page.locator('#dwfrm_login_email')).toBeVisible();

    await page.locator('form[name="login-form"]')
      .getByRole('button', { name: /^sign in$/i }).click();
    await loginPage.expectAccountLanding();
    await expect(page.getByRole('heading', { name: /^account overview$/i, level: 1 })).toBeVisible();
    await expect(page.locator('main')).toContainText(email, { ignoreCase: true });
  });
});
