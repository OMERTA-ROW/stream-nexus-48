import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { financeViews, formatMoney, type FinanceResult, type FinanceView } from "@/lib/finance";
import { getFinanceBalance, getFinanceView } from "@/lib/finance.functions";

export const Route = createFileRoute("/finance")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Financial Command Center" }, { name: "robots", content: "noindex" }],
  }),
  component: FinancePage,
});

/** Owner only, live from Stripe, read-only. The server decides access on every read. */
function FinancePage() {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 bg-background px-4 py-8 text-foreground">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Financial Command Center</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Live from Stripe and read-only. It covers the whole Stripe account, not only this app.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/">Back to the app</Link>
        </Button>
      </header>
      {userId === undefined && <p role="status">Checking your sign-in…</p>}
      {userId === null && <p>Sign in as the owner first, then open this page again.</p>}
      {userId && <Finance userId={userId} />}
    </main>
  );
}

function Finance({ userId }: { userId: string }) {
  const [view, setView] = useState<FinanceView>("collections");
  const balanceFn = useServerFn(getFinanceBalance);
  const viewFn = useServerFn(getFinanceView);
  const options = {
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  } as const;
  const balance = useQuery({
    queryKey: ["finance", userId, "balance"],
    queryFn: () => balanceFn(),
    ...options,
  });
  const allowed = balance.data?.state === "ok" || balance.data?.state === "error";
  const rows = useQuery({
    queryKey: ["finance", userId, view],
    queryFn: () => viewFn({ data: { view } }),
    enabled: allowed,
    ...options,
  });
  const b = balance.data;
  const r = rows.data;
  return (
    <>
      <section aria-label="Balance" className="grid gap-3 sm:grid-cols-2">
        <Message q={balance} />
        {b?.state === "ok" &&
          (["available", "pending"] as const).map((k) => (
            <div
              key={k}
              className="rounded-lg border border-border bg-card p-4 text-card-foreground"
            >
              <h2 className="text-sm text-muted-foreground">
                {k === "available" ? "Available" : "On the way"}
              </h2>
              {b.data[k].map((m) => (
                <p key={m.currency} className="text-2xl font-semibold">
                  {formatMoney(m)}
                </p>
              ))}
              {b.data[k].length === 0 && <p className="text-sm">Stripe reports none.</p>}
            </div>
          ))}
      </section>
      {allowed && (
        <section aria-label="Records" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {financeViews.map((v) => (
              <Button
                key={v.id}
                size="sm"
                variant={view === v.id ? "default" : "outline"}
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => {
                void balance.refetch();
                void rows.refetch();
              }}
            >
              Refresh
            </Button>
          </div>
          <Message q={rows} />
          {r?.state === "ok" && (
            <>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-foreground">
                    <tr>
                      {["Date", "Amount", "Status", "Detail", "Stripe ID"].map((h) => (
                        <th key={h} className="p-3 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.data.rows.map((x) => (
                      <tr key={x.id} className="border-t border-border">
                        <td className="whitespace-nowrap p-3">{new Date(x.at).toLocaleString()}</td>
                        <td className="whitespace-nowrap p-3">
                          {x.money ? formatMoney(x.money) : "See Stripe"}
                        </td>
                        <td className="p-3">{x.status.replace(/_/g, " ")}</td>
                        <td className="p-3">{x.detail}</td>
                        <td className="p-3 font-mono text-xs">{x.id}</td>
                      </tr>
                    ))}
                    {r.data.rows.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-muted-foreground">
                          Stripe reports none yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">
                Read at {new Date(r.checkedAt).toLocaleString()}.
                {r.data.more && " Showing the newest 50. Stripe has more."}
              </p>
            </>
          )}
        </section>
      )}
      <p className="text-xs text-muted-foreground">
        Royalties, tax records and API bills have no live source connected, so they are not shown.
        Refunds and payouts are made in Stripe or in G-Code.
      </p>
    </>
  );
}

function Message({
  q,
}: {
  q: {
    isFetching: boolean;
    isError: boolean;
    data?: FinanceResult<unknown> | undefined;
  };
}) {
  if (q.isError) return <p role="alert">This could not be read. Sign in again, then refresh.</p>;
  if (q.data && q.data.state !== "ok") return <p role="alert">{q.data.message}</p>;
  if (q.isFetching && !q.data) return <p role="status">Reading from Stripe…</p>;
  return null;
}
