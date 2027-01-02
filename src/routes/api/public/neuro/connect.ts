// Installed by Neuro's site kit.
import { createFileRoute } from "@tanstack/react-router";

/** Neuro reads this site's key fingerprint here. The key itself is never shown. */
export const Route = createFileRoute("/api/public/neuro/connect")({
  server: {
    handlers: {
      GET: async () => (await import("@/lib/neuro/neuro.server")).neuroSite.connect(),
    },
  },
});
