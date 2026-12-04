const path = require('path');
const base = require('@playwright/test');
const consentNames = new Set(['OptanonConsent', 'OptanonAlertBoxClosed', 'welcomeMatCookie', 'GlobalE_Data']);

function cookieKey(cookie) {
  return `${cookie.domain}|${cookie.path}|${cookie.name}`;
}

function mode(value) {
  return typeof value === 'object' ? value.mode : value;
}

const test = base.test.extend({
  testSession: [async ({ browser }, use, workerInfo) => {
    const options = workerInfo.project.use;
    const contextOptions = { ...options.contextOptions };
    for (const key of [
      'baseURL', 'httpCredentials', 'storageState', 'viewport', 'locale',
      'timezoneId', 'userAgent', 'isMobile', 'hasTouch', 'deviceScaleFactor',
      'ignoreHTTPSErrors', 'colorScheme', 'permissions', 'extraHTTPHeaders'
    ]) {
      if (options[key] !== undefined) contextOptions[key] = options[key];
    }
    if (options.video && mode(options.video) !== 'off') {
      contextOptions.recordVideo = {
        dir: path.join(workerInfo.project.outputDir, 'session-videos', `worker-${workerInfo.workerIndex}`)
      };
    }
    const context = await browser.newContext(contextOptions);
    try {
      // Global setup already confirmed the locale. Reapply that welcome-mat
      // decision before storefront scripts execute on each navigation; the
      // integration can otherwise reset this session cookie while rendering.
      const initialCookies = await context.cookies();
      if (initialCookies.some(cookie => cookie.name === 'welcomeMatCookie' && cookie.value === 'true')) {
        const ukLocale = initialCookies.some(cookie => {
          if (cookie.name !== 'GlobalE_Data') return false;
          try {
            const locale = JSON.parse(decodeURIComponent(cookie.value));
            return locale.countryISO === 'GB' && locale.currencyCode === 'GBP';
          } catch { return false; }
        });
        await context.addInitScript(({ suppress }) => {
          document.cookie = 'welcomeMatCookie=true; Path=/; SameSite=Lax; Secure';
          if (!suppress || /^\/us(?:\/|$)/i.test(location.pathname)) return;
          const install = () => {
            const style = document.createElement('style');
            style.id = 'pw-confirmed-country';
            style.textContent = '.m-country_selector { display:none !important; pointer-events:none !important; }';
            document.documentElement.appendChild(style);
          };
          if (document.documentElement) install();
          else document.addEventListener('DOMContentLoaded', install, { once: true });
        }, { suppress: ukLocale && process.env.TEST_COUNTRY_POPUP !== 'true' });
      }
      const page = await context.newPage();
      const consent = new Map((await context.cookies()).filter(cookie => consentNames.has(cookie.name))
        .map(cookie => [cookieKey(cookie), cookie]));
      await use({ context, page, consent });
    } finally {
      await context.close();
    }
  }, { scope: 'test' }],

  context: async ({ testSession }, use) => {
    await use(testSession.context);
  },

  page: async ({ testSession, viewport, actionTimeout, navigationTimeout }, use) => {
    const { page, context, consent } = testSession;
    if (viewport) await page.setViewportSize(viewport);
    page.setDefaultTimeout(actionTimeout ?? 30000);
    page.setDefaultNavigationTimeout(navigationTimeout ?? 60000);
    // Playwright records configured screenshots and per-test trace chunks for
    // existing contexts automatically, including this worker-scoped context.
    const current = new Map((await context.cookies()).map(cookie => [cookieKey(cookie), cookie]));
    // Restore deleted consent only. Do not overwrite a newer locale chosen by
    // the storefront with the previous test's cached country/currency value.
    const missingConsent = [...consent.values()].filter(cookie => !current.has(cookieKey(cookie)));
    if (missingConsent.length) await context.addCookies(missingConsent);
    try {
      await use(page);
    } finally {
      if (!page.isClosed()) {
        for (const cookie of await context.cookies()) {
          if (!consentNames.has(cookie.name)) continue;
          if (cookie.name === 'welcomeMatCookie' && cookie.value !== 'true') continue;
          consent.set(cookieKey(cookie), cookie);
        }
      }
    }
  }
});

module.exports = { test, expect: base.expect };
