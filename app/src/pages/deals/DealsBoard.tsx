/* Deals: a board with a column per stage. Drag a card to move it; click it to open its
   side panel. The open deal is kept in the address (/deals?deal=<id>). */

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ExternalLink, FileText, Plus, Search, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { date, localISO, money } from "@/lib/format";
import { companiesQuery, describeChanges, peopleQuery, type FieldDef } from "@/lib/data/crm";
import {
  CLOSED, STAGES, STAGE_TONE, companyProposalsQuery, createDeal, dealKeys, dealsQuery, deleteDeal, linkProposal, moveDeal, saveDeal,
  type Deal, type Stage,
} from "@/lib/data/deals";
import { ActivityLog, Section, Sheet, UnsavedPrompt, same, type Guard } from "@/pages/clients/panel";
import { NewProposalDialog } from "@/pages/proposals/NewProposalDialog";

export type DealsSearch = { deal?: string };
export const validateDealsSearch = (s: Record<string, unknown>): DealsSearch => (typeof s.deal === "string" ? { deal: s.deal } : {});

type Go = { kind: "deal" | "company"; id: string } | null;
const RECENT_DAYS = 90;

export function DealsBoard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = useSearch({ from: "/deals" });
  const { data: deals = [], isLoading, error } = useQuery(dealsQuery);
  const [q, setQ] = React.useState("");
  const [allClosed, setAllClosed] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [over, setOver] = React.useState<Stage | null>(null);

  const guard = React.useRef<Guard>({ dirty: false, save: async () => true });
  const [pending, setPending] = React.useState<{ next: Go } | null>(null);
  const apply = (next: Go) => {
    guard.current = { dirty: false, save: async () => true };
    if (next?.kind === "company") navigate({ to: "/clients", search: { company: next.id } });
    else navigate({ to: "/deals", search: next ? { deal: next.id } : {}, replace: !!search.deal && !!next });
  };
  const go = (next: Go) => (guard.current.dirty ? setPending({ next }) : apply(next));

  const term = q.trim().toLowerCase();
  const cutoff = localISO(new Date(Date.now() - RECENT_DAYS * 864e5));
  const shown = deals.filter((d) => (!term || [d.title, d.client?.name, d.contact?.name, d.proposal?.number].some((v) => (v ?? "").toLowerCase().includes(term)))
    && (allClosed || !CLOSED.includes(d.stage as Stage) || (d.closed_at ?? d.updated_at.slice(0, 10)) >= cutoff));
  const open = deals.filter((d) => !CLOSED.includes(d.stage as Stage));
  const openDeal = search.deal ? deals.find((d) => d.id === search.deal) : undefined;

  const drop = async (id: string, to: Stage) => {
    setOver(null);
    const deal = deals.find((d) => d.id === id);
    if (!deal || deal.stage === to) return;
    const from = deal.stage as Stage;
    qc.setQueryData<Deal[]>(dealKeys.all, (all) => all?.map((d) => (d.id === id ? { ...d, stage: to } : d)));
    try {
      await moveDeal(deal, to);
      toast.success(`${deal.title} → ${to}`, { action: { label: "Undo", onClick: async () => {
        try { await moveDeal({ ...deal, stage: to }, from); } catch (e) { toast.error((e as Error).message); }
        qc.invalidateQueries({ queryKey: ["clients"] });
      } } });
    } catch (e) { toast.error((e as Error).message); }
    qc.invalidateQueries({ queryKey: ["clients"] });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">Deals</h1>
          <p className="mt-1 text-sm text-ink-soft">{isLoading ? "Loading…" : `${open.length} open · ${money(open.reduce((s, d) => s + (Number(d.value) || 0), 0))}`}</p>
        </div>
        <Button onClick={() => setAdding(true)}><Plus />New deal</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Checkbox label={`Closed more than ${RECENT_DAYS} days ago`} checked={allClosed} onChange={(e) => setAllClosed(e.target.checked)} />
      </div>

      {error ? <EmptyState title="Couldn't load deals">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-96 animate-pulse rounded-lg border border-border bg-card" />
        : (
          <div className="-mx-1 overflow-x-auto pb-2">
            <div className="grid min-w-[1080px] grid-cols-6 gap-3 px-1">
              {STAGES.map((stage) => {
                const col = shown.filter((d) => d.stage === stage);
                return (
                  <div key={stage}
                    onDragOver={(e) => { e.preventDefault(); setOver(stage); }} onDragLeave={() => setOver((o) => (o === stage ? null : o))}
                    onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.getData("text/deal"), stage); }}
                    className={cn("flex min-h-[420px] flex-col rounded-lg border bg-bg-alt/50 transition-colors", over === stage ? "border-accent bg-accent/5" : "border-border")}>
                    <div className="flex items-baseline gap-2 px-3 pb-2 pt-3">
                      <span className="text-[13px] font-medium">{stage}</span>
                      <span className="text-[12px] text-ink-faint">{col.length}</span>
                      <span className="ml-auto text-[12px] tabular-nums text-ink-soft">{col.length ? money(col.reduce((s, d) => s + (Number(d.value) || 0), 0)) : ""}</span>
                    </div>
                    <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
                      {col.map((d) => <Card key={d.id} deal={d} onOpen={() => go({ kind: "deal", id: d.id })} />)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {openDeal && <DealPanel key={openDeal.id} deal={openDeal} guard={guard} onClose={() => go(null)} onGo={go} />}
      {pending && <UnsavedPrompt onKeep={() => setPending(null)}
        onDiscard={() => { const n = pending.next; setPending(null); apply(n); }}
        onSave={async () => { const n = pending.next; if (await guard.current.save()) { setPending(null); apply(n); } }} />}
      {adding && <NewDeal onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); go({ kind: "deal", id }); }} />}
    </div>
  );
}

