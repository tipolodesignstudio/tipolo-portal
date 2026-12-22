// Furniture, fixtures & equipment, for the CCA tab: every expense in a category marked
// `capital`, with its CCA details (cca_items) if any were set, plus things brought into
// the business that were never bought through the books.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";
import type { Asset } from "@/lib/cca";

export type FfeItem = Asset & {
  name: string;
  expenseId: string | null;
  itemId: string | null;       // its cca_items row, once something has been set
  expenseTotal: number | null;
  notes: string | null;
};

export const ffeKeys = {
  all: ["books", "ffe"] as const,       // under "books", so a change to an expense refreshes it
  items: ["books", "ffe", "items"] as const,
  claims: ["books", "ffe", "claims"] as const,
  start: ["books", "ffe", "start"] as const,
};

type Bought = Pick<Tables<"expenses">, "id" | "expense_date" | "description" | "vendor" | "amount">;

export const ffeQuery = queryOptions({
  queryKey: ffeKeys.items,
  queryFn: async (): Promise<FfeItem[]> => {
    const [cats, rows] = await Promise.all([
      supabase.from("expense_categories").select("id").eq("capital", true).then(unwrap),
      supabase.from("cca_items").select("*").then(unwrap),
    ]);
    const bought: Bought[] = cats.length
      ? unwrap(await supabase.from("expenses").select("id, expense_date, description, vendor, amount").in("category_id", cats.map((c) => c.id)))
      : [];
    const set = new Map(rows.filter((r) => r.expense_id).map((r) => [r.expense_id!, r]));
    const shape = (r: Tables<"cca_items"> | undefined, e: Bought | undefined): FfeItem => {
      const acquired = e?.expense_date ?? r!.acquired_date!;
      const total = e ? Number(e.amount) || 0 : null;
      return {
        id: e?.id ?? r!.id, itemId: r?.id ?? null, expenseId: e?.id ?? null, expenseTotal: total,
        name: e ? e.description || e.vendor || "—" : r!.name!,
        cls: r?.cca_class ?? "8", acquired, inUse: r?.in_use_date ?? acquired,
        cost: r?.cost != null ? Number(r.cost) : total ?? 0,
        businessPct: Number(r?.business_pct ?? 100), ownedBefore: r?.owned_before ?? false,
        sold: r?.sold_date ?? null, proceeds: Number(r?.proceeds) || 0, notes: r?.notes ?? null,
      };
    };
    return [...bought.map((e) => shape(set.get(e.id), e)), ...rows.filter((r) => !r.expense_id).map((r) => shape(r, undefined))];
  },
});

// The expenses that are written off through CCA, so buying them doesn't count as spending.
export const capitalIds = (items: FfeItem[]) => new Set(items.filter((i) => i.expenseId && i.cls !== "none").map((i) => i.expenseId!));

export const saveFfe = async (item: Pick<FfeItem, "itemId" | "expenseId"> | null, patch: TablesInsert<"cca_items">) => item?.itemId
  ? unwrap(await supabase.from("cca_items").update(patch).eq("id", item.itemId).select("id").single())
  : unwrap(await supabase.from("cca_items").insert({ ...patch, expense_id: item?.expenseId ?? null }).select("id").single());
export const deleteFfe = async (itemId: string) => { unwrap(await supabase.from("cca_items").delete().eq("id", itemId).select("id")); };

export const claimsQuery = queryOptions({
  queryKey: ffeKeys.claims,
  queryFn: async () => unwrap(await supabase.from("cca_claims").select("*")),
});
// null puts the class back to its maximum
export async function saveClaim(year: number, cca_class: string, claimed: number | null) {
  const at = { year, cca_class };
  if (claimed == null) { unwrap(await supabase.from("cca_claims").delete().match(at).select("year")); return; }
  const hit = unwrap(await supabase.from("cca_claims").update({ claimed }).match(at).select("year"));
  if (!hit.length) unwrap(await supabase.from("cca_claims").insert({ ...at, claimed }).select("year"));
}

export const businessStartQuery = queryOptions({
  queryKey: ffeKeys.start,
  queryFn: async () => {
    const { data, error } = await supabase.from("app_settings").select("business_start").eq("id", 1).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.business_start ?? null;
  },
});
export const saveBusinessStart = async (business_start: string | null) =>
  unwrap(await supabase.from("app_settings").update({ business_start }).eq("id", 1).select("id"));
