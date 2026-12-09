const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/unit',
  testMatch: ['account-isolation.spec.js', 'storefront-auth.spec.js', 'order-safety.spec.js'],
  outputDir: './test-results/unit',
  workers: 1,
  timeout: 10000,
  expect: { timeout: 3000 },
  reporter: 'list'
});
