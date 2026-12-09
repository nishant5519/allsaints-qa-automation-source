const fs = require('fs');
const path = require('path');
const { chromium, expect } = require('@playwright/test');
const { HomePage } = require('./pages/home.page');
const { consentOnlyState } = require('./utils/session-state');
const { configureStorefrontContext } = require('./utils/storefront-context');
const { createConsentState } = require('./utils/consent-state');
require('dotenv').config();

const consentStatePath = path.join(process.cwd(), 'test-results', '.auth', 'consent.json');

module.exports = async (config) => {
  fs.mkdirSync(path.dirname(consentStatePath), { recursive: true });
  const projectUse = config.projects?.[0]?.use || {};
  const browser = await chromium.launch();
  let context;
  try {
    const baseURL = projectUse.baseURL || process.env.BASE_URL || 'https://beta.dev-allsaints.com';
    context = await browser.newContext({
      baseURL,
      storageState: createConsentState(baseURL),
      httpCredentials: projectUse.httpCredentials
    });
    await configureStorefrontContext(context, baseURL, projectUse.httpCredentials);
    const page = await context.newPage();
    const homePage = new HomePage(page);
    homePage.preferredCountry = 'United Kingdom';
    await homePage.registerOverlayHandlers();
    await homePage.withOverlayHandlerPaused('cookies', async () => {
      await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await expect.poll(() => page.evaluate(() => typeof window.OneTrust?.GetDomainData === 'function'), {
        timeout: 15000, message: 'OneTrust must initialize to validate seeded consent'
      }).toBe(true);
      await expect.poll(() => page.evaluate(() =>
        (window.OnetrustActiveGroups || '').split(',').filter(Boolean)), {
        timeout: 15000, message: 'OneTrust must apply the seeded consent categories'
      }).toEqual(expect.arrayContaining(['C0001', 'C0002', 'C0003', 'C0004']));
      await expect(homePage.cookieButton(), 'Seeded consent must suppress the banner without a UI click').toBeHidden();
    });
    await homePage.selectUnitedKingdom();
    await expect(page.getByRole('banner')).toBeVisible();
    await expect.poll(async () => {
      const cookies = await context.cookies();
      return cookies.filter(cookie => cookie.value).map(cookie => cookie.name);
    }, { timeout: 15000, message: 'Consent and locale must be persisted before saving browser state' }).toEqual(expect.arrayContaining(['OptanonConsent', 'OptanonAlertBoxClosed', 'GlobalE_Data']));
    const temporaryStatePath = `${consentStatePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryStatePath, JSON.stringify(consentOnlyState(await context.storageState())), { mode: 0o600 });
    fs.renameSync(temporaryStatePath, consentStatePath);
  } finally {
    if (context) await context.unrouteAll({ behavior: 'wait' });
    await browser.close();
  }
};
