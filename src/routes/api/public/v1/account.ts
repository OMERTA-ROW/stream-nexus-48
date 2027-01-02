// Installed by Neuro's site kit.
import { createFileRoute } from "@tanstack/react-router";

/** The simplest API call: says which account a key belongs to. */
export const Route = createFileRoute("/api/public/v1/account")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { projectApi } = await import("@/lib/neuro/neuro.server");
        const caller = await projectApi.check(request, "account:read");
        if (caller instanceof Response) return caller;
        return Response.json(
          { accountId: caller.userId, creditsLeft: caller.creditsLeft },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
