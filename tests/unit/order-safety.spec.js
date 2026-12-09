const { test, expect } = require('@playwright/test');
const { assertOrderPlacementAllowed } = require('../../utils/order-safety');
const { CheckoutPage } = require('../../pages/checkout.page');

const staging = 'https://beta.staging-allsaints.com';
const dev = 'https://beta.dev-allsaints.com';
let original;
test.beforeEach(() => {
  original = { BASE_URL: process.env.BASE_URL, ALLOW_PLACE_ORDER: process.env.ALLOW_PLACE_ORDER };
  delete process.env.ALLOW_PLACE_ORDER;
  process.env.BASE_URL = staging;
});
test.afterEach(() => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('order placement is disabled unless the flag is exactly true', () => {
  for (const flag of [undefined, '', 'false', '1', 'TRUE', true]) {
    expect(() => assertOrderPlacementAllowed(staging + '/checkout/', {
      baseURL: staging, allowPlaceOrder: flag
    })).toThrow(/ALLOW_PLACE_ORDER=true/);
  }
});

test('explicit permission accepts only matching approved HTTPS origins', () => {
  for (const baseURL of [staging, dev]) {
    expect(() => assertOrderPlacementAllowed(baseURL + '/checkout/?step=payment', {
      baseURL, allowPlaceOrder: 'true'
    })).not.toThrow();
  }
});

test('production, lookalike domains, embedded credentials and insecure URLs are rejected', () => {
  for (const url of [
    'https://www.allsaints.com/checkout/', 'https://allsaints.com/checkout/',
    'https://beta.staging-allsaints.com.evil.invalid/checkout/',
    'https://www.allsaints.com/?next=https://beta.staging-allsaints.com',
    'https://beta.staging-allsaints.com@www.allsaints.com/checkout/',
    'https://user:password@beta.staging-allsaints.com/checkout/',
    'http://beta.staging-allsaints.com/checkout/',
    'https://beta.staging-allsaints.com:8443/checkout/', 'not-a-url'
  ]) {
    expect(() => assertOrderPlacementAllowed(url, { baseURL: staging, allowPlaceOrder: 'true' })).toThrow();
    expect(() => assertOrderPlacementAllowed(staging, { baseURL: url, allowPlaceOrder: 'true' })).toThrow();
  }
});

test('redirecting to a different approved environment is also rejected', () => {
  expect(() => assertOrderPlacementAllowed(dev + '/checkout/', {
    baseURL: staging, allowPlaceOrder: 'true'
  })).toThrow(/differs from BASE_URL/);
});

test('both payment paths refuse to touch payment fields without permission', async () => {
  const checkout = new CheckoutPage({ url: () => staging + '/checkout/' });
  for (const preferNewCard of [true, false]) {
    await expect(checkout.payWithSavedVisa('fake', {}, { preferNewCard }))
      .rejects.toThrow(/ALLOW_PLACE_ORDER=true/);
  }
});

test('submission rechecks the flag and current URL immediately before the click', async () => {
  let currentURL = staging + '/checkout/';
  let clicks = 0;
  const checkout = new CheckoutPage({ url: () => currentURL });
  const button = { click: async () => { clicks += 1; } };
  process.env.ALLOW_PLACE_ORDER = 'true';
  currentURL = 'https://www.allsaints.com/checkout/';
  await expect(checkout.submitOrder(button)).rejects.toThrow(/approved HTTPS staging origins/);
  currentURL = staging + '/checkout/';
  process.env.ALLOW_PLACE_ORDER = 'false';
  await expect(checkout.submitOrder(button)).rejects.toThrow(/ALLOW_PLACE_ORDER=true/);
  expect(clicks).toBe(0);
  process.env.ALLOW_PLACE_ORDER = 'true';
  await checkout.submitOrder(button);
  expect(clicks).toBe(1); // Local fake button; no browser or order request.
});
