// Installed by Neuro's site kit.
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { ApiKeysPage } from "@/lib/neuro/api-keys-page";
import { neuroConfig } from "@/lib/neuro/neuro-config";

export const Route = createFileRoute("/developers")({
  ssr: false,
  head: () => ({
    meta: [{ title: "API" }, { name: "robots", content: "noindex" }],
  }),
  component: DevelopersPage,
});

function DevelopersPage() {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  const getToken = useCallback(
    async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    [],
  );
  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-6 bg-background px-4 py-8 text-foreground">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">API</h1>
        <Button asChild variant="outline">
          <a href="/">Back to the app</a>
        </Button>
      </header>
      <section className="space-y-3">
        <h2 className="font-semibold">Addresses</h2>
        {neuroConfig.endpoints.map((endpoint) => (
          <div key={endpoint.path} className="rounded-lg border border-border bg-card p-4">
            <code className="break-all">GET {endpoint.path}</code>
            <p className="mt-1 text-sm text-muted-foreground">{endpoint.about}</p>
          </div>
        ))}
        <p className="text-sm text-muted-foreground">
          Send your key as <code>Authorization: Bearer YOUR_KEY</code>. Keep it out of web pages and
          chats.
        </p>
      </section>
      {userId === null && (
        <Button asChild>
          <a href={neuroConfig.signInPath}>Sign in to make a key</a>
        </Button>
      )}
      {userId && <ApiKeysPage key={userId} endpoint="/api/public/neuro/keys" getToken={getToken} />}
    </main>
  );
}
