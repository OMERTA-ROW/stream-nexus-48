import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { financeViews, type FinanceView } from "./finance";

const viewIds = financeViews.map((v) => v.id) as [FinanceView, ...FinanceView[]];

/** Checked on every read, against the sign-in server, before the Stripe key is touched. */
async function refusal(c: { supabase: SupabaseClient<Database>; claims: object }) {
  setResponseHeader("Cache-Control", "private, no-store");
  const { financeRefusal } = await import("./finance.server");
  const { data, error } = await c.supabase.auth.getUser();
  const user = error ? null : data.user;
  return financeRefusal({
    ownerEmail: process.env["OWNER_EMAIL"],
    email: user?.email,
    emailConfirmed: Boolean(user?.email_confirmed_at),
    hasAuthenticator: Boolean(user?.factors?.some((f) => f.status === "verified")),
    aal: (c.claims as Record<string, unknown>)["aal"],
  });
}

/** Only decides whether to show the Finance button. Each read is still checked on its own. */
export const isFinanceOwner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const refused = await refusal(context);
    // The owner still sees the button when only the two-step code is missing.
    return !refused || refused.ownerNeedsCode === true;
  });

export const getFinanceBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const refused = await refusal(context);
    if (refused) return { state: refused.state, message: refused.message };
    const { readBalance } = await import("./finance.server");
    return readBalance(process.env["STRIPE_READ_KEY"]);
  });

export const getFinanceView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ view: z.enum(viewIds) }).parse(value))
  .handler(async ({ data, context }) => {
    const refused = await refusal(context);
    if (refused) return { state: refused.state, message: refused.message };
    const { readFinanceView } = await import("./finance.server");
    return readFinanceView(data.view, process.env["STRIPE_READ_KEY"]);
  });
