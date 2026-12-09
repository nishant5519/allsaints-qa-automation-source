const { randomUUID } = require('crypto');
const { expect } = require('@playwright/test');

// Cache catalogue membership only; variant stock is always fetched afresh.
const cataloguePages = new Map();
const CATALOGUE_TTL_MS = 60000;

const CONTROLLERS = '/on/demandware.store/Sites-allsaints-uk-Site/en_GB/';

class StorefrontData {
  constructor(page, baseURL, { request } = {}) {
    this.page = page;
    this.request = request || page.context().request;
    this.independentRequest = Boolean(request);
    this.baseURL = new URL(baseURL || page.url()).origin;
    this.headers = { 'X-Requested-With': 'XMLHttpRequest', Origin: this.baseURL, Referer: this.baseURL + '/cart/' };
    if (process.env.BASIC_AUTH_USERNAME && process.env.BASIC_AUTH_PASSWORD) {
      this.headers.Authorization = 'Basic ' + Buffer.from(`${process.env.BASIC_AUTH_USERNAME}:${process.env.BASIC_AUTH_PASSWORD}`).toString('base64');
    }
  }

  async json(action, { form, params } = {}) {
    const url = new URL(CONTROLLERS + action, this.baseURL).href;
    const response = form
      ? await this.request.post(url, { form, params, headers: this.headers, maxRedirects: 0 })
      : await this.request.get(url, { params: { ...params, _pw_stock: randomUUID() }, headers: this.headers, maxRedirects: 0 });
    if (!response.ok()) throw new Error(`${action} returned HTTP ${response.status()} during test-data setup/cleanup.`);
    if (!(response.headers()['content-type'] || '').includes('json')) throw new Error(`${action} must return JSON.`);
    const body = await response.json();
    if (body.error || body.success === false) throw new Error(`${action} rejected test-data setup/cleanup.`);
    return body;
  }

  async csrf() {
    if (this.token) return this.token;
    if (!this.independentRequest) this.token = await this.page.evaluate(() => document.querySelector('#csrf-token-element')?.getAttribute('data-token-value'));
    if (!this.token) {
      const response = await this.request.get(new URL('/cart/?_pw_csrf=' + randomUUID(), this.baseURL).href, { headers: this.headers, maxRedirects: 0 });
      if (!response.ok()) throw new Error('Cannot read the cart form for test-data CSRF protection.');
      const html = await response.text();
      this.token = await this.page.evaluate(html => new DOMParser().parseFromString(html, 'text/html')
        .querySelector('#csrf-token-element')?.getAttribute('data-token-value'), html);
    }
    if (!this.token) throw new Error('The storefront must supply a CSRF token before test data can be changed.');
    return this.token;
  }

  async cart() {
    const cart = await this.json('Cart-Get');
    if (!Array.isArray(cart.items)) throw new Error('Cart-Get must identify every basket line.');
    return cart;
  }

  cartSignature(cart) {
    return cart.items.map(item => ({ pid: item.id, quantity: Number(item.quantity) }))
      .sort((a, b) => a.pid.localeCompare(b.pid));
  }

  async product(pid, quantity = 1) {
    const { product } = await this.json('Product-Variation', { params: { pid, quantity } });
    if (!product?.id || String(product.id) !== String(pid) || !product.available || !product.readyToOrder
      || !Number.isFinite(Number(product.availability?.quantityAvailableToSell))
      || Number(product.availability.quantityAvailableToSell) < quantity) {
      throw new Error(`Configured variant ${pid} must be orderable with quantity ${quantity}. Update the test-data variant configuration.`);
    }
    return product;
  }

  async addCart(pid, quantity = 1) {
    await this.product(pid, quantity);
    const body = await this.json('Cart-AddProduct', {
      form: { pid, quantity, options: '[]', childProducts: '[]', csrf_token: await this.csrf() }
    });
    return body;
  }

  async clearCart() {
    let cart = await this.cart();
    for (const item of cart.items) {
      if (!item.UUID || !item.id) throw new Error('Basket cleanup requires a product ID and line UUID.');
      await this.json('Cart-RemoveProductLineItem', {
        form: { pid: item.id, uuid: item.UUID, csrf_token: await this.csrf() }
      });
    }
    cart = await this.cart();
    expect(cart.items, 'Basket cleanup must remove every test line').toHaveLength(0);
  }

