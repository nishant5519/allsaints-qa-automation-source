const { test, expect } = require('../../fixtures/shared-test');
const { randomUUID } = require('crypto');
const { HomePage } = require('../../pages/home.page');
const { LoginPage } = require('../../pages/login.page');
const { CreateAccountPage } = require('../../pages/create-account.page');

test.describe('AllSaints create account', () => {
  test('opens registration, creates an account with marketing opt-in, and verifies sign-in', { tag: '@destructive' }, async ({ page }) => {
    test.setTimeout(180000);
    const homePage = new HomePage(page);
    const loginPage = new LoginPage(page);
    const createAccountPage = new CreateAccountPage(page);

    // Start on Sign in, then open Create Account once and keep the shopper on
    // the registration page for all form and content checks.
    await homePage.goto();
    await homePage.openLogin();
    await loginPage.openCreateAccount();
    await createAccountPage.expectFormVisible();

    await expect(createAccountPage.accountPanel).toContainText(/speedy checkout/i);
    await expect(createAccountPage.accountPanel).toContainText(/delivery tracking/i);
    await expect(createAccountPage.accountPanel).toContainText(/order history/i);
    await expect(createAccountPage.accountPanel).toContainText(/save and share your wishlist/i);
    await expect(page.getByRole('button', { name: /^continue with google$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^continue with apple$/i })).toBeVisible();

    const email = process.env.ALLSAINTS_NEW_ACCOUNT_EMAIL || `pw-${randomUUID().replace(/-/g, '')}@example.com`;
    const password = 'AllsaintsTest!2026';
    await createAccountPage.fillForm({
      firstName: 'Playwright',
      lastName: 'Test User',
      email,
      password
    });

    const marketingOptIn = createAccountPage.accountPanel.getByRole('checkbox', {
      name: /latest collections|sales/i
    });
    await marketingOptIn.check();
    await expect(marketingOptIn).toBeChecked();

    await createAccountPage.submitForm();
    await createAccountPage.expectAccountCreated();
    await expect(page.getByRole('navigation', { name: 'Account menu' })).toBeVisible();

    // Verify the new credentials by signing out and back in once.
    await loginPage.signOut();
    await loginPage.signIn(email, password);
    await expect(page.getByRole('heading', { name: /account overview|account dashboard/i })).toBeVisible();
  });
});
