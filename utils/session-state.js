const fs = require('fs');
const CONSENT_COOKIES = new Set(['OptanonConsent', 'OptanonAlertBoxClosed', 'welcomeMatCookie', 'GlobalE_Data']);

function consentOnlyState(storageState) {
  const state = typeof storageState === 'string'
    ? JSON.parse(fs.readFileSync(storageState, 'utf8'))
    : storageState;
  return {
    cookies: (state?.cookies || []).filter(cookie => CONSENT_COOKIES.has(cookie.name)),
    origins: []
  };
}

module.exports = { consentOnlyState };
