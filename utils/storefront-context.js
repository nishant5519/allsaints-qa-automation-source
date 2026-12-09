const { randomUUID } = require('crypto');

const PRIVATE_PAGE = /^\/(?:cart|checkout(?:-login)?|account|login|wishlist|profile|orders|addressbook|changepassword)(?:\/|$)/i;

const TRACKER_DOMAINS = [
  'google-analytics.com', 'googletagmanager.com', 'doubleclick.net',
  'connect.facebook.net', 'analytics.tiktok.com', 'bat.bing.com',
  'clarity.ms', 'hotjar.com', 'hotjar.io'
];

async function configureStorefrontContext(context, baseURL, httpCredentials) {
  const origin = new URL(baseURL).origin;
  if (process.env.ALLSAINTS_BLOCK_TRACKERS !== '0') {
    await context.route(url => url.origin !== origin && TRACKER_DOMAINS.some(domain =>
      url.hostname === domain || url.hostname.endsWith('.' + domain)), route => route.abort('blockedbyclient'));
  }
  const credentialOrigin = httpCredentials?.origin ? new URL(httpCredentials.origin).origin : origin;
  const authorization = httpCredentials && credentialOrigin === origin
    ? 'Basic ' + Buffer.from(`${httpCredentials.username}:${httpCredentials.password}`).toString('base64')
    : undefined;
  await context.route(`${origin}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const privateNavigation = request.method() === 'GET' && request.isNavigationRequest() && PRIVATE_PAGE.test(url.pathname);
    if (privateNavigation) url.searchParams.set('_pw_no_cache', randomUUID());
    if (request.isNavigationRequest() && authorization && url.origin === origin && !request.frame().parentFrame()) {
      // Authenticate only this request. Redirects stay with the browser and
      // its origin-scoped credentials; headers are never forwarded cross-origin.
      try {
        const response = await route.fetch({ url: url.href, maxRedirects: 0,
          headers: { ...request.headers(), authorization } });
        await route.fulfill({ response });
      } catch {
        await route.abort('failed');
        throw new Error(`Storefront navigation failed for ${url.origin}${url.pathname}. Check staging connectivity and HTTP-auth configuration.`);
      }
      return;
    }
    await route.continue(privateNavigation ? { url: url.href } : undefined);
  });
}

module.exports = { configureStorefrontContext };
