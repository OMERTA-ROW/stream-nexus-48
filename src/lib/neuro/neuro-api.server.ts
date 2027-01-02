// Installed by Neuro's site kit.
/**
 * Lets a website make API keys for its own members, and check them. Server code only.
 *
 * rpc(name, args)     -> calls one neuro_api_ function as the website's server, returns its data
 * getUserId(request)  -> the signed-in member's id, checked with the sign-in service, or null
 * scopes              -> what a key may be allowed to do, such as { "posts:read": "Read public posts" }
 */
export type ProjectApiOptions = {
  prefix: string;
  scopes: Record<string, string>;
  rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  getUserId: (request: Request) => Promise<string | null>;
  /** Is this person still an approved member of the website? Asked when a key is made and every time one is used. */
  isMember: (userId: string) => Promise<boolean>;
  callsPerMinute?: number;
  /** What each member may spend in a month, across all their keys. */
  creditsPerMonth?: number;
};
type KeyUse = {
  user_id: string;
  outcome: "ok" | "scope" | "busy" | "credits";
  credits_left: number | null;
};

export function createProjectApi({
  prefix,
  scopes,
  rpc,
  getUserId,
  isMember,
  callsPerMinute = 30,
  creditsPerMonth = 1000,
}: ProjectApiOptions) {
  if (!/^[a-z]{2,12}$/.test(prefix) || !Object.keys(scopes).length)
    throw new Error("The API needs a short name and at least one permission");
  if (!Number.isInteger(creditsPerMonth) || creditsPerMonth < 0)
    throw new Error("Monthly credits must be a whole number");
  const first = (data: unknown) => (Array.isArray(data) ? data[0] : data) ?? null;
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  const hex = (bytes: Uint8Array) =>
    [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const fingerprint = async (key: string) =>
    hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));

  return {
    /** Serves the API page: GET lists keys, POST makes one, DELETE ?id= turns one off. */
    async keys(request: Request): Promise<Response> {
      const userId = await getUserId(request);
      if (!userId) return reply(401, { error: "Sign in first." });
      // Keys can still be seen and turned off without a role. Making one needs approval.
      if (request.method === "POST" && !(await isMember(userId)))
        return reply(403, { error: "Your account isn't approved for API keys yet." });
      if (request.method === "GET")
        return reply(200, {
          scopes,
          callsPerMinute,
          credits: first(
            await rpc("neuro_api_credit_status", { p_user: userId, p_credits: creditsPerMonth }),
          ),
          keys: (await rpc("neuro_api_list", { p_user: userId })) ?? [],
        });
      if (request.method === "DELETE") {
        const id = new URL(request.url).searchParams.get("id") ?? "";
        if (!/^[0-9a-f-]{36}$/i.test(id)) return reply(422, { error: "That isn't a key." });
        return (await rpc("neuro_api_revoke", { p_user: userId, p_id: id }))
          ? reply(200, { ok: true })
          : reply(404, { error: "That key is already off." });
      }
      if (request.method !== "POST") return reply(405, { error: "Not allowed." });
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
        return reply(415, { error: "Send JSON." });
      const { name, scopes: asked, days = 90 } = (await request.json().catch(() => null)) ?? {};
      if (typeof name !== "string" || !name.trim() || name.trim().length > 60)
        return reply(422, {
          error: "Give the key a name of up to 60 characters.",
        });
      if (
        !Array.isArray(asked) ||
        !asked.length ||
        asked.some((scope: unknown) => typeof scope !== "string" || !Object.hasOwn(scopes, scope))
      )
        return reply(422, { error: "Choose what the key can do." });
      if (!Number.isInteger(days) || days < 1 || days > 365)
        return reply(422, { error: "Choose between 1 and 365 days." });
      const key = `${prefix}_live_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
      const id = await rpc("neuro_api_create", {
        p_user: userId,
        p_name: name.trim(),
        p_scopes: [...new Set(asked)],
        p_days: days,
        p_hash: await fingerprint(key),
        p_hint: key.slice(-4),
      });
      // Shown this once. Only its fingerprint is kept.
      return id
        ? reply(201, { id, key })
        : reply(409, {
            error: "You already have 10 active keys. Turn one off first.",
          });
    },

    /** Guards one API address and charges its cost. Returns who called, or a Response to send back. */
    async check(
      request: Request,
      scope: string,
      cost = 1,
    ): Promise<Response | { userId: string; creditsLeft: number }> {
      const key = /^Bearer (\S{40,100})$/.exec(request.headers.get("authorization") ?? "")?.[1];
      const data = key?.startsWith(`${prefix}_live_`)
        ? await rpc("neuro_api_use", {
            p_hash: await fingerprint(key),
            p_limit: callsPerMinute,
            p_scope: scope,
            p_cost: cost,
            p_credits: creditsPerMonth,
          })
        : null;
      const row = first(data) as KeyUse | null;
      if (!row) return reply(401, { error: "That API key isn't valid." });
      if (row.outcome === "scope")
        return reply(403, { error: "This key isn't allowed to do that." });
      if (row.outcome === "busy") return reply(429, { error: "Too many calls. Wait a minute." });
      if (row.outcome !== "ok")
        return reply(402, { error: "You're out of API credits for this month." });
      if (!(await isMember(row.user_id)))
        return reply(403, { error: "This account no longer has access." });
      return { userId: row.user_id, creditsLeft: row.credits_left ?? 0 };
    },
  };
}
