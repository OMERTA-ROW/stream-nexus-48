/** Shared shapes for the Financial Command Center. Amounts are in the currency's smallest unit. */
export const financeViews = [
  { id: "collections", label: "Collections" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "invoices", label: "Invoices" },
  { id: "refunds", label: "Refunds" },
  { id: "payouts", label: "Payouts" },
  { id: "ledger", label: "Ledger" },
] as const;
export type FinanceView = (typeof financeViews)[number]["id"];

export type Money = { amount: number; currency: string };
export type FinanceRow = {
  id: string;
  /** ISO time from Stripe. */
  at: string;
  status: string;
  detail: string;
  money: Money | null;
};
export type FinanceResult<T> =
  | { state: "ok"; checkedAt: string; data: T }
  | { state: "denied" | "setup" | "error"; message: string };

const zeroDecimal = new Set(
  "bif clp djf gnf jpy kmf krw mga pyg rwf ugx vnd vuv xaf xof xpf".split(" "),
);
const threeDecimal = new Set("bhd jod kwd omr tnd".split(" "));
export function formatMoney({ amount, currency }: Money): string {
  const code = currency.toLowerCase();
  const digits = zeroDecimal.has(code) ? 0 : threeDecimal.has(code) ? 3 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: code.toUpperCase(),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount / 10 ** digits);
}