function Card({ deal: d, onOpen }: { deal: Deal; onOpen: () => void }) {
  const late = d.expected_close && !CLOSED.includes(d.stage as Stage) && d.expected_close < localISO();
  return (
    <button type="button" draggable onDragStart={(e) => { e.dataTransfer.setData("text/deal", d.id); e.dataTransfer.effectAllowed = "move"; }}
      onClick={onOpen}
      className="cursor-grab rounded-md border border-border bg-card px-3 py-2.5 text-left shadow-sm hover:border-ink-faint active:cursor-grabbing">
      <div className="line-clamp-2 text-sm font-medium">{d.title}</div>
      <div className="mt-0.5 truncate text-[12.5px] text-ink-soft">{d.client?.name ?? "—"}</div>
      <div className="mt-2 flex items-center gap-2 text-[12px]">
        {d.value != null && <span className="tabular-nums">{money(d.value)}</span>}
        {d.proposal && <span className="inline-flex items-center gap-0.5 text-ink-faint"><FileText className="size-3" />{d.proposal.number}</span>}
        {(d.closed_at || d.expected_close) && (
          <span className={cn("ml-auto whitespace-nowrap", late ? "text-bad" : "text-ink-faint")}>{date(CLOSED.includes(d.stage as Stage) ? d.closed_at : d.expected_close)}</span>
        )}
      </div>
    </button>
  );
}

/* ---------------- the deal panel ---------------- */

type Draft = Record<string, string>;
const DEAL_FIELDS: FieldDef[] = [
  { key: "title", label: "Title" }, { key: "client_id", label: "Company" }, { key: "contact_id", label: "Contact" },
  { key: "stage", label: "Stage" }, { key: "value", label: "Value" }, { key: "expected_close", label: "Expected close" }, { key: "notes", label: "Notes" },
];
const dealDraft = (d: Deal): Draft => ({
  title: d.title, client_id: d.client_id ?? "", contact_id: d.contact_id ?? "", stage: d.stage,
  value: d.value == null ? "" : String(d.value), expected_close: d.expected_close ?? "", notes: d.notes ?? "",
});

