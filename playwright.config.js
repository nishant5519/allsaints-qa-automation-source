const { defineConfig, devices } = require('@playwright/test');
require('dotenv').config();
const { loadAccountPool } = require('./utils/account-pool');
const customerWorkers = process.env.ALLSAINTS_ACCOUNT_POOL_FILE ? loadAccountPool().length : 1;

const baseURL = process.env.BASE_URL || 'https://beta.dev-allsaints.com';

const httpCredentials =
  process.env.BASIC_AUTH_USERNAME && process.env.BASIC_AUTH_PASSWORD
    ? {
        username: process.env.BASIC_AUTH_USERNAME,
        password: process.env.BASIC_AUTH_PASSWORD,
        origin: new URL(baseURL).origin
      }
    : undefined;

module.exports = defineConfig({
  globalSetup: require.resolve('./global-setup'),
  testDir: './tests/e2e',
  grepInvert: /@destructive/,
  timeout: 90000,
  expect: {
    timeout: 10000
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  reporter: [['html'], ['list']],
  use: {
    baseURL,
    httpCredentials,
    trace: process.env.CI ? 'on-first-retry' : 'off',
    screenshot: 'only-on-failure',
    video: process.env.ALLSAINTS_VIDEO === '1' ? 'retain-on-failure' : 'off',
    viewport: {
      width: 1440,
      height: 900
    },
    actionTimeout: 15000,
    navigationTimeout: 30000
  },
  projects: [
    {
      // Fixtures queue account access; reader failures never skip this project.
      testMatch: [
        '**/allsaints-login.spec.js',
        '**/allsaints-account.spec.js',
        '**/allsaints-wishlist.spec.js',
        '**/allsaints-checkout-page-validation.spec.js',
        '**/allsaints-payment-full-journey.spec.js'
      ],
      workers: customerWorkers,
      fullyParallel: customerWorkers > 1,
      use: { ...devices['Desktop Chrome'], poolAccount: true }
    },
    {
      testMatch: [
        '**/allsaints-home.spec.js',
        '**/allsaints-login-navigation.spec.js',
        '**/allsaints-navigation.spec.js',
        '**/allsaints-search.spec.js',
        '**/allsaints-product-listing.spec.js',
        '**/allsaints-product-detail.spec.js',
        '**/allsaints-cart-page.spec.js'
      ],
      fullyParallel: true,
      use: { ...devices['Desktop Chrome'] }
    },
    {
      testMatch: '**/allsaints-account-readonly.spec.js',
      fullyParallel: true,
      use: { ...devices['Desktop Chrome'], accountAccess: 'read' }
    },
    {
      testMatch: '**/allsaints-create-account.spec.js',
      workers: 1,
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'] }
    }
  ]
});
