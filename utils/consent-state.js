const { randomUUID } = require('crypto');

// OneTrust policy version and categories verified on the UK staging storefront.
// Keep this version aligned with the site's published consent policy.
function createConsentState(baseURL) {
  const now = new Date();
  const url = new URL(baseURL);
  const values = {
    isGpcEnabled: '0', datestamp: now.toString(),
    version: process.env.ALLSAINTS_CONSENT_VERSION || '202602.1.0',
    browserGpcFlag: '0', isIABGlobal: 'false', hosts: '', consentId: randomUUID(),
    interactionCount: '1', isAnonUser: '1', prevHadToken: '0',
    landingPath: 'NotLandingPage', groups: 'C0001:1,C0003:1,C0002:1,C0004:1', intType: '1'
  };
  return {
    cookies: [
      { name: 'OptanonConsent', value: new URLSearchParams(values).toString() },
      { name: 'OptanonAlertBoxClosed', value: now.toISOString() }
    ].map(cookie => ({ ...cookie, domain: url.hostname, path: '/',
      expires: Math.floor(now.getTime() / 1000) + 180 * 24 * 60 * 60,
      httpOnly: false, secure: url.protocol === 'https:', sameSite: 'Lax' })),
    origins: []
  };
}

module.exports = { createConsentState };
