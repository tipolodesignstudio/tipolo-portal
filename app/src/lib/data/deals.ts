// Leads (the deals table, 0031): work that hasn't reached a proposal yet. A lead is open
// until it becomes a proposal (stage Won, proposal linked) or is cancelled (stage Lost).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesUpdate } from "@/lib/database.types";
import { localISO } from "@/lib/format";

export type Lead = Tables<"deals"> & {
  client: { id: string; name: string } | null;
  contact: { id: string; name: string } | null;
  proposal: { id: string; number: string | null; title: string; status: string; subtotal: number | null } | null;
};
export const isOpenLead = (l: Pick<Lead, "stage" | "proposal_id">) => !l.proposal_id && l.stage !== "Won" && l.stage !== "Lost";

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(/does not exist|schema cache/.test(error.message) ? `${error.message} — run migration 0031 first.` : error.message);
  return data as NonNullable<T>;
}

export const leadKeys = { all: ["clients", "leads"] as const };
const LEAD = "*, client:client_id(id, name), contact:contact_id(id, name), proposal:proposal_id(id, number, title, status, subtotal)";

export const leadsQuery = queryOptions({
  queryKey: leadKeys.all,
  queryFn: async () => unwrap(await supabase.from("deals").select(LEAD).order("updated_at", { ascending: false })) as unknown as Lead[],
});

async function log(l: Pick<Lead, "id" | "client_id" | "contact_id">, body: string) {
  unwrap(await supabase.from("activities").insert({ kind: "Update", body, deal_id: l.id, client_id: l.client_id, contact_id: l.contact_id }).select("id"));
}

export async function createLead(d: { title: string; client_id: string; contact_id?: string | null; value?: number | null; expected_close?: string | null }) {
  const row = unwrap(await supabase.from("deals").insert({ ...d, title: d.title.trim(), stage: "Lead" }).select("id, client_id, contact_id").single());
  await log(row, `Lead opened: ${d.title.trim()}`);
  return row;
}

export async function saveLead(l: Lead, patch: TablesUpdate<"deals">, changes: string[]) {
  if (!changes.length) return;
  unwrap(await supabase.from("deals").update(patch).eq("id", l.id).select("id").single());
  await log({ id: l.id, client_id: patch.client_id ?? l.client_id, contact_id: patch.contact_id === undefined ? l.contact_id : patch.contact_id }, changes.join("\n"));
}

/* cancelled ↔ open */
export async function setLeadCancelled(l: Pick<Lead, "id" | "client_id" | "contact_id" | "stage" | "closed_at">, cancelled: boolean) {
  unwrap(await supabase.from("deals").update(cancelled ? { stage: "Lost", closed_at: localISO() } : { stage: "Lead", closed_at: null }).eq("id", l.id).select("id"));
  await log(l, cancelled ? "Lead cancelled" : "Lead reopened");
}

/* a proposal written for the lead closes it */
export async function linkProposal(l: Lead, p: { id: string; number: string | null; title: string } | null) {
  await saveLead(l, p ? { proposal_id: p.id, stage: "Won", closed_at: localISO() } : { proposal_id: null, stage: "Lead", closed_at: null },
    [p ? `Became proposal ${[p.number, p.title].filter(Boolean).join(" ")}` : "Proposal unlinked"]);
}

export async function deleteLead(id: string) {
  unwrap(await supabase.from("deals").delete().eq("id", id).select("id"));
}

/* a company's proposals, to link one to a lead */
export const companyProposalsQuery = (clientId: string) => queryOptions({
  queryKey: ["clients", "leads", "proposals", clientId],
  queryFn: async () => unwrap(await supabase.from("proposals").select("id, number, title, status, subtotal")
    .eq("client_id", clientId).order("created_at", { ascending: false })),
});
