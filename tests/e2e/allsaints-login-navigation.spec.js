const { test } = require('../../fixtures/shared-test');
const { HomePage } = require('../../pages/home.page');
const { LoginPage } = require('../../pages/login.page');
const { CreateAccountPage } = require('../../pages/create-account.page');

test('opens registration through the Create Account tab', async ({ page }) => {
  const homePage = new HomePage(page);
  await homePage.goto();
  await homePage.openLogin();
  await new LoginPage(page).openCreateAccount();
  await new CreateAccountPage(page).expectFormVisible();
});