function DealPanel({ deal, guard, onClose, onGo }: { deal: Deal; guard: React.MutableRefObject<Guard>; onClose: () => void; onGo: (g: Go) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: companies = [] } = useQuery(companiesQuery);
  const { data: allPeople = [] } = useQuery(peopleQuery);
  const base = React.useMemo(() => dealDraft(deal), [deal]);
  const [d, setD] = React.useState(base);
  const [busy, setBusy] = React.useState(false);
  const [proposing, setProposing] = React.useState(false);
  const [prev, setPrev] = React.useState(base);
  if (prev !== base) { setPrev(base); setD(base); }
  const dirty = !same(d, base);
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v, ...(k === "client_id" ? { contact_id: "" } : {}) }));
  const people = allPeople.filter((p) => p.client_id === (d.client_id || deal.client_id));
  const refresh = () => qc.invalidateQueries({ queryKey: ["clients"] });

  const save = React.useCallback(async () => {
    if (!d.title.trim()) { toast.error("Give the deal a title."); return false; }
    if (!d.client_id) { toast.error("Choose a company."); return false; }
    setBusy(true);
    try {
      const names = {
        client_id: Object.fromEntries(companies.map((c) => [c.id, c.name])),
        contact_id: Object.fromEntries(allPeople.map((p) => [p.id, p.name])),
        value: Object.fromEntries([[d.value, d.value ? money(d.value) : ""], [base.value, base.value ? money(base.value) : ""]]),
        expected_close: Object.fromEntries([[d.expected_close, date(d.expected_close || null)], [base.expected_close, date(base.expected_close || null)]]),
      };
      const label = (x: Draft) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, (names as Record<string, Record<string, string>>)[k]?.[v] ?? v]));
      await saveDeal(deal, {
        title: d.title.trim(), client_id: d.client_id, contact_id: d.contact_id || null, stage: d.stage,
        value: d.value.trim() === "" ? null : Number(d.value), expected_close: d.expected_close || null, notes: d.notes.trim() || null,
      }, describeChanges(DEAL_FIELDS, label(base), label(d)));
      await qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Saved");
      return true;
    } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  }, [d, base, companies, allPeople, deal, qc]);
  React.useEffect(() => { guard.current = { dirty, save }; });

  const remove = async () => {
    if (!(await confirm({ title: "Delete deal", danger: true, confirm: "Delete",
      message: `Delete “${deal.title}” and its activity?${deal.proposal ? " Its proposal stays." : ""} This can't be undone.` }))) return;
    try { await deleteDeal(deal.id); guard.current = { dirty: false, save }; await refresh(); onClose(); toast.success("Deleted"); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Sheet open onClose={onClose} title={deal.title}
      badge={<Badge tone={STAGE_TONE[deal.stage]}>{deal.stage}</Badge>}
      sub={[deal.client?.name, deal.value != null && money(deal.value), deal.closed_at ? `closed ${date(deal.closed_at)}` : deal.expected_close && `expected ${date(deal.expected_close)}`].filter(Boolean).join(" · ")}
      left={<>
        <div className="grid grid-cols-6 gap-1">
          {STAGES.map((s) => (
            <button key={s} type="button" onClick={() => set("stage", s)}
              className={cn("rounded-md border px-1 py-1.5 text-[12.5px] transition-colors",
                d.stage === s ? (s === "Lost" ? "border-bad bg-bad-bg text-bad" : s === "Won" ? "border-ok bg-ok-bg text-ok" : "border-accent bg-accent text-bg")
                  : "border-border bg-card text-ink-soft hover:text-ink")}>{s}</button>
          ))}
        </div>
        <ProposalSection deal={deal} onCreate={() => setProposing(true)} onChanged={refresh} />
        <ActivityLog kind="deal" id={deal.id} clientId={deal.client_id} contactId={deal.contact_id} people={allPeople.filter((p) => p.client_id === deal.client_id)} />
      </>}
      right={<>
        <div className="grid gap-3">
          <Field label="Title"><Input value={d.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Company">
            <div className="flex gap-1.5">
              <Select className="min-w-0 flex-1" value={d.client_id} onChange={(e) => set("client_id", e.target.value)}>
                {!d.client_id && <option value="">—</option>}{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              {deal.client_id && <Button variant="ghost" size="icon" title="Open company" onClick={() => onGo({ kind: "company", id: deal.client_id! })}><ExternalLink /></Button>}
            </div>
          </Field>
          <Field label="Contact">
            <Select value={d.contact_id} onChange={(e) => set("contact_id", e.target.value)}>
              <option value="">—</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Value"><Input type="number" step="0.01" min="0" value={d.value} onChange={(e) => set("value", e.target.value)} /></Field>
            <Field label="Expected close"><Input type="date" value={d.expected_close} onChange={(e) => set("expected_close", e.target.value)} /></Field>
          </div>
          <Field label="Notes"><Textarea rows={4} value={d.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 text-[12.5px]">
          <div><dt className="text-ink-faint">Opened</dt><dd className="mt-0.5">{date(deal.created_at)}</dd></div>
          <div><dt className="text-ink-faint">Closed</dt><dd className="mt-0.5">{deal.closed_at ? date(deal.closed_at) : "—"}</dd></div>
        </dl>
        <div className="mt-6 border-t border-border pt-4">
          <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-bg" onClick={remove}><Trash2 />Delete deal</Button>
        </div>
        <NewProposalDialog open={proposing} onOpenChange={setProposing} clientId={deal.client_id ?? undefined} defaultTitle={deal.title}
          onCreated={async (p) => { guard.current = { dirty: false, save }; await linkProposal(deal, p); await refresh(); }} />
      </>}
      footer={<>
        {dirty && <span className="mr-auto text-[12.5px] text-warn">Unsaved changes</span>}
        {dirty && <Button variant="ghost" onClick={() => setD(base)}>Revert</Button>}
        <Button onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save"}</Button>
      </>} />
  );
}

function ProposalSection({ deal, onCreate, onChanged }: { deal: Deal; onCreate: () => void; onChanged: () => void }) {
  const confirm = useConfirm();
  const { data: proposals = [] } = useQuery({ ...companyProposalsQuery(deal.client_id ?? ""), enabled: !!deal.client_id });
  const { data: deals = [] } = useQuery(dealsQuery);
  const taken = new Set(deals.filter((x) => x.id !== deal.id && x.proposal_id).map((x) => x.proposal_id));
  const free = proposals.filter((p) => !taken.has(p.id));
  const p = deal.proposal;

  const link = async (id: string) => {
    const chosen = proposals.find((x) => x.id === id);
    if (!chosen) return;
    try { await linkProposal(deal, chosen); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  const unlink = async () => {
    if (!(await confirm({ title: "Unlink proposal", message: `Unlink ${p?.number ?? "the proposal"} from this deal? The proposal itself stays.`, confirm: "Unlink" }))) return;
    try { await linkProposal(deal, null); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Section title="Proposal">
      {p ? (
        <div className="flex items-center gap-3 px-4 pb-3 text-sm">
          <Link to="/proposals/$id" params={{ id: p.id }} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
            <span className="w-12 shrink-0 tabular-nums text-ink-faint">{p.number}</span><span className="min-w-0 flex-1 truncate">{p.title}</span>
          </Link>
          <span className="tabular-nums text-ink-soft">{money(p.subtotal)}</span><StatusBadge status={p.status} />
          <button type="button" title="Unlink" onClick={unlink} className="text-ink-faint hover:text-ink"><Unlink className="size-3.5" /></button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Button size="sm" onClick={onCreate} disabled={!deal.client_id}><Plus />Create proposal</Button>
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

/* ---------------- new deal ---------------- */

export function NewDeal({ clientId, onClose, onCreated }: { clientId?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const { data: companies = [] } = useQuery(companiesQuery);
  const { data: allPeople = [] } = useQuery(peopleQuery);
  const [title, setTitle] = React.useState("");
  const [client, setClient] = React.useState(clientId ?? "");
  const [contact, setContact] = React.useState("");
  const [value, setValue] = React.useState("");
  const [close, setClose] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const people = allPeople.filter((p) => p.client_id === client);
  const ok = title.trim() && client;

  const go = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const contactId = contact || people.find((p) => p.is_primary)?.id || null;
      const row = await createDeal({ title, client_id: client, contact_id: contactId, value: value.trim() ? Number(value) : null, expected_close: close || null });
      await qc.invalidateQueries({ queryKey: ["clients"] });
      onCreated(row.id);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="New deal"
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
          <Field label="Expected close"><Input type="date" value={close} onChange={(e) => setClose(e.target.value)} /></Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
