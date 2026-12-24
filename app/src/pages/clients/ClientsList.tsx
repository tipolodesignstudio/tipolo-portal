/* Clients: companies and the people at them. Click a row to open its side panel; the
   last column's Edit opens the edit pop-up. The open record is kept in the address, so
   /clients?company=<id> links straight to it. */

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddressInput, type Address } from "@/components/ui/address-input";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Select } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { cn } from "@/lib/utils";
import { relTime } from "@/lib/format";
import { categoriesQuery } from "@/lib/data/clients";
import {
  CLIENT_STATUSES, STATUS_TONE, companiesQuery, createCompany, createPerson, peopleQuery, type Company, type Person,
} from "@/lib/data/crm";
import { CompanyPanel, EditDialog, PersonPanel, UnsavedPrompt, type Guard, type Open } from "./panel";

export type ClientsSearch = { tab?: "people"; company?: string; person?: string };
export const validateClientsSearch = (s: Record<string, unknown>): ClientsSearch => ({
  ...(s.tab === "people" ? { tab: "people" as const } : {}),
  ...(typeof s.company === "string" ? { company: s.company } : {}),
  ...(typeof s.person === "string" ? { person: s.person } : {}),
});

const cut = "block truncate";
// what a narrow window has no column for, under the name
const under = (v: (string | null | undefined | false)[]) => { const t = v.filter(Boolean).join(" · "); return t && <span className={cn(cut, "text-[0.75rem] text-ink-faint")}>{t}</span>; };
const ago = (d: string | null) => (d ? <span className="text-ink-soft">{relTime(d)}</span> : <span className="text-ink-faint">—</span>);
function editCol<T>(onEdit: (r: T) => void): ColumnDef<T, unknown> {
  return {
    id: "edit", header: "", enableSorting: false, meta: { className: "w-16 text-right", drop: 9 },
    cell: ({ row }) => <button type="button" onClick={() => onEdit(row.original)} className="rounded-md px-2 py-1 text-[0.78125rem] text-ink-soft hover:bg-bg-alt hover:text-ink">Edit</button>,
  };
}

