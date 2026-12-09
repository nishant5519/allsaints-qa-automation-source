// Authentication stays in worker memory. Each test receives a copy in a fresh
// context; server-side account/cart access is still controlled by the lease.
class CustomerSessions {
  constructor() { this.states = new Map(); }
  key(baseURL, account) { return `${new URL(baseURL).origin}|${account.email.trim().toLowerCase()}`; }
  get(baseURL, account) {
    const state = this.states.get(this.key(baseURL, account));
    return state ? structuredClone(state) : undefined;
  }
  save(baseURL, account, state) {
    const host = new URL(baseURL).hostname;
    const cookies = state.cookies.filter(cookie => {
      const domain = cookie.domain.replace(/^\./, '');
      return domain === host || (domain.includes('.') && host.endsWith('.' + domain));
    });
    this.states.set(this.key(baseURL, account), structuredClone({ cookies, origins: [] }));
  }
  clear(baseURL, account) { this.states.delete(this.key(baseURL, account)); }
}
module.exports = { CustomerSessions };
