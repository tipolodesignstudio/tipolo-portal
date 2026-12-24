/* Pipeline: leads, proposals and projects on one board. Dragging a card changes the real
   record's status; completed and cancelled work drops off after a year. A lead opens in a
   side panel (/pipeline?lead=<id>); a proposal or project opens its own page. */

import { TaskSection } from "@/components/tasks/TaskList";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ExternalLink, FileText, Plus, Search, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { undoable } from "@/lib/undo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Field, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { STATUS, date, localISO, money, type Tone } from "@/lib/format";
import { companiesQuery, describeChanges, peopleQuery, type FieldDef } from "@/lib/data/crm";
import { proposalsQuery, type Proposal } from "@/lib/data/proposals";
import {
  companyProposalsQuery, createLead, deleteLead, isOpenLead, leadsQuery, linkProposal, saveLead, type Lead,
} from "@/lib/data/deals";
import { COLUMNS, moveCard, pipelineProjectsQuery, toCards, type Card, type Column } from "@/lib/data/pipeline";
import { ActivityLog, Section, Sheet, UnsavedPrompt, same, type Guard } from "@/pages/clients/panel";
import { NewProposalDialog } from "@/pages/proposals/NewProposalDialog";
import { ConvertDialog } from "@/pages/proposals/ConvertDialog";

export type PipelineSearch = { lead?: string };
export const validatePipelineSearch = (s: Record<string, unknown>): PipelineSearch => (typeof s.lead === "string" ? { lead: s.lead } : {});

type Go = { kind: "lead" | "company"; id: string } | null;
const refreshAll = (qc: ReturnType<typeof useQueryClient>) => Promise.all([
  qc.invalidateQueries({ queryKey: ["clients"] }), qc.invalidateQueries({ queryKey: ["proposals"] }), qc.invalidateQueries({ queryKey: ["projects"] }),
]);

