// Installed by Neuro's site kit.
import { createFileRoute } from "@tanstack/react-router";

/** Neuro knocks here when the Duffle Bag changes. The site then asks Neuro for it. */
export const Route = createFileRoute("/api/public/neuro/update")({
  server: {
    handlers: {
      POST: async () => (await import("@/lib/neuro/neuro.server")).neuroSite.update(),
    },
  },
});
