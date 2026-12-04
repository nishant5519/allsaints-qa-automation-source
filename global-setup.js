const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { HomePage } = require('./pages/home.page');
require('dotenv').config();

const consentStatePath = path.join(process.cwd(), 'test-results', '.auth', 'consent.json');

module.exports = async (config) => {
  fs.mkdirSync(path.dirname(consentStatePath), { recursive: true });
  const projectUse = config.projects?.[0]?.use || {};
  const browser = await chromium.launch();
  const context = await browser.newContext({
    baseURL: projectUse.baseURL || process.env.BASE_URL || 'https://beta.dev-allsaints.com',
    httpCredentials: projectUse.httpCredentials
  });
  const page = await context.newPage();
  const homePage = new HomePage(page);
  homePage.preferredCountry = 'United Kingdom';

  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await homePage.selectUnitedKingdom();
  await homePage.handleEntryPopups();
  await homePage.acceptCookiesIfVisible();
  await homePage.confirmCountryIfVisible({ timeout: 15000 });
  await homePage.acceptCookiesIfVisible();
  await homePage.closeFirstOrderPopupIfVisible();
  // Consent and locale cookies can be written asynchronously by the
  // storefront/Global-e integrations. Reload once so the saved state is
  // captured from a settled session rather than the initial modal response.
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await homePage.acceptCookiesIfVisible();
  await homePage.confirmCountryIfVisible({ timeout: 5000 });
  await homePage.acceptCookiesIfVisible();
  await page.waitForTimeout(1000);

  // The storefront sometimes rewrites this flag to `false` while closing the
  // locale modal. Persist the completed consent decision for every new test
  // context so the modal is not shown again.
  const baseUrl = new URL(projectUse.baseURL || process.env.BASE_URL || 'https://beta.dev-allsaints.com');
  await context.addCookies([
    { name: 'welcomeMatCookie', value: 'true', domain: baseUrl.hostname, path: '/' }
  ]);

  await context.storageState({ path: consentStatePath });
  await browser.close();
};
