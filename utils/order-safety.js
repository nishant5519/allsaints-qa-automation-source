// Exact HTTPS origins only. Never infer safety from words such as "beta" in a URL.
const ORDER_TEST_ORIGINS = new Set([
  'https://beta.staging-allsaints.com',
  'https://beta.dev-allsaints.com'
]);

function approvedOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Order placement requires a valid approved staging URL.'); }
  if (url.username || url.password || !ORDER_TEST_ORIGINS.has(url.origin)) {
    throw new Error('Order placement is blocked outside the approved HTTPS staging origins.');
  }
  return url.origin;
}

function assertOrderPlacementAllowed(currentURL, {
  baseURL = process.env.BASE_URL || 'https://beta.dev-allsaints.com',
  allowPlaceOrder = process.env.ALLOW_PLACE_ORDER
} = {}) {
  if (allowPlaceOrder !== 'true') {
    throw new Error('Order placement is disabled. Set ALLOW_PLACE_ORDER=true only for an intentional staging order test.');
  }
  const configuredOrigin = approvedOrigin(baseURL);
  if (approvedOrigin(currentURL) !== configuredOrigin) {
    throw new Error('Order placement is blocked because the current page origin differs from BASE_URL.');
  }
}

module.exports = { assertOrderPlacementAllowed };
