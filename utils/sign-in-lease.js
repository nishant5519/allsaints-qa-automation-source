const os = require('os');
const path = require('path');
const { waitForAccountLease } = require('./account-lease');

// Signing in updates the customer record even for an otherwise read-only test.
// Keep this queue separate from the cart lease so readers can continue browsing.
async function withCustomerSignIn(account, baseURL, action) {
  const lease = await waitForAccountLease(account, baseURL, {
    directory: path.join(os.tmpdir(), 'allsaints-signin-leases'), timeout: 60000
  });
  try { return await action(); } finally { lease.release(); }
}

module.exports = { withCustomerSignIn };
