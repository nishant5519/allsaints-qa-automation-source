const base = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { CustomerSessions } = require('../utils/customer-session');
const { CatalogueData } = require('../utils/catalogue-data');
const { StorefrontData } = require('../utils/storefront-data');
const { withDataCleanup } = require('../utils/data-cleanup');
const { LoginPage } = require('../pages/login.page');
const { BasePage } = require('../pages/base.page');
const { loadAccountPool, reserveWorkerAccount } = require('../utils/account-pool');
const { waitForAccountLease } = require('../utils/account-lease');
const { consentOnlyState } = require('../utils/session-state');
const { configureStorefrontContext } = require('../utils/storefront-context');
const { assertOrderPlacementAllowed } = require('../utils/order-safety');

const productReport = product => ({
  pid: product.pid, name: product.name, path: product.path,
  variantId: product.variant.id, size: product.size,
  availableQuantity: Number(product.variant.availability.quantityAvailableToSell)
});

const test = base.test.extend({
  accountRequired: [false, { option: true }],
  poolAccount: [false, { option: true, scope: 'worker' }],
  workerAccount: [async ({ poolAccount }, use, workerInfo) => {
    if (!poolAccount || !process.env.ALLSAINTS_ACCOUNT_POOL_FILE) { await use(undefined); return; }
    const reservation = reserveWorkerAccount(loadAccountPool(), workerInfo.project.use.baseURL, workerInfo.parallelIndex);
    try { await use(reservation.account); } finally { reservation.release(); }
  }, { scope: 'worker' }],
  orderPlacement: [false, { option: true }],
  _orderSafety: [async ({ orderPlacement, baseURL }, use) => {
    // Fail before authentication, cart setup or payment details are touched.
    if (orderPlacement) assertOrderPlacementAllowed(baseURL, { baseURL });
    await use();
  }, { auto: true }],
  autoSignIn: [true, { option: true }],
  reuseAuthentication: [true, { option: true }],
  customerSessions: [async ({}, use) => { await use(new CustomerSessions()); }, { scope: 'worker' }],
  accountAccess: ['exclusive', { option: true }],
  accountWaitTimeout: [600000, { option: true }],
  cartSeed: ['merchandise', { option: true }],
  cartRequiresCollection: [false, { option: true }],
  productRequirements: [{ category: '/women/dresses' }, { option: true }],
  testProduct: async ({ page, baseURL, productRequirements }, use, testInfo) => {
    const [product] = await new CatalogueData(new StorefrontData(page, baseURL)).select(productRequirements);
    await testInfo.attach('live-product', { body: JSON.stringify(productReport(product), null, 2), contentType: 'application/json' });
    await use(product);
  },
  wishlistCount: [2, { option: true }],
  wishlistLanding: ['/wishlist/', { option: true }],

  // Guest contexts get consent only. Customer snapshots contain first-party cookies only.
  storageState: async ({ account, autoSignIn, reuseAuthentication, customerSessions, baseURL }, use) => {
    if (account && autoSignIn && reuseAuthentication) {
      const saved = customerSessions.get(baseURL, account);
      if (saved) { await use(saved); return; }
    }
    const file = process.env.ALLSAINTS_STORAGE_STATE || path.join(process.cwd(), 'test-results/.auth/consent.json');
    await use(consentOnlyState(file));
  },

  context: async ({ context, baseURL, httpCredentials }, use) => {
    await configureStorefrontContext(context, baseURL, httpCredentials);
    try { await use(context); } finally { await context.unrouteAll({ behavior: 'wait' }); }
  },

  account: [async ({ accountRequired, accountAccess, accountWaitTimeout, baseURL, workerAccount }, use, testInfo) => {
    if (!accountRequired) {
      await use(undefined);
      return;
    }
    const account = { ...(workerAccount || loadAccountPool()[0]) };
    if (!['read', 'exclusive'].includes(accountAccess)) throw new Error('Unknown accountAccess fixture option.');
    if (accountWaitTimeout > 600000) throw new Error('Account waiting must not exceed ten minutes.');
    account.readOnly = accountAccess === 'read';
    testInfo.annotations.push({ type: 'account', description: account.id });
    const lease = await waitForAccountLease(account, baseURL, { access: accountAccess, timeout: accountWaitTimeout });
    account.recoveryDirectory = lease.directory;
    let quarantined = false;
    account.quarantine = () => { quarantined = true; lease.quarantine(); };
    try {
      await use(account);
    } finally {
      if (!quarantined) lease.release();
    }
  }, { timeout: 630000 }],

  collectionData: async ({ page, baseURL, cartRequiresCollection }, use) => {
    if (!cartRequiresCollection) { await use(undefined); return; }
    // The built-in request fixture inherits storageState, which may now contain
    // customer authentication. This cookie jar must never contain that session.
    const request = await base.request.newContext({ storageState: { cookies: [], origins: [] } });
    try { await use(new StorefrontData(page, baseURL, { request })); }
    finally { await request.dispose(); }
  },

  testCart: async ({ page, collectionData: probe, account, baseURL, cartSeed, cartRequiresCollection }, use, testInfo) => {
    if (account?.readOnly) throw new Error('Read-only customer tests cannot seed or restore the shared cart.');
    if (!['empty', 'merchandise', 'actions'].includes(cartSeed)) throw new Error('Unknown cartSeed fixture option.');
    const data = new StorefrontData(page, baseURL);
    const baseline = await data.cart();
    data.validateRestorable(baseline);
    for (const item of baseline.items) await data.product(item.id, Number(item.quantity));
    const eligible = async variant => {
      if (!cartRequiresCollection) return true;
      const empty = await probe.cart();
      if (empty.items.length || empty.customerEmail) throw new Error('Collection stock probe requires a separate empty anonymous basket.');
      try {
        await probe.addCart(variant.id);
        const cart = await probe.cart();
        const line = cart.items.find(item => item.id === variant.id);
        if (!line || typeof line.distributionCenterInventory !== 'boolean') throw new Error('Collection stock probe must expose warehouse inventory.');
        return line.distributionCenterInventory;
      } finally { await probe.clearCart(); }
    };
    const catalogue = new CatalogueData(data);
    const selections = cartSeed === 'empty' ? [] : await catalogue.select({
      category: '/women/dresses', quantity: cartSeed === 'actions' ? 3 : 2,
      count: cartSeed === 'actions' ? 2 : 1, eligible
    });
    const products = selections.map(item => item.variant);
    const pids = products.map(product => product.id);
    await testInfo.attach('live-cart-products', { body: JSON.stringify(selections.map(productReport), null, 2), contentType: 'application/json' });
    const journal = account ? path.join(account.recoveryDirectory, 'cart-baseline.json') : testInfo.outputPath('cart-baseline.json');
    fs.mkdirSync(path.dirname(journal), { recursive: true });
    fs.writeFileSync(journal, JSON.stringify({ origin: data.baseURL, items: data.cartSignature(baseline).map(item => ({ id: item.pid, quantity: item.quantity })) }), { mode: 0o600 });
    await withDataCleanup(async () => {
      await data.clearCart();
      for (const pid of pids) {
        await data.addCart(pid, 1);
      }
      base.expect(data.cartSignature(await data.cart())).toEqual(pids.map(pid => ({ pid, quantity: 1 })).sort((a,b) => a.pid.localeCompare(b.pid)));
      await use({ data, products, baseline });
    }, () => data.restoreCart(baseline), { account, journal, label: 'Basket' });
  },

  testWishlist: async ({ page, account, baseURL, wishlistCount, wishlistLanding }, use, testInfo) => {
    if (account?.readOnly) throw new Error('Read-only customer tests cannot seed or restore the shared wishlist.');
    if (!Number.isInteger(wishlistCount) || wishlistCount < 1) throw new Error('wishlistCount must be a positive integer.');
    if (!['/wishlist/', '/account/'].includes(wishlistLanding)) throw new Error('Unknown wishlist landing page.');
    const data = new StorefrontData(page, baseURL);
    const baseline = await data.wishlist();
    const existingPids = new Set(baseline.items.map(item => item.pid));
    const selections = await new CatalogueData(data).select({
      category: '/women/leather/leather-jackets', exclude: [...existingPids], count: wishlistCount
    });
    const owned = selections.map(item => item.pid);
    await testInfo.attach('live-wishlist-products', { body: JSON.stringify(selections.map(productReport), null, 2), contentType: 'application/json' });
    const journal = account ? path.join(account.recoveryDirectory, 'wishlist-baseline.json') : testInfo.outputPath('wishlist-baseline.json');
    fs.mkdirSync(path.dirname(journal), { recursive: true });
    fs.writeFileSync(journal, JSON.stringify({ origin: data.baseURL, items: baseline.items.map(item => ({ pid: item.pid, UUID: item.UUID, qty: item.qty })), owned }), { mode: 0o600 });
    await withDataCleanup(async () => {
      for (const pid of owned) await data.addWishlist(pid);
      const seeded = await data.wishlist();
      base.expect(seeded.items.length).toBe(baseline.items.length + wishlistCount);
      const items = seeded.items.filter(item => owned.includes(item.pid));
      base.expect(items).toHaveLength(wishlistCount);
      // API seeding bypasses the UI event that invalidates this browser cache.
      await page.evaluate(() => localStorage.removeItem('wishlistItems'));
      await page.goto(wishlistLanding, { waitUntil: 'domcontentloaded' });
      await use({ items, data, baselineCount: baseline.items.length });
    }, async () => {
      const current = await data.wishlist();
      const baselineUuids = new Set(baseline.items.map(item => item.UUID));
      for (const item of current.items) {
        if (owned.includes(item.pid) && !baselineUuids.has(item.UUID)) await data.removeWishlist(item);
      }
      const signature = items => items.map(item => `${item.UUID}|${item.pid}|${item.qty}`).sort();
      base.expect(signature((await data.wishlist()).items), 'Wishlist cleanup must preserve every original entry')
        .toEqual(signature(baseline.items));
    }, { account, journal, label: 'Wishlist' });
  },

  page: async ({ page, account, autoSignIn, reuseAuthentication, customerSessions, baseURL }, use) => {
    try {
      await new BasePage(page).registerOverlayHandlers();
      if (account && (!reuseAuthentication || !autoSignIn)) customerSessions.clear(baseURL, account);
      if (account && autoSignIn) {
        await new LoginPage(page).ensureSignedIn(account.email, account.password, { readOnly: account.readOnly });
        if (reuseAuthentication) customerSessions.save(baseURL, account, await page.context().storageState());
      }
      await use(page);
    } finally {
      if (account && (!reuseAuthentication || !autoSignIn)) customerSessions.clear(baseURL, account);
      await page.context().unrouteAll({ behavior: 'wait' });
    }
  }
});

module.exports = { test, expect: base.expect };
