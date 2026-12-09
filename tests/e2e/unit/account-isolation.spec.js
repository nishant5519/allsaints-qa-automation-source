const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { acquireAccountLease } = require('../../utils/account-lease');
const { consentOnlyState } = require('../../utils/session-state');
const { StorefrontData } = require('../../utils/storefront-data');

const account = { email: 'shopper@example.com', password: 'unit-only' };

test('the same customer cannot be leased by overlapping runs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-lease-test-'));
  try {
    const first = acquireAccountLease(account, 'https://shop.example.com', { directory });
    expect(() => acquireAccountLease({ ...account, email: 'SHOPPER@example.com' },
      'https://shop.example.com/cart', { directory })).toThrow(/already leased/);
    const metadata = fs.readFileSync(path.join(first.directory, 'owner.json'), 'utf8');
    expect(metadata).not.toContain(account.email);
    expect(metadata).not.toContain(account.password);
    first.release();
    const next = acquireAccountLease(account, 'https://shop.example.com', { directory });
    next.release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a lease cannot release a replacement owner', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-lease-test-'));
  try {
    const lease = acquireAccountLease(account, 'https://shop.example.com', { directory });
    fs.writeFileSync(path.join(lease.directory, 'owner.json'), JSON.stringify({ token: 'replacement' }));
    expect(() => lease.release()).toThrow(/ownership changed/);
    expect(fs.existsSync(lease.directory)).toBe(true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('reusable state excludes customer cookies and all origin storage', () => {
  const result = consentOnlyState({
    cookies: ['OptanonConsent', 'welcomeMatCookie', 'dwsid', 'dwcustomer', 'session'].map(name => ({ name, value: name })),
    origins: [{ origin: 'https://shop.example.com', localStorage: [{ name: 'customer', value: 'secret' }] }]
  });
  expect(result.cookies.map(cookie => cookie.name)).toEqual(['OptanonConsent', 'welcomeMatCookie']);
  expect(result.origins).toEqual([]);
});

test('gift cards and custom options are rejected before basket clearing', () => {
  const data = Object.create(StorefrontData.prototype);
  expect(() => data.validateRestorable({ items: [{ id: 'sku', UUID: 'line', options: [{ id: 'engraving' }] }] }))
    .toThrow(/cannot be restored safely/);
  expect(() => data.validateRestorable({ basketHasGiftcardsProducts: true, items: [] }))
    .toThrow(/cannot be restored safely/);
});

test('basket restoration replaces test quantities with the exact original variants and quantities', async () => {
  const data = Object.create(StorefrontData.prototype);
  let state = [{ id: 'test-sku', quantity: 3 }];
  data.clearCart = async () => { state = []; };
  data.addCart = async (id, quantity) => { state.push({ id, quantity }); };
  data.cart = async () => ({ items: state });
  const baseline = { items: [{ id: 'original-b', quantity: 2 }, { id: 'original-a', quantity: 1 }] };
  await data.restoreCart(baseline);
  expect(state).toEqual(baseline.items);
});

test('data cleanup runs after a test assertion fails and removes the recovery journal only after restoration', async () => {
  const { withDataCleanup } = require('../../utils/data-cleanup');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'data-cleanup-test-'));
  const journal = path.join(directory, 'baseline.json');
  fs.writeFileSync(journal, '{}');
  let restored = false;
  try {
    await expect(withDataCleanup(async () => { throw new Error('test assertion failed'); }, async () => {
      expect(fs.existsSync(journal)).toBe(true);
      restored = true;
    }, { journal, label: 'Basket' })).rejects.toThrow('test assertion failed');
    expect(restored).toBe(true);
    expect(fs.existsSync(journal)).toBe(false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('failed restoration quarantines the account and retains recovery data', async () => {
  const { withDataCleanup } = require('../../utils/data-cleanup');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'data-cleanup-test-'));
  const journal = path.join(directory, 'baseline.json');
  fs.writeFileSync(journal, '{}');
  let quarantined = false;
  try {
    await expect(withDataCleanup(async () => {}, async () => { throw new Error('server unavailable'); }, {
      account: { quarantine: () => { quarantined = true; } }, journal, label: 'Wishlist'
    })).rejects.toThrow(/restoration failed/);
    expect(quarantined).toBe(true);
    expect(fs.existsSync(journal)).toBe(true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('cart setup rejects a substituted variant or unknown stock before adding it', async () => {
  const data = Object.create(StorefrontData.prototype);
  data.json = async () => ({ product: {
    id: 'different-variant', available: true, readyToOrder: true,
    availability: { quantityAvailableToSell: 10 }
  } });
  await expect(data.product('configured-variant')).rejects.toThrow(/must be orderable/);
  data.json = async () => ({ product: {
    id: 'configured-variant', available: true, readyToOrder: true, availability: {}
  } });
  await expect(data.product('configured-variant')).rejects.toThrow(/must be orderable/);
});

test('account readers overlap, block a writer, and release independently', () => {
  const { acquireAccountReadLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-readers-test-'));
  try {
    const first = acquireAccountReadLease(account, 'https://shop.example.com', { directory });
    const second = acquireAccountReadLease(account, 'https://shop.example.com', { directory });
    expect(fs.readdirSync(first.directory)).toHaveLength(2);
    expect(() => acquireAccountLease(account, 'https://shop.example.com', { directory })).toThrow(/already leased/);
    first.release();
    first.release();
    expect(fs.readdirSync(second.directory)).toHaveLength(1);
    expect(() => acquireAccountLease(account, 'https://shop.example.com', { directory })).toThrow(/already leased/);
    second.release();
    const writer = acquireAccountLease(account, 'https://shop.example.com', { directory });
    writer.release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('an active or quarantined writer prevents account readers without leaving reader markers', () => {
  const { acquireAccountReadLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-writer-test-'));
  try {
    const writer = acquireAccountLease(account, 'https://shop.example.com', { directory });
    expect(() => acquireAccountReadLease(account, 'https://shop.example.com', { directory })).toThrow(/already leased/);
    expect(fs.readdirSync(writer.directory + '.readers')).toEqual([]);
    writer.release();
    const reader = acquireAccountReadLease(account, 'https://shop.example.com', { directory });
    reader.release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('queued account access gives an earlier writer its turn before later readers', async () => {
  const { waitForAccountLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-queue-fairness-'));
  const options = { directory, timeout: 2000, pollInterval: 5 };
  try {
    const firstReader = await waitForAccountLease(account, 'https://shop.example.com', { ...options, access: 'read' });
    const writerRequest = waitForAccountLease(account, 'https://shop.example.com', options);
    let laterReaderGranted = false;
    const laterReaderRequest = waitForAccountLease(account, 'https://shop.example.com', { ...options, access: 'read' })
      .then(lease => { laterReaderGranted = true; return lease; });
    expect(laterReaderGranted).toBe(false);
    firstReader.release();
    const writer = await writerRequest;
    expect(laterReaderGranted).toBe(false);
    expect(fs.readdirSync(writer.directory + '.readers')).toEqual([]);
    writer.release();
    (await laterReaderRequest).release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('an ordinary reader failure releases access so a queued writer can continue', async () => {
  const { waitForAccountLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-failed-reader-'));
  try {
    const reader = await waitForAccountLease(account, 'https://shop.example.com', { directory, access: 'read' });
    const writerRequest = waitForAccountLease(account, 'https://shop.example.com', { directory, timeout: 2000, pollInterval: 5 });
    await expect((async () => {
      try { throw new Error('reader sign-in setup failed'); } finally { reader.release(); }
    })()).rejects.toThrow('reader sign-in setup failed');
    (await writerRequest).release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('queue timeout removes only its own request and preserves the active owner', async () => {
  const { waitForAccountLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-queue-timeout-'));
  try {
    const owner = acquireAccountLease(account, 'https://shop.example.com', { directory });
    const metadata = fs.readFileSync(path.join(owner.directory, 'owner.json'), 'utf8');
    await expect(waitForAccountLease(account, 'https://shop.example.com', {
      directory, access: 'read', timeout: 20, pollInterval: 5
    })).rejects.toThrow(/Timed out waiting for safe customer account access/);
    expect(fs.readFileSync(path.join(owner.directory, 'owner.json'), 'utf8')).toBe(metadata);
    expect(fs.readdirSync(owner.directory + '.queue')).toEqual([]);
    owner.release();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('failed basket recovery blocks queued readers and writers without releasing the account', async () => {
  const { waitForAccountLease } = require('../../utils/account-lease');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-queue-quarantine-'));
  try {
    const owner = acquireAccountLease(account, 'https://shop.example.com', { directory });
    owner.quarantine();
    for (const access of ['read', 'exclusive']) {
      await expect(waitForAccountLease(account, 'https://shop.example.com', { directory, access }))
        .rejects.toThrow(/quarantined/);
    }
    expect(() => owner.release()).toThrow(/quarantined/);
    expect(fs.existsSync(path.join(owner.directory, 'owner.json'))).toBe(true);
    expect(fs.existsSync(path.join(owner.directory, 'recovery-required'))).toBe(true);
    expect(fs.readdirSync(owner.directory + '.queue')).toEqual([]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('an interrupted account owner is retained for recovery instead of stolen by the queue', async () => {
  const { waitForAccountLease } = require('../../utils/account-lease');
  const { spawnSync } = require('child_process');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-queue-interrupted-'));
  try {
    const finished = spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });
    expect(finished.status).toBe(0);
    const owner = acquireAccountLease(account, 'https://shop.example.com', { directory });
    const file = path.join(owner.directory, 'owner.json');
    const metadata = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...metadata, pid: finished.pid }));
    await expect(waitForAccountLease(account, 'https://shop.example.com', { directory }))
      .rejects.toThrow(/interrupted run still owns/);
    expect(fs.existsSync(file)).toBe(true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('real project scheduling runs all 23 customer tests after reader setup and assertion failures', async () => {
  test.setTimeout(15000);
  const { spawnSync } = require('child_process');
  const { createHash, randomUUID } = require('crypto');
  const root = path.resolve(__dirname, '../..');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'customer-scheduling-test-'));
  const email = 'scheduler-' + randomUUID() + '@example.invalid';
  const origin = 'https://scheduling.example.invalid';
  const key = createHash('sha256').update(origin + '|' + email).digest('hex');
  const lease = path.join(os.tmpdir(), 'allsaints-account-leases', key);
  const basket = path.join(directory, 'cart.json');
  const completed = path.join(directory, 'completed.jsonl');
  const baseline = JSON.stringify([{ pid: 'original', quantity: 2 }]);
  const shared = JSON.stringify(path.join(root, 'fixtures/shared-test'));
  try {
    fs.writeFileSync(basket, baseline);
    fs.writeFileSync(path.join(directory, 'config.cjs'), `
      const base = require(${JSON.stringify(path.join(root, 'playwright.config'))});
      module.exports = { ...base, globalSetup: undefined, testDir: __dirname,
        outputDir: __dirname + '/results', reporter: 'json', workers: 4, retries: 0,
        timeout: 3000, globalTimeout: 8000, expect: { timeout: 500 },
        use: { ...base.use, baseURL: ${JSON.stringify(origin)}, accountWaitTimeout: 1000, httpCredentials: undefined, trace: 'off', video: 'off' },
        projects: base.projects.filter(project => project.use.poolAccount || project.use.accountAccess === 'read')
      };
    `);
    fs.writeFileSync(path.join(directory, 'allsaints-account-readonly.spec.js'), `
      const { test: base, expect } = require(${shared});
      const fs = require('fs');
      const test = base.extend({ ready: async ({ account }, use, testInfo) => {
        if (testInfo.title === 'reader 0') throw new Error('INJECTED_READER_SETUP_FAILURE');
        await use();
      } });
      test.use({ accountRequired: true, accountAccess: 'read', autoSignIn: false });
      for (let index = 0; index < 6; index++) test('reader ' + index, async ({ account, ready }) => {
        expect(account.readOnly).toBe(true);
        expect(fs.existsSync(require('path').join(account.recoveryDirectory.slice(0, -'.readers'.length), 'owner.json'))).toBe(false);
        expect(await fs.promises.readFile(${JSON.stringify(basket)}, 'utf8')).toBe(${JSON.stringify(baseline)});
        if (index === 1) throw new Error('INJECTED_READER_ASSERTION_FAILURE');
      });
    `);
    fs.writeFileSync(path.join(directory, 'allsaints-account.spec.js'), `
      const { test, expect } = require(${shared});
      const { withDataCleanup } = require(${JSON.stringify(path.join(root, 'utils/data-cleanup'))});
      const fs = require('fs'); const path = require('path');
      test.use({ accountRequired: true, autoSignIn: false });
      for (let index = 0; index < 23; index++) test('writer ' + index, async ({ account }) => {
        expect(account.readOnly).toBe(false);
        const readers = account.recoveryDirectory + '.readers';
        expect(fs.existsSync(readers) ? fs.readdirSync(readers) : []).toEqual([]);
        const original = await fs.promises.readFile(${JSON.stringify(basket)}, 'utf8');
        expect(original).toBe(${JSON.stringify(baseline)});
        const journal = path.join(account.recoveryDirectory, 'cart-baseline.json');
        fs.writeFileSync(journal, original);
        await withDataCleanup(async () => {
          const changed = JSON.stringify([{ pid: 'writer-' + index, quantity: 1 }]);
          await fs.promises.writeFile(${JSON.stringify(basket)}, changed);
          expect(await fs.promises.readFile(${JSON.stringify(basket)}, 'utf8')).toBe(changed);
          fs.appendFileSync(${JSON.stringify(completed)}, String(index) + '\\n');
        }, () => fs.promises.writeFile(${JSON.stringify(basket)}, original), { account, journal, label: 'Synthetic cart' });
      });
    `);
    const run = spawnSync(process.execPath, [path.join(root, 'node_modules/@playwright/test/cli.js'),
      'test', '--config=' + path.join(directory, 'config.cjs')], {
      cwd: root, encoding: 'utf8', timeout: 12000,
      env: { ...process.env, ALLSAINTS_ACCOUNT_POOL_FILE: '', BASE_URL: origin, ALLSAINTS_EMAIL: email,
        ALLSAINTS_PASSWORD: 'fake-scheduler-password', BASIC_AUTH_USERNAME: '', BASIC_AUTH_PASSWORD: '' }
    });
    expect(run.error?.message).toBeUndefined();
    expect(run.status).toBe(1); // The two injected reader failures must remain failures.
    const report = JSON.parse(run.stdout);
    const outcomes = [];
    function collect(suite) {
      for (const spec of suite.specs || []) for (const entry of spec.tests || []) outcomes.push({ project: spec.title.startsWith('writer ') ? 'customer' : 'customer-readonly', status: entry.status, errors: entry.results.flatMap(result => result.errors || []).map(error => error.message) });
      for (const child of suite.suites || []) collect(child);
    }
    collect(report);
    expect(outcomes.filter(entry => entry.project === 'customer')).toHaveLength(23);
    expect(outcomes.filter(entry => entry.project === 'customer').every(entry => entry.status === 'expected'), JSON.stringify(outcomes.filter(entry => entry.project === 'customer' && entry.status !== 'expected'))).toBe(true);
    expect(outcomes.filter(entry => entry.project === 'customer-readonly' && entry.status === 'unexpected')).toHaveLength(2);
    expect(outcomes.some(entry => entry.status === 'skipped')).toBe(false);
    expect(new Set(fs.readFileSync(completed, 'utf8').trim().split('\n')).size).toBe(23);
    expect(fs.readFileSync(basket, 'utf8')).toBe(baseline);
    expect(fs.existsSync(lease)).toBe(false);
    expect(fs.readdirSync(lease + '.readers')).toEqual([]);
    expect(fs.readdirSync(lease + '.queue')).toEqual([]);
  } finally {
    for (const suffix of ['', '.readers', '.queue']) fs.rmSync(lease + suffix, { recursive: true, force: true });
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('cart discovery replaces sold-out sizes and respects quantity and order limits before seeding', async () => {
  const { CatalogueData } = require('../../utils/catalogue-data');
  const variants = {
    sold: { id: 'sold', productType: 'variationGroup', variationAttributes: [{ id: 'size', values: [
      { productId: 'sold-size', selectable: true, stock: 0 }
    ] }] },
    garment: { id: 'garment', name: 'Live garment', productType: 'variationGroup', variationAttributes: [{ id: 'size', values: [
      { productId: 'limited', displayValue: 'S', selectable: true, stock: 20 },
      { productId: 'available', displayValue: 'L', selectable: true, stock: 4 }
    ] }] },
    limited: { id: 'limited', productType: 'variant', available: true, readyToOrder: true, maxOrderQuantity: 1, availability: { quantityAvailableToSell: 20 } },
    available: { id: 'available', productType: 'variant', available: true, readyToOrder: true, maxOrderQuantity: 10, availability: { quantityAvailableToSell: 4 } }
  };
  const calls = [];
  const data = { baseURL: 'https://shop.example.com',
    catalog: async () => [{ pid: 'sold' }, { pid: 'garment' }],
    json: async (action, { params }) => { calls.push(params.pid); return { product: variants[params.pid] }; }
  };
  const [selected] = await new CatalogueData(data).select({ quantity: 3 });
  expect(selected.variant.id).toBe('available');
  expect(selected.size).toBe('L');
  expect(calls).toEqual(['sold', 'garment', 'limited', 'available']);
  await expect(new CatalogueData(data).select({ quantity: 5 })).rejects.toThrow(/cannot supply/);
  variants['second-available'] = { ...variants.available, id: 'second-available' };
  variants.second = { ...variants.garment, id: 'second', name: undefined, productName: 'Second garment',
    variationAttributes: [{ id: 'size', values: [{ productId: 'second-available', displayValue: 'L', selectable: true, stock: 4 }] }]
  };
  variants.garment.productName = variants.garment.name;
  delete variants.garment.name;
  data.catalog = async () => [{ pid: 'garment' }, { pid: 'second' }];
  const pair = await new CatalogueData(data).select({ count: 2, quantity: 3 });
  expect(pair.map(product => product.name)).toEqual(['Live garment', 'Second garment']);

});

test('cart discovery propagates API failures instead of silently switching products', async () => {
  const { CatalogueData } = require('../../utils/catalogue-data');
  const calls = [];
  const data = { catalog: async () => [{ pid: 'first' }, { pid: 'second' }],
    json: async (_, { params }) => { calls.push(params.pid); throw new Error('Product-Variation returned HTTP 503'); }
  };
  await expect(new CatalogueData(data).select()).rejects.toThrow(/HTTP 503/);
  expect(calls).toEqual(['first']);
});

test('account pools reject duplicate customers and redact malformed credential files', () => {
  const { loadAccountPool } = require('../../utils/account-pool');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'account-pool-test-'));
  const file = path.join(directory, 'accounts.json');
  try {
    const env = { ALLSAINTS_ACCOUNT_POOL_FILE: file, FIRST_EMAIL: 'first@example.invalid', FIRST_PASSWORD: 'local-only' };
    fs.writeFileSync(file, JSON.stringify([{ id: 'first', emailEnv: 'FIRST_EMAIL', passwordEnv: 'FIRST_PASSWORD' },
      { id: 'second', email: ' FIRST@example.invalid ', password: 'other-local' }]));
    expect(() => loadAccountPool(env)).toThrow(/different customer/);
    fs.writeFileSync(file, '{ private-password-not-valid-json');
    expect(() => loadAccountPool(env)).toThrow(/Cannot read the account pool/);
    expect(() => loadAccountPool(env)).not.toThrow(/private-password/);
    fs.writeFileSync(file, JSON.stringify([{ id: 'first', emailEnv: 'FIRST_EMAIL', passwordEnv: 'FIRST_PASSWORD' },
      { id: 'second', email: 'second@example.invalid', password: 'other-local' }]));
    expect(loadAccountPool(env).map(account => account.id)).toEqual(['first', 'second']);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('worker account reservations cannot collide when global parallel indexes map to the same pool slot', () => {
  const { reserveWorkerAccount } = require('../../utils/account-pool');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-account-test-'));
  const accounts = [{ id: 'first', email: 'first@example.invalid', password: 'local-only' },
    { id: 'second', email: 'second@example.invalid', password: 'local-only' }];
  const reservations = [];
  try {
    reservations.push(reserveWorkerAccount(accounts, 'https://pool.example.invalid', 0, { directory }));
    reservations.push(reserveWorkerAccount(accounts, 'https://pool.example.invalid', 2, { directory }));
    expect(reservations.map(reservation => reservation.account.id)).toEqual(['first', 'second']);
    expect(() => reserveWorkerAccount(accounts, 'https://pool.example.invalid', 3, { directory })).toThrow(/already reserved/);
    reservations.shift().release();
    const restarted = reserveWorkerAccount(accounts, 'https://pool.example.invalid', 5, { directory });
    reservations.push(restarted);
    expect(restarted.account.id).toBe('first');
  } finally {
    for (const reservation of reservations) reservation.release();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('an authenticated empty wishlist is restorable but an unknown or signed-out page fails setup', async ({ page }) => {
  const data = new StorefrontData(page, 'https://shop.example.invalid');
  let html = '<main><div data-widget="wishlistLanding" class="b-wishlist m-logged">You have no items saved for later</div></main>';
  data.request = { get: async () => ({ ok: () => true, text: async () => html }) };
  expect((await data.wishlist()).items).toEqual([]);
  html = '<main>Something went wrong</main>';
  await expect(data.wishlist()).rejects.toThrow(/must expose its current product model/);
  html = '<main><div data-widget="wishlistLanding">You have no items saved for later</div></main>';
  await expect(data.wishlist()).rejects.toThrow(/must expose its current product model/);
});

test('two real customer workers reserve separate accounts and restore their own baskets', async () => {
  const { spawnSync } = require('child_process');
  const { randomUUID } = require('crypto');
  const root = path.resolve(__dirname, '../..');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'parallel-account-runner-'));
  const accounts = ['first', 'second'].map(id => ({ id, email: id + '-' + randomUUID() + '@example.invalid', password: 'local-only' }));
  const file = path.join(directory, 'accounts.json');
  const log = path.join(directory, 'workers.jsonl');
  fs.writeFileSync(file, JSON.stringify(accounts));
  for (const account of accounts) fs.writeFileSync(path.join(directory, account.id + '.cart'), 'original-' + account.id);
  try {
    fs.writeFileSync(path.join(directory, 'config.cjs'), `
      const config = require(${JSON.stringify(path.join(root, 'playwright.config'))});
      module.exports = { ...config, globalSetup: undefined, testDir: __dirname,
        reporter: 'json', outputDir: __dirname + '/results', workers: 2, retries: 0, timeout: 5000,
        use: { ...config.use, baseURL: 'https://pool-runner.example.invalid' },
        projects: config.projects.filter(project => project.use.poolAccount)
      };
    `);
    fs.writeFileSync(path.join(directory, 'allsaints-account.spec.js'), `
      const { test, expect } = require(${JSON.stringify(path.join(root, 'fixtures/shared-test'))});
      const fs = require('fs'); const path = require('path');
      test.use({ accountRequired: true, autoSignIn: false });
      for (let index = 0; index < 4; index++) test('writer ' + index, async ({ account }, testInfo) => {
        const directory = ${JSON.stringify(directory)};
        const cart = path.join(directory, account.id + '.cart');
        expect(fs.readFileSync(cart, 'utf8')).toBe('original-' + account.id);
        fs.writeFileSync(cart, 'test-' + index);
        try {
          fs.writeFileSync(path.join(directory, account.id + '.arrived'), 'ready');
          await expect.poll(() => ['first', 'second'].every(id => fs.existsSync(path.join(directory, id + '.arrived'))), { timeout: 2000 }).toBe(true);
          expect(fs.readFileSync(cart, 'utf8')).toBe('test-' + index);
          fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ worker: testInfo.workerIndex, account: account.id }) + '\\n');
        } finally { fs.writeFileSync(cart, 'original-' + account.id); }
      });
    `);
    const run = spawnSync(process.execPath, [path.join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--config=' + path.join(directory, 'config.cjs')], {
      cwd: root, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, ALLSAINTS_ACCOUNT_POOL_FILE: file, BASE_URL: 'https://pool-runner.example.invalid' }
    });
    expect(run.error?.message).toBeUndefined();
    expect(run.status, run.stderr).toBe(0);
    const entries = fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(entries).toHaveLength(4);
    expect(new Set(entries.map(entry => entry.worker)).size).toBe(2);
    expect(new Set(entries.map(entry => entry.account)).size).toBe(2);
    for (const worker of new Set(entries.map(entry => entry.worker))) expect(new Set(entries.filter(entry => entry.worker === worker).map(entry => entry.account)).size).toBe(1);
    for (const account of accounts) expect(fs.readFileSync(path.join(directory, account.id + '.cart'), 'utf8')).toBe('original-' + account.id);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