  validateRestorable(cart) {
    if (cart.basketHasGiftcardsProducts || cart.isDigitalCheckout || cart.items.some(item =>
      !item.id || !item.UUID || item.isGiftCard || item.isGiftcard || item.isEGiftcard || item.isGiftCertificate || item.bundle || item.productSet
      || item.isBonusProductLineItem || item.bonusProducts?.length || item.discountLineItems?.length
      || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1
      || item.options?.length || item.productOptions?.length
    )) {
      throw new Error('Use an empty or plain-merchandise test basket. Gift cards, bundles, custom options, bonus items and line discounts cannot be restored safely by this fixture.');
    }
  }

  async restoreCart(baseline) {
    await this.clearCart();
    for (const item of baseline.items) await this.addCart(item.id, Number(item.quantity));
    expect(this.cartSignature(await this.cart()), 'The original basket must be restored after the test')
      .toEqual(this.cartSignature(baseline));
  }

  async wishlist() {
    const response = await this.request.get(new URL('/wishlist/?_pw_no_cache=' + randomUUID(), this.baseURL).href, { headers: this.headers, maxRedirects: 0 });
    if (!response.ok()) throw new Error('Cannot inspect the customer wishlist.');
    const html = await response.text();
    const model = await this.page.evaluate(html => {
      const document = new DOMParser().parseFromString(html, 'text/html');
      const element = document.querySelector('[data-wishlist-model]');
      if (element) return JSON.parse(element.getAttribute('data-wishlist-model'));
      const empty = document.querySelector('main [data-widget="wishlistLanding"].m-logged');
      if (empty && /you have no items saved for later/i.test(empty.textContent)) {
        return { items: [], totalCount: 0, pageNumber: 0 };
      }
      return null;
    }, html);
    if (!model || !Array.isArray(model.items)) throw new Error('The wishlist must expose its current product model.');
    const items = [...model.items];
    for (let pageNumber = Number(model.pageNumber) + 1; items.length < model.totalCount && pageNumber <= 100; pageNumber += 1) {
      const more = await this.json('Wishlist-MoreList', { params: { id: model.UUID, publicView: false, pageNumber } });
      const list = more.wishlist;
      if (!Array.isArray(list.items) || !list.items.length) throw new Error('Wishlist pagination must return the remaining products before data setup.');
      for (const item of list.items) if (!items.some(existing => existing.UUID === item.UUID)) items.push(item);
    }
    if (items.length !== model.totalCount) throw new Error('Wishlist setup must read the complete baseline before adding products.');
    return { ...model, items };
  }

  async addWishlist(pid) {
    await this.json('Wishlist-AddProduct', { params: { ajax: true }, form: {
      pid, qty: 1, optionId: '', optionVal: '', customOptionValue: '', csrf_token: await this.csrf()
    } });
  }

  async removeWishlist(item) {
    await this.json('Wishlist-RemoveProduct', { form: {
      pid: item.pid, productUUID: item.UUID, uuid: item.UUID, csrf_token: await this.csrf()
    } });
  }

  async catalog(category = '/women/dresses') {
    const url = new URL(category, this.baseURL);
    if (url.origin !== this.baseURL) throw new Error('Catalogue discovery must stay on the configured storefront.');
    url.searchParams.set('start', '0');
    url.searchParams.set('sz', '96');
    const cached = cataloguePages.get(url.href);
    if (cached && cached.expires > Date.now()) return structuredClone(cached.cards);
    const response = await this.request.get(url.href, { headers: this.headers, maxRedirects: 0 });
    if (!response.ok()) throw new Error(`Catalogue discovery returned HTTP ${response.status()}.`);
    const cards = await this.page.evaluate(html => [...new DOMParser().parseFromString(html, 'text/html')
      .querySelectorAll('.b-product_tile[data-pid]')].map(tile => ({
        pid: tile.getAttribute('data-pid'),
        name: tile.querySelector('[data-tau="product_name"]')?.textContent.trim(),
        path: tile.querySelector('[data-tau="product_name"]')?.getAttribute('href')
      })), await response.text());
    cataloguePages.set(url.href, { cards, expires: Date.now() + CATALOGUE_TTL_MS });
    return structuredClone(cards);
  }
}

module.exports = { StorefrontData };
