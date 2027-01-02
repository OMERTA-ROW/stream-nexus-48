// Installed by Neuro's site kit.
/**
 * Connects one website to Neuro. Server code only, with no keys to copy and no packages.
 *
 * The site makes its own key and keeps it in its server-only database. It publishes only
 * the key's SHA-256 hash, which Neuro reads at the address on the owner's list. Neuro then
 * tells the site to open its Duffle Bag, now and whenever the bag changes.
 */
export type NeuroBag = {
  projectId: string;
  version: string;
  emergencyStop: boolean;
  keys: {
    id: string;
    providerId: string;
    name: string;
    expiresAt: string | null;
  }[];
  githubKey: { lastsMinutes: number } | null;
  web: {
    question: string;
    answer: string;
    sources: { url: string; title: string }[];
    answeredAt: string;
  } | null;
};
export type NeuroKey = {
  secret: string;
  providerId: string;
  expiresAt: string | null;
};
export type NeuroStorage = {
  /** The saved key, or null. */
  loadKey(): Promise<string | null>;
  /** Saves the key only if none exists yet. */
  createKey(key: string): Promise<void>;
  loadBag(): Promise<{ bag: NeuroBag; openedAt: string } | null>;
  saveBag(bag: NeuroBag): Promise<void>;
  /** True for one caller at most every 30 seconds, so strangers can't make the site busy. */
  claimUpdate(): Promise<boolean>;
};
export type NeuroSiteOptions = {
  neuroUrl: string;
  projectId: string;
  storage: NeuroStorage;
  /** Pages and addresses this site really has, such as { hub: "/neuro" }. */
  contracts?: { hub?: string; apiPage?: string; api?: string };
  fetchImpl?: typeof fetch;
};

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

export function createNeuroSite({
  neuroUrl,
  projectId,
  storage,
  contracts = {},
  fetchImpl = fetch,
}: NeuroSiteOptions) {
  const origin = new URL(neuroUrl).origin;
  if (!origin.startsWith("https://")) throw new Error("Neuro needs an https address");

  async function siteKey(): Promise<string> {
    const saved = await storage.loadKey();
    if (saved) return saved;
    await storage.createKey(`neurosite_${hex(crypto.getRandomValues(new Uint8Array(32)))}`);
    // Two first visits can race. Whichever key was saved is the one both use.
    const winner = await storage.loadKey();
    if (!winner) throw new Error("The site key could not be saved");
    return winner;
  }

  async function call(method: string, path: string) {
    const response = await fetchImpl(
      `${origin}/v1/projects/${encodeURIComponent(projectId)}/${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${await siteKey()}`,
          accept: "application/json",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      },
    );
    return {
      status: response.status,
      body: await response.json().catch(() => null),
    };
  }

  /** Opens this project's Duffle Bag and keeps a copy: key names and the latest web answer. */
  async function openBag(): Promise<NeuroBag> {
    const { status, body } = await call("GET", "bag");
    if (status !== 200 || body?.bag?.projectId !== projectId)
      throw new Error(`Neuro did not hand over the bag (${status})`);
    await storage.saveBag(body.bag);
    return body.bag;
  }

  return {
    openBag,

    /** Answers GET /api/public/neuro/connect. The hash is safe to show. */
    async connect(): Promise<Response> {
      const key = new TextEncoder().encode(await siteKey());
      const keyHash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", key)));
      return reply(200, { projectId, keyHash, contracts });
    },

    /** Answers POST /api/public/neuro/update. Anyone may knock; the site only ever asks Neuro. */
    async update(): Promise<Response> {
      if (!(await storage.claimUpdate())) return reply(429, { ok: false });
      try {
        await openBag();
        return reply(200, { ok: true });
      } catch {
        return reply(502, { ok: false });
      }
    },

    /** Picks up one key named in the bag. Use it in memory only. */
    async pickUp(keyId: string): Promise<NeuroKey> {
      const { status, body } = await call("GET", `credentials/${encodeURIComponent(keyId)}`);
      if (status !== 200 || typeof body?.credential?.secret !== "string")
        throw new Error(`Neuro did not hand over that key (${status})`);
      return body.credential;
    },

    /** A read-only GitHub key that lasts one hour. Never send it to a browser or a log. */
    async githubKey(): Promise<NeuroKey> {
      const { status, body } = await call("POST", "github-key");
      if (status !== 201 || typeof body?.credential?.secret !== "string")
        throw new Error(`Neuro did not issue a key (${status})`);
      return body.credential;
    },
  };
}
