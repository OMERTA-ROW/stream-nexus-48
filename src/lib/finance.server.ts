import { z } from "zod";
import type { FinanceResult, FinanceRow, FinanceView, Money } from "./finance";

/** Read-only Stripe adapter: fixed origin, GET only. Nothing here can move money. */
const ORIGIN = "https://api.stripe.com/v1";
const MAX_BYTES = 2_000_000;

export type OwnerCheck = {
  ownerEmail: string | undefined;
  email: string | undefined;
  emailConfirmed: boolean;
  hasAuthenticator: boolean;
  aal: unknown;
};
/** Null means allowed. Everything unknown is refused. */
export function financeRefusal(c: OwnerCheck): {
  state: "denied" | "setup";
  message: string;
  ownerNeedsCode?: true;
} | null {
  const owner = c.ownerEmail?.trim().toLowerCase();
  if (!owner) return { state: "setup", message: "Setup required: OWNER_EMAIL" };
  if (!c.emailConfirmed || c.email?.trim().toLowerCase() !== owner)
    return { state: "denied", message: "Only the owner can open this page." };
  if (c.hasAuthenticator && c.aal !== "aal2")
    return {
      state: "denied",
      message: "Sign in with your two-step code, then open this again.",
      ownerNeedsCode: true,
    };
  return null;
}

const money = z.object({ amount: z.number(), currency: z.string() });
const balance = z.object({
  available: z.array(money),
  pending: z.array(money),
});
const base = { id: z.string(), created: z.number() };
const list = <T extends z.ZodTypeAny>(row: T) =>
  z.object({ data: z.array(row), has_more: z.boolean() });
const at = (seconds: number) => new Date(seconds * 1000).toISOString();

/** Customer names, emails and card details are never picked up from Stripe's reply. */
const views: Record<
  FinanceView,
  {
    path: string;
    parse: (body: unknown) => { rows: FinanceRow[]; more: boolean };
  }
> = {
  collections: {
    path: "/charges?limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          amount: z.number(),
          currency: z.string(),
          status: z.string(),
          amount_refunded: z.number(),
          disputed: z.boolean(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((c) => ({
          id: c.id,
          at: at(c.created),
          status: c.status,
          detail: [c.disputed && "Disputed", c.amount_refunded > 0 && "Refunded in part or full"]
            .filter(Boolean)
            .join(" · "),
          money: { amount: c.amount, currency: c.currency },
        })),
      };
    },
  },
  subscriptions: {
    path: "/subscriptions?status=all&limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          status: z.string(),
          cancel_at_period_end: z.boolean(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((s) => ({
          id: s.id,
          at: at(s.created),
          status: s.status,
          detail: s.cancel_at_period_end ? "Ends after this period" : "",
          money: null,
        })),
      };
    },
  },
  invoices: {
    path: "/invoices?limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          status: z.string().nullable(),
          number: z.string().nullable(),
          total: z.number(),
          currency: z.string(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((i) => ({
          id: i.id,
          at: at(i.created),
          status: i.status ?? "Not reported",
          detail: i.number ?? "",
          money: { amount: i.total, currency: i.currency },
        })),
      };
    },
  },
  refunds: {
    path: "/refunds?limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          status: z.string().nullable(),
          amount: z.number(),
          currency: z.string(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((x) => ({
          id: x.id,
          at: at(x.created),
          status: x.status ?? "Not reported",
          detail: "",
          money: { amount: x.amount, currency: x.currency },
        })),
      };
    },
  },
  payouts: {
    path: "/payouts?limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          status: z.string(),
          amount: z.number(),
          currency: z.string(),
          arrival_date: z.number(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((x) => ({
          id: x.id,
          at: at(x.created),
          status: x.status,
          detail: `Bank date ${at(x.arrival_date).slice(0, 10)}`,
          money: { amount: x.amount, currency: x.currency },
        })),
      };
    },
  },
  ledger: {
    path: "/balance_transactions?limit=50",
    parse: (body) => {
      const r = list(
        z.object({
          ...base,
          type: z.string(),
          status: z.string(),
          net: z.number(),
          fee: z.number(),
          currency: z.string(),
        }),
      ).parse(body);
      return {
        more: r.has_more,
        rows: r.data.map((x) => ({
          id: x.id,
          at: at(x.created),
          status: x.status,
          detail: x.type.replace(/_/g, " "),
          money: { amount: x.net, currency: x.currency },
        })),
      };
    },
  },
};

async function read<T>(
  path: string,
  key: string | undefined,
  parse: (body: unknown) => T,
  request: typeof fetch,
): Promise<FinanceResult<T>> {
  if (!key) return { state: "setup", message: "Setup required: STRIPE_READ_KEY" };
  // A full key can move money and a test key shows pretend money, so both are refused.
  if (!/^rk_live_[A-Za-z0-9]+$/.test(key))
    return {
      state: "setup",
      message:
        "STRIPE_READ_KEY must be a live, restricted, read-only Stripe key (it starts with rk_live_).",
    };
  try {
    const response = await request(`${ORIGIN}${path}`, {
      method: "GET",
      redirect: "manual",
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return {
        state: "error",
        message:
          response.status === 401
            ? "Stripe refused the key. Make a new restricted key."
            : response.status === 403
              ? "The Stripe key is not allowed to read this. Give it read permission for this page."
              : `Stripe did not answer the read (HTTP ${response.status}).`,
      };
    }
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error("Reply too large");
    return {
      state: "ok",
      checkedAt: new Date().toISOString(),
      data: parse(JSON.parse(text)),
    };
  } catch {
    return {
      state: "error",
      message: "Stripe's reply could not be verified. Nothing is shown.",
    };
  }
}

export const readBalance = (key: string | undefined, request: typeof fetch = fetch) =>
  read<{ available: Money[]; pending: Money[] }>("/balance", key, (b) => balance.parse(b), request);
export const readFinanceView = (
  view: FinanceView,
  key: string | undefined,
  request: typeof fetch = fetch,
) => read(views[view].path, key, views[view].parse, request);
