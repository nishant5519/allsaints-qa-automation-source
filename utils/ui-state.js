const { expect } = require('@playwright/test');

// Alternatives must represent valid states of the same feature. Their declared
// order defines priority when both are visible; absence never selects a state.
async function waitForVisibleState(states, { timeout, message } = {}) {
  const entries = Object.entries(states);
  if (!entries.length) throw new Error('At least one UI state is required.');
  let selected;
  await expect.poll(async () => {
    selected = undefined;
    for (const [name, locator] of entries) {
      if (await locator.isVisible()) {
        selected = name;
        break;
      }
    }
    return selected;
  }, { ...(timeout === undefined ? {} : { timeout }),
    message: message || `Expected a visible UI state: ${entries.map(([name]) => name).join(', ')}`
  }).not.toBeUndefined();
  return selected;
}

module.exports = { waitForVisibleState };
