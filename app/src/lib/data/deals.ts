// The deals pipeline (0031). A deal moves Lead → Qualified → Proposal → Negotiation and
// closes Won or Lost. Linking a proposal hands the stage to it: sent puts the deal at
// Proposal, accepted closes it Won, declined closes it Lost (the proposals trigger does
// this on every status change; linkProposal catches up a proposal that already moved).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesUpdate } from "@/lib/database.types";
import { localISO } from "@/lib/format";

export const STAGES = ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"] as const;
export type Stage = (typeof STAGES)[number];
export const CLOSED: Stage[] = ["Won", "Lost"];
export const STAGE_TONE: Record<string, "grey" | "amber" | "green" | "red" | "accent"> = {
  Lead: "grey", Qualified: "amber", Proposal: "accent", Negotiation: "accent", Won: "green", Lost: "red",
};

export type Deal = Tables<"deals"> & {
  client: { id: string; name: string } | null;
  contact: { id: string; name: string } | null;
  proposal: { id: string; number: string | null; title: string; status: string; subtotal: number | null } | null;
};

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(/does not exist|schema cache/.test(error.message) ? `${error.message} — run migration 0031 first.` : error.message);
  return data as NonNullable<T>;
}

export const dealKeys = { all: ["clients", "deals"] as const };
const DEAL = "*, client:client_id(id, name), contact:contact_id(id, name), proposal:proposal_id(id, number, title, status, subtotal)";

export const dealsQuery = queryOptions({
  queryKey: dealKeys.all,
  queryFn: async () => unwrap(await supabase.from("deals").select(DEAL).order("updated_at", { ascending: false })) as unknown as Deal[],
});

async function log(deal: Pick<Deal, "id" | "client_id" | "contact_id">, body: string) {
  unwrap(await supabase.from("activities").insert({ kind: "Update", body, deal_id: deal.id, client_id: deal.client_id, contact_id: deal.contact_id }).select("id"));
}

/* closing stamps the day; reopening clears it */
const closing = (from: string, to: string) =>
  CLOSED.includes(to as Stage) ? (CLOSED.includes(from as Stage) ? {} : { closed_at: localISO() }) : { closed_at: null };

export async function createDeal(d: { title: string; client_id: string; contact_id?: string | null; value?: number | null; expected_close?: string | null; stage?: Stage }) {
  const row = unwrap(await supabase.from("deals").insert({ ...d, title: d.title.trim(), stage: d.stage ?? "Lead" }).select("id, client_id, contact_id").single());
  await log({ ...row, contact_id: row.contact_id }, `Deal opened: ${d.title.trim()}`);
  return row;
}

export async function saveDeal(deal: Deal, patch: TablesUpdate<"deals">, changes: string[]) {
  if (!changes.length) return;
  const extra = patch.stage && patch.stage !== deal.stage ? closing(deal.stage, patch.stage) : {};
  unwrap(await supabase.from("deals").update({ ...patch, ...extra }).eq("id", deal.id).select("id").single());
  await log({ id: deal.id, client_id: patch.client_id ?? deal.client_id, contact_id: patch.contact_id === undefined ? deal.contact_id : patch.contact_id }, changes.join("\n"));
}

export async function moveDeal(deal: Deal, stage: Stage) {
  if (stage === deal.stage) return;
  await saveDeal(deal, { stage }, [`Stage: ${deal.stage} → ${stage}`]);
}

const FOLLOW: Record<string, (s: string) => Stage | null> = {
  sent: (s) => (s === "Lead" || s === "Qualified" ? "Proposal" : null),
  accepted: (s) => (s === "Won" ? null : "Won"),
  declined: (s) => (s === "Lost" ? null : "Lost"),
};

export async function linkProposal(deal: Deal, p: { id: string; number: string | null; title: string; status: string; subtotal: number | null } | null) {
  const patch: TablesUpdate<"deals"> = { proposal_id: p?.id ?? null };
  const words = [p ? `Proposal linked: ${[p.number, p.title].filter(Boolean).join(" ")}` : "Proposal unlinked"];
  if (p) {
    if (deal.value == null && p.subtotal) patch.value = p.subtotal;
    const to = FOLLOW[p.status]?.(deal.stage);
    if (to) { patch.stage = to; words.push(`Stage: ${deal.stage} → ${to}`); }
  }
  await saveDeal(deal, patch, words);
}

export async function deleteDeal(id: string) {
  unwrap(await supabase.from("deals").delete().eq("id", id).select("id"));
}

/* proposals for a company, to link one to a deal */
export const companyProposalsQuery = (clientId: string) => queryOptions({
  queryKey: ["clients", "deals", "proposals", clientId],
  queryFn: async () => unwrap(await supabase.from("proposals").select("id, number, title, status, subtotal")
    .eq("client_id", clientId).order("created_at", { ascending: false })),
});