export function ClientsList() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/clients" });
  const tab = search.tab === "people" ? "people" : "companies";
  const { data: companies = [], isLoading: lc, error: ec } = useQuery(companiesQuery);
  const { data: people = [], isLoading: lp, error: ep } = useQuery(peopleQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);

  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [archived, setArchived] = React.useState(false);
  const [editing, setEditing] = React.useState<{ kind: "company" | "person"; record: Company | Person } | null>(null);
  const [adding, setAdding] = React.useState(false);

  /* the open record, with a guard against leaving unsaved changes */
  const open: Open = search.company ? { kind: "company", id: search.company } : search.person ? { kind: "person", id: search.person } : null;
  const guard = React.useRef<Guard>({ dirty: false, save: async () => true });
  const [pending, setPending] = React.useState<{ next: Open } | null>(null);
  const apply = (next: Open) => {
    guard.current = { dirty: false, save: async () => true };
    if (next?.kind === "lead") return navigate({ to: "/pipeline", search: { lead: next.id } });
    navigate({ to: "/clients", search: { ...(tab === "people" ? { tab: "people" as const } : {}),
      ...(next?.kind === "company" ? { company: next.id } : next?.kind === "person" ? { person: next.id } : {}) }, replace: !!open && !!next });
  };
  const go = (next: Open) => (guard.current.dirty ? setPending({ next }) : apply(next));
  const setTab = (t: "companies" | "people") => navigate({ to: "/clients", search: { ...(t === "people" ? { tab: "people" as const } : {}), ...(search.company ? { company: search.company } : {}), ...(search.person ? { person: search.person } : {}) } });

  const term = q.trim().toLowerCase();
  const has = (...v: (string | null | undefined)[]) => !term || v.some((x) => (x ?? "").toLowerCase().includes(term));
  const shownCompanies = companies.filter((c) => (archived || c.status !== "archived") && (!status || c.client_status === status)
    && (!category || c.category_id === category) && has(c.name, c.email, c.city, c.website));
  const archivedIds = new Set(companies.filter((c) => c.status === "archived").map((c) => c.id));
  const shownPeople = people.filter((p) => (archived || !archivedIds.has(p.client_id)) && has(p.name, p.email, p.title, p.client?.name));

  const companyCols: ColumnDef<Company, unknown>[] = [
    { id: "name", header: "Company", accessorFn: (c) => c.name, meta: { className: "min-w-36 max-w-0 w-full" },
      cell: ({ row: { original: c }, table }) => <>
        <span className={cn(cut, "font-medium")}>{c.name}{c.status === "archived" && <Badge className="ml-2">archived</Badge>}</span>
        {under([!table.getColumn("category")?.getIsVisible() && c.category?.name, !table.getColumn("city")?.getIsVisible() && c.city])}
      </> },
    { id: "status", header: "Status", accessorFn: (c) => CLIENT_STATUSES.indexOf(c.client_status as never), meta: { className: "w-28" },
      cell: ({ row: { original: c } }) => <Badge tone={STATUS_TONE[c.client_status]}>{c.client_status}</Badge> },
    { id: "category", header: "Category", accessorFn: (c) => c.category?.name ?? "", meta: { className: "w-36", drop: 3, moved: true },
      cell: ({ getValue }) => <span className={cn(cut, "max-w-[9rem] text-ink-soft")}>{(getValue() as string) || "—"}</span> },
    { id: "city", header: "City", accessorFn: (c) => c.city ?? "", meta: { className: "w-32", drop: 1, moved: true },
      cell: ({ getValue }) => <span className={cn(cut, "max-w-[8rem] text-ink-soft")}>{(getValue() as string) || "—"}</span> },
    { id: "people", header: "People", accessorFn: (c) => c.people?.[0]?.count ?? 0, meta: { align: "right", className: "w-20", drop: 2 } },
    { id: "projects", header: "Projects", accessorFn: (c) => c.projects?.[0]?.count ?? 0, meta: { align: "right", className: "w-20", drop: 4 } },
    { id: "last", header: "Last contacted", accessorFn: (c) => c.last_contacted ?? "", sortDescFirst: true, meta: { className: "w-32", drop: 5 },
      cell: ({ row: { original: c } }) => ago(c.last_contacted) },
    editCol<Company>((c) => setEditing({ kind: "company", record: c })),
  ];
  const personCols: ColumnDef<Person, unknown>[] = [
    { id: "name", header: "Name", accessorFn: (p) => p.name, meta: { className: "min-w-32 max-w-0 w-[30%]" },
      cell: ({ row: { original: p }, table }) => <>
        <span className={cn(cut, "font-medium")}>{p.name}</span>
        {under([!table.getColumn("title")?.getIsVisible() && p.title, !table.getColumn("company")?.getIsVisible() && p.client?.name])}
      </> },
    { id: "title", header: "Job title", accessorFn: (p) => p.title ?? "", meta: { className: "min-w-36 max-w-0 w-[16%]", drop: 1, moved: true },
      cell: ({ getValue }) => <span className={cn(cut, "text-ink-soft")}>{(getValue() as string) || "—"}</span> },
    { id: "company", header: "Company", accessorFn: (p) => p.client?.name ?? "", meta: { className: "min-w-32 max-w-0 w-[28%]", drop: 10, moved: true },
      cell: ({ getValue }) => <span className={cut}>{getValue() as string}</span> },
    { id: "email", header: "Email", accessorFn: (p) => p.email ?? "", meta: { className: "min-w-40 max-w-0 w-[36%]", drop: 5 },
      cell: ({ getValue }) => <span className={cn(cut, "text-ink-soft")}>{(getValue() as string) || "—"}</span> },
    { id: "phone", header: "Phone", accessorFn: (p) => p.phone ?? "", meta: { className: "w-32", drop: 4 },
      cell: ({ getValue }) => <span className={cn(cut, "max-w-[8rem] text-ink-soft")}>{(getValue() as string) || "—"}</span> },
    { id: "last", header: "Last contacted", accessorFn: (p) => p.last_contacted ?? "", sortDescFirst: true, meta: { className: "w-32", drop: 2 },
      cell: ({ row: { original: p } }) => ago(p.last_contacted) },
    editCol<Person>((p) => setEditing({ kind: "person", record: p })),
  ];

  const error = (ec ?? ep) as Error | null;
  const loading = tab === "companies" ? lc : lp;
  const openCompany = open?.kind === "company" ? companies.find((c) => c.id === open.id) : undefined;
  const openPerson = open?.kind === "person" ? people.find((p) => p.id === open.id) : undefined;
  const filtered = !!(term || status || category);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Clients</h1>
          <p className="mt-1 text-sm text-ink-soft">{loading ? "Loading…" : tab === "companies" ? `${shownCompanies.length} compan${shownCompanies.length === 1 ? "y" : "ies"}` : `${shownPeople.length} ${shownPeople.length === 1 ? "person" : "people"}`}</p>
        </div>
        <Button onClick={() => setAdding(true)}><Plus />{tab === "companies" ? "New company" : "New person"}</Button>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border">
        {([["companies", "Companies"], ["people", "People"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={cn("-mb-px border-b-2 px-3 py-2 text-[0.84375rem]", tab === id ? "border-accent font-medium" : "border-transparent text-ink-soft hover:text-ink")}>{label}</button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {tab === "companies" && <>
          <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>{CLIENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </Select>
          <Select className="w-44" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{[c.name, c.code].filter(Boolean).join(" · ")}</option>)}
          </Select>
        </>}
        <Checkbox label="Show archived" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
      </div>

      {error ? <EmptyState title="Couldn't load clients">{error.message}</EmptyState>
        : loading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : tab === "companies"
          ? <DataTable fit name="companies" data={shownCompanies} columns={companyCols} initialSort={[{ id: "name", desc: false }]} onRowClick={(c) => go({ kind: "company", id: c.id })}
              empty={<EmptyState title={filtered ? "No companies match" : "No companies yet"}>{filtered ? "Try a different search or filter." : ""}</EmptyState>} />
          : <DataTable fit name="people" data={shownPeople} columns={personCols} initialSort={[{ id: "name", desc: false }]} onRowClick={(p) => go({ kind: "person", id: p.id })}
              empty={<EmptyState title={term ? "No one matches" : "No people yet"}>{term ? "Try a different search." : ""}</EmptyState>} />}

      {openCompany && <CompanyPanel key={openCompany.id} company={openCompany} guard={guard} onClose={() => go(null)} onOpen={go} />}
      {openPerson && <PersonPanel key={openPerson.id} person={openPerson} guard={guard} onClose={() => go(null)} onOpen={go} />}
      {pending && <UnsavedPrompt onKeep={() => setPending(null)}
        onDiscard={() => { const n = pending.next; setPending(null); apply(n); }}
        onSave={async () => { const n = pending.next; if (await guard.current.save()) { setPending(null); apply(n); } }} />}

      {editing && <EditDialog kind={editing.kind} record={editing.record} onClose={() => setEditing(null)} />}
      {adding && (tab === "companies"
        ? <NewCompany onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); go({ kind: "company", id }); }} />
        : <NewPerson companies={companies} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); go({ kind: "person", id }); }} />)}
    </div>
  );
}

