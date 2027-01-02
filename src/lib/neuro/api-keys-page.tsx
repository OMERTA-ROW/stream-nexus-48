// Installed by Neuro's site kit.
import { useCallback, useEffect, useState, type FormEvent } from "react";

type ApiKey = {
  id: string;
  name: string;
  key_hint: string;
  scopes: string[];
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};
type Credits = { used: number; monthly_limit: number; renews_on: string };
type Props = { endpoint: string; getToken: () => Promise<string | null> };

/** A website's API page. Members make, copy and turn off their own keys. */
export function ApiKeysPage({ endpoint, getToken }: Props) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [scopes, setScopes] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Credits | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
  const [made, setMade] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const send = useCallback(
    async (method: string, query = "", body?: unknown) => {
      const token = await getToken();
      const response = await fetch(endpoint + query, {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "Something went wrong. Try again.");
      return data;
    },
    [endpoint, getToken],
  );

  const load = useCallback(async () => {
    const data = await send("GET");
    setKeys(data.keys);
    setScopes(data.scopes);
    setCredits(data.credits);
  }, [send]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load().catch((error: Error) => setMessage(error.message));
  }, [load]);

  const make = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const data = await send("POST", "", { name, scopes: chosen, days });
      setMade(data.key);
      setName("");
      await load();
    });
  };

  return (
    <section className="mx-auto max-w-2xl space-y-6 p-4">
      <h1 className="text-2xl font-semibold">API keys</h1>
      {message && (
        <p role="alert" className="rounded border p-3">
          {message}
        </p>
      )}
      {credits && (
        <div className="space-y-2 rounded border p-4">
          <p>
            <strong>{Math.max(0, credits.monthly_limit - credits.used).toLocaleString()}</strong> of{" "}
            {credits.monthly_limit.toLocaleString()} API credits left this month
          </p>
          <progress
            className="block h-2 w-full"
            aria-label="API credits used"
            max={Math.max(1, credits.monthly_limit)}
            value={Math.min(credits.used, credits.monthly_limit)}
          />
          <small>
            All your keys share these. They start over on{" "}
            {new Date(credits.renews_on).toLocaleDateString(undefined, { timeZone: "UTC" })}.
          </small>
        </div>
      )}
      {made && (
        <div className="space-y-2 rounded border p-4">
          <p>Copy this key now. It won't be shown again.</p>
          <code className="block break-all">{made}</code>
          <button
            type="button"
            className="min-h-11 rounded border px-4"
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(made);
                setMessage("Copied.");
              })
            }
          >
            Copy
          </button>{" "}
          <button
            type="button"
            className="min-h-11 rounded border px-4"
            onClick={() => setMade(null)}
          >
            Done
          </button>
        </div>
      )}
      <form onSubmit={make} className="space-y-4 rounded border p-4">
        <label className="block">
          Name
          <input
            required
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded border bg-transparent px-3"
          />
        </label>
        <fieldset>
          <legend>What it can do</legend>
          {Object.entries(scopes).map(([scope, label]) => (
            <label key={scope} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={chosen.includes(scope)}
                onChange={(event) =>
                  setChosen((now) =>
                    event.target.checked ? [...now, scope] : now.filter((one) => one !== scope),
                  )
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label className="block">
          Works for
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="ml-2 min-h-11 rounded border bg-transparent px-2"
          >
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </label>
        <button
          disabled={busy || !chosen.length}
          className="min-h-11 rounded border px-4 disabled:opacity-50"
        >
          Make key
        </button>
      </form>
      <ul className="space-y-2">
        {keys.map((key) => {
          const off = Boolean(key.revoked_at) || new Date(key.expires_at) <= new Date();
          return (
            <li
              key={key.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"
            >
              <span>
                {key.name} <code aria-label={`ends in ${key.key_hint}`}>••••{key.key_hint}</code>
                <br />
                <small>
                  {key.revoked_at
                    ? "Turned off"
                    : `${off ? "Expired" : "Working. Expires"} ${new Date(key.expires_at).toLocaleDateString()}`}
                </small>
              </span>
              {!off && (
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded border px-4"
                  onClick={() =>
                    void run(async () => {
                      await send("DELETE", `?id=${key.id}`);
                      await load();
                    })
                  }
                >
                  Turn off
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
