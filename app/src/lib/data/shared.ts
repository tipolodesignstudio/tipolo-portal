// Shared costs: the full payments that are only partly the business's. They never count in
// the books; the business share does, as expenses linked back by shared_cost_id.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";
import type { Kilometres } from "@/lib/data/trips";

// `source` holds the payment method it was paid with, from the same list as an expense's.
export type SharedCost = Tables<"shared_costs"> & { inExpenses: number };

export const sharedKeys = {
  all: ["books", "shared"] as const,     // under "books", so a change to an expense refreshes it
  costs: ["books", "shared", "costs"] as const,
};

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const costTotal = (c: Pick<SharedCost, "base_amount" | "fee">) => cents(Number(c.base_amount) + Number(c.fee));
export const costYear = (c: Pick<SharedCost, "due" | "charged_date">) => Number((c.due ?? c.charged_date)!.slice(0, 4));

// The business share as a percentage. The vehicle's comes from the trips and odometer readings
// on the Mileage page; null while those are missing.
export function sharePct(c: Pick<SharedCost, "share_rule" | "share_pct">, km: Kilometres | undefined): number | null {
  if (c.share_rule === "none") return 0;
  if (c.share_rule === "home") return Number(c.share_pct);
  return km?.share != null ? km.share * 100 : null;
}
// The payment and its fee are rounded apart, as they are entered in the books.
export function shareOf(c: Pick<SharedCost, "share_rule" | "share_pct" | "base_amount" | "fee">, km: Kilometres | undefined): number | null {
  const pct = sharePct(c, km);
  return pct == null ? null : cents(cents(Number(c.base_amount) * pct / 100) + cents(Number(c.fee) * pct / 100));
}

export const sharedCostsQuery = queryOptions({
  queryKey: sharedKeys.costs,
  queryFn: async (): Promise<SharedCost[]> => {
    const [costs, linked] = await Promise.all([
      supabase.from("shared_costs").select("*").then(unwrap),
      supabase.from("expenses").select("shared_cost_id, amount").not("shared_cost_id", "is", null).then(unwrap),
    ]);
    const sums = new Map<string, number>();
    for (const e of linked) sums.set(e.shared_cost_id!, (sums.get(e.shared_cost_id!) ?? 0) + Number(e.amount));
    return costs.map((c) => ({ ...c, inExpenses: cents(sums.get(c.id) ?? 0) }));
  },
});

export const saveSharedCost = async (id: string | undefined, patch: TablesInsert<"shared_costs">) => id
  ? unwrap(await supabase.from("shared_costs").update(patch).eq("id", id).select("id").single())
  : unwrap(await supabase.from("shared_costs").insert(patch).select("id").single());
export const deleteSharedCost = async (id: string) => { unwrap(await supabase.from("shared_costs").delete().eq("id", id).select("id")); };
