const { test, expect } = require('@playwright/test');
const http = require('http');
const { configureStorefrontContext } = require('../../utils/storefront-context');

async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

test('authenticates the first HTML request and follows a same-origin authentication challenge', async ({ browser }) => {
  const received = [];
  const authorization = 'Basic ' + Buffer.from('unit-user:unit-password').toString('base64');
  const server = await listen((request, response) => {
    received.push(request.headers.authorization);
    if (request.headers.authorization !== authorization) { response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="stage"' }); response.end('Authorization Required'); return; }
    if (request.url === '/start') { response.writeHead(307, { Location: '/product' }); response.end(); return; }
    response.writeHead(200, { 'Content-Type': 'text/html' }); response.end('<h1>Product</h1>');
  });
  const context = await browser.newContext({ httpCredentials: { username: 'unit-user', password: 'unit-password', origin: server.origin } });
  const page = await context.newPage();
  try {
    await configureStorefrontContext(context, server.origin, { username: 'unit-user', password: 'unit-password', origin: server.origin });
    const response = await page.goto(server.origin + '/start');
    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(server.origin + '/product');
    await expect(page.getByRole('heading')).toHaveText('Product');
    expect(received[0]).toBe(authorization);
    expect(received[received.length - 1]).toBe(authorization);
  } finally { await context.close(); await server.close(); }
});

test('does not forward storefront credentials to a cross-origin redirect or challenge', async ({ browser }) => {
  let foreignAuthorization;
  const foreign = await listen((request, response) => {
    foreignAuthorization = request.headers.authorization;
    response.writeHead(401, { 'Content-Type': 'text/html', 'WWW-Authenticate': 'Basic realm="external"' }); response.end('<h1>External page</h1>');
  });
  const storefront = await listen((request, response) => {
    response.writeHead(302, { Location: foreign.origin + '/external' }); response.end();
  });
  const context = await browser.newContext({ httpCredentials: { username: 'unit-user', password: 'unit-password', origin: storefront.origin } });
  const page = await context.newPage();
  try {
    await configureStorefrontContext(context, storefront.origin, { username: 'unit-user', password: 'unit-password', origin: storefront.origin });
    await page.goto(storefront.origin + '/start');
    await expect(page.getByRole('heading')).toHaveText('External page');
    expect(foreignAuthorization).toBeUndefined();
  } finally { await context.close(); await storefront.close(); await foreign.close(); }
});

test('does not use credentials configured for another origin', async () => {
  let handler;
  await configureStorefrontContext({ route: async (_, callback) => { handler = callback; } }, 'https://public.example.invalid', {
    username: 'unit-user', password: 'unit-password', origin: 'https://stage.example.invalid'
  });
  const calls = [];
  await handler({ request: () => ({ url: () => 'https://public.example.invalid/product', method: () => 'GET', isNavigationRequest: () => true }),
    continue: async options => calls.push(options), fetch: async () => { throw new Error('Credentials must not be used here'); } });
  expect(calls).toEqual([undefined]);
});

test('transport failures redact request headers and still fail the navigation', async () => {
  let handler;
  await configureStorefrontContext({ route: async (_, callback) => { handler = callback; } }, 'https://stage.example.invalid', {
    username: 'unit-user', password: 'unit-password', origin: 'https://stage.example.invalid'
  });
  let aborted = false;
  const operation = handler({ request: () => ({ url: () => 'https://stage.example.invalid/product?private=token',
    method: () => 'GET', isNavigationRequest: () => true, frame: () => ({ parentFrame: () => null }), headers: () => ({}) }),
    fetch: async () => { throw new Error('Authorization: Basic PRIVATE_HEADER; Cookie: PRIVATE_COOKIE'); },
    abort: async () => { aborted = true; } });
  await expect(operation).rejects.toThrow('Storefront navigation failed for https://stage.example.invalid/product.');
  await expect(operation).rejects.not.toThrow(/PRIVATE_HEADER|PRIVATE_COOKIE|private=token/);
  expect(aborted).toBe(true);
});

test.describe('read-only customer identity', () => {
  test.use({ baseURL: 'https://account.example.invalid' });

  test('rejects an unexpected customer without signing out or replacing the session', async ({ page }) => {
    const { LoginPage } = require('../../pages/login.page');
    await page.route('https://account.example.invalid/**', route => route.fulfill({
      contentType: 'text/html', body: '<h1>Account overview</h1><section role="region" aria-label="My details">other@example.invalid</section>'
    }));
    const login = new LoginPage(page);
    let signedOut = false;
    let signedIn = false;
    login.signOut = async () => { signedOut = true; };
    login.signIn = async () => { signedIn = true; };
    await expect(login.ensureSignedIn('configured@example.invalid', 'fake-local-only', { readOnly: true }))
      .rejects.toThrow(/refusing to sign out or replace/);
    expect(signedOut).toBe(false);
    expect(signedIn).toBe(false);
  });
});

test('customer sign-in snapshots are isolated by account and origin and never reuse local storage or third-party cookies', () => {
  const { CustomerSessions } = require('../../utils/customer-session');
  const cache = new CustomerSessions();
  const account = { email: 'shopper@example.invalid' };
  cache.save('https://shop.example.com', account, {
    cookies: [{ name: 'session', value: 'original', domain: '.example.com' },
      { name: 'tracker', value: 'external', domain: 'other.example.net' }],
    origins: [{ origin: 'https://shop.example.com', localStorage: [{ name: 'wishlistItems', value: 'stale' }] }]
  });
  const snapshot = cache.get('https://shop.example.com', account);
  expect(snapshot.cookies.map(cookie => cookie.name)).toEqual(['session']);
  expect(snapshot.origins).toEqual([]);
  snapshot.cookies[0].value = 'mutated';
  expect(cache.get('https://shop.example.com', account).cookies[0].value).toBe('original');
  expect(cache.get('https://different.example.com', account)).toBeUndefined();
  expect(cache.get('https://shop.example.com', { email: 'someone-else@example.invalid' })).toBeUndefined();
  cache.clear('https://shop.example.com', account);
  expect(cache.get('https://shop.example.com', account)).toBeUndefined();
});

const stockProbeTest = require('../../fixtures/shared-test').test.extend({
  cartRequiresCollection: [true, { option: true }],
  probeServer: async ({}, use) => {
    const server = await listen((request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ items: [], receivedCookies: request.headers.cookie || '' }));
    });
    try { await use(server); } finally { await server.close(); }
  },
  baseURL: async ({ probeServer }, use) => { await use(probeServer.origin); },
  storageState: async ({ probeServer }, use) => {
    await use({ cookies: [{ name: 'dwsid', value: 'customer-only', domain: new URL(probeServer.origin).hostname,
      path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] });
  }
});
stockProbeTest('collection inventory probes cannot inherit the customer browser session', async ({ page, collectionData }) => {
  expect((await page.context().cookies()).map(cookie => cookie.name)).toContain('dwsid');
  const result = await collectionData.cart();
  expect(result.receivedCookies).toBe('');
  expect((await page.context().cookies()).find(cookie => cookie.name === 'dwsid').value).toBe('customer-only');
});

