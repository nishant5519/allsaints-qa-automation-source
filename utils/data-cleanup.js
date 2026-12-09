const fs = require('fs');

async function withDataCleanup(run, restore, { account, journal, label }) {
  try {
    return await run();
  } finally {
    try {
      await restore();
      fs.unlinkSync(journal);
    } catch (error) {
      account?.quarantine();
      const recovery = account ? 'the customer lease is retained for recovery' : 'inspect the recovery data before rerunning';
      throw new Error(`${label} restoration failed. Recovery data is saved at ${journal}; ${recovery}.`, { cause: error });
    }
  }
}

module.exports = { withDataCleanup };
