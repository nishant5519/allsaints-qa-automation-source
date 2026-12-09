const { defineConfig } = require('@playwright/test');
const storefront = require('./playwright.config');

// Explicit opt-in: only account creation and order submission, without retries.
module.exports = defineConfig({
  ...storefront,
  grepInvert: undefined,
  grep: /@destructive/,
  workers: 1,
  retries: 0
});