async function signInStorefront({ failFirst = false } = {}) {
  const state = { posts: 0, active: 0, maximumActive: 0 };
  const email = 'configured@example.invalid';
  const server = await listen((request, response) => {
    if (request.url === '/Account-Login' && request.method === 'POST') {
      state.posts += 1;
      state.active += 1;
      state.maximumActive = Math.max(state.maximumActive, state.active);
      const rejected = state.active > 1 || (failFirst && state.posts === 1);
      // Model a backend customer-record update which rejects overlapping logins.
      setTimeout(() => {
        state.active -= 1;
        response.writeHead(rejected ? 500 : 200, { 'Content-Type': 'application/json',
          'x-dw-request-base-id': 'local-request-id', ...(rejected ? {} : { 'Set-Cookie': 'authenticated=1; Path=/; HttpOnly' }) });
        response.end(JSON.stringify(rejected
          ? { error: true, message: 'For technical reasons, your request could not be handled.' }
          : { success: true, redirectUrl: '/account/' }));
      }, 150);
      return;
    }
    if (request.url === '/account/') {
      if (!(request.headers.cookie || '').includes('authenticated=1')) {
        response.writeHead(302, { Location: '/login/' }); response.end(); return;
      }
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(`<h1>Account overview</h1><section role="region" aria-label="My details">${email}</section>`);
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<form name="login-form" data-widget="loginForm" data-initialized="1" action="/Account-Login">
      <input id="dwfrm_login_email" name="email"><input id="dwfrm_login_password" name="password" type="password">
      <button type="submit">Sign in</button></form><div id="error" role="alert" hidden></div>
      <script>document.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const result = await fetch('/Account-Login', { method: 'POST', body: new URLSearchParams(new FormData(event.target)) });
        const body = await result.json();
        if (body.success) location.href = body.redirectUrl;
        else { const alert = document.querySelector('#error'); alert.textContent = body.message; alert.hidden = false; }
      });</script>`);
  });
  return { ...server, state, email };
}

test('fresh contexts sign in to the same account without overlapping authentication requests', async ({ browser }) => {
  const { LoginPage } = require('../../pages/login.page');
  const server = await signInStorefront();
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ baseURL: server.origin })));
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all(pages.map(page => page.goto('/login/')));
    const results = await Promise.allSettled(pages.map(page => new LoginPage(page).signIn(server.email, 'fake-local-only')));
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(server.state.posts).toBe(3);
    expect(server.state.maximumActive).toBe(1);
    expect(new Set(pages.map(page => page.context())).size).toBe(3);
  } finally { await Promise.all(contexts.map(context => context.close())); await server.close(); }
});

test('a sign-in HTTP 500 fails once, reports a safe correlation ID, and releases authentication ownership', async ({ browser }) => {
  const { LoginPage } = require('../../pages/login.page');
  const server = await signInStorefront({ failFirst: true });
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL: server.origin })));
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all(pages.map(page => page.goto('/login/')));
    await expect(new LoginPage(pages[0]).signIn(server.email, 'fake-local-only'))
      .rejects.toThrow(/HTTP 500.*local-request-id/);
    expect(server.state.posts, 'A server error must not trigger a second login attempt').toBe(1);
    await new LoginPage(pages[1]).signIn(server.email, 'fake-local-only');
    expect(server.state.posts).toBe(2);
    expect(server.state.maximumActive).toBe(1);
  } finally { await Promise.all(contexts.map(context => context.close())); await server.close(); }
});
