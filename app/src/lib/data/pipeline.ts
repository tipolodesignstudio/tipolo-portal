// The Pipeline board: leads, proposals and projects as cards in one line of columns.
// Each card is the real record, so moving a card changes its status and a status changed
// anywhere else moves the card. Completed and cancelled work stays a year, then drops off.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables } from "@/lib/database.types";
import { localISO } from "@/lib/format";
import { statusPatch, updateProposal, type Proposal, type ProposalStatus } from "@/lib/data/proposals";
import { isOpenLead, setLeadCancelled, type Lead } from "@/lib/data/deals";

export const COLUMNS = ["Leads", "Draft", "Sent", "Active", "On hold", "Completed", "Cancelled"] as const;
export type Column = (typeof COLUMNS)[number];
export const KEEP_DAYS = 365;

export type PipelineProject = Tables<"projects"> & { client: { id: string; name: string } | null };
export const pipelineProjectsQuery = queryOptions({
  queryKey: ["projects", "pipeline"],
  queryFn: async () => {
    const { data, error } = await supabase.from("projects").select("*, client:clients(id, name, is_internal)").neq("status", "archived");
    if (error) throw new Error(error.message);
    // the studio's own time-keeping projects aren't client work
    return (data as unknown as (PipelineProject & { client: { is_internal: boolean } | null })[]).filter((p) => !p.client?.is_internal);
  },
});

export type Card =
  | { kind: "lead"; id: string; col: Column; title: string; number: null; client: string; value: number | null; when: string | null; tag?: string; lead: Lead }
  | { kind: "proposal"; id: string; col: Column; title: string; number: string | null; client: string; value: number | null; when: string | null; tag?: string; proposal: Proposal }
  | { kind: "project"; id: string; col: Column; title: string; number: string | null; client: string; value: number | null; when: string | null; tag?: string; project: PipelineProject };

// a plain date stays as it is; a timestamp becomes the studio's local day
const day = (s: string | null | undefined) => (!s ? null : s.length === 10 ? s : localISO(new Date(s)));

export function toCards(leads: Lead[], proposals: Proposal[], projects: PipelineProject[]): Card[] {
  const out: Card[] = [];
  for (const l of leads) {
    const col: Column | null = isOpenLead(l) ? "Leads" : l.stage === "Lost" && !l.proposal_id ? "Cancelled" : null;
    if (col) out.push({ kind: "lead", id: l.id, col, title: l.title, number: null, client: l.client?.name ?? "", value: l.value,
      when: col === "Cancelled" ? day(l.closed_at ?? l.updated_at) : l.expected_close, lead: l });
  }
  for (const p of proposals) {
    if (p.converted_project_id) continue;                       // the project carries it on
    const col = ({ draft: "Draft", sent: "Sent", accepted: "Active", declined: "Cancelled" } as Record<string, Column>)[p.status];
    if (!col) continue;
    out.push({ kind: "proposal", id: p.id, col, title: p.title, number: p.number, client: p.client?.name ?? "", value: p.subtotal,
      when: col === "Cancelled" ? day(p.decided_date ?? p.updated_at) : col === "Sent" ? p.valid_until : null,
      tag: p.status === "accepted" ? "Not a project yet" : undefined, proposal: p });
  }
  const quoted = new Map(proposals.filter((p) => p.converted_project_id).map((p) => [p.converted_project_id!, p.subtotal]));
  for (const j of projects) {
    const col = ({ lead: "Active", proposal: "Active", active: "Active", on_hold: "On hold", complete: "Completed", cancelled: "Cancelled" } as Record<string, Column>)[j.status];
    if (!col) continue;
    const closed = col === "Completed" || col === "Cancelled";
    out.push({ kind: "project", id: j.id, col, title: j.title, number: j.number, client: j.client?.name ?? "", value: j.budget ?? quoted.get(j.id) ?? null,
      when: closed ? day(j.closed_at ?? j.updated_at) : j.due_date, tag: j.status === "lead" || j.status === "proposal" ? "Not started" : undefined, project: j });
  }
  const cutoff = localISO(new Date(Date.now() - KEEP_DAYS * 864e5));
  return out.filter((c) => !(c.col === "Completed" || c.col === "Cancelled") || (c.when ?? "") >= cutoff);
}

/* ---- moving a card ---- */

export type Move =
  | { ok: true; undo?: () => Promise<void> }
  | { ok: false; reason: string }
  | { ok: "propose" }            // a lead to Draft: write its proposal
  | { ok: "convert" };           // a proposal to Active: turn it into a project

const PROPOSAL_TO: Partial<Record<Column, ProposalStatus>> = { Draft: "draft", Sent: "sent", Cancelled: "declined" };
const PROJECT_TO: Partial<Record<Column, string>> = { Active: "active", "On hold": "on_hold", Completed: "complete", Cancelled: "cancelled" };

async function projectStatus(id: string, status: string) {
  const { error } = await supabase.from("projects").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function moveCard(c: Card, to: Column): Promise<Move> {
  if (c.col === to) return { ok: true };
  if (c.kind === "lead") {
    if (to === "Draft") return { ok: "propose" };
    if (to === "Cancelled" || to === "Leads") {
      const cancel = to === "Cancelled";
      await setLeadCancelled(c.lead, cancel);
      return { ok: true, undo: () => setLeadCancelled(c.lead, !cancel) };
    }
    return { ok: false, reason: "A lead goes to Draft once its proposal is written." };
  }
  if (c.kind === "proposal") {
    const p = c.proposal;
    if (to === "Active") {
      if (p.status !== "accepted") await updateProposal(p.id, statusPatch("accepted"));
      return { ok: "convert" };
    }
    const next = PROPOSAL_TO[to];
    if (!next) return { ok: false, reason: "A proposal becomes a project in Active first." };
    await updateProposal(p.id, statusPatch(next));
    return { ok: true, undo: () => updateProposal(p.id, { status: p.status, sent_date: p.sent_date, valid_until: p.valid_until, decided_date: p.decided_date }).then(() => undefined) };
  }
  const next = PROJECT_TO[to];
  if (!next) return { ok: false, reason: "A project stays a project; it can't go back to a proposal." };
  const prev = c.project.status;
  await projectStatus(c.id, next);
  return { ok: true, undo: () => projectStatus(c.id, prev) };
}
