// Installed by Neuro's site kit.
import { createFileRoute } from "@tanstack/react-router";

const keys = async ({ request }: { request: Request }) =>
  (await import("@/lib/neuro/neuro.server")).projectApi.keys(request);

/** A signed-in member's own API keys: list, make, turn off. */
export const Route = createFileRoute("/api/public/neuro/keys")({
  server: { handlers: { GET: keys, POST: keys, DELETE: keys } },
});
