const { defineConfig, devices } = require('@playwright/test');
require('dotenv').config();

const httpCredentials =
  process.env.BASIC_AUTH_USERNAME && process.env.BASIC_AUTH_PASSWORD
    ? {
        username: process.env.BASIC_AUTH_USERNAME,
        password: process.env.BASIC_AUTH_PASSWORD
      }
    : undefined;

module.exports = defineConfig({
  globalSetup: require.resolve('./global-setup'),
  testDir: './tests',
  timeout: 120000,
  expect: {
    timeout: 15000
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['html'], ['list']],
  use: {
    baseURL: process.env.BASE_URL || 'https://beta.dev-allsaints.com',
    httpCredentials,
    storageState: process.env.ALLSAINTS_STORAGE_STATE || 'test-results/.auth/consent.json',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    viewport: {
      width: 1440,
      height: 900
    },
    actionTimeout: 30000,
    navigationTimeout: 60000
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ]
});