export function NewCompany({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = React.useState("");
  const [individual, setIndividual] = React.useState(false);
  const [addr, setAddr] = React.useState<Address>({ street: "", city: "", province: "", postal_code: "" });
  const [busy, setBusy] = React.useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const trim = Object.fromEntries(Object.entries(addr).map(([k, v]) => [k, v.trim() || null]));
      const c = await createCompany(name, individual, trim);
      if (individual) await createPerson(c.id, name);
      await qc.invalidateQueries({ queryKey: ["clients"] });
      onCreated(c.id);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="New company"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy || !name.trim()}>Create</Button></>}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) go(); }}>
        <Field label={individual ? "Client's name" : "Company name"}><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Checkbox label="An individual, not a business" checked={individual} onChange={(e) => setIndividual(e.target.checked)} />
        <Field label="Street address"><AddressInput value={addr.street} onChange={(v) => setAddr((a) => ({ ...a, street: v }))} onPick={setAddr} placeholder="Start typing an address" /></Field>
        <div className="grid grid-cols-[1fr_5rem_6.25rem] gap-3">
          <Field label="City"><Input value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} /></Field>
          <Field label="Prov."><Input value={addr.province} onChange={(e) => setAddr((a) => ({ ...a, province: e.target.value }))} /></Field>
          <Field label="Postal code"><Input value={addr.postal_code} onChange={(e) => setAddr((a) => ({ ...a, postal_code: e.target.value }))} /></Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function NewPerson({ companies, onClose, onCreated }: { companies: Company[]; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const p = await createPerson(company, name, email);
      await qc.invalidateQueries({ queryKey: ["clients"] });
      onCreated(p.id);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="New person"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy || !name.trim() || !company}>Create</Button></>}>
      <div className="grid gap-3">
        <Field label="Name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Company"><Select value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">Choose…</option>{companies.filter((c) => c.status !== "archived").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select></Field>
      </div>
    </Dialog>
  );
}

/* Old links to /clients/<id> open the company's panel. */
export function ClientRedirect() {
  const { id } = useParams({ from: "/clients/$id" });
  return <Navigate to="/clients" search={{ company: id }} replace />;
}
