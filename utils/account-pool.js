const fs = require('fs');
const os = require('os');
const path = require('path');
const { acquireAccountLease } = require('./account-lease');

function loadAccountPool(env = process.env) {
  let entries;
  if (env.ALLSAINTS_ACCOUNT_POOL_FILE) {
    try { entries = JSON.parse(fs.readFileSync(path.resolve(env.ALLSAINTS_ACCOUNT_POOL_FILE), 'utf8')); }
    catch { throw new Error('Cannot read the account pool. Supply a valid ignored JSON file; credentials are never included in this error.'); }
    if (!Array.isArray(entries) || !entries.length) throw new Error('The account pool must be a non-empty array.');
  } else {
    entries = [{ id: 'primary', emailEnv: 'ALLSAINTS_EMAIL', passwordEnv: 'ALLSAINTS_PASSWORD' }];
  }
  const emails = new Set();
  const ids = new Set();
  return entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error(`Account pool entry ${index + 1} is invalid.`);
    const email = entry.emailEnv ? env[entry.emailEnv] : entry.email;
    const password = entry.passwordEnv ? env[entry.passwordEnv] : entry.password;
    const id = entry.id || `account-${index + 1}`;
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      throw new Error(`Account pool entry ${index + 1} requires an email and password.`);
    }
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new Error('Account pool IDs must be unique simple labels.');
    const normalized = email.trim().toLowerCase();
    if (emails.has(normalized)) throw new Error('Each account pool entry must identify a different customer.');
    emails.add(normalized); ids.add(id);
    return { id, email: email.trim(), password };
  });
}

function reserveWorkerAccount(accounts, baseURL, parallelIndex, {
  directory = path.join(os.tmpdir(), 'allsaints-account-worker-slots')
} = {}) {
  // Parallel indexes are global across projects, so modulo alone can collide.
  // Reserve a distinct slot for the worker's lifetime, including across processes.
  for (let offset = 0; offset < accounts.length; offset += 1) {
    const account = accounts[(parallelIndex + offset) % accounts.length];
    try {
      const lease = acquireAccountLease(account, baseURL, { directory });
      return { account: { ...account }, release: () => lease.release() };
    } catch (error) { if (error.code !== 'ACCOUNT_LEASE_BUSY') throw error; }
  }
  throw new Error('All customer account slots are already reserved. Finish the other run or inspect interrupted worker slots before starting more customer workers.');
}

module.exports = { loadAccountPool, reserveWorkerAccount };