export function Pipeline() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = useSearch({ from: "/pipeline" });
  const leads = useQuery(leadsQuery);
  const proposals = useQuery(proposalsQuery(""));
  const projects = useQuery(pipelineProjectsQuery);
  const [q, setQ] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [over, setOver] = React.useState<Column | null>(null);
  const [moving, setMoving] = React.useState<string | null>(null);
  const [proposeFor, setProposeFor] = React.useState<Lead | null>(null);
  const [convert, setConvert] = React.useState<Proposal | null>(null);

  const guard = React.useRef<Guard>({ dirty: false, save: async () => true });
  const [pending, setPending] = React.useState<{ next: Go } | null>(null);
  const apply = (next: Go) => {
    guard.current = { dirty: false, save: async () => true };
    if (next?.kind === "company") navigate({ to: "/clients", search: { company: next.id } });
    else navigate({ to: "/pipeline", search: next ? { lead: next.id } : {}, replace: !!search.lead && !!next });
  };
  const go = (next: Go) => (guard.current.dirty ? setPending({ next }) : apply(next));

  const error = (leads.error ?? proposals.error ?? projects.error) as Error | null;
  const loading = leads.isLoading || proposals.isLoading || projects.isLoading;
  const cards = React.useMemo(() => toCards(leads.data ?? [], proposals.data ?? [], projects.data ?? []), [leads.data, proposals.data, projects.data]);
  const term = q.trim().toLowerCase();
  const shown = cards.filter((c) => c.kind !== "lead").filter((c) => !term || [c.title, c.client, c.number].some((v) => (v ?? "").toLowerCase().includes(term)));
  const openLead = search.lead ? leads.data?.find((l) => l.id === search.lead) : undefined;
  const count = (...cols: Column[]) => cards.filter((c) => cols.includes(c.col)).length;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  const drop = async (key: string, to: Column) => {
    setOver(null);
    const c = cards.find((x) => `${x.kind}:${x.id}` === key);
    if (!c || c.col === to) return;
    setMoving(key);
    try {
      const r = await moveCard(c, to);
      if (r.ok === false) toast.error(r.reason);
      else if (r.ok === "propose") setProposeFor(c.kind === "lead" ? c.lead : null);
      else if (r.ok === "convert") setConvert(c.kind === "proposal" ? c.proposal : null);
      else {
        const undo = r.undo;
        const label = `${c.number ? `${c.number} ` : ""}${c.title} → ${LABEL[to] ?? to}`;
        if (undo) undoable(label, async () => { try { await undo(); } finally { refreshAll(qc); } });
        else toast.success(label);
      }
    } catch (e) { toast.error((e as Error).message); }
    await refreshAll(qc);
    setMoving(null);
  };

  const open = (c: Card) => {
    if (c.kind === "lead") go({ kind: "lead", id: c.id });
    else if (c.kind === "proposal") navigate({ to: "/proposals/$id", params: { id: c.id } });
    else navigate({ to: "/projects/$id", params: { id: c.id } });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Pipeline</h1>
          <p className="mt-1 text-sm text-ink-soft">{loading ? "Loading…"
            : [plural(count("Draft", "Sent"), "proposal"), `${count("Active")} active`].join(" · ")}</p>
        </div>
        <Button onClick={() => setCreating(true)}><Plus />New proposal</Button>
      </div>

      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <Input className="pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {error ? <EmptyState title="Couldn't load the pipeline">{error.message}</EmptyState>
        : loading ? <div className="h-96 animate-pulse rounded-lg border border-border bg-card" />
        : (
          // six stages side by side when there's room, otherwise in rows of three, two or one
          <div className="@container pb-2">
            <div className="grid grid-cols-1 gap-3 @min-[24rem]:grid-cols-2 @min-[42rem]:grid-cols-3 @min-[62rem]:grid-cols-6">
              {/* stages grouped: a lead becomes a proposal, a proposal becomes a project */}
              {([["Proposal", "col-span-2"], ["Project", "col-span-3"]] as const).map(([label, span]) => (
                <div key={label} className={cn("hidden border-b-2 border-ink/15 pb-1 @min-[62rem]:block text-[0.71875rem] font-medium uppercase tracking-wide text-ink-faint", span)}>{label}</div>
              ))}
              <div className="hidden @min-[62rem]:block" />
              {BOARD.map((col) => {
                const list = shown.filter((c) => c.col === col);
                const total = list.reduce((s, c) => s + (Number(c.value) || 0), 0);
                return (
                  <div key={col}
                    onDragOver={(e) => { e.preventDefault(); setOver(col); }} onDragLeave={() => setOver((o) => (o === col ? null : o))}
                    onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.getData("text/card"), col); }}
                    className={cn("flex min-h-28 flex-col @min-[62rem]:min-h-[calc(100vh-14.5rem)] rounded-lg border transition-colors", over === col ? "border-accent bg-accent/5" : cn("border-border", TONE_BG[stageTone(col)]))}>
                    <div className="flex flex-wrap items-baseline gap-x-2 px-3 pb-2 pt-3">
                      <span className="flex min-w-0 items-baseline gap-2 text-[0.8125rem] font-medium">
                        <span className={cn("size-2 shrink-0 -translate-y-px rounded-full", TONE_DOT[stageTone(col)])} />{LABEL[col] ?? col}
                      </span>
                      <span className="text-[0.75rem] text-ink-faint">{list.length}</span>
                      <span className="ml-auto text-[0.75rem] tabular-nums text-ink-soft">{total ? money(total) : ""}</span>
                    </div>
                    <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
                      {list.map((c) => <CardView key={`${c.kind}:${c.id}`} c={c} busy={moving === `${c.kind}:${c.id}`} onOpen={() => open(c)} />)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {openLead && <LeadPanel key={openLead.id} lead={openLead} guard={guard} onClose={() => go(null)} onGo={go} />}
      {pending && <UnsavedPrompt onKeep={() => setPending(null)}
        onDiscard={() => { const n = pending.next; setPending(null); apply(n); }}
        onSave={async () => { const n = pending.next; if (await guard.current.save()) { setPending(null); apply(n); } }} />}
      <NewProposalDialog open={creating} onOpenChange={setCreating} />
      {proposeFor && <NewProposalDialog open onOpenChange={(v) => !v && setProposeFor(null)} clientId={proposeFor.client_id ?? undefined} defaultTitle={proposeFor.title}
        onCreated={async (p) => { await linkProposal(proposeFor, p); await refreshAll(qc); }} />}
      {convert && <ConvertDialog proposal={convert} items={convert.line_items} status="active"
        onClose={() => { setConvert(null); refreshAll(qc); }}
        onDone={() => { setConvert(null); refreshAll(qc); }} />}
    </div>
  );
}

// each stage takes the colour its status has on the Proposals and Projects lists
const STAGE_STATUS: Record<Column, string> = { Leads: "lead", Draft: "draft", Sent: "sent", Active: "active", "On hold": "on_hold", Completed: "complete", Cancelled: "cancelled" };
const TONE_TEXT: Record<Tone, string> = { grey: "text-ink-faint", amber: "text-warn", green: "text-ok", red: "text-bad", blue: "text-info", teal: "text-teal", orange: "text-orange" };
const TONE_EDGE: Record<Tone, string> = { grey: "border-l-ink-faint/40", amber: "border-l-warn", green: "border-l-ok", red: "border-l-bad", blue: "border-l-info", teal: "border-l-teal", orange: "border-l-orange" };
const TONE_DOT: Record<Tone, string> = { grey: "bg-ink-faint", amber: "bg-warn", green: "bg-ok", red: "bg-bad", blue: "bg-info", teal: "bg-teal", orange: "bg-orange" };
const TONE_BG: Record<Tone, string> = { grey: "bg-bg-alt/70", amber: "bg-warn-bg/70", green: "bg-ok-bg/70", red: "bg-bad-bg/60", blue: "bg-info-bg/70", teal: "bg-teal-bg/70", orange: "bg-orange-bg/70" };
// what each stage is called on the board
const LABEL: Partial<Record<Column, string>> = { Sent: "Pending", Cancelled: "Cancelled / Rejected" };
const BOARD = COLUMNS.filter((c) => c !== "Leads");
const stageTone = (col: Column): Tone => STATUS[STAGE_STATUS[col]]?.tone ?? "grey";
const KIND: Record<string, string> = { lead: "Lead", proposal: "Proposal", project: "Project" };

function CardView({ c, busy, onOpen }: { c: Card; busy: boolean; onOpen: () => void }) {
  const closed = c.col === "Completed" || c.col === "Cancelled";
  const late = !closed && !!c.when && c.when < localISO() && (c.kind !== "proposal" || c.col === "Sent");
  return (
    <button type="button" draggable onDragStart={(e) => { e.dataTransfer.setData("text/card", `${c.kind}:${c.id}`); e.dataTransfer.effectAllowed = "move"; }}
      onClick={onOpen}
      className={cn("cursor-grab rounded-md border border-l-[0.1875rem] border-border bg-card px-3", TONE_EDGE[stageTone(c.col)], " py-2.5 text-left shadow-sm hover:border-ink-faint active:cursor-grabbing", busy && "opacity-50", closed && "opacity-80")}>
      <div className="flex items-center gap-1.5 text-[0.71875rem]">
        <span className={cn("font-medium uppercase tracking-wide", TONE_TEXT[stageTone(c.col)])}>{KIND[c.kind]}</span>
        {c.number && <span className="tabular-nums text-ink-faint">{c.number}</span>}
      </div>
      <div className="mt-0.5 line-clamp-2 text-sm font-medium">{c.title}</div>
      <div className="truncate text-[0.78125rem] text-ink-soft">{c.client || "—"}</div>
      {c.tag && <div className="mt-1 text-[0.71875rem] text-warn">{c.tag}</div>}
      {(c.value != null || c.when) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[0.75rem]">
          {c.value != null && <span className="tabular-nums">{money(c.value)}</span>}
          {c.when && <span className={cn("ml-auto whitespace-nowrap", late ? "text-bad" : "text-ink-faint")}
            title={closed ? "Closed" : c.kind === "proposal" ? "Valid until" : c.kind === "project" ? "Due" : "Expected"}>{date(c.when)}</span>}
        </div>
      )}
    </button>
  );
}

/* ---------------- the lead panel ---------------- */

type Draft = Record<string, string>;
const LEAD_FIELDS: FieldDef[] = [
  { key: "title", label: "Title" }, { key: "client_id", label: "Company" }, { key: "contact_id", label: "Contact" },
  { key: "value", label: "Value" }, { key: "expected_close", label: "Expected" }, { key: "notes", label: "Notes" },
];
const leadDraft = (l: Lead): Draft => ({
  title: l.title, client_id: l.client_id ?? "", contact_id: l.contact_id ?? "",
  value: l.value == null ? "" : String(l.value), expected_close: l.expected_close ?? "", notes: l.notes ?? "",
});

function LeadPanel({ lead, guard, onClose, onGo }: { lead: Lead; guard: React.MutableRefObject<Guard>; onClose: () => void; onGo: (g: Go) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: companies = [] } = useQuery(companiesQuery);
  const { data: allPeople = [] } = useQuery(peopleQuery);
  const base = React.useMemo(() => leadDraft(lead), [lead]);
  const [d, setD] = React.useState(base);
  const [busy, setBusy] = React.useState(false);
  const [proposing, setProposing] = React.useState(false);
  const [prev, setPrev] = React.useState(base);
  if (prev !== base) { setPrev(base); setD(base); }
  const dirty = !same(d, base);
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v, ...(k === "client_id" ? { contact_id: "" } : {}) }));
  const people = allPeople.filter((p) => p.client_id === (d.client_id || lead.client_id));
  const state = isOpenLead(lead) ? "Open" : lead.stage === "Lost" ? "Cancelled" : "Became a proposal";

  const save = React.useCallback(async () => {
    if (!d.title.trim()) { toast.error("Give the lead a title."); return false; }
    if (!d.client_id) { toast.error("Choose a company."); return false; }
    setBusy(true);
    try {
      const names: Record<string, Record<string, string>> = {
        client_id: Object.fromEntries(companies.map((c) => [c.id, c.name])),
        contact_id: Object.fromEntries(allPeople.map((p) => [p.id, p.name])),
        value: { [d.value]: d.value ? money(d.value) : "", [base.value]: base.value ? money(base.value) : "" },
        expected_close: { [d.expected_close]: date(d.expected_close || null), [base.expected_close]: date(base.expected_close || null) },
      };
      const label = (x: Draft) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, names[k]?.[v] ?? v]));
      await saveLead(lead, {
        title: d.title.trim(), client_id: d.client_id, contact_id: d.contact_id || null,
        value: d.value.trim() === "" ? null : Number(d.value), expected_close: d.expected_close || null, notes: d.notes.trim() || null,
      }, describeChanges(LEAD_FIELDS, label(base), label(d)));
      await qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Saved");
      return true;
    } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  }, [d, base, companies, allPeople, lead, qc]);
  React.useEffect(() => { guard.current = { dirty, save }; });

  const remove = async () => {
    if (!(await confirm({ title: "Delete lead", danger: true, confirm: "Delete",
      message: `Delete “${lead.title}” and its activity?${lead.proposal ? " Its proposal stays." : ""} This can't be undone.` }))) return;
    try { await deleteLead(lead.id); guard.current = { dirty: false, save }; await qc.invalidateQueries({ queryKey: ["clients"] }); onClose(); toast.success("Deleted"); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Sheet open onClose={onClose} title={lead.title}
      badge={<Badge tone={state === "Open" ? "accent" : state === "Cancelled" ? "red" : "green"}>{state}</Badge>}
      sub={[lead.client?.name, lead.value != null && money(lead.value), lead.expected_close && `expected ${date(lead.expected_close)}`].filter(Boolean).join(" · ")}
      left={<>
        <ProposalSection lead={lead} onCreate={() => setProposing(true)} onChanged={() => refreshAll(qc)} />
        <TaskSection kind="deal" id={lead.id} link={{ client_id: lead.client_id, contact_id: lead.contact_id, deal_id: lead.id }} Section={Section} />
        <ActivityLog kind="deal" id={lead.id} clientId={lead.client_id} contactId={lead.contact_id} people={allPeople.filter((p) => p.client_id === lead.client_id)} />
      </>}
      right={<>
        <div className="grid gap-3">
          <Field label="Title"><Input value={d.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Company">
            <div className="flex gap-1.5">
              <Select className="min-w-0 flex-1" value={d.client_id} onChange={(e) => set("client_id", e.target.value)}>
                {!d.client_id && <option value="">—</option>}{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              {lead.client_id && <Button variant="ghost" size="icon" title="Open company" onClick={() => onGo({ kind: "company", id: lead.client_id! })}><ExternalLink /></Button>}
            </div>
          </Field>
          <Field label="Contact">
            <Select value={d.contact_id} onChange={(e) => set("contact_id", e.target.value)}>
              <option value="">—</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Value"><Input type="number" step="0.01" min="0" value={d.value} onChange={(e) => set("value", e.target.value)} /></Field>
            <Field label="Expected"><Input type="date" value={d.expected_close} onChange={(e) => set("expected_close", e.target.value)} /></Field>
          </div>
          <Field label="Notes"><Textarea rows={4} value={d.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 text-[0.78125rem]">
          <div><dt className="text-ink-faint">Opened</dt><dd className="mt-0.5">{date(lead.created_at)}</dd></div>
          <div><dt className="text-ink-faint">Closed</dt><dd className="mt-0.5">{lead.closed_at ? date(lead.closed_at) : "—"}</dd></div>
        </dl>
        <div className="mt-6 border-t border-border pt-4">
          <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-bg" onClick={remove}><Trash2 />Delete lead</Button>
        </div>
        <NewProposalDialog open={proposing} onOpenChange={setProposing} clientId={lead.client_id ?? undefined} defaultTitle={lead.title}
          onCreated={async (p) => { guard.current = { dirty: false, save }; await linkProposal(lead, p); await refreshAll(qc); }} />
      </>}
      footer={<>
        {dirty && <span className="mr-auto text-[0.78125rem] text-warn">Unsaved changes</span>}
        {dirty && <Button variant="ghost" onClick={() => setD(base)}>Revert</Button>}
        <Button onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save"}</Button>
      </>} />
  );
}

function ProposalSection({ lead, onCreate, onChanged }: { lead: Lead; onCreate: () => void; onChanged: () => void }) {
  const confirm = useConfirm();
  const { data: proposals = [] } = useQuery({ ...companyProposalsQuery(lead.client_id ?? ""), enabled: !!lead.client_id });
  const { data: leads = [] } = useQuery(leadsQuery);
  const taken = new Set(leads.filter((x) => x.id !== lead.id && x.proposal_id).map((x) => x.proposal_id));
  const free = proposals.filter((p) => !taken.has(p.id));
  const p = lead.proposal;

  const link = async (id: string) => {
    const chosen = proposals.find((x) => x.id === id);
    if (!chosen) return;
    try { await linkProposal(lead, chosen); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  const unlink = async () => {
    if (!(await confirm({ title: "Unlink proposal", message: `Unlink ${p?.number ?? "the proposal"} from this lead? The lead reopens; the proposal itself stays.`, confirm: "Unlink" }))) return;
    try { await linkProposal(lead, null); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Section title="Proposal">
      {p ? (
        <div className="flex items-center gap-3 px-4 pb-3 text-sm">
          <Link to="/proposals/$id" params={{ id: p.id }} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
            <FileText className="size-4 shrink-0 text-ink-faint" />
            <span className="w-12 shrink-0 tabular-nums text-ink-faint">{p.number}</span><span className="min-w-0 flex-1 truncate">{p.title}</span>
          </Link>
          <span className="tabular-nums text-ink-soft">{money(p.subtotal)}</span><StatusBadge proposal status={p.status} />
          <button type="button" title="Unlink" onClick={unlink} className="text-ink-faint hover:text-ink"><Unlink className="size-3.5" /></button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Button size="sm" onClick={onCreate} disabled={!lead.client_id}><Plus />Create proposal</Button>
          {free.length > 0 && (
            <Select className="h-8 w-auto min-w-48" value="" onChange={(e) => link(e.target.value)}>
              <option value="">Link an existing one…</option>
              {free.map((x) => <option key={x.id} value={x.id}>{[x.number, x.title].filter(Boolean).join(" ")}</option>)}
            </Select>
          )}
        </div>
      )}
    </Section>
  );
}

/* ---------------- new lead ---------------- */

export function NewLead({ clientId, onClose, onCreated }: { clientId?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const { data: companies = [] } = useQuery(companiesQuery);
  const { data: allPeople = [] } = useQuery(peopleQuery);
  const [title, setTitle] = React.useState("");
  const [client, setClient] = React.useState(clientId ?? "");
  const [contact, setContact] = React.useState("");
  const [value, setValue] = React.useState("");
  const [expected, setExpected] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const people = allPeople.filter((p) => p.client_id === client);
  const ok = title.trim() && client;

  const go = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const contactId = contact || people.find((p) => p.is_primary)?.id || null;
      const row = await createLead({ title, client_id: client, contact_id: contactId, value: value.trim() ? Number(value) : null, expected_close: expected || null });
      await qc.invalidateQueries({ queryKey: ["clients"] });
      onCreated(row.id);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="New lead"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy || !ok}>Create</Button></>}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <Field label="Title"><Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Company">
          <Select value={client} onChange={(e) => { setClient(e.target.value); setContact(""); }}>
            <option value="">Choose…</option>{companies.filter((c) => c.status !== "archived").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        {people.length > 0 && (
          <Field label="Contact">
            <Select value={contact} onChange={(e) => setContact(e.target.value)}>
              <option value="">{people.find((p) => p.is_primary)?.name ?? "—"}</option>
              {people.filter((p) => !p.is_primary).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Value"><Input type="number" step="0.01" min="0" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field label="Expected"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
