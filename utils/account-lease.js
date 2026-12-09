const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash, randomUUID } = require('crypto');

function leasePaths(account, baseURL, directory) {
  if (!account.email || !account.password) throw new Error('A configured test account requires email and password.');
  const key = createHash('sha256').update(`${new URL(baseURL).origin}|${account.email.trim().toLowerCase()}`).digest('hex');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return { lock: path.join(directory, key), readers: path.join(directory, key + '.readers'), queue: path.join(directory, key + '.queue') };
}

function writeMetadata(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(temporary, file); } finally {
    try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function busy(lock) {
  return Object.assign(new Error(`The configured customer account is already leased. Do not overlap account writers with readers or other writers. An interrupted run requires data recovery before clearing ${lock}.`), { code: 'ACCOUNT_LEASE_BUSY' });
}

function acquireAccountLease(account, baseURL, { directory = path.join(os.tmpdir(), 'allsaints-account-leases') } = {}) {
  const { lock, readers } = leasePaths(account, baseURL, directory);
  const ownerFile = path.join(lock, 'owner.json');
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw busy(lock);
  }
  // Claim the writer first, then inspect registered readers. Readers register
  // before checking the writer, so either side must observe an overlap.
  if (fs.existsSync(readers) && fs.readdirSync(readers).length) {
    fs.rmdirSync(lock);
    throw busy(readers);
  }
  const token = randomUUID();
  writeMetadata(ownerFile, { pid: process.pid, token });
  let released = false;
  return {
    directory: lock,
    quarantine() {
      const owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
      if (owner.token !== token) throw new Error('Account lease ownership changed; refusing to quarantine another run’s lease.');
      fs.writeFileSync(path.join(lock, 'recovery-required'), 'Basket/wishlist recovery is required.\n', { mode: 0o600 });
    },
    release() {
      if (released) return;
      if (fs.existsSync(path.join(lock, 'recovery-required'))) throw new Error('The customer account is quarantined; recover its data before releasing the lease.');
      const owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
      if (owner.token !== token) throw new Error('Account lease ownership changed; refusing to release another run’s lease.');
      fs.unlinkSync(ownerFile);
      fs.rmdirSync(lock);
      released = true;
    }
  };
}

function acquireAccountReadLease(account, baseURL, { directory = path.join(os.tmpdir(), 'allsaints-account-leases') } = {}) {
  const { lock, readers } = leasePaths(account, baseURL, directory);
  // Keep this registry directory: deleting it would race a new reader.
  fs.mkdirSync(readers, { recursive: true, mode: 0o700 });
  const token = randomUUID();
  const member = path.join(readers, token + '.json');
  writeMetadata(member, { pid: process.pid, token });
  if (fs.existsSync(lock)) {
    fs.unlinkSync(member);
    throw busy(lock);
  }
  let released = false;
  return {
    directory: readers,
    quarantine() {
      const owner = JSON.parse(fs.readFileSync(member, 'utf8'));
      if (owner.token !== token) throw new Error('Account read lease ownership changed.');
      fs.writeFileSync(path.join(readers, 'recovery-required'), 'Account recovery is required.\n', { mode: 0o600 });
    },
    release() {
      if (released) return;
      if (fs.existsSync(path.join(readers, 'recovery-required'))) throw new Error('The customer account is quarantined; recover its data before releasing the lease.');
      const owner = JSON.parse(fs.readFileSync(member, 'utf8'));
      if (owner.token !== token) throw new Error('Account read lease ownership changed; refusing to release another run’s lease.');
      fs.unlinkSync(member);
      released = true;
    }
  };
}

function readMetadata(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return undefined; // Another live owner released it.
    throw error;
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid account lease owner; manual recovery is required.');
  try { process.kill(pid, 0); return true; } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

function assertRecoverable({ lock, readers }) {
  for (const directory of [lock, readers]) {
    if (fs.existsSync(path.join(directory, 'recovery-required'))) {
      throw new Error(`The customer account is quarantined; recover its data before rerunning. Lease: ${directory}`);
    }
  }
  const owners = [path.join(lock, 'owner.json')];
  if (fs.existsSync(readers)) owners.push(...fs.readdirSync(readers)
    .filter(name => name.endsWith('.json')).map(name => path.join(readers, name)));
  for (const file of owners) {
    const owner = readMetadata(file);
    if (owner && !isProcessAlive(owner.pid)) {
      throw new Error(`An interrupted run still owns the customer account. Inspect and recover the lease before rerunning: ${file}`);
    }
  }
}

// Queue only account ownership; browser assertions and test failures are never retried.
async function waitForAccountLease(account, baseURL, {
  directory = path.join(os.tmpdir(), 'allsaints-account-leases'),
  access = 'exclusive', timeout = 600000, pollInterval = 50
} = {}) {
  if (!['read', 'exclusive'].includes(access)) throw new Error('Unknown account lease access.');
  if (!Number.isFinite(timeout) || timeout < 0 || !Number.isFinite(pollInterval) || pollInterval <= 0) {
    throw new Error('Account lease waiting requires a finite timeout and positive polling interval.');
  }
  const paths = leasePaths(account, baseURL, directory);
  fs.mkdirSync(paths.queue, { recursive: true, mode: 0o700 });
  const token = randomUUID();
  const name = `${process.hrtime.bigint().toString().padStart(24, '0')}-${token}.json`;
  const requestFile = path.join(paths.queue, name);
  writeMetadata(requestFile, { pid: process.pid, token, access });
  const deadline = performance.now() + timeout;
  try {
    while (true) {
      assertRecoverable(paths);
      let eligible = true;
      for (const pending of fs.readdirSync(paths.queue).filter(file => file.endsWith('.json')).sort()) {
        if (pending >= name) break;
        const file = path.join(paths.queue, pending);
        const owner = readMetadata(file);
        if (!owner) continue;
        if (!isProcessAlive(owner.pid)) {
          // A pending request never owned account data. Active leases are retained above.
          try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
          continue;
        }
        if (!['read', 'exclusive'].includes(owner.access)) throw new Error('Invalid account queue entry; inspect ' + file);
        if (access === 'exclusive' || owner.access === 'exclusive') eligible = false;
      }
      if (eligible) {
        try {
          return access === 'read' ? acquireAccountReadLease(account, baseURL, { directory })
            : acquireAccountLease(account, baseURL, { directory });
        } catch (error) {
          if (error.code !== 'ACCOUNT_LEASE_BUSY') throw error;
        }
      }
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new Error(`Timed out waiting for safe customer account access. Inspect active leases in ${directory}; no lease was removed.`);
      await new Promise(resolve => setTimeout(resolve, Math.min(pollInterval, remaining)));
    }
  } finally {
    // Remove only this pending request, never another test's active lease/journal.
    try { fs.unlinkSync(requestFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

module.exports = { acquireAccountLease, acquireAccountReadLease, waitForAccountLease };
