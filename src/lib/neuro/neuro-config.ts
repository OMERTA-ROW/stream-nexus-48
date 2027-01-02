/** What this website shares with Neuro. Nothing here is secret. */
export const neuroConfig = {
  neuroUrl: "https://neuro-intelligence-production-3c028890.up.railway.app",
  projectId: "StreamSyncHub",
  keyPrefix: "stream",
  signInPath: "/auth",
  contracts: { apiPage: "/developers", api: "/api/public/v1" },
  /** API credits each member gets a month. One call uses one credit. */
  creditsPerMonth: 1000,
  scopes: { "account:read": "See which account this key belongs to" } as Record<string, string>,
  endpoints: [{ path: "/api/public/v1/account", about: "Which account the key belongs to." }],
};
