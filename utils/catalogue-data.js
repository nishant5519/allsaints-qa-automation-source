const { expect } = require('@playwright/test');
const { StorefrontData } = require('./storefront-data');

function orderable(product, quantity) {
  return Boolean(product?.available && product.readyToOrder && product.productType === 'variant'
    && Number.isFinite(Number(product.availability?.quantityAvailableToSell))
    && Number(product.availability.quantityAvailableToSell) >= quantity
    && Number(product.maxOrderQuantity ?? product.quantities?.max ?? Infinity) >= quantity);
}

// Stock is data selection, not a UI fallback. Transport/schema failures must fail the test.
class CatalogueData {
  constructor(data) { this.data = data; }

  async select({ category, candidates, quantity = 1, count = 1, exclude = [], minColours = 1,
    minImages = 0, sizeChart = false, wornWith = false, eligible = async () => true } = {}) {
    if (!Number.isInteger(quantity) || quantity < 1 || !Number.isInteger(count) || count < 1) throw new Error('Catalogue quantity and count must be positive integers.');
    const cards = candidates || await this.data.catalog(category);
    const selected = [];
    const rejected = [];
    const seen = new Set(exclude);
    const families = new Set();
    for (const card of cards) {
      if (!card.pid || seen.has(card.pid)) continue;
      seen.add(card.pid);
      const { product } = await this.data.json('Product-Variation', { params: { pid: card.pid, quantity } });
      if (!product?.id || String(product.id) !== String(card.pid) || !Array.isArray(product.variationAttributes)) throw new Error(`Invalid catalogue model for ${card.pid}.`);
      const family = card.name || product.productName || product.name || product.masterPid || card.pid;
      const sizes = product.variationAttributes.find(a => a.id === 'size')?.values;
      const colours = product.variationAttributes.find(a => a.id === 'color')?.values || [];
      if (families.has(family) || !sizes || (minColours > 1 && colours.filter(v => !v.isHideColorSwatch).length < minColours)
        || (minImages && (product.images?.large?.length || 0) < minImages)
        || (sizeChart && !product.sizeChartId) || (wornWith && !product.recommendations?.length)) {
        rejected.push(`${card.pid}: missing required product features`);
        continue;
      }
      let found;
      for (const size of sizes) {
        if (!size.productId || !size.selectable || Number(size.stock) < quantity) continue;
        const variant = (await this.data.json('Product-Variation', { params: { pid: size.productId, quantity } })).product;
        if (!variant?.id || String(variant.id) !== String(size.productId)) throw new Error('Variant lookup returned a different product.');
        if (variant.available && variant.readyToOrder && !Number.isFinite(Number(variant.availability?.quantityAvailableToSell))) {
          throw new Error(`Variant ${variant.id} is missing live stock information.`);
        }
        if (!orderable(variant, quantity) || selected.some(item => item.variant.id === variant.id)) continue;
        if (!await eligible(variant)) continue;
        const path = card.path || variant.selectedProductUrl;
        if (path && new URL(path, this.data.baseURL).origin !== this.data.baseURL) throw new Error('Product links must stay on the storefront.');
        found = { ...card, path, name: card.name || product.productName || product.name, variant, size: size.displayValue, sizeValue: size.value };
        break;
      }
      if (!found) { rejected.push(`${card.pid}: no eligible variant with stock >= ${quantity}`); continue; }
      families.add(family);
      selected.push(found);
      if (selected.length === count) return selected;
    }
    throw new Error(`Live catalogue cannot supply ${count} suitable product(s), quantity ${quantity}. Found ${selected.length}. ${rejected.join('; ')}`);
  }

  static async fromPage(page, options) {
    await expect(options.tiles.first(), 'The product section must render its catalogue tiles').toBeAttached();
    const cards = await options.tiles.evaluateAll(tiles => tiles.map(tile => ({
      pid: tile.getAttribute('data-pid'), name: tile.querySelector('[data-tau="product_name"]')?.textContent.trim(),
      path: tile.querySelector('[data-tau="product_name"]')?.getAttribute('href')
    })));
    const [selected] = await new CatalogueData(new StorefrontData(page)).select({ candidates: cards });
    const index = cards.findIndex(card => card.pid === selected.pid);
    return { ...selected, tile: options.tiles.nth(index) };
  }
}
module.exports = { CatalogueData, orderable };
